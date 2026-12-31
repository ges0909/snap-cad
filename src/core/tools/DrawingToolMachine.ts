import type { GeometryEntityData, Point2D } from '../storage/DocumentSchema';
import type { Vector2 } from '../math/Vector2';
import {
  add,
  cross,
  distance,
  equals,
  EPSILON,
  lengthSquared,
  scale,
  subtract,
} from '../math/Vector2';
import { anglesCoincide } from '../storage/serialization';
import {
  ellipseFromCenterSideCorner,
  ellipseFromThreeCorners,
  normalizeEllipseAxes,
} from '../entities/ellipse';

export type DrawingTool =
  | 'line'
  | 'polyline'
  | 'rectangle'
  | 'circle'
  | 'arc'
  | 'ellipse'
  | 'polygonInscribed'
  | 'polygonCircumscribed'
  | 'parallelogram'
  | 'midPointLine'
  | 'constructionLine'
  | 'smartWall';
export type ArcMode = 'center' | 'threePoint' | 'tangent';
export type CircleMode = 'center' | 'opposite' | 'threePoint' | 'tangent';
export type EllipseMode =
  'center2Point' | 'oppositeCorner' | 'center3Point' | 'corner3Point';
export interface ExactInput {
  length?: number;
  distance?: number;
  angle?: number;
  width?: number;
  height?: number;
  radius?: number;
  diameter?: number;
  thickness?: number;
  sides?: number;
}
const toPoint = (value: Vector2): Point2D => ({ x: value.x, y: value.y });
// Largest arc sweep: a full circle (2π) would make endAngle coincide with
// startAngle and render an invisible entity, so clamp just below it.
const MAX_ARC_SWEEP = 2 * Math.PI - 1e-6;

/** Upper bound for polygon side counts; unbounded counts freeze the tab. */
export const MAX_POLYGON_SIDES = 1000;

export class DrawingToolMachine {
  private activeTool: DrawingTool = 'line';
  private points: Vector2[] = [];
  private cursor: Vector2 = { x: 0, y: 0 };
  private activePolylineId: string | null = null;
  private counterClockwise = true;
  private mode: ArcMode = 'center';
  private circleModeValue: CircleMode = 'center';
  private ellipseModeValue: EllipseMode = 'center2Point';
  private arcDirectionExplicit = false;
  private wallFlip = false;
  private wallThickness = 5;
  private sidesCount = 6;

  get tool(): DrawingTool {
    return this.activeTool;
  }
  get arcMode(): ArcMode {
    return this.mode;
  }
  get circleMode(): CircleMode {
    return this.circleModeValue;
  }
  get ellipseMode(): EllipseMode {
    return this.ellipseModeValue;
  }
  get sidesCountValue(): number {
    return this.sidesCount;
  }
  get isActive(): boolean {
    return this.points.length > 0;
  }
  get pointCount(): number {
    return this.points.length;
  }
  get activeAnchor(): Vector2 | undefined {
    const anchor =
      this.activeTool === 'polyline' ? this.points.at(-1) : this.points[0];
    return anchor ? { ...anchor } : undefined;
  }
  get inputFields(): readonly string[] {
    if (!this.isActive) return [];
    if (this.activeTool === 'smartWall')
      return ['length', 'angle', 'thickness'];
    if (
      this.activeTool === 'line' ||
      this.activeTool === 'polyline' ||
      this.activeTool === 'midPointLine' ||
      this.activeTool === 'constructionLine'
    )
      return ['length', 'angle'];
    if (this.activeTool === 'rectangle') return ['width', 'height'];
    if (this.activeTool === 'circle') {
      if (this.circleModeValue === 'center') return ['radius', 'diameter'];
      if (this.circleModeValue === 'opposite') return ['diameter'];
      return []; // threePoint/tangent: no exact input in the machine
    }
    if (this.activeTool === 'ellipse') return []; // point-based, no exact input
    if (
      this.activeTool === 'polygonInscribed' ||
      this.activeTool === 'polygonCircumscribed'
    )
      return ['diameter', 'sides'];
    if (this.activeTool === 'arc')
      return this.mode === 'center' ? ['radius', 'angle'] : [];
    return [];
  }

