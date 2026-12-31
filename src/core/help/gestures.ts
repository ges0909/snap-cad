import type { TranslationKey } from '../i18n';

// Single source of truth for pointer gestures shown by the message line and the
// shortcuts dialog. Pure data and helpers: no DOM, no UI imports.

/** `copy` stands for Ctrl or Alt, including copy and trim/relimit gestures. */
type HelpModifier = 'shift' | 'copy' | 'space' | 'ctrl' | 'alt';
type HelpGesture =
  | 'click'
  | 'dblClick'
  | 'drag'
  | 'dragLeft'
  | 'type'
  | 'delete'
  | 'enter'
  | 'tab'
  | 'shift';
/** What is under the pointer in the select tool. */
export type HoverContext =
  | 'empty'
  | 'object'
  | 'selectedObject'
  | 'grip'
  | 'dimension'
  | 'text'
  | 'selectedText';

export interface HelpItem {
  modifiers: readonly HelpModifier[];
  gesture: HelpGesture;
  action: TranslationKey;
  /** Only offered while a single object with typeable size fields is selected. */
  needsEditable?: true;
  /** Only offered once the tool has created an object that can be duplicated. */
  needsLastEntity?: true;
  /** Situational hint shown only in the message line while its context is
   *  active, not as a static row in the shortcuts reference dialog. */
  contextual?: true;
  /** Display Ctrl/Cmd for a modifier accepted as either key. */
  ctrlCmd?: true;
}

export interface HeldModifiers {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
}

/** Next tool step or tool-level gesture shown in the reference dialog. */
export type HelpStep =
  | 'selectTool'
  | 'selectLine'
  | 'tracer'
  | 'selectPolygon'
  | 'selectPolygonReady'
  | 'selectPolygonAdditive'
  | 'eyeDropperSource'
  | 'eyeDropperTarget'
  | 'measureFirst'
  | 'measureSecond'
  | 'textStep'
  | 'symbolStep'
  | 'zoomTool'
  | 'lineStart'
  | 'lineNext'
  | 'polylineNext'
  | 'polylineTangent'
  | 'rectStart'
  | 'rectEnd'
  | 'circleCenter'
  | 'circleRadius'
  | 'circleOppositeFirst'
  | 'circleOppositeSecond'
  | 'circleThreeFirst'
  | 'circleThreeSecond'
  | 'circleThreeThird'
  | 'circleTangentFirst'
  | 'circleTangentSecond'
  | 'ellipseCenterFirst'
  | 'ellipseCenterSecond'
  | 'ellipseCornerFirst'
  | 'ellipseCornerSecond'
  | 'ellipseCenter3First'
  | 'ellipseCenter3Second'
  | 'ellipseCenter3Third'
  | 'ellipseCorner3First'
  | 'ellipseCorner3Second'
  | 'ellipseCorner3Third'
  | 'polygonInscribedFirst'
  | 'polygonInscribedSecond'
  | 'polygonCircumscribedFirst'
  | 'polygonCircumscribedSecond'
  | 'parallelogramFirst'
  | 'parallelogramSecond'
  | 'parallelogramThird'
  | 'arcCenter'
  | 'arcStart'
  | 'arcEnd'
  | 'arcThreeFirst'
  | 'arcThreeSecond'
  | 'arcThreeThird'
  | 'arcTangentStart'
  | 'arcTangentDirection'
  | 'arcTangentEnd'
  | 'trim'
  | 'relimit'
  | 'cornerTrimFirst'
  | 'cornerTrimSecond'
  | 'split'
  | 'extend'
  | 'extendBoundary'
  | 'filletFirst'
  | 'filletSecond'
  | 'chamferFirst'
  | 'chamferSecond'
  | 'angularChamferFirst'
  | 'angularChamferSecond'
  | 'moveBase'
  | 'moveTarget'
  | 'movePointDelta'
  | 'movePointTarget'
  | 'copyBase'
  | 'copyTarget'
  | 'rotateBase'
  | 'rotateAngle'
  | 'mirrorFirst'
  | 'mirrorSecond'
  | 'scaleBase'
  | 'scaleFactor'
  | 'scaleRefEnd'
  | 'stretchRefEnd'
  | 'stretchBase'
  | 'stretchValues'
  | 'dimAutoFirst'
  | 'dimAutoSecond'
  | 'dimFirst'
  | 'dimSecond'
  | 'dimPlace'
  | 'dimHorizontalBaselineBase'
  | 'dimHorizontalBaselineNext'
  | 'dimVerticalBaselineBase'
  | 'dimVerticalBaselineNext'
  | 'dimHorizontalChainBase'
  | 'dimHorizontalChainNext'
  | 'dimVerticalChainBase'
  | 'dimVerticalChainNext'
  | 'dimObliqueBaselineBase'
  | 'dimObliqueBaselineNext'
  | 'dimPerpendicularBaselineBase'
  | 'dimPerpendicularBaselineNext'
  | 'dimObliqueChainBase'
  | 'dimObliqueChainNext'
  | 'dimPerpendicularChainBase'
  | 'dimPerpendicularChainNext'
  | 'dimHorizontalOrdinateBase'
  | 'dimHorizontalOrdinateNext'
  | 'dimVerticalOrdinateBase'
  | 'dimVerticalOrdinateNext'
  | 'dimPerpendicularOrdinateBase'
  | 'dimPerpendicularOrdinateNext'
  | 'dimRadial'
  | 'dimRadialPlace'
  | 'dimArcLength'
  | 'dimArcLengthMid'
  | 'dimArcLengthEnd'
  | 'dimArcLengthPlace'
  | 'dimCenterLinePick'
  | 'dimCenterLinePlace'
  | 'dimBalloonAnchor'
  | 'dimBalloonPlace'
  | 'dimAngularFirst'
  | 'dimAngularSecond'
  | 'dimAngularPlace'
  | 'parallelFirst'
  | 'parallelSecond'
  | 'midPointCenter'
  | 'midPointEnd'
  | 'smartWallStart'
  | 'smartWallNext';

