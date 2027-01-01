import type {
  AlignedDimensionData,
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  Point2D,
  ScattoCadDocument,
  TextEntityData,
  UnitSystem,
} from './DocumentSchema';
import { createDefaultLayer } from '../layers/LayerManager';
import {
  alignedOffsetDistance,
  lineIntersection,
  resolveAnchor,
  resolveDimension,
} from '../entities/dimensions';
import { validateDocument, anglesCoincide } from './serialization';
import { normalizeEllipseAxes } from '../entities/ellipse';
import { MM_PER_UNIT } from '../math/units';

const INSUNITS_BY_UNIT: Record<UnitSystem, string> = {
  mm: '4',
  cm: '5',
  m: '6',
  inch: '1',
};
const UNIT_BY_INSUNITS: Record<number, UnitSystem> = {
  0: 'mm',
  1: 'inch',
  4: 'mm',
  5: 'cm',
  6: 'm',
};
// DXF group 370 is an enum in hundredths of a millimeter, not a free number.
const DXF_LINE_WEIGHTS: readonly number[] = [
  5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120,
  140, 158, 200, 211,
];
function nearestDxfLineWeight(hundredthsMm: number): number {
  let nearest = DXF_LINE_WEIGHTS[0]!;
  for (const candidate of DXF_LINE_WEIGHTS) {
    if (Math.abs(candidate - hundredthsMm) < Math.abs(nearest - hundredthsMm))
      nearest = candidate;
  }
  return nearest;
}

interface Pair {
  code: number;
  value: string;
}
const id = (prefix: string, index: number) => `${prefix}-${index}`;

function colorToTrueColor(color: string): number | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(color);
  return match ? Number.parseInt(match[1]!, 16) : null;
}
function trueColorToHex(value: number): string | null {
  return Number.isInteger(value) && value >= 0 && value <= 0xffffff
    ? `#${value.toString(16).padStart(6, '0')}`
    : null;
}
function parseTrueColor(value: string): string | null {
  return value === '' ? null : trueColorToHex(Number(value));
}
function dxfLineStyle(style: LayerData['lineStyle']): string {
  return style === 'dashed'
    ? 'DASHED'
    : style === 'center'
      ? 'CENTER'
      : style === 'hidden'
        ? 'HIDDEN'
        : 'CONTINUOUS';
}
function fromDxfLineStyle(value: string): LayerData['lineStyle'] {
  return value === 'DASHED'
    ? 'dashed'
    : value === 'CENTER'
      ? 'center'
      : value === 'HIDDEN'
        ? 'hidden'
        : 'solid';
}

/** Per-entity style/group/lock data the DXF exporter cannot represent. */
function hasDroppedOverrides(entity: {
  color?: string;
  lineWidth?: number;
  lineStyle?: LayerData['lineStyle'];
  groupId?: string;
  locked?: boolean;
}): boolean {
  return (
    entity.color !== undefined ||
    entity.lineWidth !== undefined ||
    entity.lineStyle !== undefined ||
    entity.groupId !== undefined ||
    entity.locked === true
  );
}

export type DxfExportWarningCode =
  | 'lineWeight'
  | 'hatches'
  | 'text'
  | 'entity'
  | 'rectangle'
  | 'polyline'
  | 'dimensionTolerances'
  | 'dimensionLock'
  | 'dimension';