  setTool(tool: DrawingTool): void {
    this.activeTool = tool;
    this.cancel();
  }
  setArcMode(mode: ArcMode): void {
    this.mode = mode;
    this.arcDirectionExplicit = false;
    this.cancel();
  }
  setCircleMode(mode: CircleMode): void {
    this.circleModeValue = mode;
    this.cancel();
  }
  setEllipseMode(mode: EllipseMode): void {
    this.ellipseModeValue = mode;
    this.cancel();
  }
  setSidesCount(count: number): boolean {
    if (count >= 3 && Number.isFinite(count) && count <= MAX_POLYGON_SIDES) {
      this.sidesCount = Math.round(count);
      return true;
    }
    return false;
  }

  /** Compute vertices of a regular polygon. */
  private buildPolygonVertices(
    center: Point2D,
    radius: number,
    sides: number,
    baseAngle: number,
    inscribed: boolean,
  ): Point2D[] {
    const vertices: Point2D[] = [];
    if (inscribed) {
      for (let k = 0; k < sides; k++) {
        const angle = baseAngle + (2 * Math.PI * k) / sides;
        vertices.push({
          x: center.x + radius * Math.cos(angle),
          y: center.y + radius * Math.sin(angle),
        });
      }
    } else {
      const circumRadius = radius / Math.cos(Math.PI / sides);
      for (let k = 0; k < sides; k++) {
        const angle = baseAngle + Math.PI / sides + (2 * Math.PI * k) / sides;
        vertices.push({
          x: center.x + circumRadius * Math.cos(angle),
          y: center.y + circumRadius * Math.sin(angle),
        });
      }
    }
    return vertices;
  }
  setArcDirection(counterClockwise: boolean): void {
    this.counterClockwise = counterClockwise;
    this.arcDirectionExplicit = true;
  }
  setWallFlip(flip: boolean): void {
    this.wallFlip = flip;
  }
  setWallThickness(thickness: number): void {
    this.wallThickness = thickness;
  }
  get wallThicknessValue(): number {
    return this.wallThickness;
  }
  updateCursor(point: Vector2): void {
    if (
      this.activeTool === 'arc' &&
      this.mode === 'center' &&
      this.points.length === 2 &&
      !this.arcDirectionExplicit
    ) {
      const center = this.points[0]!;
      const turn = cross(
        subtract(this.cursor, center),
        subtract(point, center),
      );
      if (Math.abs(turn) > EPSILON) this.counterClockwise = turn > 0;
    }
    this.cursor = { ...point };
  }
  replaceFirstPoint(point: Vector2): void {
    if (this.points.length === 1) this.points[0] = { ...point };
  }
  cancel(): void {
    this.points = [];
    this.activePolylineId = null;
  }

  /**
   * Restarts a polyline chain at a single point with no active polyline id,
   * so the next segment starts a fresh polyline entity. Used after a
   * tangent arc split the chain (arcs cannot join a polyline chain).
   */
  restartChainAt(point: Vector2): void {
    this.points = [{ ...point }];
    this.activePolylineId = null;
    this.cursor = { ...point };
  }

  /**
   * Restores a previously split polyline chain part: the given vertices
   * become the chain points again and the given id stays the active
   * polyline, so the next segment extends that entity. Used when Esc steps
   * back over a tangent arc.
   */
  restoreChain(points: Vector2[], polylineId: string): void {
    this.points = points.map((point) => ({ ...point }));
    this.activePolylineId = polylineId;
    const last = this.points.at(-1);
    if (last) this.cursor = { ...last };
  }

  getPoints(): Vector2[] {
    return this.points.map((point) => ({ ...point }));
  }

  // Removes the last vertex of a chain; returns false when no segment exists to remove.
  removeLastSegment(): boolean {
    if (this.activeTool !== 'polyline' || this.points.length < 2) return false;
    this.points.pop();
    return true;
  }