export const HELP_CONTEXTS: readonly HoverContext[] = [
  'empty',
  'object',
  'selectedObject',
  'grip',
  'dimension',
  'text',
  'selectedText',
];

const ITEMS: Record<HoverContext, readonly HelpItem[]> = {
  empty: [
    { modifiers: [], gesture: 'drag', action: 'help.action.box' },
    { modifiers: [], gesture: 'dragLeft', action: 'help.action.crossing' },
    { modifiers: [], gesture: 'click', action: 'help.action.deselect' },
  ],
  object: [
    { modifiers: [], gesture: 'click', action: 'help.action.select' },
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.addToSelection',
    },
  ],
  selectedObject: [
    { modifiers: [], gesture: 'drag', action: 'help.action.move' },
    { modifiers: ['copy'], gesture: 'drag', action: 'help.action.copy' },
    {
      modifiers: [],
      gesture: 'type',
      action: 'help.action.enterSize',
      needsEditable: true,
    },
  ],
  grip: [
    { modifiers: [], gesture: 'drag', action: 'help.action.reshape' },
    { modifiers: ['shift'], gesture: 'drag', action: 'help.action.moveWhole' },
    {
      modifiers: [],
      gesture: 'type',
      action: 'help.action.enterSize',
      needsEditable: true,
    },
  ],
  text: [
    {
      modifiers: [],
      gesture: 'click',
      action: 'help.action.select',
      contextual: true,
    },
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.editText',
      contextual: true,
    },
    {
      modifiers: [],
      gesture: 'delete',
      action: 'help.action.remove',
      contextual: true,
    },
  ],
  selectedText: [
    {
      modifiers: [],
      gesture: 'drag',
      action: 'help.action.move',
      contextual: true,
    },
    {
      modifiers: ['copy'],
      gesture: 'drag',
      action: 'help.action.copy',
      contextual: true,
    },
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.editText',
      contextual: true,
    },
  ],
  dimension: [
    { modifiers: [], gesture: 'click', action: 'help.action.select' },
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.addToSelection',
    },
    { modifiers: [], gesture: 'delete', action: 'help.action.remove' },
  ],
};

const click = (action: TranslationKey): HelpItem => ({
  modifiers: [],
  gesture: 'click',
  action,
});
const type = (action: TranslationKey): HelpItem => ({
  modifiers: [],
  gesture: 'type',
  action,
});
// Ctrl/Alt+click at a drawing tool's first point copies the last created object there.
const duplicateLast: HelpItem = {
  modifiers: ['copy'],
  gesture: 'click',
  action: 'help.action.duplicateLast',
  needsLastEntity: true,
};
// Live only: the German reference dialog already fills 1280×720.
const duplicateLastContextual: HelpItem = {
  ...duplicateLast,
  contextual: true,
};
const copyClick = (action: TranslationKey = 'help.action.copy'): HelpItem => ({
  modifiers: ['copy'],
  gesture: 'click',
  action,
});