export function exportDxf(
  document: ScattoCadDocument,
  onWarning?: (message: string, code: DxfExportWarningCode) => void,
): string {
  const lines: string[] = [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$ACADVER',
    '1',
    'AC1018',
    '9',
    '$INSUNITS',
    '70',
    INSUNITS_BY_UNIT[document.units],
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'TABLES',
  ];
  lines.push(
    '0',
    'TABLE',
    '2',
    'LTYPE',
    '70',
    '4',
    '0',
    'LTYPE',
    '2',
    'CONTINUOUS',
    '70',
    '0',
    '3',
    'Solid line',
    '72',
    '65',
    '73',
    '0',
    '40',
    '0',
    '0',
    'LTYPE',
    '2',
    'DASHED',
    '70',
    '0',
    '3',
    'Dashed __ __ __',
    '72',
    '65',
    '73',
    '2',
    '40',
    '0.75',
    '49',
    '0.5',
    '49',
    '-0.25',
    '0',
    'LTYPE',
    '2',
    'CENTER',
    '70',
    '0',
    '3',
    'Center ____ _ ____ _ ____',
    '72',
    '65',
    '73',
    '4',
    '40',
    '1.25',
    '49',
    '0.75',
    '49',
    '-0.25',
    '49',
    '0',
    '49',
    '-0.25',
    '0',
    'LTYPE',
    '2',
    'HIDDEN',
    '70',
    '0',
    '3',
    'Hidden __ __ __',
    '72',
    '65',
    '73',
    '2',
    '40',
    '0.75',
    '49',
    '0.5',
    '49',
    '-0.25',
    '0',
    'ENDTAB',
    '0',
    'TABLE',
    '2',
    'LAYER',
    '70',
    String(document.layers.length),
  );
  for (const layer of document.layers) {
    const trueColor = colorToTrueColor(layer.color);
    const flags = (layer.visible ? 0 : 1) | (layer.locked ? 4 : 0);
    const exactLineWeight = layer.lineWidth * MM_PER_UNIT[document.units] * 100;
    const lineWeight = nearestDxfLineWeight(exactLineWeight);
    if (Math.abs(exactLineWeight - lineWeight) > 1e-7)
      onWarning?.(
        `DXF export quantizes layer ${layer.name} line width from ${exactLineWeight / 100} mm to ${lineWeight / 100} mm: group 370 allows only enumerated values from 0.05 to 2.11 mm.`,
        'lineWeight',
      );
    lines.push(
      '0',
      'LAYER',
      '2',
      layer.name,
      '70',
      String(flags),
      '62',
      '7',
      '6',
      dxfLineStyle(layer.lineStyle),
      '370',
      String(lineWeight),
    );
    if (trueColor !== null) lines.push('420', String(trueColor));
  }
  lines.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');
  if (document.hatches && document.hatches.length > 0) {
    const lockedHatches = document.hatches.filter(
      (hatch) => hatch.locked === true,
    ).length;
    onWarning?.(
      `DXF export skips ${document.hatches.length} hatch(es): hatches are not supported by the DXF exporter.` +
        (lockedHatches > 0
          ? ` ${lockedHatches} of them carry an entity lock that is dropped with them.`
          : ''),
      'hatches',
    );
  }
  for (const text of document.texts ?? []) {
    const layer =
      document.layers.find((candidate) => candidate.id === text.layerId)
        ?.name ?? '0';
    if (hasDroppedOverrides(text))
      onWarning?.(
        `DXF export drops per-entity overrides on text ${text.id}: color, lineWidth, lineStyle, groupId and locked are not supported by the DXF exporter.`,
        'text',
      );
    lines.push(
      '0',
      'TEXT',
      '8',
      layer,
      '10',
      String(text.position.x),
      '20',
      String(text.position.y),
      '30',
      '0',
      '40',
      String(text.height),
      '1',
      text.text,
      '50',
      String(((text.rotation ?? 0) * 180) / Math.PI),
      '72',
      '0',
      '73',
      '0',
    );
  }
  for (const entity of document.entities) {
    const layer =
      document.layers.find((candidate) => candidate.id === entity.layerId)
        ?.name ?? '0';
    // Entity-level data the exporter drops: warn once per entity and concern,
    // like the rectangle/polyline warnings in their own branches below (those
    // two types are excluded here so they never double-warn).
    if (entity.type !== 'rectangle' && entity.type !== 'polyline') {
      if (hasDroppedOverrides(entity))
        onWarning?.(
          `DXF export drops per-entity overrides on ${entity.type} ${entity.id}: color, lineWidth, lineStyle, groupId and locked are not supported by the DXF exporter.`,
          'entity',
        );
      if (
        (entity.type === 'line' || entity.type === 'arc') &&
        entity.cornerConnector !== undefined
      )
        onWarning?.(
          `DXF export drops the cornerConnector marker on ${entity.type} ${entity.id}: re-treating the corner after re-import will not replace the old connector.`,
          'entity',
        );
      if (
        (entity.type === 'line' || entity.type === 'arc') &&
        (entity.arrowStart || entity.arrowEnd)
      )
        onWarning?.(
          `DXF export drops the arrowheads on ${entity.type} ${entity.id}: arrowheads are not supported by the DXF exporter.`,
          'entity',
        );
      if (entity.type === 'line' && entity.infiniteConstruction)
        onWarning?.(
          `DXF export drops the infinite construction marker on line ${entity.id}: the exported line keeps only its stored segment.`,
          'entity',
        );
    }
    if (entity.type === 'line') {
      lines.push(
        '0',
        'LINE',
        '8',
        layer,
        '10',
        String(entity.start.x),
        '20',
        String(entity.start.y),
        '30',
        '0',
        '11',
        String(entity.end.x),
        '21',
        String(entity.end.y),
        '31',
        '0',
      );
    } else if (entity.type === 'circle') {
      lines.push(
        '0',
        'CIRCLE',
        '8',
        layer,
        '10',
        String(entity.center.x),
        '20',
        String(entity.center.y),
        '30',
        '0',
        '40',
        String(entity.radius),
      );
    } else if (entity.type === 'arc') {
      const startAngle =
        entity.counterClockwise === false ? entity.endAngle : entity.startAngle;
      const endAngle =
        entity.counterClockwise === false ? entity.startAngle : entity.endAngle;
      lines.push(
        '0',
        'ARC',
        '8',
        layer,
        '10',
        String(entity.center.x),
        '20',
        String(entity.center.y),
        '30',
        '0',
        '40',
        String(entity.radius),
        '50',
        String((startAngle * 180) / Math.PI),
        '51',
        String((endAngle * 180) / Math.PI),
      );
    } else if (entity.type === 'rectangle') {
      // One combined warning per rectangle: flattening plus any per-entity
      // overrides dropped with it (other types warn in the block above).
      onWarning?.(
        `DXF export flattens rectangle ${entity.id} into a closed polyline: rectangle semantics${
          hasDroppedOverrides(entity)
            ? ' and per-entity overrides (color, lineWidth, lineStyle, groupId, locked)'
            : ''
        } are not supported by the DXF exporter.`,
        'rectangle',
      );
      const points = [
        rotatePoint(entity.origin, 0, 0, entity.rotation),
        rotatePoint(entity.origin, entity.width, 0, entity.rotation),
        rotatePoint(
          entity.origin,
          entity.width,
          entity.height,
          entity.rotation,
        ),
        rotatePoint(entity.origin, 0, entity.height, entity.rotation),
      ];
      writePolyline(lines, layer, points, true);
    } else if (entity.type === 'ellipse') {
      // DXF requires the axis ratio (group 40) to be <= 1, so normalize the
      // axes first: a file with radiusY > radiusX would otherwise export an
      // invalid ratio that importers silently drop.
      const axes = normalizeEllipseAxes({
        radiusX: entity.radiusX,
        radiusY: entity.radiusY,
        rotation: entity.rotation ?? 0,
      });
      lines.push(
        '0',
        'ELLIPSE',
        '8',
        layer,
        '10',
        String(entity.center.x),
        '20',
        String(entity.center.y),
        '30',
        '0',
        '11',
        String(axes.radiusX * Math.cos(axes.rotation)),
        '21',
        String(axes.radiusX * Math.sin(axes.rotation)),
        '31',
        '0',
        '40',
        String(axes.radiusY / axes.radiusX),
      );
    } else {
      if (
        entity.wallThickness !== undefined ||
        entity.wallSources !== undefined ||
        hasDroppedOverrides(entity)
      )
        onWarning?.(
          `DXF export flattens polyline ${entity.id}: smart-wall data and per-entity overrides are not supported by the DXF exporter.`,
          'polyline',
        );
      writePolyline(lines, layer, entity.vertices, entity.closed);
    }
  }
  const toleranced = document.dimensions.filter(
    (dimension) =>
      'toleranceUpper' in dimension &&
      (dimension.toleranceUpper !== undefined ||
        ('toleranceLower' in dimension &&
          dimension.toleranceLower !== undefined)),
  );
  if (toleranced.length > 0)
    onWarning?.(
      `DXF export drops tolerances on ${toleranced.length} dimension(s): DXF text cannot round-trip them.`,
      'dimensionTolerances',
    );
  const lockedDimensions = document.dimensions.filter(
    (dimension) => dimension.locked === true,
  );
  if (lockedDimensions.length > 0)
    onWarning?.(
      `DXF export drops the entity lock on ${lockedDimensions.length} dimension(s): locks are not supported by the DXF exporter.`,
      'dimensionLock',
    );
  for (const dimension of document.dimensions) {
    const layer =
      document.layers.find((candidate) => candidate.id === dimension.layerId)
        ?.name ?? '0';
    const geometry = resolveDimension(dimension, document);
    const text = dxfText(dimension);
    if (dimension.type === 'dimension_radial') {
      const target = document.entities.find(
        (entity) => entity.id === dimension.targetEntityId,
      );
      if (!target || (target.type !== 'circle' && target.type !== 'arc')) {
        onWarning?.(
          `DXF export skips dimension ${dimension.id} (${dimension.type}): its circle or arc is missing.`,
          'dimension',
        );
        continue;
      }
      const dx = Math.cos(dimension.leaderAngle) * target.radius,
        dy = Math.sin(dimension.leaderAngle) * target.radius;
      const diameter = dimension.mode === 'diameter';
      // Radius (4): 10 = center; diameter (3): 10 = opposite point. 15 = point on the curve.
      const definition = diameter
        ? { x: target.center.x - dx, y: target.center.y - dy }
        : target.center;
      lines.push(
        '0',
        'DIMENSION',
        '8',
        layer,
        '70',
        diameter ? '3' : '4',
        ...dxfPoint(10, definition),
        ...dxfPoint(11, geometry.textPosition),
        ...dxfPoint(15, { x: target.center.x + dx, y: target.center.y + dy }),
        '40',
        String(dimension.leaderLength),
        '1',
        text,
      );
      continue;
    }
    if (dimension.type === 'dimension_angular') {
      const [line1, line2] = [
        dimension.line1EntityId,
        dimension.line2EntityId,
      ].map((lineId) =>
        document.entities.find(
          (entity) => entity.id === lineId && entity.type === 'line',
        ),
      );
      if (line1?.type !== 'line' || line2?.type !== 'line') {
        onWarning?.(
          `DXF export skips dimension ${dimension.id} (${dimension.type}): one of its lines is missing.`,
          'dimension',
        );
        continue;
      }
      // Angular 2-line (2): 13-14 first line, 15-10 second line, 16 = point on the dimension arc.
      lines.push(
        '0',
        'DIMENSION',
        '8',
        layer,
        '70',
        '2',
        ...dxfPoint(10, line2.end),
        ...dxfPoint(11, geometry.textPosition),
        ...dxfPoint(13, line1.start),
        ...dxfPoint(14, line1.end),
        ...dxfPoint(15, line2.start),
        ...dxfPoint(16, geometry.textPosition),
        '1',
        text,
      );
      continue;
    }
    if (dimension.type === 'dimension_perpendicularBaseline') {
      onWarning?.(
        `DXF export skips dimension ${dimension.id} (${dimension.type}): perpendicular baseline dimensions are not supported by the export.`,
        'dimension',
      );
      continue;
    }
    if (dimension.type === 'dimension_perpendicularChain') {
      onWarning?.(
        `DXF export skips dimension ${dimension.id} (${dimension.type}): perpendicular chain dimensions are not supported by the export.`,
        'dimension',
      );
      continue;
    }
    if (dimension.type === 'dimension_arcLength') {
      onWarning?.(
        `DXF export skips dimension ${dimension.id} (${dimension.type}): arc length dimensions are not supported by the export.`,
        'dimension',
      );
      continue;
    }
    if (dimension.type === 'dimension_centerLine') {
      onWarning?.(
        `DXF export skips dimension ${dimension.id} (${dimension.type}): center line dimensions are not supported by the export.`,
        'dimension',
      );
      continue;
    }
    if (dimension.type === 'dimension_balloon') {
      onWarning?.(
        `DXF export skips dimension ${dimension.id} (${dimension.type}): balloon dimensions are not supported by the export.`,
        'dimension',
      );
      continue;
    }
    const first = resolveAnchor(dimension.anchor1, document.entities);
    const second = resolveAnchor(dimension.anchor2, document.entities);
    lines.push(
      '0',
      'DIMENSION',
      '8',
      layer,
      '70',
      dimension.type === 'dimension_aligned' ? '1' : '0',
      '13',
      String(first.x),
      '23',
      String(first.y),
      '33',
      '0',
      '14',
      String(second.x),
      '24',
      String(second.y),
      '34',
      '0',
      '10',
      String(geometry.textPosition.x),
      '20',
      String(geometry.textPosition.y),
      '30',
      '0',
      '1',
      text,
    );
    if (dimension.type === 'dimension_linear')
      lines.push('50', dimension.orientation === 'vertical' ? '90' : '0');
  }
  lines.push('0', 'ENDSEC', '0', 'EOF');
  return `${lines.join('\n')}\n`;
}