  click(
    point: Vector2,
    layerId: string,
    id: string,
  ): GeometryEntityData | null {
    this.cursor = { ...point };
    if (this.activeTool === 'polyline') this.activePolylineId ??= id;
    const previous = this.points.at(-1);
    // A repeated click at the same point would create a degenerate entity.
    // Exception: the Single Line tool creates a point (zero-length line) when
    // clicked twice in the same spot (Graphite Ch. 7, Creating a Point).
    if (previous && equals(previous, point) && this.activeTool !== 'line')
      return null;
    this.points.push({ ...point });
    if (this.activeTool === 'polyline' && this.points.length >= 2) {
      this.activePolylineId ??= id;
      return {
        id: this.activePolylineId,
        layerId,
        type: 'polyline',
        vertices: this.points.map(toPoint),
        closed: false,
      };
    }
    const required =
      this.activeTool === 'arc' ||
      (this.activeTool === 'circle' && this.circleModeValue === 'threePoint') ||
      (this.activeTool === 'ellipse' &&
        (this.ellipseModeValue === 'center3Point' ||
          this.ellipseModeValue === 'corner3Point')) ||
      this.activeTool === 'parallelogram'
        ? 3
        : 2;
    if (this.points.length < required) return null;
    if (this.activeTool === 'line' || this.activeTool === 'constructionLine') {
      const start = this.points[this.points.length - 2]!;
      const end = this.points[this.points.length - 1]!;
      this.cancel();
      return {
        id,
        layerId,
        type: 'line',
        start: toPoint(start),
        end: toPoint(end),
        ...(this.activeTool === 'constructionLine'
          ? { lineStyle: 'center' as const }
          : {}),
      };
    }
    if (this.activeTool === 'midPointLine') {
      const center = this.points[0]!;
      const end = this.points[1]!;
      const dx = end.x - center.x;
      const dy = end.y - center.y;
      this.cancel();
      return {
        id,
        layerId,
        type: 'line',
        start: { x: center.x - dx, y: center.y - dy },
        end: { x: center.x + dx, y: center.y + dy },
      };
    }
    if (this.activeTool === 'smartWall') {
      const start = this.points[this.points.length - 2]!;
      const end = this.points[this.points.length - 1]!;
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const wallLength = Math.hypot(dx, dy);
      if (wallLength <= EPSILON) {
        this.cancel();
        return null;
      }
      const thickness = this.wallThickness;
      // Chain: the next wall starts at this wall's end point.
      this.points = [{ ...end }];
      if (thickness <= 0) {
        // Thickness 0: single line (tip from the guide).
        return {
          id,
          layerId,
          type: 'line',
          start: toPoint(start),
          end: toPoint(end),
        };
      }
      // Perpendicular direction (normalized).
      const nx = -dy / wallLength;
      const ny = dx / wallLength;
      const sign = this.wallFlip ? -1 : 1;
      const ox = nx * thickness * sign;
      const oy = ny * thickness * sign;
      // Wall: one side on the dragged line, other side offset by thickness.
      return {
        id,
        layerId,
        type: 'polyline',
        vertices: [
          toPoint(start),
          toPoint(end),
          { x: end.x + ox, y: end.y + oy },
          { x: start.x + ox, y: start.y + oy },
        ],
        closed: true,
        wallThickness: thickness,
      };
    }
    const entity = this.build(this.points, this.activeTool, layerId, id);
    if (entity) {
      this.cancel();
    } else {
      // A failed build drops the last point so the next click retries it.
      // Three-point tools read only the first points, so keeping the failed
      // point would leave the tool stuck until Esc or a tool change.
      this.points.pop();
    }
    return entity;
  }

