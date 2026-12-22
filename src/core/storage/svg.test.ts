import { describe, expect, it } from 'vitest';
import type { SnapCadDocument } from './DocumentSchema';
import { exportSvg } from './svg';

const layer = {
  id: 'layer',
  name: 'Geometry',
  color: '#e2e8f0',
  lineWidth: 0.5,
  lineStyle: 'solid' as const,
  visible: true,
  locked: false,
};
const document: SnapCadDocument = {
  format: 'snapcad',
  version: 1,
  units: 'mm',
  precision: 1,
  activeLayerId: 'layer',
  layers: [
    layer,
    { ...layer, id: 'hidden', visible: false },
    { ...layer, id: 'red', color: '#ff0000', lineStyle: 'dashed' },
  ],
  entities: [
    {
      id: 'line',
      type: 'line',
      layerId: 'layer',
      start: { x: 0, y: 0 },
      end: { x: 100, y: 0 },
    },
    {
      id: 'rect',
      type: 'rectangle',
      layerId: 'red',
      origin: { x: 0, y: 10 },
      width: 20,
      height: 10,
    },
    {
      id: 'arc',
      type: 'arc',
      layerId: 'layer',
      center: { x: 50, y: 0 },
      radius: 10,
      startAngle: 0,
      endAngle: Math.PI / 2,
    },
    {
      id: 'ghost',
      type: 'circle',
      layerId: 'hidden',
      center: { x: 500, y: 500 },
      radius: 5,
    },
  ],
  dimensions: [
    {
      id: 'dim',
      type: 'dimension_linear',
      layerId: 'layer',
      orientation: 'horizontal',
      offsetDistance: -10,
      anchor1: {
        entityId: 'line',
        anchorType: 'endpoint_start',
        fallbackPoint: { x: 0, y: 0 },
      },
      anchor2: {
        entityId: 'line',
        anchorType: 'endpoint_end',
        fallbackPoint: { x: 100, y: 0 },
      },
      textOverride: '<#>',
    },
  ],
};

describe('exportSvg', () => {
  const svg = exportSvg(document);

  it('writes a standalone SVG at real size with the drawing upright', () => {
    expect(svg.startsWith('<?xml')).toBe(true);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    // Content spans x 0..100 plus 5 mm margin on each side.
    expect(svg).toMatch(/width="110mm"/);
    // The y axis is flipped: the rectangle at y 10..20 is drawn at -20..-10.
    expect(svg).toContain('points="0,-10 20,-10 20,-20 0,-20"');
  });

  it('skips hidden layers and prints the default colour in black', () => {
    expect(svg).not.toContain('500');
    expect(svg).not.toContain('#e2e8f0');
    expect(svg).toContain('stroke="#000000"');
    expect(svg).toContain('stroke="#ff0000"');
    expect(svg).toContain('stroke-dasharray="8 5"');
  });

  it('draws a counter-clockwise arc with the matching SVG sweep', () => {
    // From (60,0) to (50,10) counter-clockwise: small arc, sweep flag 0 after the y flip.
    expect(svg).toContain('M 60 0 A 10 10 0 0 0 50 -10');
  });

  it('writes dimension text escaped and in paper size', () => {
    expect(svg).toContain('&lt;100.0&gt;');
    expect(svg).toContain('font-size="3.5"');
  });

  it('scales paper size by the document unit', () => {
    const inCm = exportSvg({ ...document, units: 'cm' });
    // 100 cm of content plus 2 × 0.5 cm margin = 101 cm = 1010 mm.
    expect(inCm).toMatch(/width="1010mm"/);
    expect(inCm).toContain('font-size="0.35"');
  });

  it('still writes a valid page for an empty drawing', () => {
    const empty = exportSvg({ ...document, entities: [], dimensions: [] });
    expect(empty).toContain('viewBox="-5 -5 10 10"');
  });
});
