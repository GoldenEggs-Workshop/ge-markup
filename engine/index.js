export {
  ERASER_SIZES,
  NARROW_PEN_IDS,
  nearestPresetIndex,
  OPACITY_PRESETS,
  PEN_BY_ID,
  PENS,
  SIZE_LABELS,
  stepPresetSize,
} from './pens.js'
export { getStroke, simplifyPoints, stabilizePoints } from './freehand.js'
export {
  buildHitEntry,
  centerlinePath,
  distSqPointToSegment,
  dotRadius,
  eraseLayers,
  getSvgPathFromStroke,
  highlighterStampMetrics,
  nextId,
  pencilEffectiveOpacity,
  pointHitsEntry,
  polylinePath,
  rekeyStrokes,
  runPoints,
  segmentsIntersect,
  strokeAvgTilt,
  strokeHitsSegment,
  strokePath,
} from './geometry.js'
export { toSvg } from './serialize.js'
