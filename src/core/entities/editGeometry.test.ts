import { describe, expect, it } from 'vitest';
import type {
  ArcEntityData,
  CircleEntityData,
  LineEntityData,
  PolylineEntityData,
  RectangleEntityData,
} from '../storage/DocumentSchema';
import {
  EMPTY_GEOMETRY_DRAFTS,
  applyCommonGeometryDrafts,
  applyGeometryDrafts,
  commonGeometryDraftsFor,
  geometryDraftsFor,
  sameGeometry,
} from './editGeometry';

const line: LineEntityData = {
  id: 'l1',
  type: 'line',
  layerId: 'layer-0',
  start: { x: 10, y: 20 },
  end: { x: 110, y: 20 },
};

const circle: CircleEntityData = {
  id: 'c1',
  type: 'circle',
  layerId: 'layer-0',
  center: { x: 50, y: 50 },
  radius: 25,
};

const arc: ArcEntityData = {
  id: 'a1',
  type: 'arc',
  layerId: 'layer-0',
  center: { x: 0, y: 0 },
  radius: 10,
  startAngle: 0,
  endAngle: Math.PI / 2,
  counterClockwise: true,
};

const polyline: PolylineEntityData = {
  id: 'p1',
  type: 'polyline',
  layerId: 'layer-0',
  vertices: [
    { x: 0, y: 0 },
    { x: 50, y: 0 },
    { x: 50, y: 50 },
  ],
  closed: false,
};

describe('geometryDraftsFor', () => {
  it('prefills line start and end coordinates', () => {
    expect(geometryDraftsFor(line)).toMatchObject({
      startX: '10',
      startY: '20',
      endX: '110',
      endY: '20',
    });
  });

  it('prefills the first and last polyline vertex', () => {
    expect(geometryDraftsFor(polyline)).toMatchObject({
      startX: '0',
      startY: '0',
      endX: '50',
      endY: '50',
    });
  });

  it('prefills circle and arc center and radius', () => {
    expect(geometryDraftsFor(circle)).toMatchObject({
      centerX: '50',
      centerY: '50',
      radius: '25',
    });
    expect(geometryDraftsFor(arc)).toMatchObject({
      centerX: '0',
      centerY: '0',
      radius: '10',
      startAngle: '0',
      endAngle: '90',
    });
  });

  it('prefills ellipse center, radii and rotation in degrees', () => {
    expect(
      geometryDraftsFor({
        id: 'e1',
        type: 'ellipse',
        layerId: 'layer-0',
        center: { x: 5, y: 6 },
        radiusX: 20,
        radiusY: 10,
        rotation: Math.PI / 4,
      }),
    ).toMatchObject({
      centerX: '5',
      centerY: '6',
      radiusX: '20',
      radiusY: '10',
      rotation: '45',
    });
  });

  it('returns null for rectangles and smart walls', () => {
    const rectangle: RectangleEntityData = {
      id: 'r1',
      type: 'rectangle',
      layerId: 'layer-0',
      origin: { x: 0, y: 0 },
      width: 100,
      height: 50,
    };
    expect(geometryDraftsFor(rectangle)).toBeNull();
    expect(geometryDraftsFor({ ...polyline, wallThickness: 5 })).toBeNull();
    expect(
      geometryDraftsFor({ ...polyline, vertices: [{ x: 0, y: 0 }] }),
    ).toBeNull();
  });
});

