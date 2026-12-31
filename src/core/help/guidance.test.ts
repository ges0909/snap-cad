import { describe, expect, it } from 'vitest';
import de from '../i18n/locales/de.json';
import en from '../i18n/locales/en.json';
import type { TranslationKey } from '../i18n';
import { formatHint, stepHint, type HelpStep } from './gestures';
import {
  HOME_CORE_GUIDANCE_MATRIX,
  arcHelpStep,
  basicDrawingHelpStep,
  circleHelpStep,
  ellipseHelpStep,
  eyeDropperHelpStep,
  lineVariantHelpStep,
  parallelLineHelpStep,
  polygonHelpStep,
  selectPolygonHelpStep,
  type GuidanceTool,
  type LineVariantGuidanceTool,
  type PolygonGuidanceTool,
} from './guidance';

const dictionaries = { en, de };

function translator(dictionary: unknown) {
  return (key: TranslationKey): string => {
    let value: unknown = dictionary;
    for (const part of key.split('.'))
      value = (value as Record<string, unknown> | undefined)?.[part];
    if (typeof value !== 'string') throw new Error(`Missing text: ${key}`);
    return value;
  };
}

function expectMatrixStep(
  tool: GuidanceTool,
  state: string,
  expected: HelpStep,
) {
  const row = HOME_CORE_GUIDANCE_MATRIX.find(
    (candidate) => candidate.tools.includes(tool) && candidate.state === state,
  );
  expect(row?.hint, `${tool}/${state}`).toEqual(
    stepHint(expected, { hasLastEntity: false }),
  );
}

function expectMatrixMessage(
  tool: GuidanceTool,
  state: string,
  expected: TranslationKey,
) {
  const row = HOME_CORE_GUIDANCE_MATRIX.find(
    (candidate) => candidate.tools.includes(tool) && candidate.state === state,
  );
  expect(row?.message, `${tool}/${state}`).toBe(expected);
}

function expectMappedStep(
  tool: GuidanceTool,
  state: string,
  actual: HelpStep,
  expected: HelpStep,
) {
  expect(actual).toBe(expected);
  expectMatrixStep(tool, state, expected);
}

function expectMatrixCopyStep(
  tool: GuidanceTool,
  state: string,
  expected: HelpStep,
) {
  const row = HOME_CORE_GUIDANCE_MATRIX.find(
    (candidate) =>
      candidate.tools.includes(tool) &&
      candidate.state === state &&
      candidate.modifier === 'Ctrl/Alt',
  );
  expect(row?.hint, `${tool}/${state}/Ctrl/Alt`).toEqual(
    stepHint(expected, { hasLastEntity: true }),
  );
}