const STEP_ITEMS: Record<HelpStep, readonly HelpItem[]> = {
  selectTool: [
    { modifiers: [], gesture: 'dblClick', action: 'help.action.selectAll' },
  ],
  selectLine: [
    { modifiers: [], gesture: 'drag', action: 'help.action.drawSelectionLine' },
    {
      modifiers: ['shift'],
      gesture: 'drag',
      action: 'help.action.addToSelection',
    },
  ],
  tracer: [
    { modifiers: [], gesture: 'click', action: 'help.action.pickBoundaryEdge' },
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.addToSelection',
    },
  ],
  selectPolygon: [click('help.action.addPolygonVertex')],
  selectPolygonReady: [
    click('help.action.addPolygonVertex'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.applyPolygonSelection',
    },
  ],
  selectPolygonAdditive: [
    {
      modifiers: ['shift'],
      gesture: 'dblClick',
      action: 'help.action.addToSelection',
    },
  ],
  eyeDropperSource: [click('help.action.pickEyeDropperSource')],
  eyeDropperTarget: [click('help.action.pickEyeDropperTarget')],
  measureFirst: [click('help.action.setStart')],
  measureSecond: [click('help.action.endPoint')],
  textStep: [click('help.action.placeText')],
  symbolStep: [click('help.action.placeSymbol')],
  zoomTool: [
    click('help.action.zoomIn'),
    { modifiers: [], gesture: 'drag', action: 'help.action.zoomBox' },
    { modifiers: ['copy'], gesture: 'click', action: 'help.action.zoomOut' },
  ],
  lineStart: [
    click('help.action.setStart'),
    type('help.action.enterXY'),
    duplicateLast,
  ],
  lineNext: [
    click('help.action.setNext'),
    type('help.action.enterLengthAngle'),
  ],
  polylineNext: [
    click('help.action.setNext'),
    type('help.action.enterLengthAngle'),
    { modifiers: [], gesture: 'dblClick', action: 'help.action.finishChain' },
  ],
  // Shown while Ctrl/Alt is held during an active polyline chain.
  polylineTangent: [
    {
      modifiers: ['copy'],
      gesture: 'click',
      action: 'help.action.tangentArc',
      contextual: true,
    },
  ],
  rectStart: [
    click('help.action.firstCorner'),
    type('help.action.enterXY'),
    duplicateLast,
  ],
  rectEnd: [
    click('help.action.oppositeCorner'),
    type('help.action.enterWidthHeight'),
  ],
  circleCenter: [
    click('help.action.centerPoint'),
    type('help.action.enterXY'),
    duplicateLast,
  ],
  circleRadius: [
    click('help.action.radiusPoint'),
    type('help.action.enterRadiusDiameter'),
  ],
  circleOppositeFirst: [
    click('help.action.firstPoint'),
    type('help.action.enterXY'),
  ],
  circleOppositeSecond: [
    click('help.action.secondPoint'),
    type('help.action.enterDistance'),
  ],
  circleThreeFirst: [
    click('help.action.firstPoint'),
    type('help.action.enterXY'),
  ],
  circleThreeSecond: [click('help.action.secondPoint')],
  circleThreeThird: [click('help.action.endPoint')],
  circleTangentFirst: [
    type('help.action.enterDiameter'),
    click('help.action.pickTangentObject'),
  ],
  circleTangentSecond: [click('help.action.pickTangentObject')],
  ellipseCenterFirst: [
    click('help.action.pickEllipseCenter'),
    type('help.action.enterXY'),
    duplicateLastContextual,
  ],
  ellipseCenterSecond: [click('help.action.pickEllipseCorner')],
  ellipseCornerFirst: [
    click('help.action.firstPoint'),
    type('help.action.enterXY'),
    duplicateLastContextual,
  ],
  ellipseCornerSecond: [click('help.action.pickOppositeCorner')],
  ellipseCenter3First: [
    click('help.action.pickEllipseCenter'),
    type('help.action.enterXY'),
    duplicateLastContextual,
  ],
  ellipseCenter3Second: [click('help.action.pickSideMidpoint')],
  ellipseCenter3Third: [click('help.action.pickEllipseCorner')],
  ellipseCorner3First: [
    click('help.action.firstPoint'),
    type('help.action.enterXY'),
    duplicateLastContextual,
  ],
  ellipseCorner3Second: [click('help.action.secondPoint')],
  ellipseCorner3Third: [click('help.action.pickThirdCorner')],
  polygonInscribedFirst: [
    click('help.action.pickPolygonCenter'),
    type('help.action.enterXY'),
    duplicateLastContextual,
  ],
  polygonInscribedSecond: [
    click('help.action.pickCirclePoint'),
    type('help.action.enterDiameter'),
  ],
  polygonCircumscribedFirst: [
    click('help.action.pickPolygonCenter'),
    type('help.action.enterXY'),
    duplicateLastContextual,
  ],
  polygonCircumscribedSecond: [
    click('help.action.pickSideMidpoint'),
    type('help.action.enterDiameter'),
  ],
  parallelogramFirst: [
    click('help.action.firstPoint'),
    type('help.action.enterXY'),
    duplicateLastContextual,
  ],
  parallelogramSecond: [click('help.action.secondPoint')],
  parallelogramThird: [click('help.action.pickThirdCorner')],
  arcCenter: [
    click('help.action.centerPoint'),
    type('help.action.enterXY'),
    duplicateLast,
  ],
  arcStart: [click('help.action.setStart'), type('help.action.enterXY')],
  arcEnd: [click('help.action.endPoint'), type('help.action.enterRadiusAngle')],
  arcThreeFirst: [click('help.action.firstPoint'), type('help.action.enterXY')],
  arcThreeSecond: [click('help.action.secondPoint')],
  arcThreeThird: [click('help.action.endPoint')],
  arcTangentStart: [click('help.action.setStart'), type('help.action.enterXY')],
  arcTangentDirection: [click('help.action.setDirection')],
  arcTangentEnd: [click('help.action.endPoint')],
  trim: [
    click('help.action.removeInterval'),
    // Message line only: the static shortcuts dialog has no room for
    // another row at 1280x720 (de).
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.selectBoundary',
      contextual: true,
    },
    {
      modifiers: ['copy'],
      gesture: 'click',
      action: 'help.action.keepInterval',
    },
  ],
  relimit: [
    click('help.action.keepInterval'),
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.selectBoundary',
      contextual: true,
    },
    {
      modifiers: ['copy'],
      gesture: 'click',
      action: 'help.action.removeInterval',
    },
  ],
  cornerTrimFirst: [
    click('help.action.pickFirstLine'),
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.cornerInside',
    },
    { modifiers: ['copy'], gesture: 'click', action: 'help.action.noShorten' },
  ],
  cornerTrimSecond: [
    click('help.action.pickSecondLine'),
    { modifiers: ['copy'], gesture: 'click', action: 'help.action.noShorten' },
  ],
  split: [
    click('help.action.splitAt'),
    // Message line only: the static shortcuts dialog has no room for
    // another row at 1280x720 (de).
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.selectBoundary',
      contextual: true,
    },
    {
      modifiers: ['copy'],
      gesture: 'click',
      action: 'help.action.currentPen',
      contextual: true,
    },
  ],
  extend: [click('help.action.extendEnd')],
  extendBoundary: [
    {
      modifiers: ['copy'],
      gesture: 'click',
      action: 'help.action.extendBoundary',
    },
  ],
  filletFirst: [
    click('help.action.pickFirstLine'),
    type('help.action.enterRadius'),
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.cornerInside',
      contextual: true,
    },
  ],
  filletSecond: [
    click('help.action.pickSecondLine'),
    {
      modifiers: ['copy'],
      gesture: 'click',
      action: 'help.action.noTrim',
      contextual: true,
    },
  ],
  chamferFirst: [
    click('help.action.pickFirstLine'),
    type('help.action.enterDistance'),
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.cornerInside',
      contextual: true,
    },
  ],
  chamferSecond: [
    click('help.action.pickSecondLine'),
    {
      modifiers: ['copy'],
      gesture: 'click',
      action: 'help.action.noTrim',
      contextual: true,
    },
  ],
  angularChamferFirst: [
    click('help.action.pickFirstLine'),
    type('help.action.enterDistanceAngle'),
  ],
  angularChamferSecond: [
    click('help.action.pickSecondLine'),
    {
      modifiers: ['copy'],
      gesture: 'click',
      action: 'help.action.noTrim',
      contextual: true,
    },
  ],
  moveBase: [
    click('help.action.setBase'),
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.selectObjects',
    },
  ],
  moveTarget: [
    click('help.action.setDestination'),
    type('help.action.enterXY'),
    copyClick(),
  ],
  movePointDelta: [type('help.action.enterXY'), click('help.action.setBase')],
  movePointTarget: [
    click('help.action.setDestination'),
    type('help.action.enterXY'),
  ],
  copyBase: [click('help.action.setBase')],
  copyTarget: [click('help.action.placeCopy'), type('help.action.enterXY')],
  rotateBase: [
    click('help.action.setBase'),
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.selectObjects',
      contextual: true,
    },
  ],
  rotateAngle: [
    click('help.action.setDirection'),
    type('help.action.enterAngle'),
    copyClick(),
  ],
  mirrorFirst: [
    click('help.action.setAxisStart'),
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.selectObjects',
      contextual: true,
    },
  ],
  mirrorSecond: [click('help.action.setAxisEnd'), copyClick()],
  scaleBase: [
    click('help.action.setAnchor'),
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.selectObjects',
      contextual: true,
    },
  ],
  scaleFactor: [
    type('help.action.enterFactor'),
    { modifiers: ['copy'], gesture: 'enter', action: 'help.action.copy' },
    click('help.action.referenceStart'),
  ],
  scaleRefEnd: [
    click('help.action.referenceEnd'),
    {
      modifiers: ['copy'],
      gesture: 'click',
      action: 'help.action.copy',
      contextual: true,
    },
  ],
  stretchBase: [
    click('help.action.setAnchor'),
    {
      modifiers: ['shift'],
      gesture: 'click',
      action: 'help.action.selectObjects',
      contextual: true,
    },
  ],
  stretchValues: [
    type('help.action.enterFactorAngle'),
    { modifiers: ['copy'], gesture: 'enter', action: 'help.action.copy' },
    click('help.action.referenceStart'),
  ],
  stretchRefEnd: [
    click('help.action.referenceEnd'),
    {
      modifiers: ['copy'],
      gesture: 'click',
      action: 'help.action.copy',
      contextual: true,
    },
  ],
  dimAutoFirst: [click('help.action.pickObject')],
  dimAutoSecond: [click('help.action.pickSecondLine')],
  dimFirst: [click('help.action.firstPoint')],
  dimSecond: [click('help.action.secondPoint')],
  dimPlace: [
    click('help.action.placeDimension'),
    type('help.action.enterDistance'),
  ],
  dimHorizontalBaselineBase: [click('help.action.setBase')],
  dimHorizontalBaselineNext: [
    click('help.action.setNext'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.finishDimensionChain',
    },
  ],
  dimVerticalBaselineBase: [click('help.action.setBase')],
  dimVerticalBaselineNext: [
    click('help.action.setNext'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.finishDimensionChain',
    },
  ],
  dimHorizontalChainBase: [click('help.action.firstPoint')],
  dimHorizontalChainNext: [
    click('help.action.setNext'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.finishDimensionChain',
    },
  ],
  dimVerticalChainBase: [click('help.action.firstPoint')],
  dimVerticalChainNext: [
    click('help.action.setNext'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.finishDimensionChain',
    },
  ],
  dimObliqueBaselineBase: [click('help.action.setBase')],
  dimObliqueBaselineNext: [
    click('help.action.setNext'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.finishDimensionChain',
    },
  ],
  dimPerpendicularBaselineBase: [click('help.action.pickBaselineLine')],
  dimPerpendicularBaselineNext: [
    click('help.action.setNext'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.finishDimensionChain',
    },
  ],
  dimObliqueChainBase: [click('help.action.firstPoint')],
  dimObliqueChainNext: [
    click('help.action.setNext'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.finishDimensionChain',
    },
  ],
  dimPerpendicularChainBase: [click('help.action.pickBaselineLine')],
  dimPerpendicularChainNext: [
    click('help.action.setNext'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.finishDimensionChain',
    },
  ],
  dimHorizontalOrdinateBase: [click('help.action.setBase')],
  dimHorizontalOrdinateNext: [
    click('help.action.setNext'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.finishDimensionChain',
      // Situational like the other dimension chains; the static shortcuts
      // dialog has no room for another row at 1280x720 de.
      contextual: true,
    },
  ],
  dimVerticalOrdinateBase: [click('help.action.setBase')],
  dimVerticalOrdinateNext: [
    click('help.action.setNext'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.finishDimensionChain',
      contextual: true,
    },
  ],
  dimPerpendicularOrdinateBase: [click('help.action.pickBaselineLine')],
  dimPerpendicularOrdinateNext: [
    click('help.action.setNext'),
    {
      modifiers: [],
      gesture: 'dblClick',
      action: 'help.action.finishDimensionChain',
      contextual: true,
    },
  ],
  dimRadial: [
    click('help.action.pickCircle'),
    { modifiers: [], gesture: 'tab', action: 'shortcuts.radialMode' },
  ],
  dimRadialPlace: [
    click('help.action.placeLeader'),
    { modifiers: [], gesture: 'tab', action: 'shortcuts.radialMode' },
  ],
  dimBalloonAnchor: [click('help.action.pickObject')],
  dimBalloonPlace: [click('help.action.placeDimension')],
  dimCenterLinePick: [click('help.action.pickCircle')],
  dimCenterLinePlace: [click('help.action.placeDimension')],
  dimArcLength: [click('help.action.pickArc')],
  dimArcLengthMid: [click('help.action.pickArcMid')],
  dimArcLengthEnd: [click('help.action.pickArcEnd')],
  dimArcLengthPlace: [
    click('help.action.placeDimensionArc'),
    type('help.action.enterDistance'),
  ],
  dimAngularFirst: [click('help.action.pickFirstLine')],
  dimAngularSecond: [click('help.action.pickSecondLine')],
  dimAngularPlace: [click('help.action.placeArc')],
  parallelFirst: [
    click('help.action.pickLineToDuplicate'),
    duplicateLastContextual,
  ],
  parallelSecond: [click('help.action.setParallelPosition')],
  midPointCenter: [
    click('help.action.centerPoint'),
    type('help.action.enterXY'),
    duplicateLastContextual,
  ],
  midPointEnd: [
    click('help.action.endPoint'),
    type('help.action.enterLengthAngle'),
  ],
  smartWallStart: [
    click('help.action.setStart'),
    type('help.action.enterThickness'),
  ],
  smartWallNext: [
    click('help.action.setNext'),
    type('help.action.enterLengthAngle'),
    { modifiers: [], gesture: 'shift', action: 'help.action.flipWall' },
  ],
};