describe('applyGeometryDrafts', () => {
  it('moves line endpoints, accepting formulas and unit suffixes', () => {
    const result = applyGeometryDrafts(
      line,
      {
        ...EMPTY_GEOMETRY_DRAFTS,
        startX: '5+5',
        startY: '20',
        endX: '10cm',
        endY: '2cm+1mm',
      },
      'mm',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entity).toMatchObject({
      start: { x: 10, y: 20 },
      end: { x: 100, y: 21 },
    });
  });

  it('keeps a zero-length line valid (point object)', () => {
    const result = applyGeometryDrafts(
      line,
      {
        ...EMPTY_GEOMETRY_DRAFTS,
        startX: '10',
        startY: '20',
        endX: '10',
        endY: '20',
      },
      'mm',
    );
    expect(result.ok).toBe(true);
  });

  it('rejects empty, unparseable and non-finite values atomically', () => {
    for (const startX of ['', 'abc', '1/0']) {
      const result = applyGeometryDrafts(
        line,
        {
          ...EMPTY_GEOMETRY_DRAFTS,
          startX,
          startY: '20',
          endX: '110',
          endY: '20',
        },
        'mm',
      );
      expect(result.ok).toBe(false);
    }
  });

  it('moves only the first and last polyline vertex', () => {
    const result = applyGeometryDrafts(
      polyline,
      {
        ...EMPTY_GEOMETRY_DRAFTS,
        startX: '-10',
        startY: '0',
        endX: '50',
        endY: '60',
      },
      'mm',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entity).toMatchObject({
      vertices: [
        { x: -10, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 60 },
      ],
    });
  });

  it('rejects smart walls and short polylines', () => {
    expect(
      applyGeometryDrafts(
        { ...polyline, wallThickness: 5 },
        {
          ...EMPTY_GEOMETRY_DRAFTS,
          startX: '0',
          startY: '0',
          endX: '1',
          endY: '1',
        },
        'mm',
      ).ok,
    ).toBe(false);
  });

  it('edits circle center and radius, rejecting non-positive radii', () => {
    const moved = applyGeometryDrafts(
      circle,
      {
        ...EMPTY_GEOMETRY_DRAFTS,
        centerX: '60',
        centerY: '70',
        radius: '30',
      },
      'mm',
    );
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.entity).toMatchObject({
      center: { x: 60, y: 70 },
      radius: 30,
    });
    for (const radius of ['0', '-5', '']) {
      expect(
        applyGeometryDrafts(
          circle,
          {
            ...EMPTY_GEOMETRY_DRAFTS,
            centerX: '50',
            centerY: '50',
            radius,
          },
          'mm',
        ).ok,
      ).toBe(false);
    }
  });

  it('edits arc center, radius and angles in degrees', () => {
    const result = applyGeometryDrafts(
      arc,
      {
        ...EMPTY_GEOMETRY_DRAFTS,
        centerX: '5',
        centerY: '5',
        radius: '20',
        startAngle: '0',
        endAngle: '90',
      },
      'mm',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entity).toMatchObject({
      center: { x: 5, y: 5 },
      radius: 20,
      startAngle: 0,
      endAngle: Math.PI / 2,
      counterClockwise: true,
    });
  });

  it('edits arc angles with formulas and rejects degenerate input', () => {
    const edited = applyGeometryDrafts(
      arc,
      {
        ...EMPTY_GEOMETRY_DRAFTS,
        centerX: '0',
        centerY: '0',
        radius: '10',
        startAngle: '45',
        endAngle: '2*90',
      },
      'mm',
    );
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.entity).toMatchObject({
      startAngle: Math.PI / 4,
      endAngle: Math.PI,
    });
    const base = {
      ...EMPTY_GEOMETRY_DRAFTS,
      centerX: '0',
      centerY: '0',
      radius: '10',
      startAngle: '0',
      endAngle: '90',
    };
    // Coincident angles (zero sweep), empty angles and length suffixes reject.
    expect(
      applyGeometryDrafts(arc, { ...base, endAngle: '360' }, 'mm').ok,
    ).toBe(false);
    expect(applyGeometryDrafts(arc, { ...base, endAngle: '' }, 'mm').ok).toBe(
      false,
    );
    expect(
      applyGeometryDrafts(arc, { ...base, endAngle: '10mm' }, 'mm').ok,
    ).toBe(false);
  });

  it('edits ellipse center, radii and rotation', () => {
    const ellipse = {
      id: 'e1',
      type: 'ellipse',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radiusX: 20,
      radiusY: 10,
    } as const;
    const result = applyGeometryDrafts(
      ellipse,
      {
        ...EMPTY_GEOMETRY_DRAFTS,
        centerX: '5',
        centerY: '6',
        radiusX: '30',
        radiusY: '15',
        rotation: '45',
      },
      'mm',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entity).toMatchObject({
      center: { x: 5, y: 6 },
      radiusX: 30,
      radiusY: 15,
      rotation: Math.PI / 4,
    });
    const base = {
      ...EMPTY_GEOMETRY_DRAFTS,
      centerX: '0',
      centerY: '0',
      radiusX: '20',
      radiusY: '10',
      rotation: '0',
    };
    for (const radiusX of ['0', '-5', '']) {
      expect(applyGeometryDrafts(ellipse, { ...base, radiusX }, 'mm').ok).toBe(
        false,
      );
    }
    expect(
      applyGeometryDrafts(ellipse, { ...base, rotation: 'abc' }, 'mm').ok,
    ).toBe(false);
  });

  it('rejects unsupported types', () => {
    expect(
      applyGeometryDrafts(
        {
          id: 'r1',
          type: 'rectangle',
          layerId: 'layer-0',
          origin: { x: 0, y: 0 },
          width: 100,
          height: 50,
        },
        EMPTY_GEOMETRY_DRAFTS,
        'mm',
      ).ok,
    ).toBe(false);
  });
});