const DXF_BULGE_SEGMENTS = 64;

/** Samples one DXF bulge segment, including its exact end point. */
function expandBulgeSegment(
  start: Point2D,
  end: Point2D,
  bulge: number,
): Point2D[] {
  if (bulge === 0) return [{ ...end }];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const chord = Math.hypot(dx, dy);
  if (chord === 0) throw new Error('Degenerate DXF bulge segment');
  const sweep = 4 * Math.atan(bulge);
  const bulgeSquared = bulge * bulge;
  // Center offset from the chord midpoint along its left normal. This direct
  // bulge form avoids the unstable tan(sweep / 2) near a full circle.
  const centerOffset = (chord * (1 - bulgeSquared)) / (4 * bulge);
  const center = {
    x: (start.x + end.x) / 2 - (dy / chord) * centerOffset,
    y: (start.y + end.y) / 2 + (dx / chord) * centerOffset,
  };
  const radius = Math.hypot(start.x - center.x, start.y - center.y);
  if (
    !Number.isFinite(center.x) ||
    !Number.isFinite(center.y) ||
    !Number.isFinite(radius) ||
    radius <= 0
  )
    throw new Error('Invalid DXF bulge geometry');
  const startAngle = Math.atan2(start.y - center.y, start.x - center.x);
  const segments = Math.max(
    8,
    Math.ceil((DXF_BULGE_SEGMENTS * Math.abs(sweep)) / (2 * Math.PI)),
  );
  const points: Point2D[] = [];
  for (let index = 1; index < segments; index++) {
    const angle = startAngle + (sweep * index) / segments;
    points.push({
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
    });
  }
  points.push({ ...end });
  return points;
}

