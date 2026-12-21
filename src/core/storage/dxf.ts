import type {
  AlignedDimensionData,
  DimensionEntityData,
  GeometryEntityData,
  LayerData,
  Point2D,
  SnapCadDocument,
  UnitSystem,
} from './DocumentSchema';
import { createDefaultLayer } from '../layers/LayerManager';
import {
  alignedOffsetDistance,
  resolveAnchor,
  resolveDimension,
} from '../entities/DimensionGeometry';
import { validateDocument, anglesCoincide } from './serialization';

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

export function exportDxf(
  document: SnapCadDocument,
  onWarning?: (message: string) => void,
): string {
  const lines: string[] = [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$ACADVER',
    '1',
    'AC1015',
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
    '0',
    'TABLE',
    '2',
    'LAYER',
    '70',
    String(document.layers.length),
  ];
  for (const layer of document.layers) {
    const trueColor = colorToTrueColor(layer.color);
    lines.push(
      '0',
      'LAYER',
      '2',
      layer.name,
      '70',
      '0',
      '62',
      '7',
      '6',
      dxfLineStyle(layer.lineStyle),
    );
    if (trueColor !== null) lines.push('42', String(trueColor));
  }
  lines.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');
  if (document.hatches && document.hatches.length > 0)
    onWarning?.(
      `DXF export skips ${document.hatches.length} hatch(es): hatches are not supported by the DXF exporter.`,
    );
  for (const entity of document.entities) {
    const layer =
      document.layers.find((candidate) => candidate.id === entity.layerId)
        ?.name ?? '0';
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
    } else writePolyline(lines, layer, entity.vertices, entity.closed);
  }
  for (const dimension of document.dimensions) {
    const layer =
      document.layers.find((candidate) => candidate.id === dimension.layerId)
        ?.name ?? '0';
    if (
      dimension.type !== 'dimension_linear' &&
      dimension.type !== 'dimension_aligned'
    ) {
      onWarning?.(
        `DXF export skips dimension ${dimension.id} (${dimension.type}): only linear and aligned dimensions are supported.`,
      );
      continue;
    }
    const first = resolveAnchor(dimension.anchor1, document.entities);
    const second = resolveAnchor(dimension.anchor2, document.entities);
    const geometry = resolveDimension(dimension, document);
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
      geometry.text,
    );
    if (dimension.type === 'dimension_linear')
      lines.push('50', dimension.orientation === 'vertical' ? '90' : '0');
  }
  lines.push('0', 'ENDSEC', '0', 'EOF');
  return `${lines.join('\n')}\n`;
}

export function importDxf(
  contents: string,
  onWarning?: () => void,
): SnapCadDocument {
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
  const layers = parseLayers(pairs);
  const layerByName = new Map(
    layers.map((layer) => [layer.name.toLowerCase(), layer]),
  );
  const entities: GeometryEntityData[] = [];
  const dimensions: DimensionEntityData[] = [];
  let inEntitiesSection = false;
  for (let index = 0; index < pairs.length; index++) {
    if (pairs[index]?.code !== 0) continue;
    const type = pairs[index]!.value.toUpperCase();
    // Track the current section so structural markers (SECTION, table
    // entries, ENDSEC, EOF) are not mistaken for unsupported entities.
    if (type === 'SECTION') {
      inEntitiesSection =
        pairs[index + 1]?.code === 2 &&
        pairs[index + 1]?.value.toUpperCase() === 'ENTITIES';
      continue;
    }
    if (type === 'ENDSEC' || type === 'EOF') {
      inEntitiesSection = false;
      continue;
    }
    if (!['LINE', 'CIRCLE', 'ARC', 'LWPOLYLINE', 'DIMENSION'].includes(type)) {
      if (inEntitiesSection) onWarning?.();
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
            ...(group.some((pair) => pair.code === 1 && pair.value !== '')
              ? { textOverride: value(1, '') }
              : {}),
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
        } else {
          // Angular/radial (and other unsupported) dimension types are skipped.
          onWarning?.();
        }
        continue;
      }
      if (type === 'LINE') {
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
        entities.push({
          id: entityId,
          type: 'circle',
          layerId: layer.id,
          center: { x: number(10), y: number(20) },
          radius: number(40),
        });
      } else if (type === 'ARC') {
        requireGroups(group, [10, 20, 40, 50, 51]);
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
          radius: number(40),
          startAngle,
          endAngle,
          counterClockwise: true,
        });
      } else {
        const vertices: Point2D[] = [];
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
            vertices.push({ x, y });
            x = null;
          }
        }
        // Short polylines vanish and bulge arcs become straight segments:
        // both lose geometry, so report a warning instead of staying silent.
        const hasBulges = group.some(
          (pair) => pair.code === 42 && Number(pair.value) !== 0,
        );
        if (vertices.length < 2 || hasBulges) onWarning?.();
        if (vertices.length >= 2)
          entities.push({
            id: entityId,
            type: 'polyline',
            layerId: layer.id,
            vertices,
            closed: (number(70) & 1) !== 0,
          });
      }
    } catch {
      // A single malformed entity must not abort the whole import: skip it
      // and report a warning instead.
      onWarning?.();
    }
  }
  const fallbackLayer = layers[0] ?? createDefaultLayer();
  const document: SnapCadDocument = {
    format: 'snapcad',
    version: 1,
    units,
    precision: 2,
    activeLayerId: fallbackLayer.id,
    layers,
    entities,
    dimensions,
  };
  validateDocument(document);
  return document;
}

const ROTATION_TOLERANCE_DEG = 1e-6;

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

function parseLayers(pairs: Pair[]): LayerData[] {
  const layers: LayerData[] = [];
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i]?.code !== 0 || pairs[i]?.value.toUpperCase() !== 'LAYER')
      continue;
    let name: string | undefined;
    let lineStyle: LayerData['lineStyle'] | undefined;
    let color: string | undefined;
    for (
      let cursor = i + 1;
      cursor < pairs.length && pairs[cursor]!.code !== 0;
      cursor++
    ) {
      const pair = pairs[cursor]!;
      if (pair.code === 2 && name === undefined) name = pair.value;
      else if (pair.code === 6)
        lineStyle = fromDxfLineStyle(pair.value.toUpperCase());
      else if (pair.code === 42)
        color = trueColorToHex(Number(pair.value)) ?? undefined;
    }
    if (!name) continue;
    layers.push({
      ...createDefaultLayer(`layer-${layers.length}`),
      name,
      ...(color ? { color } : {}),
      ...(lineStyle ? { lineStyle } : {}),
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
