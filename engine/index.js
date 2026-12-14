export { NARROW_PEN_IDS, PEN_BY_ID, PENS } from './pens.js'
export { getStroke } from './freehand.js'
export {
  buildHitEntry,
  distSqPointToSegment,
  dotRadius,
  eraseLayers,
  getSvgPathFromStroke,
  nextId,
  pointHitsEntry,
  polylinePath,
  rekeyStrokes,
  runPoints,
  strokePath,
} from './geometry.js'
export { toSvg } from './serialize.js'