export function importDxf(
  contents: string,
  onWarning?: () => void,
): ScattoCadDocument {
  const raw = contents.replace(/\r/g, '').split('\n');
  const pairs: Pair[] = [];
  for (let index = 0; index + 1 < raw.length; index += 2) {
    const code = Number(raw[index]?.trim());
    const value = raw[index + 1]?.trim();
    if (Number.isInteger(code) && value !== undefined)
      pairs.push({ code, value });
  }
  const unitsHeaderIndex = pairs.findIndex(
    (pair, index) =>
      pair.code === 9 &&
      pair.value === '$INSUNITS' &&
      pairs[index + 1]?.code === 70,
  );
  const insunitsRaw =
    unitsHeaderIndex < 0 ? undefined : pairs[unitsHeaderIndex + 1]?.value;
  const insunits = insunitsRaw === undefined ? 0 : Number(insunitsRaw);
  const units = UNIT_BY_INSUNITS[insunits];
  // Genuinely unsupported unit systems abort the import: importing at a
  // guessed scale would silently corrupt the geometry. Unitless files
  // ($INSUNITS=0 or no header) assume millimeters and only produce a warning.
  if (!units)
    throw new Error(`Unsupported DXF $INSUNITS value: ${insunitsRaw}`);
  if (insunits === 0) onWarning?.();
  const layers = parseLayers(pairs, units, onWarning);
  const layerByName = new Map(
    layers.map((layer) => [layer.name.toLowerCase(), layer]),
  );
  const entities: GeometryEntityData[] = [];
  const dimensions: DimensionEntityData[] = [];
  const texts: TextEntityData[] = [];
  // Radial and angular dimensions reference entities that may follow them in the file.
  const pending: Array<
    (entities: GeometryEntityData[]) => DimensionEntityData | null
  > = [];
  let inEntitiesSection = false;
  let inAnySection = false;
  for (let index = 0; index < pairs.length; index++) {
    if (pairs[index]?.code !== 0) continue;
    const type = pairs[index]!.value.toUpperCase();
    // Track the current section so structural markers (SECTION, table
    // entries, ENDSEC, EOF) are not mistaken for unsupported entities.
    if (type === 'SECTION') {
      inAnySection = true;
      inEntitiesSection =
        pairs[index + 1]?.code === 2 &&
        pairs[index + 1]?.value.toUpperCase() === 'ENTITIES';
      continue;
    }
    if (type === 'ENDSEC' || type === 'EOF') {
      inEntitiesSection = false;
      inAnySection = false;
      continue;
    }
    if (
      ![
        'LINE',
        'CIRCLE',
        'ARC',
        'LWPOLYLINE',
        'ELLIPSE',
        'TEXT',
        'DIMENSION',
      ].includes(type)
    ) {
      if (inEntitiesSection) onWarning?.();
      continue;
    }
    if (inAnySection && !inEntitiesSection) {
      // Recognized geometry outside the ENTITIES section (block definitions
      // in BLOCKS, for example) is not drawing content: skip it with a
      // warning. Section-less minimal files still import.
      onWarning?.();
      continue;
    }
    try {
      const group: Pair[] = [];
      for (
        let cursor = index + 1;
        cursor < pairs.length && pairs[cursor]!.code !== 0;
        cursor++
      )
        group.push(pairs[cursor]!);
      const value = (code: number, fallback = '0') =>
        group.find((pair) => pair.code === code)?.value ?? fallback;
      const number = (code: number, fallback = 0) => {
        const rawValue = group.find((pair) => pair.code === code)?.value;
        if (rawValue === undefined) return fallback;
        if (rawValue.trim() === '')
          throw new Error(`Empty numeric DXF group ${code}`);
        const parsed = Number(rawValue);
        if (!Number.isFinite(parsed))
          throw new Error(`Invalid numeric DXF group ${code}: ${rawValue}`);
        return parsed;
      };
      const optionalNumber = (code: number): number | null => {
        const rawValue = group.find((pair) => pair.code === code)?.value;
        if (rawValue === undefined || rawValue.trim() === '') return null;
        const parsed = Number(rawValue);
        return Number.isFinite(parsed) ? parsed : null;
      };
      const layerName = value(8, '0');
      let layer = layerByName.get(layerName.toLowerCase());
      if (!layer) {
        layer = {
          ...createDefaultLayer(`layer-${layers.length}`),
          name: layerName,
        };
        layers.push(layer);
        layerByName.set(layerName.toLowerCase(), layer);
      }
      const entityId = id('dxf', entities.length + 1);
      if (type === 'DIMENSION') {
        requireGroups(group, [70]);
        const dimensionType = number(70) & 7;
        if (dimensionType === 0 || dimensionType === 1) {
          requireGroups(group, [13, 23, 14, 24, 10, 20]);
          const first = { x: number(13), y: number(23) },
            second = { x: number(14), y: number(24) };
          const textPoint = { x: number(10), y: number(20) };
          const aligned = dimensionType === 1;
          const base = {
            id: id('dxf-dim', dimensions.length + 1),
            layerId: layer.id,
            anchor1: {
              entityId: '',
              anchorType: 'endpoint_start' as const,
              fallbackPoint: first,
            },
            anchor2: {
              entityId: '',
              anchorType: 'endpoint_start' as const,
              fallbackPoint: second,
            },
            ...textOverrideFromDxf(value(1, '')),
          };
          if (aligned) {
            dimensions.push({
              ...base,
              type: 'dimension_aligned',
              offsetDistance: alignedOffsetDistance(first, second, textPoint),
            });
          } else {
            const rotation = optionalNumber(50);
            const orientation =
              (rotation === null
                ? null
                : linearOrientationFromRotation(rotation)) ??
              (Math.abs(second.x - first.x) >= Math.abs(second.y - first.y)
                ? 'horizontal'
                : 'vertical');
            dimensions.push({
              ...base,
              type: 'dimension_linear',
              orientation,
              offsetDistance:
                orientation === 'horizontal'
                  ? textPoint.y - first.y
                  : textPoint.x - first.x,
            });
          }
        } else if (dimensionType === 3 || dimensionType === 4) {
          requireGroups(group, [10, 20, 15, 25]);
          const definition = { x: number(10), y: number(20) },
            point = { x: number(15), y: number(25) };
          const diameter = dimensionType === 3;
          const center = diameter
            ? {
                x: (definition.x + point.x) / 2,
                y: (definition.y + point.y) / 2,
              }
            : definition;
          const radius = Math.hypot(point.x - center.x, point.y - center.y);
          const textPoint = { x: number(11, point.x), y: number(21, point.y) };
          const leaderLength =
            optionalNumber(40) ??
            Math.max(
              0,
              Math.hypot(textPoint.x - center.x, textPoint.y - center.y) -
                radius,
            );
          const layerId = layer.id;
          const text = textOverrideFromDxf(value(1, ''));
          pending.push((all) => {
            const matches = all.filter(
              (entity) =>
                (entity.type === 'circle' || entity.type === 'arc') &&
                near(entity.center, center, entity.radius) &&
                nearly(entity.radius, radius, entity.radius),
            );
            // Zero or multiple matches cannot be attached unambiguously: warn
            // and skip through the pending-loop warning instead of picking the
            // first match.
            const target = matches.length === 1 ? matches[0] : undefined;
            // A negative leader length is degenerate: warn and skip like a
            // missing target instead of failing document validation.
            return target && leaderLength >= 0
              ? {
                  id: '',
                  type: 'dimension_radial',
                  layerId,
                  mode: diameter ? 'diameter' : 'radius',
                  targetEntityId: target.id,
                  leaderAngle: Math.atan2(
                    point.y - center.y,
                    point.x - center.x,
                  ),
                  leaderLength,
                  ...text,
                }
              : null;
          });
        } else if (dimensionType === 2) {
          requireGroups(group, [13, 23, 14, 24, 15, 25, 10, 20]);
          const a = { x: number(13), y: number(23) },
            b = { x: number(14), y: number(24) },
            c = { x: number(15), y: number(25) },
            d = { x: number(10), y: number(20) };
          const center = lineIntersection(a, b, c, d);
          if (!center) throw new Error('Parallel angular dimension lines');
          const arcPoint = {
            x: number(16, number(11)),
            y: number(26, number(21)),
          };
          const arcRadius = Math.hypot(
            arcPoint.x - center.x,
            arcPoint.y - center.y,
          );
          const layerId = layer.id;
          const text = textOverrideFromDxf(value(1, ''));
          pending.push((all) => {
            // Zero or multiple matches per line are ambiguous: warn and skip
            // through the pending-loop warning instead of picking the first.
            const firstMatches = all.filter((entity) =>
              containsPoints(entity, a, b),
            );
            const line1 =
              firstMatches.length === 1 ? firstMatches[0] : undefined;
            const secondMatches = all.filter(
              (entity) => entity !== line1 && containsPoints(entity, c, d),
            );
            const line2 =
              secondMatches.length === 1 ? secondMatches[0] : undefined;
            return line1 && line2 && arcRadius > 0
              ? {
                  id: '',
                  type: 'dimension_angular',
                  layerId,
                  line1EntityId: line1.id,
                  line2EntityId: line2.id,
                  arcRadius,
                  ...text,
                }
              : null;
          });
        } else {
          // Ordinate and other dimension types are not supported.
          onWarning?.();
        }
        continue;
      }
      if (type === 'TEXT') {
        requireGroups(group, [10, 20, 40, 1]);
        // Only left-baseline TEXT maps unambiguously to ScattoCAD's native text.
        if (number(72, 0) !== 0 || number(73, 0) !== 0) {
          onWarning?.();
          continue;
        }
        const content = value(1, '');
        const height = number(40);
        if (!content.trim() || /[\r\n]/.test(content) || height <= 0)
          throw new Error('Invalid DXF text content or height');
        texts.push({
          id: id('dxf-text', texts.length + 1),
          type: 'text',
          layerId: layer.id,
          position: { x: number(10), y: number(20) },
          text: content,
          height,
          rotation: (number(50, 0) * Math.PI) / 180,
        });
      } else if (type === 'LINE') {
        requireGroups(group, [10, 20, 11, 21]);
        entities.push({
          id: entityId,
          type: 'line',
          layerId: layer.id,
          start: { x: number(10), y: number(20) },
          end: { x: number(11), y: number(21) },
        });
      } else if (type === 'CIRCLE') {
        requireGroups(group, [10, 20, 40]);
        const radius = number(40);
        // A non-positive radius is degenerate: skip it with a warning like
        // the ellipse branch instead of aborting the whole import later in
        // document validation.
        if (radius <= 0) {
          onWarning?.();
          continue;
        }
        entities.push({
          id: entityId,
          type: 'circle',
          layerId: layer.id,
          center: { x: number(10), y: number(20) },
          radius,
        });
      } else if (type === 'ARC') {
        requireGroups(group, [10, 20, 40, 50, 51]);
        const radius = number(40);
        if (radius <= 0) {
          onWarning?.();
          continue;
        }
        const startAngle = (number(50) * Math.PI) / 180;
        const endAngle = (number(51) * Math.PI) / 180;
        // A zero-sweep arc (startAngle == endAngle mod 2π) is degenerate: skip it
        // instead of aborting the whole import via document validation.
        if (anglesCoincide(startAngle, endAngle)) continue;
        entities.push({
          id: entityId,
          type: 'arc',
          layerId: layer.id,
          center: { x: number(10), y: number(20) },
          radius,
          startAngle,
          endAngle,
          counterClockwise: true,
        });
      } else if (type === 'ELLIPSE') {
        requireGroups(group, [10, 20, 11, 21, 40]);
        // Groups 41/42 turn a DXF ellipse into an elliptical arc. ScattoCAD has
        // no elliptical-arc entity, so only a complete 2π sweep is safe here.
        if (group.some((pair) => pair.code === 41 || pair.code === 42)) {
          const startParameter = number(41, 0);
          const endParameter = number(42, 2 * Math.PI);
          if (
            Math.abs(Math.abs(endParameter - startParameter) - 2 * Math.PI) >
            1e-9
          ) {
            onWarning?.();
            continue;
          }
        }
        const cx = number(10),
          cy = number(20);
        const majorX = number(11),
          majorY = number(21);
        const ratio = number(40, 1);
        const radiusX = Math.hypot(majorX, majorY);
        if (radiusX <= 0 || ratio <= 0 || ratio > 1) {
          // Invalid axis ratio: skipping loses the ellipse, so warn like
          // every other skip path instead of staying silent.
          onWarning?.();
          continue;
        }
        entities.push({
          id: entityId,
          type: 'ellipse',
          layerId: layer.id,
          center: { x: cx, y: cy },
          radiusX,
          radiusY: radiusX * ratio,
          rotation: Math.atan2(majorY, majorX),
        });
      } else {
        const sources: Array<{ point: Point2D; bulge: number }> = [];
        let x: number | null = null;
        for (const item of group) {
          if (item.code === 10) {
            x = Number(item.value);
            if (!Number.isFinite(x) || item.value === '')
              throw new Error('Invalid DXF polyline X coordinate');
          } else if (item.code === 20 && x !== null) {
            const y = Number(item.value);
            if (!Number.isFinite(y) || item.value === '')
              throw new Error('Invalid DXF polyline Y coordinate');
            sources.push({ point: { x, y }, bulge: 0 });
            x = null;
          } else if (item.code === 42) {
            const bulge = Number(item.value);
            if (sources.length === 0 || !Number.isFinite(bulge))
              throw new Error('Invalid DXF polyline bulge');
            sources[sources.length - 1]!.bulge = bulge;
          }
        }
        if (sources.length < 2) {
          onWarning?.();
          continue;
        }
        const closed = (number(70) & 1) !== 0;
        const vertices: Point2D[] = [{ ...sources[0]!.point }];
        const segmentCount = closed ? sources.length : sources.length - 1;
        for (let index = 0; index < segmentCount; index++) {
          const segment = expandBulgeSegment(
            sources[index]!.point,
            sources[(index + 1) % sources.length]!.point,
            sources[index]!.bulge,
          );
          // A closed native polyline stores no repeated closing vertex.
          if (closed && index === segmentCount - 1) segment.pop();
          vertices.push(...segment);
        }
        // Bulges become sampled polylines because the native model has no
        // exact bulge representation; keep the loss visible to the user.
        if (sources.some((source) => source.bulge !== 0)) onWarning?.();
        entities.push({
          id: entityId,
          type: 'polyline',
          layerId: layer.id,
          vertices,
          closed,
        });
      }
    } catch {
      // A single malformed entity must not abort the whole import: skip it
      // and report a warning instead.
      onWarning?.();
    }
  }
  for (const resolve of pending) {
    const dimension = resolve(entities);
    // Without its circle, arc or lines the dimension cannot stay associative.
    if (!dimension) onWarning?.();
    else
      dimensions.push({
        ...dimension,
        id: id('dxf-dim', dimensions.length + 1),
      });
  }
  const fallbackLayer = layers[0] ?? createDefaultLayer();
  const document: ScattoCadDocument = {
    format: 'scattocad',
    version: 1,
    units,
    precision: 2,
    activeLayerId: fallbackLayer.id,
    layers,
    entities,
    dimensions,
    ...(texts.length > 0 ? { texts } : {}),
  };
  validateDocument(document);
  return document;
}

