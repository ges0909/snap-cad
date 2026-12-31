import type {
  GeometryEntityData,
  HatchEntityData,
  LayerData,
  LineStyle,
  Point2D,
  ScattoCadDocument,
  TextEntityData,
} from '../core/storage/DocumentSchema';
import { arcContainsAngle, rectangleCorners } from '../core/entities/geometry';
import { arrowheadTriangles } from '../core/entities/arrowheads';
import { SpatialIndex } from '../core/spatial/SpatialIndex';
import { entityBounds, marqueeMatches } from '../core/entities/geometry';
import {
  distance,
  equals,
  projectPointToLine,
  projectPointToSegment,
} from '../core/math/Vector2';
import { resolveDimension } from '../core/entities/dimensions';
import { invalidateDimensionResolveCache } from '../core/entities/dimensions/resolve';
import {
  getHatchPattern,
  hatchLoops,
  hatchSegments,
  type HatchSegment,
} from '../core/entities/hatch';
import {
  estimateTextWidth,
  textBounds as computeTextBounds,
  textHitAt,
  textsInArea,
} from '../core/entities/text';
import {
  getBuiltInTheme,
  type ResolvedTheme,
} from '../core/theme/ThemeDefinition';
import { SNAP_RADIUS_PX } from '../core/assistant/SnapTypes';
import { ViewportCamera } from './ViewportCamera';
import {
  getCanvasFontFamily,
  getCanvasTextStyle,
  type CanvasTextStyle,
} from './textStyle';

import { drawTerminators } from './dimensionTerminator';
function lineDash(style: LineStyle, scale: number): number[] {
  return style === 'dashed'
    ? [8 * scale, 5 * scale]
    : style === 'center'
      ? [12 * scale, 4 * scale, 2 * scale, 4 * scale]
      : [];
}

interface HatchGeometryCacheEntry {
  entities: readonly GeometryEntityData[];
  loops: Point2D[][];
  segments: HatchSegment[];
}

