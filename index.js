// @goldeneggs/markup — Pure Vue 3 collaborative annotation & markup library
import AnnotateControls from './components/AnnotateControls.vue'
import BarSlider from './components/BarSlider.vue'
import DrawSurface from './components/DrawSurface.vue'
import MarkupCanvas from './components/MarkupCanvas.vue'
import MarkupToolbar from './components/MarkupToolbar.vue'
import MorphBar from './components/MorphBar.vue'
import PeerCursors from './components/PeerCursors.vue'
import PenIcon from './components/PenIcon.vue'
import StrokeAuthorPill from './components/StrokeAuthorPill.vue'
import TextNotesLayer from './components/TextNotesLayer.vue'

export {
  AnnotateControls,
  BarSlider,
  DrawSurface,
  MarkupCanvas,
  MarkupToolbar,
  MorphBar,
  PeerCursors,
  PenIcon,
  StrokeAuthorPill,
  TextNotesLayer,
}

export {
  buildHitEntry,
  centerlinePath,
  distSqPointToSegment,
  dotRadius,
  eraseLayers,
  ERASER_SIZES,
  getStroke,
  getSvgPathFromStroke,
  NARROW_PEN_IDS,
  nearestPresetIndex,
  nextId,
  OPACITY_PRESETS,
  PEN_BY_ID,
  pencilEffectiveOpacity,
  PENS,
  pointHitsEntry,
  polylinePath,
  rekeyStrokes,
  runPoints,
  segmentsIntersect,
  SIZE_LABELS,
  stepPresetSize,
  strokeHitsSegment,
  strokePath,
  toSvg,
} from './engine/index.js'

export {
  adaptColorForTheme,
  adaptStrokeForTheme,
  colorOf,
  DARK_INK,
  IMAGE_SWATCHES,
  isPaleHex,
  LIGHT_INK,
  parseHexRgb,
  PEOPLE_COLORS,
  SITE_SWATCHES_DARK,
  SITE_SWATCHES_LIGHT,
} from './utils/colors.js'

export { captureAnchor, resolveStrokePoints } from './utils/anchors.js'
export { clusters, formatShortTime, inkCount, isTextStroke, layerColor } from './utils/clusters.js'
export { useDrawing } from './utils/useDrawing.js'

const COMPONENTS = {
  AnnotateControls,
  BarSlider,
  DrawSurface,
  MarkupCanvas,
  MarkupToolbar,
  MorphBar,
  PeerCursors,
  PenIcon,
  StrokeAuthorPill,
  TextNotesLayer,
}

export const GeMarkup = {
  install(app) {
    for (const [name, comp] of Object.entries(COMPONENTS)) {
      app.component(name, comp)
    }
  },
}

export default GeMarkup