export const HELP_STEPS = Object.keys(STEP_ITEMS) as HelpStep[];

/** Tool name of each step, for grouping in the shortcuts dialog. */
export const STEP_TOOL: Record<HelpStep, TranslationKey> = {
  selectTool: 'tools.select',
  selectLine: 'tools.selectLine',
  tracer: 'tools.tracer',
  selectPolygon: 'tools.selectPolygon',
  selectPolygonReady: 'tools.selectPolygon',
  selectPolygonAdditive: 'tools.selectPolygon',
  eyeDropperSource: 'tools.eyeDropper',
  eyeDropperTarget: 'tools.eyeDropper',
  measureFirst: 'tools.measure',
  measureSecond: 'tools.measure',
  textStep: 'tools.text',
  symbolStep: 'tools.symbol',
  zoomTool: 'tools.zoom',
  lineStart: 'tools.line',
  lineNext: 'tools.line',
  polylineNext: 'tools.polyline',
  polylineTangent: 'tools.polyline',
  rectStart: 'tools.rectangle',
  rectEnd: 'tools.rectangle',
  circleCenter: 'tools.circle',
  circleRadius: 'tools.circle',
  circleOppositeFirst: 'tools.circleOpposite',
  circleOppositeSecond: 'tools.circleOpposite',
  circleThreeFirst: 'tools.circle3Point',
  circleThreeSecond: 'tools.circle3Point',
  circleThreeThird: 'tools.circle3Point',
  circleTangentFirst: 'tools.circleTangent',
  circleTangentSecond: 'tools.circleTangent',
  ellipseCenterFirst: 'tools.ellipseCenter2Point',
  ellipseCenterSecond: 'tools.ellipseCenter2Point',
  ellipseCornerFirst: 'tools.ellipseOppositeCorner',
  ellipseCornerSecond: 'tools.ellipseOppositeCorner',
  ellipseCenter3First: 'tools.ellipseCenter3Point',
  ellipseCenter3Second: 'tools.ellipseCenter3Point',
  ellipseCenter3Third: 'tools.ellipseCenter3Point',
  ellipseCorner3First: 'tools.ellipseCorner3Point',
  ellipseCorner3Second: 'tools.ellipseCorner3Point',
  ellipseCorner3Third: 'tools.ellipseCorner3Point',
  polygonInscribedFirst: 'tools.polygonInscribed',
  polygonInscribedSecond: 'tools.polygonInscribed',
  polygonCircumscribedFirst: 'tools.polygonCircumscribed',
  polygonCircumscribedSecond: 'tools.polygonCircumscribed',
  parallelogramFirst: 'tools.parallelogram',
  parallelogramSecond: 'tools.parallelogram',
  parallelogramThird: 'tools.parallelogram',
  arcCenter: 'tools.arc',
  arcStart: 'tools.arc',
  arcEnd: 'tools.arc',
  arcThreeFirst: 'tools.arc',
  arcThreeSecond: 'tools.arc',
  arcThreeThird: 'tools.arc',
  arcTangentStart: 'tools.arc',
  arcTangentDirection: 'tools.arc',
  arcTangentEnd: 'tools.arc',
  trim: 'tools.trim',
  relimit: 'tools.relimit',
  cornerTrimFirst: 'tools.cornerTrim',
  cornerTrimSecond: 'tools.cornerTrim',
  split: 'tools.split',
  extend: 'tools.extend',
  extendBoundary: 'tools.extend',
  filletFirst: 'tools.fillet',
  filletSecond: 'tools.fillet',
  chamferFirst: 'tools.chamfer',
  chamferSecond: 'tools.chamfer',
  angularChamferFirst: 'tools.chamferAngular',
  angularChamferSecond: 'tools.chamferAngular',
  moveBase: 'tools.move',
  moveTarget: 'tools.move',
  movePointDelta: 'tools.move',
  movePointTarget: 'tools.move',
  copyBase: 'tools.copy',
  copyTarget: 'tools.copy',
  rotateBase: 'tools.rotate',
  rotateAngle: 'tools.rotate',
  mirrorFirst: 'tools.mirror',
  mirrorSecond: 'tools.mirror',
  scaleBase: 'tools.scale',
  scaleFactor: 'tools.scale',
  scaleRefEnd: 'tools.scale',
  stretchBase: 'tools.stretch',
  stretchValues: 'tools.stretch',
  stretchRefEnd: 'tools.stretch',
  dimAutoFirst: 'tools.dimensionAuto',
  dimAutoSecond: 'tools.dimensionAuto',
  dimFirst: 'tools.dimensionLinear',
  dimSecond: 'tools.dimensionLinear',
  dimPlace: 'tools.dimensionLinear',
  dimHorizontalBaselineBase: 'tools.dimensionHorizontalBaseline',
  dimHorizontalBaselineNext: 'tools.dimensionHorizontalBaseline',
  dimVerticalBaselineBase: 'tools.dimensionVerticalBaseline',
  dimVerticalBaselineNext: 'tools.dimensionVerticalBaseline',
  dimHorizontalChainBase: 'tools.dimensionHorizontalChain',
  dimHorizontalChainNext: 'tools.dimensionHorizontalChain',
  dimVerticalChainBase: 'tools.dimensionVerticalChain',
  dimVerticalChainNext: 'tools.dimensionVerticalChain',
  dimObliqueBaselineBase: 'tools.dimensionObliqueBaseline',
  dimObliqueBaselineNext: 'tools.dimensionObliqueBaseline',
  dimPerpendicularBaselineBase: 'tools.dimensionPerpendicularBaseline',
  dimPerpendicularBaselineNext: 'tools.dimensionPerpendicularBaseline',
  dimObliqueChainBase: 'tools.dimensionObliqueChain',
  dimObliqueChainNext: 'tools.dimensionObliqueChain',
  dimPerpendicularChainBase: 'tools.dimensionPerpendicularChain',
  dimPerpendicularChainNext: 'tools.dimensionPerpendicularChain',
  dimHorizontalOrdinateBase: 'tools.dimensionHorizontalOrdinate',
  dimHorizontalOrdinateNext: 'tools.dimensionHorizontalOrdinate',
  dimVerticalOrdinateBase: 'tools.dimensionVerticalOrdinate',
  dimVerticalOrdinateNext: 'tools.dimensionVerticalOrdinate',
  dimPerpendicularOrdinateBase: 'tools.dimensionPerpendicularOrdinate',
  dimPerpendicularOrdinateNext: 'tools.dimensionPerpendicularOrdinate',
  dimRadial: 'tools.dimensionRadial',
  dimRadialPlace: 'tools.dimensionRadial',
  dimBalloonAnchor: 'tools.dimensionBalloon',
  dimBalloonPlace: 'tools.dimensionBalloon',
  dimCenterLinePick: 'tools.dimensionCenterLine',
  dimCenterLinePlace: 'tools.dimensionCenterLine',
  dimArcLength: 'tools.dimensionArcLength',
  dimArcLengthMid: 'tools.dimensionArcLength',
  dimArcLengthEnd: 'tools.dimensionArcLength',
  dimArcLengthPlace: 'tools.dimensionArcLength',
  dimAngularFirst: 'tools.dimensionAngular',
  dimAngularSecond: 'tools.dimensionAngular',
  dimAngularPlace: 'tools.dimensionAngular',
  parallelFirst: 'tools.parallelLine',
  parallelSecond: 'tools.parallelLine',
  midPointCenter: 'tools.midPointLine',
  midPointEnd: 'tools.midPointLine',
  smartWallStart: 'tools.smartWall',
  smartWallNext: 'tools.smartWall',
};