export class SceneCanvas {
  readonly camera = new ViewportCamera();
  private theme: ResolvedTheme = getBuiltInTheme('dark')!;
  private showOrigin = true;
  private hitRadiusPx = SNAP_RADIUS_PX;
  private selectedDimensions: ReadonlySet<string> = new Set();
  private selectedHatches: ReadonlySet<string> = new Set();
  private selectedTexts: ReadonlySet<string> = new Set();
  private context: CanvasRenderingContext2D | null;
  private document: ScattoCadDocument | null = null;
  private readonly selected = new Set<string>();
  private readonly index = new SpatialIndex<GeometryEntityData>();
  private readonly entityOrder = new Map<string, number>();
  // Last object indexed per entity id, so updateEntity can remove stale entries.
  private readonly indexedEntities = new Map<string, GeometryEntityData>();
  // CSS pixel size from the last resize(); render reads this instead of forcing
  // a synchronous layout via getBoundingClientRect on every frame.
  private viewportWidth = 0;
  private viewportHeight = 0;
  private selectionFilter: ((entity: GeometryEntityData) => boolean) | null =
    null;
  // Memoized hatch loops and scanline segments per hatch object, keyed on the
  // document.entities array identity like the dimension resolve memo.
  private hatchGeometryCache = new WeakMap<
    HatchEntityData,
    HatchGeometryCacheEntry
  >();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d');
    this.resize();
  }

  setDocument(document: ScattoCadDocument): void {
    this.document = document;
    // In-place edits since the last setDocument are invisible to the
    // identity-based hatch memo.
    this.hatchGeometryCache = new WeakMap();
    this.index.load(
      document.entities.map((value) => ({ ...entityBounds(value), value })),
    );
    this.indexedEntities.clear();
    for (const entity of document.entities) {
      this.indexedEntities.set(entity.id, entity);
    }
    this.entityOrder.clear();
    document.entities.forEach((entity, index) =>
      this.entityOrder.set(entity.id, index),
    );
    const entities = new Map(
      document.entities.map((entity) => [entity.id, entity]),
    );
    for (const id of this.selected) {
      const entity = entities.get(id);
      if (!entity || !this.isSelectable(entity)) this.selected.delete(id);
    }
    this.render();
  }

  /** Updates one entity in the hit-test index and re-renders. Use on drag paths
   *  that change a single entity per pointermove instead of setDocument, which
   *  reloads the whole index and the order map. Entity order and selection stay
   *  unchanged, and the document given to setDocument must still be current
   *  (render reads it). Accepts either a replaced object or the same object
   *  mutated in place. */
  updateEntity(entity: GeometryEntityData): void {
    this.updateEntities([entity]);
  }

  /** Batch variant of updateEntity: re-indexes every entity, invalidates the
   *  dimension-resolve memo once and renders once. Use when one pointermove
   *  moves several entities (e.g. dragging multiple selected points). */
  updateEntities(entities: readonly GeometryEntityData[]): void {
    if (entities.length === 0) return;
    for (const entity of entities) {
      const previous = this.indexedEntities.get(entity.id);
      if (previous && previous !== entity) this.index.remove(previous);
      this.index.insert({ ...entityBounds(entity), value: entity });
      this.indexedEntities.set(entity.id, entity);
    }
    // Dimensions may anchor to these entities; in-place edits are invisible to
    // the identity-based resolve memo.
    invalidateDimensionResolveCache();
    // Hatch loops read the same entities, so drop that memo too.
    this.hatchGeometryCache = new WeakMap();
    this.render();
  }

  setSelectedDimensionIds(ids: readonly string[]): void {
    this.selectedDimensions = new Set(ids);
    this.render();
  }

  setSelectedHatchIds(ids: readonly string[]): void {
    this.selectedHatches = new Set(ids);
    this.render();
  }

  setSelectedTextIds(ids: readonly string[]): void {
    this.selectedTexts = new Set(ids);
    this.render();
  }

  setShowOrigin(show: boolean): void {
    this.showOrigin = show;
    this.render();
  }

  setHitRadius(radiusPx: number): void {
    this.hitRadiusPx = radiusPx;
  }

  get hitRadiusWorld(): number {
    return this.hitRadiusPx / this.camera.scale;
  }

  setTheme(theme: ResolvedTheme): void {
    this.theme = theme;
    this.render();
  }

  get dimensionTextScale(): number {
    return getCanvasTextStyle(this.canvas, '--sl-font-sm', 12).scale;
  }

  measureDimensionText(text: string): number {
    const context = this.context;
    if (!context) return 0;
    const style = getCanvasTextStyle(this.canvas, '--sl-font-sm', 12);
    context.save();
    context.font = style.font;
    const width = context.measureText(text).width;
    context.restore();
    return width;
  }

  private textFont(text: TextEntityData): string {
    const size = Math.max(1, text.height * this.camera.scale);
    return `${size}px ${getCanvasFontFamily(this.canvas)}`;
  }

  measureTextWidth(text: TextEntityData): number {
    const context = this.context;
    if (!context) return estimateTextWidth(text);
    context.save();
    context.font = this.textFont(text);
    const width = context.measureText(text.text).width / this.camera.scale;
    context.restore();
    return width;
  }

  getTextBounds(text: TextEntityData) {
    return computeTextBounds(text, (candidate) =>
      this.measureTextWidth(candidate),
    );
  }

  hitTextAt(screenPoint: { x: number; y: number }): TextEntityData | null {
    if (this.hitRadiusPx === 0 || !this.document) return null;
    const id = textHitAt(
      this.document.texts ?? [],
      this.document,
      this.camera.screenToWorld(screenPoint),
      this.hitRadiusWorld,
      (text) => this.measureTextWidth(text),
    );
    return (
      this.document.texts?.find((candidate) => candidate.id === id) ?? null
    );
  }

  textIdsInRectangle(
    start: { x: number; y: number },
    end: { x: number; y: number },
    crossing: boolean,
  ): string[] {
    if (!this.document) return [];
    const first = this.camera.screenToWorld(start);
    const last = this.camera.screenToWorld(end);
    return textsInArea(
      this.document.texts ?? [],
      this.document,
      {
        minX: Math.min(first.x, last.x),
        minY: Math.min(first.y, last.y),
        maxX: Math.max(first.x, last.x),
        maxY: Math.max(first.y, last.y),
      },
      crossing,
      (text) => this.measureTextWidth(text),
    );
  }

  /** Restricts hit-testing and selection to matching entities; rendering is unaffected. */
  setSelectionFilter(
    filter: ((entity: GeometryEntityData) => boolean) | null,
  ): void {
    this.selectionFilter = filter;
  }

  private matchesSelectionFilter(entity: GeometryEntityData): boolean {
    return !this.selectionFilter || this.selectionFilter(entity);
  }

  /** Selectability mirrors rendering: invisible layers and hidden line styles stay unselectable. */
  private isSelectable(entity: GeometryEntityData): boolean {
    const layer = this.document?.layers.find(
      (candidate) => candidate.id === entity.layerId,
    );
    return (
      !!layer?.visible &&
      !layer.locked &&
      (entity.lineStyle ?? layer.lineStyle) !== 'hidden' &&
      this.matchesSelectionFilter(entity)
    );
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(rect.width * ratio);
    this.canvas.height = Math.round(rect.height * ratio);
    this.viewportWidth = rect.width;
    this.viewportHeight = rect.height;
    this.context = this.canvas.getContext('2d');
    this.context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.camera.resize(rect.width, rect.height);
    this.render();
  }

  panBy(dx: number, dy: number): void {
    this.camera.panBy(dx, dy);
    this.render();
  }
  zoomAt(point: { x: number; y: number }, factor: number): void {
    this.camera.zoomAt(point, factor);
    this.render();
  }
  fitBounds(
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    padding = 48,
  ): void {
    this.camera.fitBounds(bounds, padding);
    this.render();
  }
  zoomPrevious(): boolean {
    const changed = this.camera.zoomPrevious();
    if (changed) this.render();
    return changed;
  }

  fitToContent(): void {
    if (!this.document) return;
    const layers = new Map(
      this.document.layers.map((layer) => [layer.id, layer]),
    );
    const bounds = this.document.entities
      .filter((entity) => {
        const layer = layers.get(entity.layerId);
        return (
          !!layer?.visible && (entity.lineStyle ?? layer.lineStyle) !== 'hidden'
        );
      })
      .map(entityBounds);
    for (const dimension of this.document.dimensions) {
      const layer = layers.get(dimension.layerId);
      if (
        !layer?.visible ||
        (dimension.lineStyle ?? layer.lineStyle) === 'hidden'
      )
        continue;
      const geometry = resolveDimension(dimension, this.document);
      if (geometry.segments.length === 0 && !geometry.arc) continue;
      const points = [
        geometry.textPosition,
        ...geometry.segments.flatMap((segment) => segment),
      ];
      if (geometry.arc) {
        const { center, radius } = geometry.arc;
        points.push(
          { x: center.x - radius, y: center.y - radius },
          { x: center.x + radius, y: center.y + radius },
        );
      }
      if (points.length)
        bounds.push(
          points.reduce(
            (result, point) => ({
              minX: Math.min(result.minX, point.x),
              minY: Math.min(result.minY, point.y),
              maxX: Math.max(result.maxX, point.x),
              maxY: Math.max(result.maxY, point.y),
            }),
            {
              minX: Infinity,
              minY: Infinity,
              maxX: -Infinity,
              maxY: -Infinity,
            },
          ),
        );
    }
    for (const hatch of this.document.hatches ?? []) {
      const layer = layers.get(hatch.layerId);
      if (!layer?.visible || (hatch.lineStyle ?? layer.lineStyle) === 'hidden')
        continue;
      for (const loop of hatchLoops(this.document, hatch)) {
        if (loop.length === 0) continue;
        bounds.push(
          loop.reduce(
            (result, point) => ({
              minX: Math.min(result.minX, point.x),
              minY: Math.min(result.minY, point.y),
              maxX: Math.max(result.maxX, point.x),
              maxY: Math.max(result.maxY, point.y),
            }),
            {
              minX: Infinity,
              minY: Infinity,
              maxX: -Infinity,
              maxY: -Infinity,
            },
          ),
        );
      }
    }
    for (const text of this.document.texts ?? []) {
      const layer = layers.get(text.layerId);
      if (!layer?.visible || (text.lineStyle ?? layer.lineStyle) === 'hidden')
        continue;
      bounds.push(this.getTextBounds(text));
    }
    if (bounds.length === 0) return;
    this.camera.fitBounds({
      minX: bounds.reduce((min, b) => Math.min(min, b.minX), Infinity),
      minY: bounds.reduce((min, b) => Math.min(min, b.minY), Infinity),
      maxX: bounds.reduce((max, b) => Math.max(max, b.maxX), -Infinity),
      maxY: bounds.reduce((max, b) => Math.max(max, b.maxY), -Infinity),
    });
    this.render();
  }

  selectAt(
    screenPoint: { x: number; y: number },
    additive = false,
  ): GeometryEntityData | null {
    if (this.hitRadiusPx === 0) return null;
    const hit = this.hitAt(screenPoint);
    if (!additive) this.selected.clear();
    if (hit) {
      const ids = hit.groupId
        ? this.document!.entities.filter(
            (entity) =>
              entity.groupId === hit.groupId && this.isSelectable(entity),
          ).map((entity) => entity.id)
        : [hit.id];
      const alreadySelected = ids.every((id) => this.selected.has(id));
      if (additive && alreadySelected)
        ids.forEach((id) => this.selected.delete(id));
      else ids.forEach((id) => this.selected.add(id));
    }
    this.render();
    return hit;
  }

  hitAt(screenPoint: { x: number; y: number }): GeometryEntityData | null {
    return this.hitAll(screenPoint)[0] ?? null;
  }

  distanceToEntity(
    entity: GeometryEntityData,
    screenPoint: { x: number; y: number },
  ): number {
    return this.entityDistance(entity, this.camera.screenToWorld(screenPoint));
  }

  /** All selectable entities under the cursor, topmost first. */
  hitAll(screenPoint: { x: number; y: number }): GeometryEntityData[] {
    if (this.hitRadiusPx === 0) return [];
    const world = this.camera.screenToWorld(screenPoint);
    const tolerance = this.hitRadiusWorld;
    const order = this.entityOrder;
    const hits = this.index
      .search({
        minX: world.x - tolerance,
        minY: world.y - tolerance,
        maxX: world.x + tolerance,
        maxY: world.y + tolerance,
      })
      .filter(
        (entity) =>
          this.isSelectable(entity) &&
          this.entityDistance(entity, world) <= tolerance,
      );
    // Infinite construction lines are hit along their whole supporting
    // line, but the spatial index only holds the stored segment bbox, so
    // they need a separate pass. Marquee selection intentionally keeps
    // using the stored segment bounds.
    if (this.document) {
      for (const entity of this.document.entities) {
        if (
          entity.type === 'line' &&
          entity.infiniteConstruction &&
          !hits.some((hit) => hit.id === entity.id) &&
          this.isSelectable(entity) &&
          this.entityDistance(entity, world) <= tolerance
        )
          hits.push(entity);
      }
    }
    return hits.sort(
      (a, b) => (order.get(b.id) ?? -1) - (order.get(a.id) ?? -1),
    );
  }

  selectInRectangle(
    start: { x: number; y: number },
    end: { x: number; y: number },
    additive = false,
  ): void {
    const first = this.camera.screenToWorld(start),
      last = this.camera.screenToWorld(end);
    const area = {
      minX: Math.min(first.x, last.x),
      minY: Math.min(first.y, last.y),
      maxX: Math.max(first.x, last.x),
      maxY: Math.max(first.y, last.y),
    };
    if (!additive) this.selected.clear();
    for (const entity of this.index.search(area)) {
      if (!this.isSelectable(entity)) continue;
      const bounds = entityBounds(entity);
      const matches = marqueeMatches(bounds, area, end.x < start.x);
      if (!matches) continue;
      const members = entity.groupId
        ? this.document!.entities.filter(
            (member) => member.groupId === entity.groupId,
          )
        : [entity];
      for (const member of members) {
        if (this.isSelectable(member)) this.selected.add(member.id);
      }
    }
    this.render();
  }

  getSelectedIds(): string[] {
    return [...this.selected];
  }
  setSelectedIds(ids: readonly string[]): void {
    this.selected.clear();
    const entities = new Map(
      this.document?.entities.map((entity) => [entity.id, entity]),
    );
    ids.forEach((id) => {
      const entity = entities.get(id);
      if (entity && this.isSelectable(entity)) this.selected.add(id);
    });
    this.render();
  }
  clearSelection(): void {
    this.selected.clear();
    this.render();
  }

  render(): void {
    const context = this.context;
    const document = this.document;
    if (!context) return;
    const width = this.viewportWidth,
      height = this.viewportHeight;
    context.clearRect(0, 0, width, height);
    if (!document) return;
    if (this.showOrigin) this.drawOrigin(context, width, height);
    const layers = new Map(document.layers.map((layer) => [layer.id, layer]));
    for (const hatch of document.hatches ?? []) {
      const layer = layers.get(hatch.layerId);
      if (!layer?.visible || (hatch.lineStyle ?? layer.lineStyle) === 'hidden')
        continue;
      const { loops, segments } = this.hatchGeometry(document, hatch);
      if (loops.length === 0) continue;
      const color = this.selectedHatches.has(hatch.id)
        ? this.theme.tokens.selection
        : this.displayColor(
            hatch.color && hatch.color !== 'BY_LAYER'
              ? hatch.color
              : layer.color,
          );
      if (hatch.kind === 'solid') {
        this.drawSolidHatch(context, loops, color);
      } else {
        this.drawHatchSegments(
          context,
          segments,
          color,
          Math.max(0.7, hatch.lineWidth ?? layer.lineWidth),
        );
      }
    }
    for (const entity of document.entities) {
      const layer = layers.get(entity.layerId);
      if (!layer?.visible || (entity.lineStyle ?? layer.lineStyle) === 'hidden')
        continue;
      this.drawEntity(context, entity, layer);
    }
    const dimensionTextStyle = getCanvasTextStyle(
      this.canvas,
      '--sl-font-sm',
      12,
    );
    for (const dimension of document.dimensions) {
      const layer = layers.get(dimension.layerId);
      if (
        !layer?.visible ||
        (dimension.lineStyle ?? layer.lineStyle) === 'hidden'
      )
        continue;
      this.drawDimension(
        context,
        resolveDimension(dimension, document),
        this.selectedDimensions.has(dimension.id)
          ? this.theme.tokens.selection
          : this.displayColor(
              dimension.color && dimension.color !== 'BY_LAYER'
                ? dimension.color
                : layer.color,
            ),
        Math.max(0.7, dimension.lineWidth ?? layer.lineWidth),
        dimension.lineStyle ?? layer.lineStyle,
        dimensionTextStyle,
      );
    }
    for (const text of document.texts ?? []) {
      const layer = layers.get(text.layerId);
      if (!layer?.visible || (text.lineStyle ?? layer.lineStyle) === 'hidden')
        continue;
      this.drawText(context, text, layer);
    }
  }

  private drawText(
    context: CanvasRenderingContext2D,
    text: TextEntityData,
    layer: LayerData,
  ): void {
    const position = this.camera.worldToScreen(text.position);
    context.save();
    context.translate(position.x, position.y);
    context.rotate(-(text.rotation ?? 0));
    context.font = this.textFont(text);
    context.fillStyle = this.selectedTexts.has(text.id)
      ? this.theme.tokens.selection
      : this.displayColor(
          text.color && text.color !== 'BY_LAYER' ? text.color : layer.color,
        );
    context.textAlign = 'left';
    context.textBaseline = 'alphabetic';
    context.fillText(text.text, 0, 0);
    context.restore();
  }

  // Origin marker: red X axis, green Y axis (Y up); fixed screen size.
  private drawOrigin(
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
  ): void {
    const axisLength = 36;
    const head = 6;
    const o = this.camera.worldToScreen({ x: 0, y: 0 });
    if (
      o.x < -axisLength ||
      o.y < -axisLength ||
      o.x > width + axisLength ||
      o.y > height + axisLength
    )
      return;
    context.save();
    context.lineWidth = 1.5;
    context.lineCap = 'round';
    const axis = (dx: number, dy: number, color: string) => {
      context.strokeStyle = color;
      context.fillStyle = color;
      context.beginPath();
      context.moveTo(o.x, o.y);
      context.lineTo(o.x + dx * axisLength, o.y + dy * axisLength);
      context.stroke();
      const tipX = o.x + dx * axisLength;
      const tipY = o.y + dy * axisLength;
      context.beginPath();
      context.moveTo(tipX + dx * head, tipY + dy * head);
      context.lineTo(tipX - dx * 2 - dy * 3, tipY - dy * 2 + dx * 3);
      context.lineTo(tipX - dx * 2 + dy * 3, tipY - dy * 2 - dx * 3);
      context.closePath();
      context.fill();
    };
    axis(1, 0, '#e0524d');
    axis(0, -1, '#3fb27f');
    context.restore();
  }

  private drawEntity(
    context: CanvasRenderingContext2D,
    entity: GeometryEntityData,
    layer: LayerData,
  ): void {
    const selected = this.selected.has(entity.id);
    const style = entity.lineStyle ?? layer.lineStyle;
    context.save();
    context.strokeStyle = selected
      ? this.theme.tokens.selection
      : this.displayColor(
          entity.color && entity.color !== 'BY_LAYER'
            ? entity.color
            : layer.color,
        );
    context.lineWidth = Math.max(
      0.7,
      (entity.lineWidth ?? layer.lineWidth) * this.camera.scale,
    );
    context.setLineDash(lineDash(style, this.camera.scale));
    context.beginPath();

    if (entity.type === 'line') {
      if (entity.infiniteConstruction && !equals(entity.start, entity.end)) {
        // Infinite construction line: draw the supporting line across the
        // whole viewport, centered on the projection of the viewport center
        // onto the supporting line, so the drawn extent covers the viewport
        // at any pan and always overlaps the hit-tested supporting line.
        const dx = entity.end.x - entity.start.x;
        const dy = entity.end.y - entity.start.y;
        const length = Math.hypot(dx, dy);
        const dir = { x: dx / length, y: dy / length };
        const viewport = this.camera.viewportSize;
        const center = projectPointToLine(
          this.camera.screenToWorld({
            x: viewport.width / 2,
            y: viewport.height / 2,
          }),
          entity.start,
          entity.end,
        );
        const extent =
          Math.hypot(viewport.width, viewport.height) / this.camera.scale;
        this.moveTo(context, {
          x: center.x - dir.x * extent,
          y: center.y - dir.y * extent,
        });
        this.lineTo(context, {
          x: center.x + dir.x * extent,
          y: center.y + dir.y * extent,
        });
      } else {
        this.moveTo(context, entity.start);
        this.lineTo(context, entity.end);
      }
      if (equals(entity.start, entity.end)) {
        // A zero-length line is a point; Graphite marks it with a +.
        const center = this.camera.worldToScreen(entity.start);
        const arm = 4;
        context.moveTo(center.x - arm, center.y);
        context.lineTo(center.x + arm, center.y);
        context.moveTo(center.x, center.y - arm);
        context.lineTo(center.x, center.y + arm);
      }
    } else if (entity.type === 'circle') {
      const center = this.camera.worldToScreen(entity.center);
      context.arc(
        center.x,
        center.y,
        entity.radius * this.camera.scale,
        0,
        Math.PI * 2,
      );
    } else if (entity.type === 'arc') {
      const center = this.camera.worldToScreen(entity.center);
      const start = -entity.startAngle;
      const end = -entity.endAngle;
      context.arc(
        center.x,
        center.y,
        entity.radius * this.camera.scale,
        start,
        end,
        entity.counterClockwise !== false,
      );
    } else if (entity.type === 'rectangle') {
      const corners = rectangleCorners(
        entity.origin,
        entity.width,
        entity.height,
        entity.rotation,
      );
      corners.forEach((corner, index) =>
        index === 0
          ? this.moveTo(context, corner)
          : this.lineTo(context, corner),
      );
      context.closePath();
    } else if (entity.type === 'ellipse') {
      const center = this.camera.worldToScreen(entity.center);
      const rot = -(entity.rotation ?? 0);
      context.ellipse(
        center.x,
        center.y,
        entity.radiusX * this.camera.scale,
        entity.radiusY * this.camera.scale,
        rot,
        0,
        Math.PI * 2,
      );
    } else {
      entity.vertices.forEach((vertex, index) =>
        index === 0
          ? this.moveTo(context, vertex)
          : this.lineTo(context, vertex),
      );
      if (entity.closed) context.closePath();
    }
    context.stroke();
    if (entity.type === 'line' || entity.type === 'arc') {
      // Filled arrowhead triangles in the same resolved color as the stroke
      // (entity/layer color, or the selection color when selected).
      const heads = arrowheadTriangles(entity);
      context.fillStyle = context.strokeStyle;
      for (const head of [heads.start, heads.end]) {
        if (!head) continue;
        const tip = this.camera.worldToScreen(head.tip);
        const left = this.camera.worldToScreen(head.baseLeft);
        const right = this.camera.worldToScreen(head.baseRight);
        context.beginPath();
        context.moveTo(tip.x, tip.y);
        context.lineTo(left.x, left.y);
        context.lineTo(right.x, right.y);
        context.closePath();
        context.fill();
      }
    }
    context.restore();
  }

  private entityDistance(
    entity: GeometryEntityData,
    point: { x: number; y: number },
  ): number {
    const segmentDistance = (
      start: { x: number; y: number },
      end: { x: number; y: number },
    ) => distance(point, projectPointToSegment(point, start, end));
    if (entity.type === 'line') {
      if (entity.infiniteConstruction && !equals(entity.start, entity.end))
        return distance(
          point,
          projectPointToLine(point, entity.start, entity.end),
        );
      return segmentDistance(entity.start, entity.end);
    }
    if (entity.type === 'circle')
      return Math.abs(distance(point, entity.center) - entity.radius);
    if (entity.type === 'arc') {
      const angle = Math.atan2(
        point.y - entity.center.y,
        point.x - entity.center.x,
      );
      return arcContainsAngle(
        entity.startAngle,
        entity.endAngle,
        angle,
        entity.counterClockwise,
      )
        ? Math.abs(distance(point, entity.center) - entity.radius)
        : Infinity;
    }
    if (entity.type === 'rectangle') {
      const corners = rectangleCorners(
        entity.origin,
        entity.width,
        entity.height,
        entity.rotation,
      );
      return corners.reduce(
        (minimum, corner, index) =>
          Math.min(
            minimum,
            segmentDistance(corner, corners[(index + 1) % corners.length]!),
          ),
        Infinity,
      );
    }
    if (entity.type === 'ellipse') {
      // Sample the ellipse boundary and find minimum distance to the polyline.
      // More accurate than radial approximation for elongated ellipses.
      const rot = entity.rotation ?? 0;
      const cos = Math.cos(rot),
        sin = Math.sin(rot);
      const SAMPLES = 64;
      let minDist = Infinity;
      let prevX = 0,
        prevY = 0;
      for (let i = 0; i <= SAMPLES; i++) {
        const t = (i / SAMPLES) * Math.PI * 2;
        const lx = entity.radiusX * Math.cos(t);
        const ly = entity.radiusY * Math.sin(t);
        const wx = entity.center.x + lx * cos - ly * sin;
        const wy = entity.center.y + lx * sin + ly * cos;
        if (i > 0) {
          const d = distance(
            point,
            projectPointToSegment(
              point,
              { x: prevX, y: prevY },
              { x: wx, y: wy },
            ),
          );
          if (d < minDist) minDist = d;
        }
        prevX = wx;
        prevY = wy;
      }
      return minDist;
    }
    const edges = entity.vertices
      .slice(1)
      .map((vertex, index) => [entity.vertices[index]!, vertex] as const);
    if (entity.closed && entity.vertices.length > 1)
      edges.push([entity.vertices.at(-1)!, entity.vertices[0]!] as const);
    return edges.reduce(
      (minimum, [start, end]) => Math.min(minimum, segmentDistance(start, end)),
      Infinity,
    );
  }

  /** Memoized hatch loops and scanline segments per hatch object, keyed on the
   *  document.entities array identity like the dimension resolve memo, so
   *  render() does not rebuild them per frame. setDocument and updateEntities
   *  drop the cache because in-place entity edits are invisible to identity
   *  checks. The returned entry is shared between frames: treat it as
   *  read-only. */
  private hatchGeometry(
    document: ScattoCadDocument,
    hatch: HatchEntityData,
  ): HatchGeometryCacheEntry {
    const cached = this.hatchGeometryCache.get(hatch);
    if (cached && cached.entities === document.entities) return cached;
    const loops = hatchLoops(document, hatch);
    const segments =
      hatch.kind === 'solid'
        ? []
        : hatchSegments(
            loops,
            hatch.spacing,
            hatch.angle,
            getHatchPattern(hatch.pattern)?.cross ?? false,
          );
    const entry = { entities: document.entities, loops, segments };
    this.hatchGeometryCache.set(hatch, entry);
    return entry;
  }

  private drawSolidHatch(
    context: CanvasRenderingContext2D,
    loops: Point2D[][],
    color: string,
  ): void {
    context.save();
    context.fillStyle = color;
    context.beginPath();
    for (const loop of loops) {
      loop.forEach((point, index) => {
        const screen = this.camera.worldToScreen(point);
        if (index === 0) context.moveTo(screen.x, screen.y);
        else context.lineTo(screen.x, screen.y);
      });
      context.closePath();
    }
    context.fill('evenodd');
    context.restore();
  }

  private drawHatchSegments(
    context: CanvasRenderingContext2D,
    segments: HatchSegment[],
    color: string,
    lineWidth: number,
  ): void {
    context.save();
    context.strokeStyle = color;
    context.lineWidth = Math.max(0.65, lineWidth * this.camera.scale);
    context.setLineDash([]);
    context.beginPath();
    for (const segment of segments) {
      const start = this.camera.worldToScreen(segment.start);
      const end = this.camera.worldToScreen(segment.end);
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
    }
    context.stroke();
    context.restore();
  }

  private drawDimension(
    context: CanvasRenderingContext2D,
    geometry: ReturnType<typeof resolveDimension>,
    color: string,
    lineWidth: number,
    style: LineStyle,
    textStyle: CanvasTextStyle,
  ): void {
    if (geometry.segments.length === 0 && !geometry.arc) return;
    const toScreen = (point: { x: number; y: number }) =>
      this.camera.worldToScreen(point);
    context.save();
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = Math.max(0.65, lineWidth * this.camera.scale);
    context.setLineDash(lineDash(style, this.camera.scale));
    context.beginPath();
    for (const [start, end] of geometry.segments) {
      const a = toScreen(start),
        b = toScreen(end);
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
    }
    if (geometry.arc) {
      const center = toScreen(geometry.arc.center);
      context.arc(
        center.x,
        center.y,
        geometry.arc.radius * this.camera.scale,
        -geometry.arc.startAngle,
        -geometry.arc.endAngle,
        true,
      );
    }
    context.stroke();

    context.setLineDash([]);
    drawTerminators(context, geometry.terminators, toScreen);
    // Center line dimensions carry no measurement text.
    if (geometry.text) {
      const text = toScreen(geometry.textPosition);
      const scale = textStyle.scale;
      context.font = textStyle.font;
      const width = context.measureText(geometry.text).width;
      context.textAlign = 'center';
      context.textBaseline = 'bottom';
      // Balloon labels sit inside their frame: no background box.
      if (geometry.textBackground !== false) {
        context.fillStyle = this.theme.tokens.dimensionTextBg;
        context.fillRect(
          text.x - width / 2 - 4 * scale,
          text.y - 17 * scale,
          width + 8 * scale,
          16 * scale,
        );
      }
      context.fillStyle = color;
      context.fillText(geometry.text, text.x, text.y - 3 * scale);
    }
    context.restore();
  }

  private moveTo(
    context: CanvasRenderingContext2D,
    point: { x: number; y: number },
  ): void {
    const screen = this.camera.worldToScreen(point);
    context.moveTo(screen.x, screen.y);
  }

  private lineTo(
    context: CanvasRenderingContext2D,
    point: { x: number; y: number },
  ): void {
    const screen = this.camera.worldToScreen(point);
    context.lineTo(screen.x, screen.y);
  }

  private displayColor(color: string): string {
    return color.toLowerCase() === '#e2e8f0'
      ? this.theme.tokens.defaultLayer
      : color;
  }
}