  commitExact(
    input: ExactInput & { x?: number; y?: number },
    layerId: string,
    id: string,
  ): GeometryEntityData | null {
    if (!this.isActive) {
      if (
        typeof input.x === 'number' &&
        Number.isFinite(input.x) &&
        typeof input.y === 'number' &&
        Number.isFinite(input.y)
      ) {
        this.points = [{ x: input.x, y: input.y }];
      }
      return null;
    }
    const anchor =
      this.activeTool === 'polyline' ? this.points.at(-1)! : this.points[0]!;
    let result: GeometryEntityData | null = null;
    if (
      this.activeTool === 'line' ||
      this.activeTool === 'polyline' ||
      this.activeTool === 'constructionLine' ||
      this.activeTool === 'smartWall' ||
      this.activeTool === 'midPointLine'
    ) {
      // Smart Wall: if only thickness is provided, just update it.
      if (
        this.activeTool === 'smartWall' &&
        input.thickness !== undefined &&
        input.length === undefined &&
        input.angle === undefined
      ) {
        this.wallThickness = input.thickness;
        return null;
      }
      const current = {
        x: this.cursor.x - anchor.x,
        y: this.cursor.y - anchor.y,
      };
      const currentLength = Math.hypot(current.x, current.y);
      const radians =
        input.angle !== undefined
          ? (input.angle * Math.PI) / 180
          : Math.atan2(current.y, current.x);
      const length = input.length ?? currentLength;
      // Typing 0 as the length of a Single Line creates a point (Graphite Ch. 7).
      const zeroLengthPoint = this.activeTool === 'line' && length === 0;
      if (
        (length > 0 || zeroLengthPoint) &&
        Number.isFinite(length) &&
        Number.isFinite(radians)
      ) {
        const end = {
          x: anchor.x + Math.cos(radians) * length,
          y: anchor.y + Math.sin(radians) * length,
        };
        if (this.activeTool === 'polyline') {
          this.activePolylineId ??= id;
          const vertices = [...this.points.map(toPoint), end];
          result = {
            id: this.activePolylineId,
            layerId,
            type: 'polyline',
            vertices,
            closed: false,
          };
          this.points.push(end);
        } else if (this.activeTool === 'midPointLine') {
          // Mid-point line: anchor is the center, end is one endpoint.
          // The other endpoint is symmetric.
          const dx = end.x - anchor.x;
          const dy = end.y - anchor.y;
          result = {
            id,
            layerId,
            type: 'line',
            start: { x: anchor.x - dx, y: anchor.y - dy },
            end,
          };
        } else if (this.activeTool === 'constructionLine') {
          result = {
            id,
            layerId,
            type: 'line',
            start: toPoint(anchor),
            end,
            lineStyle: 'center',
          };
        } else if (this.activeTool === 'smartWall') {
          const dx = end.x - anchor.x;
          const dy = end.y - anchor.y;
          const wallLength = Math.hypot(dx, dy);
          if (wallLength > EPSILON) {
            const thickness =
              input.thickness !== undefined
                ? input.thickness
                : this.wallThickness;
            if (thickness !== this.wallThickness)
              this.wallThickness = thickness;
            if (thickness <= 0) {
              result = {
                id,
                layerId,
                type: 'line',
                start: toPoint(anchor),
                end,
              };
            } else {
              const nx = -dy / wallLength;
              const ny = dx / wallLength;
              const sign = this.wallFlip ? -1 : 1;
              const ox = nx * thickness * sign;
              const oy = ny * thickness * sign;
              result = {
                id,
                layerId,
                type: 'polyline',
                vertices: [
                  toPoint(anchor),
                  toPoint(end),
                  { x: end.x + ox, y: end.y + oy },
                  { x: anchor.x + ox, y: anchor.y + oy },
                ],
                closed: true,
                wallThickness: thickness,
              };
            }
            // Chain: the next wall starts at the committed end point.
            this.points = [{ ...end }];
          }
        } else {
          result = { id, layerId, type: 'line', start: toPoint(anchor), end };
          this.points.push(end);
        }
      }
    } else if (this.activeTool === 'rectangle') {
      const dx = this.cursor.x - anchor.x,
        dy = this.cursor.y - anchor.y;
      const width = input.width ?? Math.abs(dx),
        height = input.height ?? Math.abs(dy);
      if (
        width > 0 &&
        height > 0 &&
        Number.isFinite(width) &&
        Number.isFinite(height)
      ) {
        const signedWidth = Math.sign(dx || 1) * width,
          signedHeight = Math.sign(dy || 1) * height;
        result = {
          id,
          layerId,
          type: 'rectangle',
          origin: {
            x: Math.min(anchor.x, anchor.x + signedWidth),
            y: Math.min(anchor.y, anchor.y + signedHeight),
          },
          width,
          height,
        };
      }
    } else if (this.activeTool === 'circle') {
      if (this.circleModeValue === 'center') {
        const radius =
          input.radius ??
          (input.diameter !== undefined
            ? input.diameter / 2
            : distance(anchor, this.cursor));
        if (radius > 0 && Number.isFinite(radius))
          result = {
            id,
            layerId,
            type: 'circle',
            center: toPoint(anchor),
            radius,
          };
      } else if (this.circleModeValue === 'opposite') {
        // Diameter input: place second point at diameter distance from anchor
        // in the cursor direction, then center is the midpoint.
        const currentDx = this.cursor.x - anchor.x;
        const currentDy = this.cursor.y - anchor.y;
        const currentLen = Math.hypot(currentDx, currentDy);
        const radians =
          currentLen > EPSILON ? Math.atan2(currentDy, currentDx) : 0;
        const diameter = input.diameter ?? currentLen * 2;
        if (diameter > 0 && Number.isFinite(diameter)) {
          const end = {
            x: anchor.x + Math.cos(radians) * diameter,
            y: anchor.y + Math.sin(radians) * diameter,
          };
          const center = {
            x: (anchor.x + end.x) / 2,
            y: (anchor.y + end.y) / 2,
          };
          result = {
            id,
            layerId,
            type: 'circle',
            center,
            radius: diameter / 2,
          };
        }
      }
      // threePoint: no exact input, just 3 clicks
    } else if (
      this.activeTool === 'polygonInscribed' ||
      this.activeTool === 'polygonCircumscribed'
    ) {
      // Update sides count if provided
      if (input.sides !== undefined && Number.isFinite(input.sides)) {
        this.setSidesCount(input.sides);
      }
      const currentDx = this.cursor.x - anchor.x;
      const currentDy = this.cursor.y - anchor.y;
      const currentLen = Math.hypot(currentDx, currentDy);
      const radians =
        currentLen > EPSILON ? Math.atan2(currentDy, currentDx) : 0;
      const diameter = input.diameter ?? currentLen * 2;
      const n = this.sidesCount;
      if (diameter > 0 && Number.isFinite(diameter) && n >= 3) {
        const center = toPoint(anchor);
        const vertices = this.buildPolygonVertices(
          center,
          diameter / 2,
          n,
          radians,
          this.activeTool === 'polygonInscribed',
        );
        result = {
          id,
          layerId,
          type: 'polyline',
          vertices,
          closed: true,
        };
      }
    } else if (this.activeTool === 'arc' && this.mode === 'center') {
      const radius = input.radius ?? distance(anchor, this.cursor);
      const startAngle = Math.atan2(
        this.cursor.y - anchor.y,
        this.cursor.x - anchor.x,
      );
      const requested = input.angle ?? 90;
      const sweep = Math.min(
        (Math.abs(requested) * Math.PI) / 180,
        MAX_ARC_SWEEP,
      );
      // A negative angle flips the direction instead of sweeping the complementary arc.
      const counterClockwise =
        requested < 0 ? !this.counterClockwise : this.counterClockwise;
      if (
        radius > 0 &&
        Number.isFinite(radius) &&
        Number.isFinite(sweep) &&
        sweep > 0
      ) {
        result = {
          id,
          layerId,
          type: 'arc',
          center: toPoint(anchor),
          radius,
          startAngle,
          endAngle: startAngle + (counterClockwise ? sweep : -sweep),
          counterClockwise,
        };
      }
    }
    if (
      result &&
      (this.activeTool === 'line' ||
        this.activeTool === 'constructionLine' ||
        this.activeTool === 'midPointLine' ||
        this.activeTool === 'rectangle' ||
        this.activeTool === 'circle' ||
        (this.activeTool === 'arc' && this.mode === 'center'))
    )
      this.cancel();
    return result;
  }