/**
 * Tool gestures worth listing in the reference: those that need a modifier, and
 * double-click. Plain clicks and typing are already shown live in the message line.
 */
export function toolReferenceItems(): {
  tool: TranslationKey;
  item: HelpItem;
}[] {
  const seen = new Set<string>();
  const result: { tool: TranslationKey; item: HelpItem }[] = [];
  for (const step of HELP_STEPS) {
    for (const item of STEP_ITEMS[step]) {
      // Tab (radius/diameter) is already listed under input fields.
      const special =
        !item.contextual &&
        (item.modifiers.length > 0 ||
          item.gesture === 'dblClick' ||
          item.gesture === 'shift');
      const key = `${STEP_TOOL[step]}|${item.modifiers.join('+')}|${item.gesture}|${item.action}`;
      if (!special || seen.has(key)) continue;
      seen.add(key);
      result.push({ tool: STEP_TOOL[step], item });
    }
  }
  return result;
}

/** Items for the message line while a tool waits for its next step. */
export function stepHint(
  step: HelpStep,
  options: { hasLastEntity: boolean } = { hasLastEntity: true },
): readonly HelpItem[] {
  return STEP_ITEMS[step].filter(
    (item) => !item.needsLastEntity || options.hasLastEntity,
  );
}

/** Items for the message line (at most three) in the given pointer context. */
export function hintFor(
  context: HoverContext,
  options: { editable: boolean },
): HelpItem[] {
  return ITEMS[context].filter(
    (item) => !item.needsEditable || options.editable,
  );
}