const ROTATION_TOLERANCE_DEG = 1e-6;
const MATCH_TOLERANCE = 1e-6;

function nearly(a: number, b: number, scale: number): boolean {
  return Math.abs(a - b) <= MATCH_TOLERANCE * Math.max(1, Math.abs(scale));
}
function near(a: Point2D, b: Point2D, scale: number): boolean {
  return nearly(Math.hypot(a.x - b.x, a.y - b.y), 0, scale);
}
/** True when both points lie on the infinite line through a line entity. */
function containsPoints(
  entity: GeometryEntityData,
  ...points: Point2D[]
): boolean {
  if (entity.type !== 'line') return false;
  const dx = entity.end.x - entity.start.x,
    dy = entity.end.y - entity.start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return false;
  return points.every((point) =>
    nearly(
      ((point.x - entity.start.x) * dy - (point.y - entity.start.y) * dx) /
        length,
      0,
      length,
    ),
  );
}

function dxfPoint(code: number, point: Point2D): string[] {
  return [
    String(code),
    String(point.x),
    String(code + 10),
    String(point.y),
    String(code + 20),
    '0',
  ];
}

/**
 * DXF group 1: empty = measured value, `<>` stands for the measured value
 * inside a text (our `#`). Literal angle brackets are doubled on export so
 * the mapping stays unambiguous and lossless on re-import.
 */