  preview(layerId: string, id = 'preview'): GeometryEntityData | null {
    if (!this.isActive) return null;
    if (
      this.activeTool === 'arc' &&
      this.mode === 'center' &&
      this.points.length === 1
    ) {
      const radius = distance(this.points[0]!, this.cursor);
      return radius > 0
        ? {
            id,
            layerId,
            type: 'circle',
            center: toPoint(this.points[0]!),
            radius,
          }
        : null;
    }
    if (
      this.activeTool === 'line' ||
      this.activeTool === 'constructionLine' ||
      this.activeTool === 'smartWall'
    ) {
      const start = this.points.at(-1)!;
      if (distance(start, this.cursor) === 0) return null;
      if (this.activeTool === 'constructionLine') {
        return {
          id,
          layerId,
          type: 'line',
          start: toPoint(start),
          end: toPoint(this.cursor),
          lineStyle: 'center',
        };
      }
      if (this.activeTool === 'smartWall') {
        const dx = this.cursor.x - start.x;
        const dy = this.cursor.y - start.y;
        const wallLength = Math.hypot(dx, dy);
        if (wallLength <= EPSILON) return null;
        const thickness = this.wallThickness;
        if (thickness <= 0) {
          return {
            id,
            layerId,
            type: 'line',
            start: toPoint(start),
            end: toPoint(this.cursor),
          };
        }
        const nx = -dy / wallLength;
        const ny = dx / wallLength;
        const sign = this.wallFlip ? -1 : 1;
        const ox = nx * thickness * sign;
        const oy = ny * thickness * sign;
        return {
          id,
          layerId,
          type: 'polyline',
          vertices: [
            toPoint(start),
            toPoint(this.cursor),
            { x: this.cursor.x + ox, y: this.cursor.y + oy },
            { x: start.x + ox, y: start.y + oy },
          ],
          closed: true,
        };
      }
      return {
        id,
        layerId,
        type: 'line',
        start: toPoint(start),
        end: toPoint(this.cursor),
      };
    }
    if (this.activeTool === 'midPointLine') {
      const center = this.points[0]!;
      if (distance(center, this.cursor) === 0) return null;
      const dx = this.cursor.x - center.x;
      const dy = this.cursor.y - center.y;
      return {
        id,
        layerId,
        type: 'line',
        start: { x: center.x - dx, y: center.y - dy },
        end: toPoint(this.cursor),
      };
    }
    const points = [...this.points, this.cursor];
    return this.build(points, this.activeTool, layerId, id);
  }