/** Every item of a context, for the reference dialog. */
export function allHelpItems(context: HoverContext): readonly HelpItem[] {
  return ITEMS[context];
}

/** Key labels of the modifiers, in the same English spelling as the shortcuts dialog. */
export function modifierKeys(item: HelpItem): string[] {
  const labels = {
    shift: 'Shift',
    copy: 'Ctrl/Alt',
    space: 'Space',
    ctrl: 'Ctrl',
    alt: 'Alt',
  } as const;
  return item.modifiers.map((modifier) =>
    modifier === 'ctrl' && item.ctrlCmd ? 'Ctrl/Cmd' : labels[modifier],
  );
}

/**
 * Gestures that work in every tool, shown in the message line while their
 * modifier is held instead of repeating them in every context hint
 * (Spacebar pan, Graphite 13-4).
 */
export function globalHelpItems(): readonly HelpItem[] {
  return [{ modifiers: ['space'], gesture: 'drag', action: 'help.action.pan' }];
}

/** Stroke zoom (Graphite 13-3; SnapCAD macOS deviation): Shift+Ctrl on Windows, Shift+Cmd on macOS; help shows Ctrl/Cmd. */
export function strokeZoomHelpItems(): readonly HelpItem[] {
  return [
    {
      modifiers: ['shift', 'ctrl'],
      ctrlCmd: true,
      gesture: 'drag',
      action: 'help.action.strokeZoom',
    },
  ];
}