function dxfText(dimension: DimensionEntityData): string {
  const override =
    'textOverride' in dimension ? dimension.textOverride : undefined;
  if (override === undefined) return '';
  return override
    .replaceAll('<', '<<')
    .replaceAll('>', '>>')
    .replaceAll('#', '<>');
}

/** Inverse of dxfText; brackets that form no escape pair stay literal. */
function textOverrideFromDxf(text: string): { textOverride?: string } {
  if (text === '') return {};
  let override = '';
  for (let index = 0; index < text.length;) {
    const char = text[index]!;
    const next = text[index + 1];
    if (char === '<' && (next === '<' || next === '>')) {
      override += next === '<' ? '<' : '#';
      index += 2;
    } else if (char === '>' && next === '>') {
      override += '>';
      index += 2;
    } else {
      override += char;
      index += 1;
    }
  }
  return { textOverride: override };
}

/** Orientation of a linear dimension from its DXF group 50 rotation (degrees), or null when not axis-aligned. */
function linearOrientationFromRotation(
  rotation: number,
): 'horizontal' | 'vertical' | null {
  const normalized = ((rotation % 180) + 180) % 180;
  if (
    normalized <= ROTATION_TOLERANCE_DEG ||
    180 - normalized <= ROTATION_TOLERANCE_DEG
  )
    return 'horizontal';
  if (Math.abs(normalized - 90) <= ROTATION_TOLERANCE_DEG) return 'vertical';
  return null;
}