describe('home-core situational guidance', () => {
  it('maps basic drawing UI states, including the polyline modifier boundary', () => {
    expect(basicDrawingHelpStep({ tool: 'line', pointCount: 0 })).toBe(
      'lineStart',
    );
    expect(basicDrawingHelpStep({ tool: 'line', pointCount: 1 })).toBe(
      'lineNext',
    );
    expect(basicDrawingHelpStep({ tool: 'rectangle', pointCount: 0 })).toBe(
      'rectStart',
    );
    expect(basicDrawingHelpStep({ tool: 'rectangle', pointCount: 1 })).toBe(
      'rectEnd',
    );
    expect(basicDrawingHelpStep({ tool: 'polyline', pointCount: 0 })).toBe(
      'lineStart',
    );
    expect(
      basicDrawingHelpStep({
        tool: 'polyline',
        pointCount: 1,
        copyModifier: true,
      }),
    ).toBe('polylineNext');
    expect(
      basicDrawingHelpStep({
        tool: 'polyline',
        pointCount: 2,
        copyModifier: true,
      }),
    ).toBe('polylineTangent');
    expect(basicDrawingHelpStep({ tool: 'polyline', pointCount: 2 })).toBe(
      'polylineNext',
    );
  });

  it('maps line variants and parallel picks to covered matrix rows', () => {
    const cases: readonly [
      LineVariantGuidanceTool,
      number,
      string,
      HelpStep,
    ][] = [
      ['midPointLine', 0, 'center', 'midPointCenter'],
      ['midPointLine', 1, 'end point', 'midPointEnd'],
      ['constructionLine', 0, 'first point', 'lineStart'],
      ['constructionLine', 1, 'next point', 'lineNext'],
    ];
    for (const [tool, pointCount, state, expected] of cases)
      expectMappedStep(
        tool,
        state,
        lineVariantHelpStep(tool, pointCount),
        expected,
      );
    expectMappedStep(
      'parallelLine',
      'source line',
      parallelLineHelpStep(false),
      'parallelFirst',
    );
    expectMappedStep(
      'parallelLine',
      'parallel position',
      parallelLineHelpStep(true),
      'parallelSecond',
    );
    expectMatrixCopyStep('midPointLine', 'center', 'midPointCenter');
    expectMatrixCopyStep('constructionLine', 'first point', 'lineStart');
    expectMatrixCopyStep('parallelLine', 'source line', 'parallelFirst');
  });

  it('maps every circle mode and pick count to a covered matrix row', () => {
    const cases = [
      [
        { mode: 'center', pointCount: 0, tangentSourcePicked: false },
        'center mode first point',
        'circleCenter',
      ],
      [
        { mode: 'center', pointCount: 1, tangentSourcePicked: false },
        'center mode radius',
        'circleRadius',
      ],
      [
        { mode: 'opposite', pointCount: 0, tangentSourcePicked: false },
        'opposite mode first point',
        'circleOppositeFirst',
      ],
      [
        { mode: 'opposite', pointCount: 1, tangentSourcePicked: false },
        'opposite mode second point',
        'circleOppositeSecond',
      ],
      [
        { mode: 'threePoint', pointCount: 0, tangentSourcePicked: false },
        'three-point mode first point',
        'circleThreeFirst',
      ],
      [
        { mode: 'threePoint', pointCount: 1, tangentSourcePicked: false },
        'three-point mode second point',
        'circleThreeSecond',
      ],
      [
        { mode: 'threePoint', pointCount: 2, tangentSourcePicked: false },
        'three-point mode third point',
        'circleThreeThird',
      ],
      [
        { mode: 'tangent', pointCount: 0, tangentSourcePicked: false },
        'tangent mode first object',
        'circleTangentFirst',
      ],
      [
        { mode: 'tangent', pointCount: 0, tangentSourcePicked: true },
        'tangent mode second object',
        'circleTangentSecond',
      ],
    ] as const;
    for (const [input, state, expected] of cases)
      expectMappedStep('circle', state, circleHelpStep(input), expected);
  });

  it('maps every arc mode and pick count to a covered matrix row', () => {
    const cases = [
      [{ mode: 'center', pointCount: 0 }, 'center mode center', 'arcCenter'],
      [{ mode: 'center', pointCount: 1 }, 'center mode start', 'arcStart'],
      [{ mode: 'center', pointCount: 2 }, 'center mode end', 'arcEnd'],
      [
        { mode: 'threePoint', pointCount: 0 },
        'three-point mode first point',
        'arcThreeFirst',
      ],
      [
        { mode: 'threePoint', pointCount: 1 },
        'three-point mode second point',
        'arcThreeSecond',
      ],
      [
        { mode: 'threePoint', pointCount: 2 },
        'three-point mode third point',
        'arcThreeThird',
      ],
      [
        { mode: 'tangent', pointCount: 0 },
        'tangent mode start',
        'arcTangentStart',
      ],
      [
        { mode: 'tangent', pointCount: 1 },
        'tangent mode direction',
        'arcTangentDirection',
      ],
      [{ mode: 'tangent', pointCount: 2 }, 'tangent mode end', 'arcTangentEnd'],
    ] as const;
    for (const [input, state, expected] of cases)
      expectMappedStep('arc', state, arcHelpStep(input), expected);
  });

  it('maps every ellipse mode and pick count to a covered matrix row', () => {
    const cases = [
      [
        { mode: 'center2Point', pointCount: 0 },
        'center mode first point',
        'ellipseCenterFirst',
      ],
      [
        { mode: 'center2Point', pointCount: 1 },
        'center mode corner',
        'ellipseCenterSecond',
      ],
      [
        { mode: 'oppositeCorner', pointCount: 0 },
        'opposite-corner mode first point',
        'ellipseCornerFirst',
      ],
      [
        { mode: 'oppositeCorner', pointCount: 1 },
        'opposite-corner mode second point',
        'ellipseCornerSecond',
      ],
      [
        { mode: 'center3Point', pointCount: 0 },
        'center three-point mode center',
        'ellipseCenter3First',
      ],
      [
        { mode: 'center3Point', pointCount: 1 },
        'center three-point mode side midpoint',
        'ellipseCenter3Second',
      ],
      [
        { mode: 'center3Point', pointCount: 2 },
        'center three-point mode corner',
        'ellipseCenter3Third',
      ],
      [
        { mode: 'corner3Point', pointCount: 0 },
        'corner three-point mode first corner',
        'ellipseCorner3First',
      ],
      [
        { mode: 'corner3Point', pointCount: 1 },
        'corner three-point mode second corner',
        'ellipseCorner3Second',
      ],
      [
        { mode: 'corner3Point', pointCount: 2 },
        'corner three-point mode third corner',
        'ellipseCorner3Third',
      ],
    ] as const;
    for (const [input, state, expected] of cases)
      expectMappedStep('ellipse', state, ellipseHelpStep(input), expected);
    for (const [state, expected] of [
      ['center mode first point', 'ellipseCenterFirst'],
      ['opposite-corner mode first point', 'ellipseCornerFirst'],
      ['center three-point mode center', 'ellipseCenter3First'],
      ['corner three-point mode first corner', 'ellipseCorner3First'],
    ] as const)
      expectMatrixCopyStep('ellipse', state, expected);
  });

  it('maps polygon tools and their copy-last states to matrix rows', () => {
    const cases: readonly [PolygonGuidanceTool, number, string, HelpStep][] = [
      ['polygonInscribed', 0, 'center', 'polygonInscribedFirst'],
      ['polygonInscribed', 1, 'circumference point', 'polygonInscribedSecond'],
      ['polygonCircumscribed', 0, 'center', 'polygonCircumscribedFirst'],
      [
        'polygonCircumscribed',
        1,
        'side midpoint',
        'polygonCircumscribedSecond',
      ],
      ['parallelogram', 0, 'first corner', 'parallelogramFirst'],
      ['parallelogram', 1, 'second corner', 'parallelogramSecond'],
      ['parallelogram', 2, 'third corner', 'parallelogramThird'],
    ];
    for (const [tool, pointCount, state, expected] of cases)
      expectMappedStep(
        tool,
        state,
        polygonHelpStep(tool, pointCount),
        expected,
      );
    for (const [tool, expected] of [
      ['polygonInscribed', 'polygonInscribedFirst'],
      ['polygonCircumscribed', 'polygonCircumscribedFirst'],
      ['parallelogram', 'parallelogramFirst'],
    ] as const)
      expectMatrixCopyStep(
        tool,
        tool === 'parallelogram' ? 'first corner' : 'center',
        expected,
      );
  });

  it('covers line and polygon selection states', () => {
    expectMatrixStep('selectLine', 'drag selection line', 'selectLine');
    expectMatrixStep(
      'selectLine',
      'additive drag selection line',
      'selectLine',
    );
    expectMappedStep(
      'selectPolygon',
      'fewer than three vertices',
      selectPolygonHelpStep(2, false),
      'selectPolygon',
    );
    expectMappedStep(
      'selectPolygon',
      'ready to apply',
      selectPolygonHelpStep(3, false),
      'selectPolygonReady',
    );
    expectMappedStep(
      'selectPolygon',
      'additive apply',
      selectPolygonHelpStep(3, true),
      'selectPolygonAdditive',
    );
    expect(
      HOME_CORE_GUIDANCE_MATRIX.some(
        (row) =>
          row.tools.includes('selectPolygon') &&
          row.message === 'statusMessage.selectionPolygonDegenerate',
      ),
    ).toBe(true);
  });

  it('covers guided closed-boundary picks and failures', () => {
    expectMatrixStep('tracer', 'boundary edge pick', 'tracer');
    expectMatrixStep('tracer', 'additive boundary pick', 'tracer');
    expectMatrixMessage(
      'tracer',
      'empty click',
      'statusMessage.tracerPickBoundary',
    );
    expectMatrixMessage('tracer', 'open network', 'statusMessage.tracerNoLoop');
    expectMatrixMessage(
      'tracer',
      'whole objects do not close',
      'statusMessage.tracerInvalidBoundary',
    );
    expectMatrixMessage(
      'tracer',
      'closed loop selected',
      'statusMessage.tracerLoopSelected',
    );
  });

  it('maps eye dropper picks and rejected targets to matrix rows', () => {
    expectMappedStep(
      'eyeDropper',
      'source pick',
      eyeDropperHelpStep(false),
      'eyeDropperSource',
    );
    expectMappedStep(
      'eyeDropper',
      'target pick',
      eyeDropperHelpStep(true),
      'eyeDropperTarget',
    );
    expect(
      HOME_CORE_GUIDANCE_MATRIX.some(
        (row) =>
          row.tools.includes('eyeDropper') &&
          row.message === 'statusMessage.eyeDropperUnsupported',
      ),
    ).toBe(true);
    expect(
      HOME_CORE_GUIDANCE_MATRIX.some(
        (row) =>
          row.tools.includes('eyeDropper') &&
          row.message === 'statusMessage.entityLocked',
      ),
    ).toBe(true);
  });

  it('covers transform base, target, reference and copy states', () => {
    const cases: readonly [GuidanceTool, string, HelpStep][] = [
      ['rotate', 'base point', 'rotateBase'],
      ['rotate', 'direction or angle', 'rotateAngle'],
      ['rotate', 'direction or angle copy', 'rotateAngle'],
      ['mirror', 'first axis point', 'mirrorFirst'],
      ['mirror', 'second axis point', 'mirrorSecond'],
      ['mirror', 'second axis point copy', 'mirrorSecond'],
      ['scale', 'anchor point', 'scaleBase'],
      ['scale', 'factor or starting reference', 'scaleFactor'],
      ['scale', 'typed factor copy', 'scaleFactor'],
      ['scale', 'ending reference', 'scaleRefEnd'],
      ['scale', 'ending reference copy', 'scaleRefEnd'],
      ['stretch', 'fixed point', 'stretchBase'],
      ['stretch', 'factor and angle', 'stretchValues'],
      ['stretch', 'typed factor and angle copy', 'stretchValues'],
      ['stretch', 'ending reference', 'stretchRefEnd'],
      ['stretch', 'ending reference copy', 'stretchRefEnd'],
    ];
    for (const [tool, state, expected] of cases)
      expectMatrixStep(tool, state, expected);
  });

  it('covers trim and relimit modes, modifiers and recovery messages', () => {
    const cases: readonly [string, HelpStep][] = [
      ['trim mode', 'trim'],
      ['trim mode relimit modifier', 'trim'],
      ['trim mode boundary selection', 'trim'],
      ['relimit mode', 'relimit'],
      ['relimit mode trim modifier', 'relimit'],
      ['relimit mode boundary selection', 'relimit'],
    ];
    for (const [state, expected] of cases)
      expectMatrixStep('trim', state, expected);
    for (const message of [
      'statusMessage.trimUnsupported',
      'statusMessage.trimNoIntersection',
      'statusMessage.trimSmartWall',
      'statusMessage.trimHatchBoundary',
    ] as const)
      expect(
        HOME_CORE_GUIDANCE_MATRIX.some(
          (row) => row.tools.includes('trim') && row.message === message,
        ),
        message,
      ).toBe(true);
  });

  it('keeps point-sizing guidance separate from whole-entity copy guidance', () => {
    const delta = HOME_CORE_GUIDANCE_MATRIX.find(
      (row) =>
        row.tools.includes('move') && row.state === 'points-only typed delta',
    );
    const target = HOME_CORE_GUIDANCE_MATRIX.find(
      (row) =>
        row.tools.includes('move') && row.state === 'points-only target point',
    );
    expect(delta?.hint).toEqual(stepHint('movePointDelta'));
    expect(target?.hint).toEqual(stepHint('movePointTarget'));
    expect(
      stepHint('movePointTarget').some(
        (item) => item.action === 'help.action.copy',
      ),
    ).toBe(false);
  });

  it('covers text, smart wall, measure and zoom guidance states', () => {
    const cases: readonly [GuidanceTool, string, HelpStep][] = [
      ['text', 'placement', 'textStep'],
      ['smartWall', 'first point', 'smartWallStart'],
      ['smartWall', 'next point', 'smartWallNext'],
      ['smartWall', 'next point flip side', 'smartWallNext'],
      ['measure', 'first point', 'measureFirst'],
      ['measure', 'end point', 'measureSecond'],
      ['zoom', 'active', 'zoomTool'],
      ['zoom', 'reverse click or drag', 'zoomTool'],
    ];
    for (const [tool, state, expected] of cases)
      expectMatrixStep(tool, state, expected);
    expectMatrixMessage(
      'select',
      'text Edit Objects attempt',
      'statusMessage.textEditObjectsUnsupported',
    );
    expectMatrixMessage(
      'rotate',
      'text annotation transform',
      'statusMessage.textTransformUnsupported',
    );
    expectMatrixMessage(
      'move',
      'ambiguous smart wall edit',
      'statusMessage.wallEditAmbiguous',
    );
    expectMatrixMessage(
      'select',
      'non-canonical smart wall edit',
      'statusMessage.wallEditNonCanonical',
    );
    expectMatrixMessage('measure', 'result', 'statusMessage.measuredDistance');
    expect(
      HOME_CORE_GUIDANCE_MATRIX.some(
        (row) => row.tools.includes('text') && row.exception,
      ),
    ).toBe(true);
  });

  it('covers curated symbol placement guidance', () => {
    expectMatrixStep('symbol', 'placement', 'symbolStep');
    expectMatrixMessage(
      'symbol',
      'ready to place',
      'statusMessage.symbolPlace',
    );
    expectMatrixMessage(
      'symbol',
      'invalid values',
      'symbolDialog.invalidValues',
    );
    expectMatrixMessage('symbol', 'result', 'statusMessage.symbolDone');
    expect(
      HOME_CORE_GUIDANCE_MATRIX.some(
        (row) =>
          row.tools.includes('symbol') &&
          row.state === 'dialog' &&
          row.exception,
      ),
    ).toBe(true);
  });

  it('covers flooring menu, dialog and result guidance', () => {
    expectMatrixMessage(
      'select',
      'single rectangle context menu',
      'menu.flooringGrid',
    );
    expectMatrixMessage(
      'select',
      'unsupported flooring selection',
      'flooringDialog.unsupported',
    );
    expectMatrixMessage(
      'select',
      'invalid flooring values',
      'flooringDialog.invalidValues',
    );
    expectMatrixMessage(
      'select',
      'degenerate flooring parent',
      'flooringDialog.degenerate',
    );
    expectMatrixMessage(
      'select',
      'flooring grid too large',
      'flooringDialog.tooManyTiles',
    );
    expectMatrixMessage(
      'select',
      'flooring result',
      'statusMessage.flooringDone',
    );
    expect(
      HOME_CORE_GUIDANCE_MATRIX.some(
        (row) =>
          row.tools.includes('select') &&
          row.state === 'flooring dialog' &&
          row.exception,
      ),
    ).toBe(true);
  });

  it('covers Fill and Hatch menu, dialog, errors and results', () => {
    expectMatrixMessage(
      'select',
      'closed boundary context menu Fill',
      'menu.fill',
    );
    expectMatrixMessage(
      'select',
      'closed boundary context menu Hatch',
      'menu.hatch',
    );
    expectMatrixMessage(
      'select',
      'missing closed hatch boundaries',
      'statusMessage.selectClosedBoundaries',
    );
    expectMatrixMessage(
      'select',
      'invalid hatch values',
      'hatch.invalidValues',
    );
    expectMatrixMessage('select', 'fill result', 'statusMessage.fillDone');
    expectMatrixMessage('select', 'hatch result', 'statusMessage.hatchDone');
    expect(
      HOME_CORE_GUIDANCE_MATRIX.some(
        (row) =>
          row.tools.includes('select') &&
          row.state === 'hatch dialog' &&
          row.exception,
      ),
    ).toBe(true);
  });

  it('covers Home-Core dimension steps and rejected picks', () => {
    const cases: readonly [GuidanceTool, string, HelpStep][] = [
      ['dimensionAuto', 'first object', 'dimAutoFirst'],
      ['dimensionAuto', 'second line', 'dimAutoSecond'],
      ['dimensionAuto', 'linear or aligned placement', 'dimPlace'],
      ['dimensionAuto', 'radial placement', 'dimRadialPlace'],
      ['dimensionAuto', 'angular placement', 'dimAngularPlace'],
      ['dimensionLinear', 'first point', 'dimFirst'],
      ['dimensionLinear', 'second point', 'dimSecond'],
      ['dimensionLinear', 'placement', 'dimPlace'],
      ['dimensionAligned', 'first point', 'dimFirst'],
      ['dimensionAligned', 'second point', 'dimSecond'],
      ['dimensionAligned', 'placement', 'dimPlace'],
      ['dimensionRadial', 'target pick', 'dimRadial'],
      ['dimensionRadial', 'leader placement', 'dimRadialPlace'],
      ['dimensionAngular', 'first line', 'dimAngularFirst'],
      ['dimensionAngular', 'second line', 'dimAngularSecond'],
      ['dimensionAngular', 'placement', 'dimAngularPlace'],
      [
        'dimensionHorizontalBaseline',
        'base point',
        'dimHorizontalBaselineBase',
      ],
      [
        'dimensionHorizontalBaseline',
        'next target',
        'dimHorizontalBaselineNext',
      ],
      ['dimensionVerticalBaseline', 'base point', 'dimVerticalBaselineBase'],
      ['dimensionVerticalBaseline', 'next target', 'dimVerticalBaselineNext'],
      ['dimensionHorizontalChain', 'first point', 'dimHorizontalChainBase'],
      ['dimensionHorizontalChain', 'next target', 'dimHorizontalChainNext'],
      ['dimensionVerticalChain', 'first point', 'dimVerticalChainBase'],
      ['dimensionVerticalChain', 'next target', 'dimVerticalChainNext'],
      ['dimensionArcLength', 'first arc point', 'dimArcLength'],
      ['dimensionArcLength', 'start point picked', 'dimArcLengthMid'],
      ['dimensionArcLength', 'mid point picked', 'dimArcLengthEnd'],
      ['dimensionArcLength', 'end point picked', 'dimArcLengthPlace'],
    ];
    for (const [tool, state, expected] of cases)
      expectMatrixStep(tool, state, expected);
    expectMatrixMessage(
      'dimensionHorizontalBaseline',
      'repeated X position',
      'statusMessage.horizontalBaselineZeroLength',
    );
    expectMatrixMessage(
      'dimensionVerticalBaseline',
      'repeated Y position',
      'statusMessage.verticalBaselineZeroLength',
    );
    expectMatrixMessage(
      'dimensionHorizontalChain',
      'repeated X position',
      'statusMessage.horizontalChainZeroLength',
    );
    expectMatrixMessage(
      'dimensionVerticalChain',
      'repeated Y position',
      'statusMessage.verticalChainZeroLength',
    );
    expectMatrixMessage(
      'dimensionArcLength',
      'off-arc end pick',
      'statusMessage.arcLengthPickOnArc',
    );
    expectMatrixMessage(
      'dimensionArcLength',
      'degenerate arc picks',
      'statusMessage.arcLengthInvalidPick',
    );
    for (const tool of [
      'dimensionAuto',
      'dimensionLinear',
      'dimensionAligned',
      'dimensionRadial',
      'dimensionAngular',
      'dimensionArcLength',
    ] as const)
      expectMatrixMessage(
        tool,
        'invalid distance input',
        'statusMessage.invalidInput',
      );
  });

  it('gives every matrix row one hint, message or documented exception', () => {
    for (const row of HOME_CORE_GUIDANCE_MATRIX) {
      const coverage = [row.hint, row.message, row.exception].filter(
        (value) => value !== undefined,
      );
      expect(coverage, `${row.tools.join(',')}/${row.state}`).toHaveLength(1);
      if (row.hint) expect(row.hint.length).toBeGreaterThan(0);
      if (row.exception) expect(row.exception.length).toBeGreaterThan(0);
    }
  });

  it('keeps matrix state keys unique and covers the mapped Home-Core tools', () => {
    const keys = HOME_CORE_GUIDANCE_MATRIX.map((row) =>
      [row.tools.join(','), row.state, row.pointer, row.modifier].join('|'),
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const tool of [
      'select',
      'selectLine',
      'selectPolygon',
      'tracer',
      'eyeDropper',
      'line',
      'polyline',
      'rectangle',
      'midPointLine',
      'constructionLine',
      'parallelLine',
      'circle',
      'arc',
      'ellipse',
      'polygonInscribed',
      'polygonCircumscribed',
      'parallelogram',
      'move',
      'copy',
      'rotate',
      'mirror',
      'scale',
      'stretch',
      'trim',
      'text',
      'smartWall',
      'measure',
      'zoom',
      'dimensionAuto',
      'dimensionLinear',
      'dimensionAligned',
      'dimensionRadial',
      'dimensionAngular',
      'dimensionHorizontalBaseline',
      'dimensionVerticalBaseline',
      'dimensionHorizontalChain',
      'dimensionVerticalChain',
      'dimensionArcLength',
    ] as const)
      expect(
        HOME_CORE_GUIDANCE_MATRIX.some((row) => row.tools.includes(tool)),
        tool,
      ).toBe(true);
    expect(
      HOME_CORE_GUIDANCE_MATRIX.some(
        (row) => row.message === 'statusMessage.invalidInput',
      ),
    ).toBe(true);
    expect(HOME_CORE_GUIDANCE_MATRIX.some((row) => row.exception)).toBe(true);
  });

  it('resolves matrix hints and messages in every locale', () => {
    for (const [locale, dictionary] of Object.entries(dictionaries)) {
      const translate = translator(dictionary);
      for (const row of HOME_CORE_GUIDANCE_MATRIX) {
        if (row.message) expect(() => translate(row.message!)).not.toThrow();
        if (row.hint) {
          const text = formatHint(row.hint, translate);
          expect(text.length, `${locale}/${row.state}`).toBeLessThanOrEqual(90);
        }
      }
    }
  });
});