  private build(
    points: readonly Vector2[],
    tool: DrawingTool,
    layerId: string,
    id: string,
  ): GeometryEntityData | null {
    const start = points[0]!;
    const end = points.at(-1)!;
    if (tool === 'polyline') {
      if (points.length < 2) return null;
      return {
        id,
        layerId,
        type: 'polyline',
        vertices: points.map(toPoint),
        closed: false,
      };
    }
    if (tool === 'rectangle') {
      const width = Math.abs(end.x - start.x),
        height = Math.abs(end.y - start.y);
      if (width === 0 || height === 0) return null;
      return {
        id,
        layerId,
        type: 'rectangle',
        origin: { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
        width,
        height,
      };
    }
    if (tool === 'circle') {
      if (this.circleModeValue === 'center') {
        const radius = distance(start, end);
        return radius > 0
          ? { id, layerId, type: 'circle', center: toPoint(start), radius }
          : null;
      }
      if (this.circleModeValue === 'opposite') {
        // Two points are opposite ends of the diameter.
        const center = {
          x: (start.x + end.x) / 2,
          y: (start.y + end.y) / 2,
        };
        const radius = distance(start, end) / 2;
        return radius > 0
          ? { id, layerId, type: 'circle', center, radius }
          : null;
      }
      // threePoint: circumcircle through 3 points.
      if (points.length < 3) return null;
      return this.buildThreePointCircle(points, layerId, id);
    }
    if (tool === 'ellipse') {
      if (this.ellipseModeValue === 'center2Point') {
        // start = center, end = corner of the bounding rectangle.
        const axes = normalizeEllipseAxes({
          radiusX: Math.abs(end.x - start.x),
          radiusY: Math.abs(end.y - start.y),
          rotation: 0,
        });
        if (axes.radiusX <= 0 || axes.radiusY <= 0) return null;
        return {
          id,
          layerId,
          type: 'ellipse',
          center: toPoint(start),
          radiusX: axes.radiusX,
          radiusY: axes.radiusY,
          rotation: axes.rotation,
        };
      }
      if (this.ellipseModeValue === 'oppositeCorner') {
        // start and end are opposite corners.
        const center = {
          x: (start.x + end.x) / 2,
          y: (start.y + end.y) / 2,
        };
        const axes = normalizeEllipseAxes({
          radiusX: Math.abs(end.x - start.x) / 2,
          radiusY: Math.abs(end.y - start.y) / 2,
          rotation: 0,
        });
        if (axes.radiusX <= 0 || axes.radiusY <= 0) return null;
        return {
          id,
          layerId,
          type: 'ellipse',
          center,
          radiusX: axes.radiusX,
          radiusY: axes.radiusY,
          rotation: axes.rotation,
        };
      }
      if (points.length < 3) return null;
      if (this.ellipseModeValue === 'center3Point') {
        // points[0] = center, points[1] = side midpoint, points[2] = corner
        const result = ellipseFromCenterSideCorner(
          toPoint(points[0]!),
          toPoint(points[1]!),
          toPoint(points[2]!),
        );
        if (!result) return null;
        return {
          id,
          layerId,
          type: 'ellipse',
          center: result.center,
          radiusX: result.radiusX,
          radiusY: result.radiusY,
          rotation: result.rotation,
        };
      }
      // corner3Point: three corners clicked in order around the parallelogram
      const result = ellipseFromThreeCorners(
        toPoint(points[0]!),
        toPoint(points[1]!),
        toPoint(points[2]!),
      );
      if (!result) return null;
      return {
        id,
        layerId,
        type: 'ellipse',
        center: result.center,
        radiusX: result.radiusX,
        radiusY: result.radiusY,
        rotation: result.rotation,
      };
    }
    if (tool === 'polygonInscribed' || tool === 'polygonCircumscribed') {
      // start = center, end = point on circumscribed circle (inscribed)
      // or midpoint of one side (circumscribed)
      const center = toPoint(start);
      const n = this.sidesCount;
      if (n < 3) return null;

      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= 0) return null;
      const baseAngle = Math.atan2(dy, dx);

      const vertices = this.buildPolygonVertices(
        center,
        dist,
        n,
        baseAngle,
        tool === 'polygonInscribed',
      );
      return {
        id,
        layerId,
        type: 'polyline',
        vertices,
        closed: true,
      };
    }
    if (tool === 'parallelogram') {
      // Three corners clicked; the fourth is D = A + C - B
      // (B is the middle corner, adjacent to both A and C)
      if (points.length < 3) return null;
      const [a, b, c] = points;
      const d = { x: a!.x + c!.x - b!.x, y: a!.y + c!.y - b!.y };
      // Validate: no three consecutive collinear points
      const cross1 =
        (b!.x - a!.x) * (c!.y - b!.y) - (b!.y - a!.y) * (c!.x - b!.x);
      const cross2 =
        (c!.x - b!.x) * (d.y - c!.y) - (c!.y - b!.y) * (d.x - c!.x);
      if (Math.abs(cross1) < EPSILON || Math.abs(cross2) < EPSILON) return null;
      return {
        id,
        layerId,
        type: 'polyline',
        vertices: [toPoint(a!), toPoint(b!), toPoint(c!), d],
        closed: true,
      };
    }
    if (points.length < 3 || tool !== 'arc') return null;
    if (this.mode === 'threePoint')
      return this.buildThreePointArc(points, layerId, id);
    if (this.mode === 'tangent')
      return this.buildTangentArc(points, layerId, id);
    return this.buildCenterArc(points, layerId, id);
  }