function requireGroups(group: Pair[], codes: number[]): void {
  for (const code of codes)
    if (!group.some((pair) => pair.code === code))
      throw new Error(`DXF entity is missing required group ${code}`);
}

function parseLayers(
  pairs: Pair[],
  units: UnitSystem,
  onWarning?: () => void,
): LayerData[] {
  const layers: LayerData[] = [];
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i]?.code !== 0 || pairs[i]?.value.toUpperCase() !== 'LAYER')
      continue;
    let name: string | undefined;
    let lineStyle: LayerData['lineStyle'] | undefined;
    let trueColor: string | undefined;
    let legacyColor: string | undefined;
    let flags = 0;
    let colorIndex: number | undefined;
    let lineWidth: number | undefined;
    for (
      let cursor = i + 1;
      cursor < pairs.length && pairs[cursor]!.code !== 0;
      cursor++
    ) {
      const pair = pairs[cursor]!;
      if (pair.code === 2 && name === undefined) name = pair.value;
      else if (pair.code === 6)
        lineStyle = fromDxfLineStyle(pair.value.toUpperCase());
      else if (pair.code === 70) {
        const valid = /^\d+$/.test(pair.value);
        const value = valid ? Number(pair.value) : NaN;
        if (valid && value <= 0x7fffffff) flags = value;
        else {
          flags = 0;
          onWarning?.();
        }
      } else if (pair.code === 62) {
        const value = pair.value === '' ? NaN : Number(pair.value);
        if (Number.isFinite(value)) colorIndex = value;
        else onWarning?.();
      } else if (pair.code === 370) {
        const valid = /^-?\d+$/.test(pair.value);
        const hundredthsMm = valid ? Number(pair.value) : NaN;
        if (!Number.isFinite(hundredthsMm) || hundredthsMm < 0) {
          onWarning?.();
        } else if (hundredthsMm === 0) {
          // ScattoCAD requires a positive width; use the smallest positive enum.
          lineWidth = DXF_LINE_WEIGHTS[0]! / 100 / MM_PER_UNIT[units];
          onWarning?.();
        } else {
          lineWidth = hundredthsMm / 100 / MM_PER_UNIT[units];
          if (!DXF_LINE_WEIGHTS.includes(hundredthsMm)) onWarning?.();
        }
      }
      // Group 420 is the R2004 truecolor; group 42 is accepted as a legacy
      // fallback from older ScattoCAD exports. A valid 420 always wins.
      else if (pair.code === 420)
        trueColor = parseTrueColor(pair.value) ?? trueColor;
      else if (pair.code === 42)
        legacyColor = parseTrueColor(pair.value) ?? legacyColor;
    }
    if (!name) continue;
    const color = trueColor ?? legacyColor;
    // ACI group 62 also carries a color, not only the negative off flag.
    // Without truecolor we keep the default rather than guessing a palette.
    if (!color && colorIndex !== undefined && colorIndex !== 0) onWarning?.();
    layers.push({
      ...createDefaultLayer(`layer-${layers.length}`),
      name,
      ...(color ? { color } : {}),
      ...(lineStyle ? { lineStyle } : {}),
      ...(lineWidth !== undefined ? { lineWidth } : {}),
      visible:
        (flags & 1) === 0 && !(colorIndex !== undefined && colorIndex < 0),
      locked: (flags & 4) !== 0,
    });
  }
  if (layers.length === 0) layers.push(createDefaultLayer('layer-0'));
  return layers;
}

function writePolyline(
  lines: string[],
  layer: string,
  vertices: readonly Point2D[],
  closed: boolean,
): void {
  lines.push(
    '0',
    'LWPOLYLINE',
    '8',
    layer,
    '90',
    String(vertices.length),
    '70',
    closed ? '1' : '0',
  );
  for (const vertex of vertices)
    lines.push('10', String(vertex.x), '20', String(vertex.y));
}

function rotatePoint(
  origin: Point2D,
  x: number,
  y: number,
  rotation = 0,
): Point2D {
  return {
    x: origin.x + x * Math.cos(rotation) - y * Math.sin(rotation),
    y: origin.y + x * Math.sin(rotation) + y * Math.cos(rotation),
  };
}