/** Gestures that are keys and therefore shown as a key cap. */
export function isKeyGesture(gesture: HelpGesture): boolean {
  return (
    gesture === 'delete' ||
    gesture === 'enter' ||
    gesture === 'tab' ||
    gesture === 'shift'
  );
}

/**
 * Highlight state per item: the items matching exactly the held modifiers are
 * `active`, the others `dim`. Without held modifiers, or when nothing matches,
 * everything stays `normal`.
 */
export function highlightStates(
  items: readonly HelpItem[],
  held: HeldModifiers,
): Array<'active' | 'dim' | 'normal'> {
  const copy = held.ctrl || held.alt;
  const matches = items.map((item) => {
    const copyMatches = item.modifiers.includes('copy') === copy;
    return item.modifiers.includes('shift') === held.shift && copyMatches;
  });
  if ((!held.shift && !copy) || !matches.some(Boolean))
    return items.map(() => 'normal');
  return matches.map((match) => (match ? 'active' : 'dim'));
}

/** Plain text of a hint, for tests and assistive text. */
export function formatHint(
  items: readonly HelpItem[],
  translate: (key: TranslationKey) => string,
): string {
  return items
    .map((item) => {
      const gesture = translate(
        `help.gesture.${item.gesture}` as TranslationKey,
      );
      const keys = [...modifierKeys(item), gesture].join('+');
      return `${keys}: ${translate(item.action)}`;
    })
    .join(' · ');
}