  private buildCenterArc(
    points: readonly Vector2[],
    layerId: string,
    id: string,
  ): GeometryEntityData | null {
    const center = points[0]!;
    const arcStart = points[1]!;
    const end = points.at(-1)!;
    const radius = distance(center, arcStart);
    if (radius <= EPSILON) return null;
    const startAngle = Math.atan2(arcStart.y - center.y, arcStart.x - center.x);
    const endAngle = Math.atan2(end.y - center.y, end.x - center.x);
    // A zero-sweep arc renders nothing and is rejected by document validation.
    if (anglesCoincide(startAngle, endAngle)) return null;
    return {
      id,
      layerId,
      type: 'arc',
      center: toPoint(center),
      radius,
      startAngle,
      endAngle,
      counterClockwise: this.counterClockwise,
    };
  }

  private buildThreePointArc(
    points: readonly Vector2[],
    layerId: string,
    id: string,
  ): GeometryEntityData | null {
    const first = points[0]!;
    const second = points[1]!;
    const third = points[2]!;
    const ab = subtract(second, first);
    const ac = subtract(third, first);
    const orientation = cross(ab, ac);
    const magnitude = Math.max(1, lengthSquared(ab), lengthSquared(ac));
    if (Math.abs(orientation) <= EPSILON * magnitude) return null;

    const abSquared = lengthSquared(ab);
    const acSquared = lengthSquared(ac);
    const denominator = 2 * orientation;
    const center = add(first, {
      x: (abSquared * ac.y - ab.y * acSquared) / denominator,
      y: (ab.x * acSquared - abSquared * ac.x) / denominator,
    });
    const radius = distance(center, first);
    if (!Number.isFinite(radius) || radius <= EPSILON) return null;
    const startAngle = Math.atan2(first.y - center.y, first.x - center.x);
    const endAngle = Math.atan2(third.y - center.y, third.x - center.x);
    if (anglesCoincide(startAngle, endAngle)) return null;
    return {
      id,
      layerId,
      type: 'arc',
      center: toPoint(center),
      radius,
      startAngle,
      endAngle,
      counterClockwise: orientation > 0,
    };
  }