describe('commonGeometryDraftsFor', () => {
  const concentricA: CircleEntityData = {
    id: 'c1',
    type: 'circle',
    layerId: 'layer-0',
    center: { x: 10, y: 20 },
    radius: 30,
  };
  const concentricB: CircleEntityData = {
    id: 'c2',
    type: 'circle',
    layerId: 'layer-0',
    center: { x: 10, y: 20 },
    radius: 50,
  };

  it('shows common values and blanks the rest (guide 10-25)', () => {
    const common = commonGeometryDraftsFor([concentricA, concentricB]);
    expect(common?.kind).toBe('circle');
    expect(common?.drafts).toMatchObject({
      centerX: '10',
      centerY: '20',
      radius: '',
    });
  });

  it('blanks every differing field', () => {
    const common = commonGeometryDraftsFor([
      concentricA,
      { ...concentricB, center: { x: 99, y: 20 } },
    ]);
    expect(common?.drafts).toMatchObject({
      centerX: '',
      centerY: '20',
      radius: '',
    });
  });

  it('returns the own drafts for a single entity', () => {
    expect(commonGeometryDraftsFor([circle])).toEqual({
      kind: 'circle',
      drafts: geometryDraftsFor(circle),
    });
  });

  it('returns null for empty, mixed-type and unsupported selections', () => {
    expect(commonGeometryDraftsFor([])).toBeNull();
    expect(commonGeometryDraftsFor([circle, line])).toBeNull();
    expect(
      commonGeometryDraftsFor([
        circle,
        {
          id: 'r1',
          type: 'rectangle',
          layerId: 'layer-0',
          origin: { x: 0, y: 0 },
          width: 100,
          height: 50,
        },
      ]),
    ).toBeNull();
    expect(
      commonGeometryDraftsFor([
        { ...polyline, id: 'p1' },
        { ...polyline, id: 'p2', wallThickness: 5 },
      ]),
    ).toBeNull();
  });
});

describe('applyCommonGeometryDrafts', () => {
  it('keeps blank fields unchanged and applies filled ones', () => {
    const result = applyCommonGeometryDrafts(
      circle,
      { ...EMPTY_GEOMETRY_DRAFTS, centerX: '60', radius: '' },
      'mm',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entity).toMatchObject({
      center: { x: 60, y: 50 },
      radius: 25,
    });
  });

  it('rejects invalid filled values atomically', () => {
    expect(
      applyCommonGeometryDrafts(
        circle,
        { ...EMPTY_GEOMETRY_DRAFTS, radius: '-5' },
        'mm',
      ).ok,
    ).toBe(false);
  });

  it('rejects unsupported entities', () => {
    expect(
      applyCommonGeometryDrafts(line, EMPTY_GEOMETRY_DRAFTS, 'mm').ok,
    ).toBe(true);
    expect(
      applyCommonGeometryDrafts(
        {
          id: 'r1',
          type: 'rectangle',
          layerId: 'layer-0',
          origin: { x: 0, y: 0 },
          width: 100,
          height: 50,
        },
        EMPTY_GEOMETRY_DRAFTS,
        'mm',
      ).ok,
    ).toBe(false);
  });
});

describe('sameGeometry', () => {
  it('compares geometry value-based across all types', () => {
    expect(sameGeometry(line, { ...line, start: { x: 10, y: 20 } })).toBe(true);
    expect(sameGeometry(line, { ...line, end: { x: 111, y: 20 } })).toBe(false);
    expect(sameGeometry(line, circle)).toBe(false);
    expect(
      sameGeometry(polyline, {
        ...polyline,
        vertices: polyline.vertices.map((vertex) => ({ ...vertex })),
      }),
    ).toBe(true);
    expect(sameGeometry(polyline, { ...polyline, closed: true })).toBe(false);
    expect(sameGeometry(circle, { ...circle, radius: 26 })).toBe(false);
    expect(sameGeometry(arc, { ...arc, endAngle: 1 })).toBe(false);
    expect(sameGeometry(arc, { ...arc, counterClockwise: false })).toBe(false);
  });

  it('treats an unchanged draft apply as a no-op at draft precision', () => {
    // Values like this appear after unit conversion; the draft rounds to 6
    // decimals, so re-parsing it must not count as an edit.
    const precise: CircleEntityData = {
      id: 'c2',
      type: 'circle',
      layerId: 'layer-0',
      center: { x: 0.123456789, y: 50 },
      radius: 25,
    };
    const drafts = geometryDraftsFor(precise)!;
    expect(drafts.centerX).toBe('0.123457');
    const applied = applyGeometryDrafts(precise, drafts, 'mm');
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(sameGeometry(precise, applied.entity)).toBe(true);
  });

  it('round-trips arc angles through the degree drafts as a no-op', () => {
    const precise: ArcEntityData = {
      id: 'a2',
      type: 'arc',
      layerId: 'layer-0',
      center: { x: 0, y: 0 },
      radius: 10,
      startAngle: 0.123456789,
      endAngle: 2.987654321,
      counterClockwise: true,
    };
    const drafts = geometryDraftsFor(precise)!;
    const applied = applyGeometryDrafts(precise, drafts, 'mm');
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(sameGeometry(precise, applied.entity)).toBe(true);
  });

  it('still detects real edits at draft resolution', () => {
    const precise: CircleEntityData = {
      id: 'c2',
      type: 'circle',
      layerId: 'layer-0',
      center: { x: 0.123456789, y: 50 },
      radius: 25,
    };
    const drafts = geometryDraftsFor(precise)!;
    const edited = applyGeometryDrafts(
      precise,
      { ...drafts, centerX: '0.123458' },
      'mm',
    );
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(sameGeometry(precise, edited.entity)).toBe(false);
  });
});