  private buildThreePointCircle(
    points: readonly Vector2[],
    layerId: string,
    id: string,
  ): GeometryEntityData | null {
    const a = points[0]!;
    const b = points[1]!;
    const c = points[2]!;
    // Circumcenter formula: intersection of perpendicular bisectors.
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(d) < EPSILON) return null; // collinear points
    const aSq = a.x * a.x + a.y * a.y;
    const bSq = b.x * b.x + b.y * b.y;
    const cSq = c.x * c.x + c.y * c.y;
    const ux = (aSq * (b.y - c.y) + bSq * (c.y - a.y) + cSq * (a.y - b.y)) / d;
    const uy = (aSq * (c.x - b.x) + bSq * (a.x - c.x) + cSq * (b.x - a.x)) / d;
    const center: Vector2 = { x: ux, y: uy };
    const radius = distance(center, a);
    if (!Number.isFinite(radius) || radius <= EPSILON) return null;
    return { id, layerId, type: 'circle', center: toPoint(center), radius };
  }

  private buildTangentArc(
    points: readonly Vector2[],
    layerId: string,
    id: string,
  ): GeometryEntityData | null {
    const start = points[0]!;
    const directionPoint = points[1]!;
    const end = points[2]!;
    const tangent = subtract(directionPoint, start);
    const tangentLength = Math.hypot(tangent.x, tangent.y);
    if (tangentLength <= EPSILON) return null;
    const direction = scale(tangent, 1 / tangentLength);
    const offset = subtract(end, start);
    const offsetSquared = lengthSquared(offset);
    if (offsetSquared <= EPSILON) return null;
    const turn = cross(direction, offset);
    if (Math.abs(turn) <= EPSILON * Math.max(1, Math.sqrt(offsetSquared)))
      return null;

    const normal = scale({ x: -direction.y, y: direction.x }, Math.sign(turn));
    const radius = offsetSquared / (2 * Math.abs(turn));
    if (!Number.isFinite(radius) || radius <= EPSILON) return null;
    const center = add(start, scale(normal, radius));
    const startAngle = Math.atan2(start.y - center.y, start.x - center.x);
    const endAngle = Math.atan2(end.y - center.y, end.x - center.x);
    if (anglesCoincide(startAngle, endAngle)) return null;
    return {
      id,
      layerId,
      type: 'arc',
      center: toPoint(center),
      radius,
      startAngle,
      endAngle,
      counterClockwise: turn > 0,
    };
  }
}
