<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  centerlinePath,
  dotRadius,
  eraseLayers,
  highlighterStampMetrics,
  nextId,
  PEN_BY_ID,
  polylinePath,
  runPoints,
  strokeAvgTilt,
  strokeHitsSegment,
  strokePath,
} from '../engine/index.js'
import { isPaleHex } from '../utils/colors.js'
import { createStrokeFilter } from '../utils/oneEuro.js'
import {
  compositeGrainRect,
  drawPencilHoverPreview,
  drawPencilStrokeBuffered,
  midpointPoint,
  safeCanvasDpr,
  stampRawQuad,
  stampRawSegment,
} from '../utils/pencilCanvas.js'

const props = defineProps({
  strokes: { type: Array, default: () => [] },
  board: { type: Object, required: true }, // { w, h }
  background: { type: String, default: 'transparent' },
  tool: {
    type: Object,
    default: () => ({ kind: 'pen', pen: 'pen', color: '#111111', size: 5, opacity: 1 }),
  },
  showBrushCursor: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false },
  theme: { type: String, default: 'light' },
})

const emit = defineEmits(['commit', 'erase', 'live', 'cursor', 'stylus', 'interact'])

const TILT_START_DEG = 50
const TILT_FULL_DEG = 72
const PENCIL_HOVER_BOX = 104

const uid = `gm${Math.random().toString(36).slice(2, 9)}`
const surfaceEl = ref(null)
const pencilCanvasEl = ref(null)
const livePencilCanvasEl = ref(null)
const pencilHoverCanvasEl = ref(null)
const svgEl = ref(null)
const livePathEl = ref(null)
const liveDotEl = ref(null)
const liveHiDotEl = ref(null)
const cursorGroupEl = ref(null)
const cursorTransformEl = ref(null)
const cursorOuterEl = ref(null)
const cursorInnerEl = ref(null)
const cursorHiOuterEl = ref(null)
const cursorHiInnerEl = ref(null)
const cursorCrossOuterEl = ref(null)
const cursorCrossInnerEl = ref(null)

const sawPen = ref(false)

// Per-stroke WeakMap caches keyed by immutable points array (stays warm even after theme color adaptation).
const pathCache = new WeakMap()
const boundsCache = new WeakMap()

function cachedStrokePath(st) {
  const pts = st?.points
  if (!Array.isArray(pts)) return ''
  const prev = pathCache.get(pts)
  if (prev && prev.pen === st.pen && prev.size === st.size) return prev.d
  const preset = PEN_BY_ID[st.pen] || PEN_BY_ID.pen
  const d =
    preset.renderKind === 'stroke'
      ? centerlinePath(pts, { sharpCorners: preset.id === 'highlighter' })
      : strokePath(st.pen, st.size || 4, pts, true, st.shape)
  pathCache.set(pts, { pen: st.pen, size: st.size, d })
  return d
}

function cachedStrokeBounds(st) {
  const pts = st?.points
  if (!Array.isArray(pts) || !pts.length) return null
  const prev = boundsCache.get(pts)
  if (prev && prev.size === st.size) return prev.b
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0]
    const y = pts[i][1]
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  const tiltPad = st.pen === 'pencil' ? strokeAvgTilt(st) * 12 : 0
  const half = (st.size || 4) * 0.5 + tiltPad
  const b = { minX: minX - half, minY: minY - half, maxX: maxX + half, maxY: maxY + half }
  boundsCache.set(pts, { size: st.size, b })
  return b
}

// Direct DOM element map for zero-re-render 120fps SVG eraser hover & drag dimming
const strokeElMap = new Map()
function bindStrokeEl(id, el) {
  if (el) strokeElMap.set(id, el)
  else strokeElMap.delete(id)
}

// Non-reactive hot-path state (zero Vue re-renders at 120Hz hover / drawing / erasing!)
let drawingNow = false
let erasingNow = false
let lastErasePt = null
const erasingIdSet = new Set()
let hoverEraseId = null
let hoverEraseRaf = 0
let pointsBuf = []
let activePointer = null
let activePointerType = ''
let lastActiveTs = 0
let strokeStartTs = 0
let penZeroFrames = 0
let lastHandledMoveEv = null
let windowMoveBound = false
let lastPenTs = 0
let straight = null
let realPressure = false
let liveRaf = 0
let liveDirty = false
let pencilCarry = 0
let pencilStampedCount = 0
let pencilLastMid = null
let pencilFullRedrawLive = false
let lastRawClientX = 0
let lastRawClientY = 0
let lastRawTs = 0
let recentRawPts = []
let hiCursorDeg = 0
let hiHasMoved = false
let lastLiveTs = 0
let lastCursorTs = 0
let lastStylusTs = 0
let lastHoverX = -9999
let lastHoverY = -9999
let lastHoverTilt = 0
let lastHoverAzimuth = null
let cursorVisible = false
let pencilHoverVisible = false
let cachedMetric = null
let canvasDpr = 1
let canvasW = 0
let canvasH = 0
let rawPencilCanvas = null
let rawPencilCtx = null
let renderedPencils = [] // [{ id, color }] currently painted on main pencil canvas (O(1) incremental commits!)
let renderedTheme = ''
const strokeFilter = createStrokeFilter({ minCutoff: 3.8, beta: 0.16, dCutoff: 3.0 })

function refreshMetric() {
  const el = surfaceEl.value || svgEl.value
  if (!el || !props.board?.w || !props.board?.h) {
    cachedMetric = null
    return null
  }
  const rect = el.getBoundingClientRect()
  const scale = Math.min(rect.width / props.board.w, rect.height / props.board.h) || 1
  const offsetX = (rect.width - props.board.w * scale) / 2
  const offsetY = (rect.height - props.board.h * scale) / 2
  cachedMetric = { left: rect.left, top: rect.top, scale, offsetX, offsetY }
  return cachedMetric
}

function invalidateMetric() {
  cachedMetric = null
}

function toBoard(clientX, clientY) {
  const m = cachedMetric || refreshMetric()
  if (!m) return { x: 0, y: 0 }
  return {
    x: (clientX - m.left - m.offsetX) / m.scale,
    y: (clientY - m.top - m.offsetY) / m.scale,
  }
}

function ignoreEvent(e) {
  if (props.disabled) return true
  if (e.pointerType === 'pen') {
    // Only refresh palm-rejection cooldown on real stylus contact (not mid-air hover),
    // so hovering or tapping tools with Apple Pencil never silently blocks a subsequent finger stroke.
    if (e.type === 'pointerdown' || e.buttons > 0 || (typeof e.pressure === 'number' && e.pressure > 0)) {
      lastPenTs = Date.now()
    }
    if (!sawPen.value) sawPen.value = true
    return false
  }
  // Always reject accidental palm/finger touches while Apple Pencil is touching; short 450ms post-lift guard.
  if (e.pointerType === 'touch') {
    if (activePointer !== null && activePointerType === 'pen') return true
    return Date.now() - lastPenTs < 450
  }
  return false
}

// Read stylus tilt (0..90 deg from vertical) & azimuth (radians) from BOTH Pointer Events Level 3
// (altitudeAngle / azimuthAngle — native Apple Pencil on iPadOS Safari, including hover!) and Level 2 (tiltX / tiltY).
function readTiltFromEvent(e) {
  if (!e) return { tiltDeg: 0, azimuth: null }
  let altTiltDeg = 0
  let hasAlt = false
  if (typeof e.altitudeAngle === 'number' && Number.isFinite(e.altitudeAngle)) {
    const fromVert = (Math.PI / 2 - e.altitudeAngle) * (180 / Math.PI)
    if (fromVert > 0.5 && fromVert <= 90) {
      altTiltDeg = fromVert
      hasAlt = true
    }
  }
  const tx = typeof e.tiltX === 'number' && Number.isFinite(e.tiltX) ? e.tiltX : 0
  const ty = typeof e.tiltY === 'number' && Number.isFinite(e.tiltY) ? e.tiltY : 0
  let xyTiltDeg = 0
  if (Math.abs(tx) > 0.5 || Math.abs(ty) > 0.5) {
    // True spherical angle from vertical (avoids Math.hypot diagonal overestimate on 40-degree normal writing posture)
    const rx = (Math.min(89.5, Math.abs(tx)) * Math.PI) / 180
    const ry = (Math.min(89.5, Math.abs(ty)) * Math.PI) / 180
    xyTiltDeg = (Math.atan(Math.hypot(Math.tan(rx), Math.tan(ry))) * 180) / Math.PI
  }
  const tiltDeg = hasAlt ? altTiltDeg : xyTiltDeg

  let azimuth = null
  if (tiltDeg > 1) {
    if (hasAlt && typeof e.azimuthAngle === 'number' && Number.isFinite(e.azimuthAngle)) {
      azimuth = e.azimuthAngle
    } else if (xyTiltDeg > 1) {
      azimuth = Math.atan2(ty, tx)
    }
  }
  return { tiltDeg, azimuth }
}

// Reconstruct chronologically-ordered 240Hz motion samples across ALL browsers (including iPadOS Safari 18.2+):
//   1. Drops Safari double-fired & boundary duplicate events from previous frames.
//   2. Drops stale previous-frame points that project backwards behind lastRawPt relative to parent event `e`.
//   3. Sorts by timeStamp when distinct, then verifies shortest forward chain from lastRawPt (fixing Safari
//      reversed/jumbled identical-timestamp coalesced batches -> ZERO 3x overdraw pencil beads while keeping full 240Hz!).
function getMotionSamples(e) {
  const raw = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null
  const batch = raw && raw.length ? raw : [e]

  const frameDx = e.clientX - lastRawClientX
  const frameDy = e.clientY - lastRawClientY
  const frameDist = Math.hypot(frameDx, frameDy)
  const ux = frameDist > 4 ? frameDx / frameDist : 0
  const uy = frameDist > 4 ? frameDy / frameDist : 0

  const deduped = []
  for (let i = 0; i < batch.length; i++) {
    const ev = batch[i]
    if (Math.hypot(ev.clientX - lastRawClientX, ev.clientY - lastRawClientY) < 0.25) continue
    let seen = false
    for (let j = 0; j < recentRawPts.length; j++) {
      if (Math.hypot(ev.clientX - recentRawPts[j].x, ev.clientY - recentRawPts[j].y) < 0.35) {
        seen = true
        break
      }
    }
    if (seen) continue
    for (let j = 0; j < deduped.length; j++) {
      if (Math.hypot(ev.clientX - deduped[j].clientX, ev.clientY - deduped[j].clientY) < 0.25) {
        seen = true
        break
      }
    }
    if (seen) continue
    // Reject impossible stale-frame points strictly behind lastRawPt along the frame displacement vector.
    if (frameDist > 4 && batch.length > 1) {
      const proj = (ev.clientX - lastRawClientX) * ux + (ev.clientY - lastRawClientY) * uy
      if (proj < -1.0) continue
    }
    deduped.push(ev)
  }

  // Never drop a genuinely moving pointer event if Safari coalesced filtering emptied the batch.
  if (deduped.length === 0) {
    return frameDist >= 0.4 ? [e] : []
  }
  if (deduped.length === 1) return deduped

  let minTs = Infinity
  let maxTs = -Infinity
  for (let i = 0; i < deduped.length; i++) {
    const t = deduped[i].timeStamp || 0
    if (t < minTs) minTs = t
    if (t > maxTs) maxTs = t
  }
  let list = deduped.slice()
  if (maxTs - minTs > 0.1) {
    list.sort((a, b) => (a.timeStamp || 0) - (b.timeStamp || 0))
  }

  const chainLen = (arr) => {
    let s = Math.hypot(arr[0].clientX - lastRawClientX, arr[0].clientY - lastRawClientY)
    for (let i = 1; i < arr.length; i++) {
      s += Math.hypot(arr[i].clientX - arr[i - 1].clientX, arr[i].clientY - arr[i - 1].clientY)
    }
    return s
  }
  const rev = list.slice().reverse()
  if (chainLen(rev) + 0.5 < chainLen(list)) list = rev

  // Detect any intra-batch reversal zigzag (jumbled Safari order) and re-chain via greedy nearest-neighbor from lastRawPt.
  let hasZigzag = false
  let px = lastRawClientX
  let py = lastRawClientY
  for (let i = 0; i < list.length - 1; i++) {
    const dx1 = list[i].clientX - px
    const dy1 = list[i].clientY - py
    const dx2 = list[i + 1].clientX - list[i].clientX
    const dy2 = list[i + 1].clientY - list[i].clientY
    const l1 = Math.hypot(dx1, dy1)
    const l2 = Math.hypot(dx2, dy2)
    if (l1 > 1 && l2 > 1 && (dx1 * dx2 + dy1 * dy2) / (l1 * l2) < -0.45) {
      hasZigzag = true
      break
    }
    px = list[i].clientX
    py = list[i].clientY
  }
  if (hasZigzag && list.length <= 12) {
    const rem = list.slice()
    const chained = []
    let cx = lastRawClientX
    let cy = lastRawClientY
    while (rem.length) {
      let bestI = 0
      let bestD = Infinity
      for (let i = 0; i < rem.length; i++) {
        const d = Math.hypot(rem[i].clientX - cx, rem[i].clientY - cy)
        if (d < bestD) {
          bestD = d
          bestI = i
        }
      }
      const next = rem.splice(bestI, 1)[0]
      chained.push(next)
      cx = next.clientX
      cy = next.clientY
    }
    list = chained
  }

  return list
}

// Shortest modulo-180 degree interpolation for symmetric chisel highlighter cursor rotation.
function lerpAngleDeg180(cur, target, factor) {
  const diff = ((((target - cur + 90) % 180) + 180) % 180) - 90
  return cur + diff * factor
}

// Extract normalized stylus pressure & tilt with parent-event fallback for Safari getCoalescedEvents() bug.
// Normal handwriting posture (<= 50 deg from vertical) produces tilt = 0; only > 50 deg engages side shading.
function extractStylus(ev, parentEv = null) {
  const src = ev || parentEv
  if (!src || (src.pointerType !== 'pen' && parentEv?.pointerType !== 'pen')) {
    return { isPen: false, hasRealPressure: false, pressure: 0.5, tilt: 0, tiltDeg: 0, azimuth: null }
  }
  const activeButtons = (ev?.buttons || 0) > 0 || (parentEv?.buttons || 0) > 0
  const evP = typeof ev?.pressure === 'number' && ev.pressure > 0 ? ev.pressure : 0
  const parentP = typeof parentEv?.pressure === 'number' && parentEv.pressure > 0 ? parentEv.pressure : 0
  const bestP = evP > 0 ? evP : parentP
  const rawP = bestP > 0 ? bestP : 0.5
  const hasRealPressure = activeButtons && bestP > 0 && rawP !== 0.5

  let { tiltDeg, azimuth } = readTiltFromEvent(ev)
  if (tiltDeg < 0.5 && parentEv && parentEv !== ev) {
    const parentTilt = readTiltFromEvent(parentEv)
    if (parentTilt.tiltDeg > tiltDeg) {
      tiltDeg = parentTilt.tiltDeg
      azimuth = parentTilt.azimuth
    }
  }
  const tilt =
    tiltDeg > TILT_START_DEG
      ? Math.min(1, Math.round(((tiltDeg - TILT_START_DEG) / (TILT_FULL_DEG - TILT_START_DEG)) * 100) / 100)
      : 0
  const azRounded = typeof azimuth === 'number' ? Math.round(azimuth * 100) / 100 : null
  return { isPen: true, hasRealPressure, pressure: rawP, tilt, tiltDeg: Math.round(tiltDeg), azimuth: azRounded }
}

function emitStylusThrottled(info) {
  const now = Date.now()
  if (now - lastStylusTs < 60) return
  lastStylusTs = now
  emit('stylus', info)
}

function makePoint(x, y, stylus) {
  // Strictly pencil-only tilt (>50 deg); pen, fineliner, and highlighter never carry tilt.
  if (props.tool.pen === 'pencil' && stylus.tilt > 0) {
    return stylus.azimuth !== null
      ? [x, y, stylus.pressure, stylus.tilt, stylus.azimuth]
      : [x, y, stylus.pressure, stylus.tilt]
  }
  return [x, y, stylus.pressure]
}

// Continuous two-buffer High-DPI Canvas 2D pencil layer (zero segment-boundary banding, 120fps!)
function ensurePencilBuffers() {
  const main = pencilCanvasEl.value
  const live = livePencilCanvasEl.value
  const w = Math.max(1, Math.round(props.board?.w || 0))
  const h = Math.max(1, Math.round(props.board?.h || 0))
  if (!main || !live || !w || !h) return null
  const dpr = safeCanvasDpr(w, h)
  const bw = Math.round(w * dpr)
  const bh = Math.round(h * dpr)
  if (!rawPencilCanvas && typeof document !== 'undefined') {
    rawPencilCanvas = document.createElement('canvas')
    rawPencilCtx = rawPencilCanvas.getContext('2d')
  }
  if (!rawPencilCanvas || !rawPencilCtx) return null
  if (
    main.width !== bw ||
    main.height !== bh ||
    live.width !== bw ||
    live.height !== bh ||
    rawPencilCanvas.width !== bw ||
    rawPencilCanvas.height !== bh ||
    canvasDpr !== dpr ||
    canvasW !== w ||
    canvasH !== h
  ) {
    main.width = bw
    main.height = bh
    live.width = bw
    live.height = bh
    rawPencilCanvas.width = bw
    rawPencilCanvas.height = bh
    canvasDpr = dpr
    canvasW = w
    canvasH = h
  }
  const mainCtx = main.getContext('2d')
  const liveCtx = live.getContext('2d')
  if (!mainCtx || !liveCtx) return null
  mainCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
  liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
  rawPencilCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return { main, mainCtx, live, liveCtx, raw: rawPencilCanvas, rawCtx: rawPencilCtx }
}

function collectPencilStrokes(list) {
  const out = []
  if (!Array.isArray(list)) return out
  for (let i = 0; i < list.length; i++) {
    const st = list[i]
    if (st && !st.erase && st.pen === 'pencil') out.push(st)
  }
  return out
}

function releasePencilBuffers() {
  if (pencilCanvasEl.value) {
    pencilCanvasEl.value.width = 0
    pencilCanvasEl.value.height = 0
  }
  if (livePencilCanvasEl.value) {
    livePencilCanvasEl.value.width = 0
    livePencilCanvasEl.value.height = 0
  }
  if (rawPencilCanvas) {
    rawPencilCanvas.width = 0
    rawPencilCanvas.height = 0
  }
  if (pencilHoverCanvasEl.value) {
    pencilHoverCanvasEl.value.width = 0
    pencilHoverCanvasEl.value.height = 0
  }
  canvasW = 0
  canvasH = 0
  canvasDpr = 0
  renderedPencils = []
}

function clearLivePencilBuffers() {
  if (!canvasW || !canvasH) return
  const buf = ensurePencilBuffers()
  if (!buf) return
  buf.rawCtx.clearRect(0, 0, canvasW, canvasH)
  buf.liveCtx.clearRect(0, 0, canvasW, canvasH)
}

function redrawPencilCanvas() {
  const pencils = collectPencilStrokes(props.strokes)
  if (!pencils.length) {
    if (props.disabled || (!canvasW && !canvasH)) {
      if (canvasW || canvasH) releasePencilBuffers()
      renderedPencils = []
      renderedTheme = props.theme
      return
    }
    const buf = ensurePencilBuffers()
    if (buf) {
      buf.mainCtx.clearRect(0, 0, canvasW, canvasH)
      buf.liveCtx.clearRect(0, 0, canvasW, canvasH)
      buf.rawCtx.clearRect(0, 0, canvasW, canvasH)
    }
    renderedPencils = []
    renderedTheme = props.theme
    return
  }
  const buf = ensurePencilBuffers()
  if (!buf) return
  buf.mainCtx.clearRect(0, 0, canvasW, canvasH)
  buf.liveCtx.clearRect(0, 0, canvasW, canvasH)
  const nextRendered = []
  for (let i = 0; i < pencils.length; i++) {
    const st = pencils[i]
    const scale = erasingIdSet.has(st.id) ? 0.16 : hoverEraseId === st.id ? 0.42 : 1
    drawPencilStrokeBuffered(buf.raw, buf.rawCtx, buf.live, buf.liveCtx, buf.mainCtx, canvasDpr, canvasW, canvasH, st, scale)
    nextRendered.push({ id: st.id, color: st.color || '#111111', points: st.points })
  }
  buf.liveCtx.clearRect(0, 0, canvasW, canvasH)
  buf.rawCtx.clearRect(0, 0, canvasW, canvasH)
  buf.mainCtx.globalAlpha = 1
  renderedPencils = nextRendered
  renderedTheme = props.theme
}

// O(1) incremental sync: skips redraw completely after our own live blit and appends new strokes without clearing!
function syncPencilCanvas() {
  const next = collectPencilStrokes(props.strokes)
  if (!next.length) {
    if (renderedPencils.length || (props.disabled && (canvasW || canvasH))) {
      redrawPencilCanvas()
    }
    return
  }
  const w = Math.max(1, Math.round(props.board?.w || 0))
  const h = Math.max(1, Math.round(props.board?.h || 0))
  const dpr = safeCanvasDpr(w, h)
  if (
    w !== canvasW ||
    h !== canvasH ||
    dpr !== canvasDpr ||
    props.theme !== renderedTheme ||
    erasingIdSet.size ||
    hoverEraseId !== null
  ) {
    redrawPencilCanvas()
    return
  }
  if (next.length < renderedPencils.length) {
    redrawPencilCanvas()
    return
  }
  for (let i = 0; i < renderedPencils.length; i++) {
    const cur = renderedPencils[i]
    const n = next[i]
    if (cur.id !== n.id || cur.color !== (n.color || '#111111') || cur.points !== n.points) {
      redrawPencilCanvas()
      return
    }
  }
  if (next.length === renderedPencils.length) return // 0.00ms! Already painted on main canvas!
  const buf = ensurePencilBuffers()
  if (!buf) return
  for (let i = renderedPencils.length; i < next.length; i++) {
    const st = next[i]
    drawPencilStrokeBuffered(buf.raw, buf.rawCtx, buf.live, buf.liveCtx, buf.mainCtx, canvasDpr, canvasW, canvasH, st, 1)
    renderedPencils.push({ id: st.id, color: st.color || '#111111', points: st.points })
  }
  buf.liveCtx.clearRect(0, 0, canvasW, canvasH)
  buf.rawCtx.clearRect(0, 0, canvasW, canvasH)
}

function hasPencilId(id) {
  const list = Array.isArray(props.strokes) ? props.strokes : []
  for (let i = 0; i < list.length; i++) {
    if (list[i]?.id === id) return list[i].pen === 'pencil'
  }
  return false
}

// Direct-DOM 120fps cursor updater (zero Vue re-renders while hovering Apple Pencil or mouse!)
const cursorEnabled = computed(() => !props.disabled && (props.showBrushCursor || sawPen.value))
const cursorOnDark = computed(() => {
  if (props.background && props.background !== 'transparent' && props.background !== 'checker') {
    return !isPaleHex(props.background)
  }
  return props.theme === 'dark'
})

function hidePencilHoverDom() {
  if (pencilHoverVisible && pencilHoverCanvasEl.value) {
    pencilHoverCanvasEl.value.style.opacity = '0'
    pencilHoverVisible = false
  }
}

function updateCursorDom(x, y, visible, tilt = 0, azimuth = null) {
  const grp = cursorGroupEl.value
  const isPencil = props.tool.kind === 'pen' && props.tool.pen === 'pencil'
  const isHighlighter = props.tool.kind === 'pen' && props.tool.pen === 'highlighter'
  const inBounds = visible && cursorEnabled.value && x >= 0 && y >= 0 && x <= props.board.w && y <= props.board.h

  // Pencil uses an authentic textured graphite hover preview dot (no wireframe circle/ellipse rings!).
  if (isPencil) {
    if (grp && cursorVisible) {
      grp.setAttribute('opacity', '0')
      cursorVisible = false
    }
    const hoverEl = pencilHoverCanvasEl.value
    // Match native Apple PencilKit: show textured graphite preview while hovering (and for mouse drag),
    // hide while physical Apple Pencil nib is actively touching glass so it never doubles live ink.
    const showPencilPreview = inBounds && !(drawingNow && activePointerType === 'pen')
    if (!hoverEl || !showPencilPreview) {
      hidePencilHoverDom()
      return
    }
    const m = cachedMetric || refreshMetric()
    if (!m) {
      hidePencilHoverDom()
      return
    }
    const elX = m.offsetX + x * m.scale
    const elY = m.offsetY + y * m.scale
    hoverEl.style.transform = `translate3d(${(elX - PENCIL_HOVER_BOX / 2).toFixed(1)}px, ${(elY - PENCIL_HOVER_BOX / 2).toFixed(1)}px, 0)`
    if (!pencilHoverVisible) {
      hoverEl.style.opacity = '1'
      pencilHoverVisible = true
    }
    const dpr = canvasDpr || safeCanvasDpr(props.board.w, props.board.h)
    drawPencilHoverPreview(hoverEl, PENCIL_HOVER_BOX, dpr, {
      color: props.tool.color || '#111111',
      size: props.tool.size || 3,
      opacity: props.tool.opacity ?? 0.92,
      tilt,
      azimuth,
      scale: m.scale,
      boardX: x,
      boardY: y,
    })
    return
  }

  hidePencilHoverDom()

  if (!grp) return
  if (!inBounds) {
    if (cursorVisible) {
      grp.setAttribute('opacity', '0')
      cursorVisible = false
    }
    return
  }
  if (!cursorVisible) {
    grp.setAttribute('opacity', '1')
    cursorVisible = true
  }

  if (isHighlighter) {
    // Chisel rounded-rectangle cursor for highlighter: strictly vertical (0 deg) by default,
    // dynamically rotating in real time while drawing to stay flush with the flat stroke end.
    const { w, h, rx } = highlighterStampMetrics(props.tool.size || 26)
    const xStr = (-w / 2).toFixed(1)
    const yStr = (-h / 2).toFixed(1)
    const wStr = w.toFixed(1)
    const hStr = h.toFixed(1)
    const rxStr = rx.toFixed(1)
    cursorTransformEl.value?.setAttribute(
      'transform',
      `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${hiCursorDeg.toFixed(1)})`,
    )
    if (cursorOuterEl.value) cursorOuterEl.value.style.display = 'none'
    if (cursorInnerEl.value) cursorInnerEl.value.style.display = 'none'
    if (cursorHiOuterEl.value) {
      cursorHiOuterEl.value.style.display = ''
      cursorHiOuterEl.value.setAttribute('x', xStr)
      cursorHiOuterEl.value.setAttribute('y', yStr)
      cursorHiOuterEl.value.setAttribute('width', wStr)
      cursorHiOuterEl.value.setAttribute('height', hStr)
      cursorHiOuterEl.value.setAttribute('rx', rxStr)
    }
    if (cursorHiInnerEl.value) {
      cursorHiInnerEl.value.style.display = ''
      cursorHiInnerEl.value.setAttribute('x', xStr)
      cursorHiInnerEl.value.setAttribute('y', yStr)
      cursorHiInnerEl.value.setAttribute('width', wStr)
      cursorHiInnerEl.value.setAttribute('height', hStr)
      cursorHiInnerEl.value.setAttribute('rx', rxStr)
      cursorHiInnerEl.value.setAttribute('fill', props.tool.color || '#fff01f')
    }
    return
  }

  if (cursorHiOuterEl.value) cursorHiOuterEl.value.style.display = 'none'
  if (cursorHiInnerEl.value) cursorHiInnerEl.value.style.display = 'none'
  if (cursorOuterEl.value) cursorOuterEl.value.style.display = ''
  if (cursorInnerEl.value) cursorInnerEl.value.style.display = ''

  const r = Math.max((props.tool.size || 5) / 2, 3.5)
  cursorTransformEl.value?.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`)
  const rStr = r.toFixed(1)
  if (cursorOuterEl.value) {
    cursorOuterEl.value.setAttribute('rx', rStr)
    cursorOuterEl.value.setAttribute('ry', rStr)
  }
  if (cursorInnerEl.value) {
    cursorInnerEl.value.setAttribute('rx', rStr)
    cursorInnerEl.value.setAttribute('ry', rStr)
    if (props.tool.kind === 'eraser') cursorInnerEl.value.setAttribute('stroke-dasharray', '3 2.5')
    else cursorInnerEl.value.removeAttribute('stroke-dasharray')
  }
  if (props.tool.kind === 'eraser') {
    const d = `M${(x - 3).toFixed(1)} ${y.toFixed(1)}h6M${x.toFixed(1)} ${(y - 3).toFixed(1)}v6`
    cursorCrossOuterEl.value?.setAttribute('d', d)
    cursorCrossInnerEl.value?.setAttribute('d', d)
  }
}

// Direct-DOM rAF-batched live stroke renderer (zero Vue re-renders during active stroke!)
function clearLiveDom() {
  if (liveRaf) {
    cancelAnimationFrame(liveRaf)
    liveRaf = 0
  }
  liveDirty = false
  if (livePathEl.value) {
    livePathEl.value.setAttribute('d', '')
    livePathEl.value.setAttribute('stroke', 'none')
    livePathEl.value.setAttribute('fill', 'none')
  }
  liveDotEl.value?.setAttribute('r', '0')
  if (liveHiDotEl.value) {
    liveHiDotEl.value.setAttribute('width', '0')
    liveHiDotEl.value.setAttribute('height', '0')
  }
}

function renderLiveDom() {
  liveRaf = 0
  if (!liveDirty || !drawingNow || props.tool.kind !== 'pen' || !pointsBuf.length) return
  liveDirty = false
  const preset = PEN_BY_ID[props.tool.pen] || PEN_BY_ID.pen
  const size = props.tool.size || preset.defaultSize
  const color = props.tool.color || '#111111'

  // Pencil renders continuously onto offscreen raw buffer via smooth Quadratic Bezier spans + dirty-rect Retina grain!
  if (preset.texture === 'graphite') {
    const buf = ensurePencilBuffers()
    if (!buf) return
    const opts = {
      color,
      size,
      opacity: props.tool.opacity ?? preset.defaultOpacity,
      simulatePressure: !realPressure,
    }
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    const expand = (r) => {
      if (r.empty) return
      if (r.minX < minX) minX = r.minX
      if (r.minY < minY) minY = r.minY
      if (r.maxX > maxX) maxX = r.maxX
      if (r.maxY > maxY) maxY = r.maxY
    }

    if (pencilFullRedrawLive) {
      pencilFullRedrawLive = false
      buf.rawCtx.clearRect(0, 0, canvasW, canvasH)
      buf.liveCtx.clearRect(0, 0, canvasW, canvasH)
      pencilCarry = 0
      pencilLastMid = null
      if (pointsBuf.length === 1) {
        const dot = stampRawSegment(buf.rawCtx, pointsBuf[0], pointsBuf[0], opts, 0)
        pencilCarry = dot.carry
        expand(dot)
      } else if (pointsBuf.length === 2) {
        const dot = stampRawSegment(buf.rawCtx, pointsBuf[0], pointsBuf[0], opts, 0)
        expand(dot)
        const res = stampRawSegment(buf.rawCtx, pointsBuf[0], pointsBuf[1], opts, dot.carry)
        pencilCarry = res.carry
        expand(res)
      } else {
        const dot = stampRawSegment(buf.rawCtx, pointsBuf[0], pointsBuf[0], opts, 0)
        expand(dot)
        let prevMid = midpointPoint(pointsBuf[0], pointsBuf[1])
        let res = stampRawSegment(buf.rawCtx, pointsBuf[0], prevMid, opts, dot.carry)
        let carry = res.carry
        expand(res)
        for (let i = 1; i < pointsBuf.length - 1; i++) {
          const nextMid = midpointPoint(pointsBuf[i], pointsBuf[i + 1])
          res = stampRawQuad(buf.rawCtx, prevMid, pointsBuf[i], nextMid, opts, carry)
          carry = res.carry
          expand(res)
          prevMid = nextMid
        }
        res = stampRawSegment(buf.rawCtx, prevMid, pointsBuf[pointsBuf.length - 1], opts, carry)
        pencilCarry = res.carry
        pencilLastMid = null
        expand(res)
      }
      pencilStampedCount = pointsBuf.length
      if (minX !== Infinity) {
        compositeGrainRect(buf.raw, buf.liveCtx, canvasDpr, canvasW, canvasH, minX, minY, maxX, maxY, 1)
      }
      return
    }

    if (pencilStampedCount === 0) {
      buf.rawCtx.clearRect(0, 0, canvasW, canvasH)
      buf.liveCtx.clearRect(0, 0, canvasW, canvasH)
      const dot = stampRawSegment(buf.rawCtx, pointsBuf[0], pointsBuf[0], opts, 0)
      pencilCarry = dot.carry
      pencilLastMid = null
      expand(dot)
      pencilStampedCount = 1
    }
    while (pencilStampedCount < pointsBuf.length) {
      const idx = pencilStampedCount
      if (idx === 1) {
        const m0 = midpointPoint(pointsBuf[0], pointsBuf[1])
        const res = stampRawSegment(buf.rawCtx, pointsBuf[0], m0, opts, pencilCarry)
        pencilCarry = res.carry
        pencilLastMid = m0
        expand(res)
      } else {
        const nextMid = midpointPoint(pointsBuf[idx - 1], pointsBuf[idx])
        const res = stampRawQuad(buf.rawCtx, pencilLastMid || pointsBuf[idx - 2], pointsBuf[idx - 1], nextMid, opts, pencilCarry)
        pencilCarry = res.carry
        pencilLastMid = nextMid
        expand(res)
      }
      pencilStampedCount++
    }
    if (minX !== Infinity) {
      compositeGrainRect(buf.raw, buf.liveCtx, canvasDpr, canvasW, canvasH, minX, minY, maxX, maxY, 1)
    }
    return
  }

  const rawOpacity = props.tool.opacity ?? preset.defaultOpacity
  const isMultiply = preset.blend === 'multiply'
  const darkBlend = isMultiply && cursorOnDark.value
  const opacity = String(darkBlend ? Math.round(rawOpacity * 0.65 * 100) / 100 : rawOpacity)
  const blend = isMultiply ? (darkBlend ? 'screen' : 'multiply') : ''
  const pathNode = livePathEl.value
  const dotNode = liveDotEl.value
  const hiDotNode = liveHiDotEl.value

  // Uniform-width pens (fineliner & highlighter) render as C1-smooth Quadratic Bezier centerlines.
  if (preset.renderKind === 'stroke') {
    const isHighlighter = preset.id === 'highlighter'
    const d = centerlinePath(pointsBuf, { sharpCorners: isHighlighter })
    if (d && pathNode) {
      pathNode.setAttribute('d', d)
      pathNode.setAttribute('fill', 'none')
      pathNode.setAttribute('stroke', color)
      pathNode.setAttribute('stroke-width', String(size))
      pathNode.setAttribute('stroke-opacity', opacity)
      pathNode.setAttribute('stroke-linecap', preset.linecap || 'round')
      pathNode.setAttribute('stroke-linejoin', preset.linejoin || 'round')
      if (preset.miterlimit) pathNode.setAttribute('stroke-miterlimit', String(preset.miterlimit))
      else pathNode.removeAttribute('stroke-miterlimit')
      pathNode.style.mixBlendMode = blend
      dotNode?.setAttribute('r', '0')
      if (hiDotNode) {
        hiDotNode.setAttribute('width', '0')
        hiDotNode.setAttribute('height', '0')
      }
    } else if (isHighlighter && hiDotNode && pointsBuf.length) {
      pathNode?.setAttribute('d', '')
      dotNode?.setAttribute('r', '0')
      const { w, h, rx } = highlighterStampMetrics(size)
      hiDotNode.setAttribute('x', String(pointsBuf[0][0] - w / 2))
      hiDotNode.setAttribute('y', String(pointsBuf[0][1] - h / 2))
      hiDotNode.setAttribute('width', String(w))
      hiDotNode.setAttribute('height', String(h))
      hiDotNode.setAttribute('rx', String(rx))
      hiDotNode.setAttribute('fill', color)
      hiDotNode.setAttribute('fill-opacity', opacity)
      hiDotNode.style.mixBlendMode = blend
    } else if (dotNode && pointsBuf.length) {
      pathNode?.setAttribute('d', '')
      if (hiDotNode) {
        hiDotNode.setAttribute('width', '0')
        hiDotNode.setAttribute('height', '0')
      }
      dotNode.setAttribute('cx', String(pointsBuf[0][0]))
      dotNode.setAttribute('cy', String(pointsBuf[0][1]))
      dotNode.setAttribute('r', String(dotRadius(size)))
      dotNode.setAttribute('fill', color)
      dotNode.setAttribute('fill-opacity', opacity)
      dotNode.style.mixBlendMode = blend
    }
    return
  }

  // Variable-width pressure pen renders as a single closed Quadratic Bezier contour.
  const shape = {
    ...(props.tool.shape || {}),
    simulatePressure: preset.ignorePressure ? false : !realPressure,
  }
  const d = strokePath(preset.id, size, pointsBuf, false, shape)
  if (d && pathNode) {
    pathNode.setAttribute('d', d)
    pathNode.setAttribute('stroke', 'none')
    pathNode.setAttribute('fill', color)
    pathNode.setAttribute('fill-opacity', opacity)
    pathNode.style.mixBlendMode = blend
    dotNode?.setAttribute('r', '0')
    if (hiDotNode) {
      hiDotNode.setAttribute('width', '0')
      hiDotNode.setAttribute('height', '0')
    }
  } else if (dotNode && pointsBuf.length) {
    pathNode?.setAttribute('d', '')
    if (hiDotNode) {
      hiDotNode.setAttribute('width', '0')
      hiDotNode.setAttribute('height', '0')
    }
    dotNode.setAttribute('cx', String(pointsBuf[0][0]))
    dotNode.setAttribute('cy', String(pointsBuf[0][1]))
    dotNode.setAttribute('r', String(dotRadius(size)))
    dotNode.setAttribute('fill', color)
    dotNode.setAttribute('fill-opacity', opacity)
    dotNode.style.mixBlendMode = blend
  }
}

function scheduleLiveDom() {
  liveDirty = true
  if (!liveRaf) liveRaf = requestAnimationFrame(renderLiveDom)
}

function buildStroke(pts, id = nextId()) {
  const preset = PEN_BY_ID[props.tool.pen] || PEN_BY_ID.pen
  return {
    id,
    pen: preset.id,
    color: props.tool.color || '#111111',
    size: props.tool.size || preset.defaultSize,
    opacity: props.tool.opacity ?? preset.defaultOpacity,
    points: pts,
    shape: {
      ...(props.tool.shape || {}),
      simulatePressure: preset.ignorePressure ? false : !realPressure,
    },
  }
}

function emitLiveThrottled(pts) {
  if (props.tool.kind === 'eraser' || !pts.length) return
  const now = Date.now()
  if (now - lastLiveTs < 60) return
  lastLiveTs = now
  emit('live', buildStroke(pts.slice(), 0))
}

function emitCursorThrottled(x, y, active) {
  const now = Date.now()
  if (now - lastCursorTs < 60) return
  lastCursorTs = now
  emit('cursor', {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    active,
  })
}

function setHoverEraseDom(nextId) {
  if (hoverEraseId === nextId) return
  const prevId = hoverEraseId
  let needCanvas = false
  if (prevId !== null && !erasingIdSet.has(prevId)) {
    const prevEl = strokeElMap.get(prevId)
    if (prevEl) prevEl.style.opacity = ''
    else if (hasPencilId(prevId)) needCanvas = true
  }
  hoverEraseId = nextId
  if (nextId !== null && !erasingIdSet.has(nextId)) {
    const nextEl = strokeElMap.get(nextId)
    if (nextEl) nextEl.style.opacity = '0.42'
    else if (hasPencilId(nextId)) needCanvas = true
  }
  if (needCanvas) redrawPencilCanvas()
}

function clearEraseVisuals() {
  if (hoverEraseRaf) {
    cancelAnimationFrame(hoverEraseRaf)
    hoverEraseRaf = 0
  }
  const hadPencil = (hoverEraseId !== null && hasPencilId(hoverEraseId)) || [...erasingIdSet].some(hasPencilId)
  setHoverEraseDom(null)
  for (const id of erasingIdSet) {
    const el = strokeElMap.get(id)
    if (el) el.style.opacity = ''
  }
  erasingIdSet.clear()
  if (hadPencil) redrawPencilCanvas()
}

// Whole-stroke object eraser: fast AABB pre-filter + exact segment hit test + direct fade (0 Vue re-renders!)
function sweepErase(ax, ay, bx, by) {
  const radius = Math.max(6, (props.tool.size || 18) / 2)
  const minX = Math.min(ax, bx) - radius
  const maxX = Math.max(ax, bx) + radius
  const minY = Math.min(ay, by) - radius
  const maxY = Math.max(ay, by) + radius
  const list = Array.isArray(props.strokes) ? props.strokes : []
  let touchedPencil = false
  for (let i = 0; i < list.length; i++) {
    const st = list[i]
    if (!st || st.erase || st.pen === 'text' || erasingIdSet.has(st.id)) continue
    const b = cachedStrokeBounds(st)
    if (!b || b.maxX < minX || b.minX > maxX || b.maxY < minY || b.minY > maxY) continue
    if (strokeHitsSegment(st, ax, ay, bx, by, radius)) {
      erasingIdSet.add(st.id)
      if (st.pen === 'pencil') {
        touchedPencil = true
      } else {
        const el = strokeElMap.get(st.id)
        if (el) el.style.opacity = '0.16'
      }
    }
  }
  if (touchedPencil) redrawPencilCanvas()
}

function scheduleHoverErasePreview() {
  if (hoverEraseRaf) return
  hoverEraseRaf = requestAnimationFrame(() => {
    hoverEraseRaf = 0
    if (props.tool.kind !== 'eraser' || erasingNow || !cursorVisible) {
      setHoverEraseDom(null)
      return
    }
    const x = lastHoverX
    const y = lastHoverY
    const radius = Math.max(6, (props.tool.size || 18) / 2)
    const list = Array.isArray(props.strokes) ? props.strokes : []
    let hit = null
    for (let i = list.length - 1; i >= 0; i--) {
      const st = list[i]
      if (!st || st.erase || st.pen === 'text') continue
      const b = cachedStrokeBounds(st)
      if (!b || x + radius < b.minX || x - radius > b.maxX || y + radius < b.minY || y - radius > b.maxY) continue
      if (strokeHitsSegment(st, x, y, x, y, radius)) {
        hit = st.id
        break
      }
    }
    setHoverEraseDom(hit)
  })
}

function onPointerEnter(e) {
  if (ignoreEvent(e)) return
  refreshMetric()
}

function onPointerDown(e) {
  if (ignoreEvent(e)) return
  // Never let an orphaned/stale gesture (same OR different pointerId) lock out a fresh stroke or eraser drag!
  if (activePointer !== null || drawingNow || erasingNow) {
    if (
      activePointer === e.pointerId ||
      e.pointerType === 'pen' ||
      activePointerType === 'touch' ||
      Date.now() - lastActiveTs > 450
    ) {
      endGesture()
    } else {
      return
    }
  }
  e.preventDefault()
  if (typeof document !== 'undefined') {
    const ae = document.activeElement
    if (ae && ae.tagName === 'BUTTON' && typeof ae.blur === 'function') ae.blur()
  }
  if (typeof window !== 'undefined') {
    const sel = window.getSelection?.()
    if (sel && !sel.isCollapsed) sel.removeAllRanges()
  }
  refreshMetric()
  emit('interact')
  activePointer = e.pointerId
  activePointerType = e.pointerType || ''
  lastActiveTs = Date.now()
  strokeStartTs = lastActiveTs
  penZeroFrames = 0
  lastRawClientX = e.clientX
  lastRawClientY = e.clientY
  lastRawTs = e.timeStamp || performance.now()
  recentRawPts = [{ x: e.clientX, y: e.clientY }]
  // Bind window-level pointermove for the duration of the active gesture so Safari SVG hit-testing
  // quirks or edge crossings can NEVER drop move frames or stall a stroke/erase.
  bindWindowMove()
  if (e.pointerType === 'mouse') {
    try {
      ;(surfaceEl.value || svgEl.value)?.setPointerCapture(e.pointerId)
    } catch {}
  }
  const { x, y } = toBoard(e.clientX, e.clientY)

  if (props.tool.kind === 'eraser') {
    erasingNow = true
    setHoverEraseDom(null)
    lastErasePt = { x, y }
    erasingIdSet.clear()
    sweepErase(x, y, x, y)
    return
  }

  drawingNow = true
  straight = null
  realPressure = false
  pencilCarry = 0
  pencilStampedCount = 0
  pencilLastMid = null
  pencilFullRedrawLive = false
  hiCursorDeg = 0
  hiHasMoved = false
  strokeFilter.reset()
  const stylus = extractStylus(e)
  if (stylus.hasRealPressure) realPressure = true
  if (stylus.isPen) emitStylusThrottled({ pressure: stylus.pressure, tilt: stylus.tiltDeg, hovering: false })
  if (e.pointerType !== 'touch') {
    lastHoverX = x
    lastHoverY = y
    lastHoverTilt = stylus.tilt
    lastHoverAzimuth = stylus.azimuth
    updateCursorDom(x, y, true, lastHoverTilt, lastHoverAzimuth)
  }
  const f = strokeFilter.filter(x, y, stylus.pressure, e.timeStamp || performance.now())
  pointsBuf = [makePoint(f.x, f.y, { ...stylus, pressure: f.pressure })]
  scheduleLiveDom()
  emitLiveThrottled(pointsBuf)
}

function updateHighlighterCursorAngle(curX, curY) {
  if (!drawingNow || props.tool.kind !== 'pen' || props.tool.pen !== 'highlighter' || !pointsBuf.length) return
  // Find an anchor point ~6-14px behind the live nib so cursor tracks real drawing angle smoothly without 1px jitter.
  let ax = pointsBuf[0][0]
  let ay = pointsBuf[0][1]
  for (let i = pointsBuf.length - 1; i >= 0; i--) {
    const d = Math.hypot(curX - pointsBuf[i][0], curY - pointsBuf[i][1])
    if (d >= 6) {
      ax = pointsBuf[i][0]
      ay = pointsBuf[i][1]
      break
    }
  }
  const dx = curX - ax
  const dy = curY - ay
  if (Math.hypot(dx, dy) < 2.5) return
  const targetDeg = (Math.atan2(dy, dx) * 180) / Math.PI
  if (!hiHasMoved) {
    hiCursorDeg = ((((targetDeg + 90) % 180) + 180) % 180) - 90
    hiHasMoved = true
  } else {
    hiCursorDeg = lerpAngleDeg180(hiCursorDeg, targetDeg, 0.48)
  }
}

function onPointerMove(e) {
  if (e === lastHandledMoveEv) return
  lastHandledMoveEv = e
  if (ignoreEvent(e)) return
  const { x, y } = toBoard(e.clientX, e.clientY)
  if (e.pointerType !== 'touch') {
    lastHoverX = x
    lastHoverY = y
    if (e.pointerType === 'pen') {
      const hoverStylus = extractStylus(e)
      lastHoverTilt = hoverStylus.tilt
      lastHoverAzimuth = hoverStylus.azimuth
      if (e.buttons === 0) {
        emitStylusThrottled({ pressure: 0, tilt: hoverStylus.tiltDeg, hovering: true })
      }
    } else {
      lastHoverTilt = 0
      lastHoverAzimuth = null
    }
  }
  emitCursorThrottled(x, y, e.buttons > 0)

  if (e.pointerId !== activePointer) {
    // Critical iPadOS Apple Pencil Hover recovery:
    // Safari 16+ sporadically swallows `pointerdown` (or switches pointerId across the Hover -> Contact
    // boundary) on the first stroke after hovering or tapping the toolbar. Auto-recover immediately when
    // the stylus/finger is genuinely pressed on glass!
    const penTouching = e.pointerType === 'pen' && (e.buttons > 0 || (typeof e.pressure === 'number' && e.pressure > 0))
    // Fingers cannot hover, and iOS Safari can report buttons === 0 on touch pointermove.
    const touchTouching = e.pointerType === 'touch'
    if (activePointer === null && (penTouching || touchTouching)) {
      onPointerDown(e)
      return
    }
    if (activePointer !== null && activePointerType === 'pen' && penTouching) {
      activePointer = e.pointerId
    } else {
      if (e.pointerType !== 'touch') {
        updateCursorDom(x, y, true, lastHoverTilt, lastHoverAzimuth)
        if (props.tool.kind === 'eraser' && !erasingNow) scheduleHoverErasePreview()
      }
      return
    }
  }
  // If desktop mouse released outside window, finish cleanly.
  if (e.pointerType === 'mouse' && e.buttons === 0) {
    endGesture(e)
    return
  }
  // For Apple Pencil, only auto-finish on hover after a grace window and 3 consecutive zero-contact frames
  // (Safari sometimes delivers a single transient buttons=0/pressure=0 frame right after touchdown!).
  if (e.pointerType === 'pen') {
    if (e.buttons === 0 && (!e.pressure || e.pressure <= 0)) {
      if (Date.now() - strokeStartTs > 140) {
        penZeroFrames++
        if (penZeroFrames >= 3) {
          endGesture(e)
          return
        }
      }
    } else {
      penZeroFrames = 0
    }
  }
  lastActiveTs = Date.now()

  // Reconstructed chronologically-ordered 240Hz samples (fixes Safari out-of-order/reversed coalesced events!).
  const prevFrameTs = lastRawTs
  const frameTs = e.timeStamp || performance.now()
  const samples = getMotionSamples(e)
  if (samples.length) {
    const tailEv = samples[samples.length - 1]
    lastRawClientX = tailEv.clientX
    lastRawClientY = tailEv.clientY
    for (let i = 0; i < samples.length; i++) {
      recentRawPts.push({ x: samples[i].clientX, y: samples[i].clientY })
    }
    if (recentRawPts.length > 6) recentRawPts = recentRawPts.slice(-6)
  }
  if (frameTs > lastRawTs) lastRawTs = frameTs

  if (erasingNow) {
    for (let i = 0; i < samples.length; i++) {
      const pt = toBoard(samples[i].clientX, samples[i].clientY)
      const prev = lastErasePt || pt
      sweepErase(prev.x, prev.y, pt.x, pt.y)
      lastErasePt = pt
    }
    if (e.pointerType !== 'touch') updateCursorDom(x, y, true, lastHoverTilt, lastHoverAzimuth)
    return
  }

  if (!drawingNow) {
    if (e.pointerType !== 'touch') updateCursorDom(x, y, true, lastHoverTilt, lastHoverAzimuth)
    return
  }

  // Evenly subdivide frame dt across coalesced events when Safari assigns identical timestamps.
  const sameTs =
    samples.length > 1 &&
    Math.abs((samples[samples.length - 1].timeStamp || 0) - (samples[0].timeStamp || 0)) < 0.1
  const spanMs = prevFrameTs > 0 && frameTs > prevFrameTs ? Math.min(34, Math.max(4, frameTs - prevFrameTs)) : 16.67

  let changed = false
  for (let i = 0; i < samples.length; i++) {
    const ev = samples[i]
    const stylus = extractStylus(ev, e)
    if (stylus.hasRealPressure) realPressure = true
    if (stylus.isPen) emitStylusThrottled({ pressure: stylus.pressure, tilt: stylus.tiltDeg, hovering: false })
    const pt = toBoard(ev.clientX, ev.clientY)

    if (e.shiftKey) {
      if (!straight) {
        straight = {
          anchor: pointsBuf[pointsBuf.length - 1] ?? makePoint(pt.x, pt.y, stylus),
          heading: null,
          settled: pointsBuf.slice(),
        }
      }
      const dx = pt.x - straight.anchor[0]
      const dy = pt.y - straight.anchor[1]
      if (straight.heading === null) {
        if (Math.hypot(dx, dy) < 16) continue
        straight.heading = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI) / 4
      }
      const cos = Math.cos(straight.heading)
      const sin = Math.sin(straight.heading)
      const along = dx * cos + dy * sin
      const tip = [straight.anchor[0] + cos * along, straight.anchor[1] + sin * along, stylus.pressure]
      const run = runPoints(straight.anchor, tip, stylus.pressure)
      pointsBuf = [
        ...straight.settled,
        ...(props.tool.pen === 'pencil' && stylus.tilt > 0
          ? run.map(([rx, ry, rp]) =>
              stylus.azimuth !== null ? [rx, ry, rp, stylus.tilt, stylus.azimuth] : [rx, ry, rp, stylus.tilt],
            )
          : run),
      ]
      pencilFullRedrawLive = true
      changed = true
      continue
    }

    straight = null
    const sampleTs = sameTs
      ? prevFrameTs + (spanMs * (i + 1)) / samples.length
      : ev.timeStamp || frameTs
    const f = strokeFilter.filter(pt.x, pt.y, stylus.pressure, sampleTs)
    const last = pointsBuf[pointsBuf.length - 1]
    const minDist =
      props.tool.pen === 'highlighter' ? 3.0 : props.tool.pen === 'pencil' ? (stylus.tilt > 0.02 ? 2.4 : 1.5) : 1.5
    if (last && Math.hypot(f.x - last[0], f.y - last[1]) < minDist) continue
    pointsBuf.push(makePoint(f.x, f.y, { ...stylus, pressure: f.pressure }))
    changed = true
  }

  // Update highlighter cursor angle from live stroke tangent BEFORE syncing cursor DOM (0-frame lag!).
  updateHighlighterCursorAngle(x, y)
  if (e.pointerType !== 'touch') {
    updateCursorDom(x, y, true, lastHoverTilt, lastHoverAzimuth)
  }

  if (changed) {
    scheduleLiveDom()
    emitLiveThrottled(pointsBuf)
  }
}

function endGesture(e) {
  if (e && activePointer !== null && e.pointerId !== undefined && e.pointerId !== activePointer) return
  const wasTouch = activePointerType === 'touch'
  activePointer = null
  activePointerType = ''
  penZeroFrames = 0
  unbindWindowMove()

  if (erasingNow) {
    erasingNow = false
    lastErasePt = null
    recentRawPts = []
    const ids = [...erasingIdSet]
    clearEraseVisuals()
    if (ids.length) emit('erase', ids)
    return
  }

  if (!drawingNow) return
  // Flush any pending live pencil segments AND final Quadratic Bezier half-tail before committing.
  if (liveDirty) renderLiveDom()
  if (props.tool.kind === 'pen' && props.tool.pen === 'pencil' && pointsBuf.length >= 2 && pencilLastMid) {
    const buf = ensurePencilBuffers()
    if (buf) {
      const preset = PEN_BY_ID.pencil
      const opts = {
        color: props.tool.color || '#111111',
        size: props.tool.size || preset.defaultSize,
        opacity: props.tool.opacity ?? preset.defaultOpacity,
        simulatePressure: !realPressure,
      }
      const res = stampRawSegment(buf.rawCtx, pencilLastMid, pointsBuf[pointsBuf.length - 1], opts, pencilCarry)
      if (!res.empty) {
        compositeGrainRect(buf.raw, buf.liveCtx, canvasDpr, canvasW, canvasH, res.minX, res.minY, res.maxX, res.maxY, 1)
      }
    }
  }
  drawingNow = false
  straight = null
  hiCursorDeg = 0
  hiHasMoved = false
  const pts = pointsBuf
  pointsBuf = []
  pencilCarry = 0
  pencilStampedCount = 0
  pencilLastMid = null
  pencilFullRedrawLive = false
  recentRawPts = []
  clearLiveDom()
  if (!pts.length) {
    clearLivePencilBuffers()
    return
  }
  const committed = buildStroke(pts)
  if (committed.pen === 'pencil') {
    // Blit finished live stroke straight into committed canvas immediately (O(1) — zero redraw of prior strokes!)
    const buf = ensurePencilBuffers()
    if (buf) {
      buf.mainCtx.globalCompositeOperation = 'source-over'
      buf.mainCtx.globalAlpha = 1
      buf.mainCtx.drawImage(buf.live, 0, 0, buf.live.width, buf.live.height, 0, 0, canvasW, canvasH)
      clearLivePencilBuffers()
      renderedPencils.push({ id: committed.id, color: committed.color || '#111111', points: committed.points })
    }
  }
  // Restore hover preview immediately on lift (vertical 0 deg for highlighter, textured graphite dot for pencil).
  if (!wasTouch && lastHoverX >= 0 && lastHoverY >= 0) {
    updateCursorDom(lastHoverX, lastHoverY, true, lastHoverTilt, lastHoverAzimuth)
  }
  emit('commit', committed)
}

function onPointerLeave() {
  lastHoverTilt = 0
  lastHoverAzimuth = null
  if (!drawingNow) {
    hiCursorDeg = 0
    hiHasMoved = false
  }
  updateCursorDom(0, 0, false)
  setHoverEraseDom(null)
  // Never end an active stroke on pointerleave — iOS/iPadOS Safari fires transient pointerleave on
  // touch/pen moves near toolbars or edges; window pointerup/pointercancel/blur handle completion reliably.
}

function onWindowPointerMove(e) {
  if (activePointer === null) return
  onPointerMove(e)
}

function bindWindowMove() {
  if (windowMoveBound || typeof window === 'undefined') return
  windowMoveBound = true
  window.addEventListener('pointermove', onWindowPointerMove)
}

function unbindWindowMove() {
  if (!windowMoveBound || typeof window === 'undefined') return
  windowMoveBound = false
  window.removeEventListener('pointermove', onWindowPointerMove)
}

// Cancel iPadOS UIKit's native single-tap/double-tap/Scribble gesture recognizer on the drawing surface
// (matching MarkupToolbar's touchstart guard) so neither short canvas taps nor tool switches can arm
// Safari's ~300ms post-tap dead zone that swallows the next Apple Pencil stroke!
function onSurfaceTouchStart(e) {
  if (!props.disabled) e.preventDefault()
}

function onGlobalPointerEnd(e) {
  if (activePointer !== null && e.pointerId === activePointer) endGesture(e)
}

function onWindowBlur() {
  if (activePointer !== null) endGesture()
}

watch(
  () => [props.tool.kind, props.tool.pen],
  () => {
    if (activePointer !== null || drawingNow || erasingNow) endGesture()
  },
)

watch(
  () => [props.tool.kind, props.tool.pen, props.tool.size, props.tool.color, props.tool.opacity, props.disabled],
  () => {
    hiCursorDeg = 0
    hiHasMoved = false
    if (props.tool.kind !== 'eraser') setHoverEraseDom(null)
    if (props.disabled) {
      updateCursorDom(0, 0, false)
    } else if (cursorVisible || pencilHoverVisible) {
      updateCursorDom(lastHoverX, lastHoverY, true, lastHoverTilt, lastHoverAzimuth)
    }
  },
)

watch(
  () => [props.strokes, props.board.w, props.board.h, props.theme],
  () => {
    invalidateMetric()
    syncPencilCanvas()
  },
  { flush: 'post' },
)

onMounted(() => {
  redrawPencilCanvas()
  surfaceEl.value?.addEventListener('touchstart', onSurfaceTouchStart, { passive: false })
  window.addEventListener('resize', invalidateMetric, { passive: true })
  window.addEventListener('scroll', invalidateMetric, { passive: true, capture: true })
  window.addEventListener('pointerup', onGlobalPointerEnd, { passive: true })
  window.addEventListener('pointercancel', onGlobalPointerEnd, { passive: true })
  window.addEventListener('blur', onWindowBlur)
})

onBeforeUnmount(() => {
  clearLiveDom()
  clearEraseVisuals()
  releasePencilBuffers()
  unbindWindowMove()
  surfaceEl.value?.removeEventListener('touchstart', onSurfaceTouchStart)
  window.removeEventListener('resize', invalidateMetric)
  window.removeEventListener('scroll', invalidateMetric, { capture: true })
  window.removeEventListener('pointerup', onGlobalPointerEnd)
  window.removeEventListener('pointercancel', onGlobalPointerEnd)
  window.removeEventListener('blur', onWindowBlur)
})

// Vector SVG layers handle pen, fineliner, and highlighter (pencil renders on the dedicated Canvas 2D layer).
const renderedLayers = computed(() => {
  const all = Array.isArray(props.strokes) ? props.strokes : []
  const onDark = cursorOnDark.value
  return eraseLayers(all)
    .map((layer) => ({
      erasers: layer.erasers.map((i) => ({
        d: polylinePath(all[i].points),
        width: all[i].size,
      })),
      ink: layer.ink
        .filter((i) => all[i]?.pen !== 'pencil')
        .map((i) => {
          const st = all[i]
          const preset = PEN_BY_ID[st.pen] || PEN_BY_ID.pen
          const isStroke = preset.renderKind === 'stroke'
          const isHighlighter = preset.id === 'highlighter'
          const size = st.size || preset.defaultSize || 4
          const pt0 = st.points?.length ? st.points[0] : null
          let hiRect = null
          if (isHighlighter && pt0) {
            const { w, h, rx } = highlighterStampMetrics(size)
            hiRect = { x: pt0[0] - w / 2, y: pt0[1] - h / 2, w, h, rx }
          }
          const baseOpacity = st.opacity ?? preset.defaultOpacity ?? 1
          const isMultiply = preset.blend === 'multiply'
          const blendMode = isMultiply ? (onDark ? 'screen' : 'multiply') : ''
          return {
            id: st.id ?? i,
            d: cachedStrokePath(st),
            isStroke,
            size,
            linecap: preset.linecap || 'round',
            linejoin: preset.linejoin || 'round',
            miterlimit: preset.miterlimit || undefined,
            color: st.color || '#111111',
            opacity: isMultiply && onDark ? Math.round(baseOpacity * 0.65 * 100) / 100 : baseOpacity,
            blendMode,
            hiRect,
            dot: !isHighlighter && pt0 ? { x: pt0[0], y: pt0[1], r: dotRadius(size) } : null,
          }
        }),
    }))
    .filter((l) => l.ink.length > 0)
})

const wrapStyle = computed(() => {
  const base = {
    pointerEvents: props.disabled ? 'none' : undefined,
    touchAction: props.disabled ? 'auto' : 'none',
    userSelect: props.disabled ? 'auto' : 'none',
    WebkitUserSelect: props.disabled ? 'auto' : 'none',
    WebkitTouchCallout: props.disabled ? 'default' : 'none',
    cursor: props.disabled ? 'default' : props.showBrushCursor ? 'none' : 'crosshair',
  }
  if (!props.background || props.background === 'transparent') return base
  if (props.background === 'checker') {
    return {
      ...base,
      background: 'repeating-conic-gradient(#ececec 0% 25%, #fff 0% 50%) 0 0 / 16px 16px',
    }
  }
  return { ...base, background: props.background }
})
</script>

<template>
  <!-- Plain HTML <div> captures all pointer events cleanly (zero SVG hit-test target shifting & zero non-passive touch listeners!) -->
  <div
    ref="surfaceEl"
    class="gm-surface-wrap"
    :style="wrapStyle"
    @pointerenter="onPointerEnter"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="endGesture"
    @pointercancel="endGesture"
    @pointerleave="onPointerLeave"
    @selectstart.prevent
    @contextmenu.prevent
  >
    <!-- Dedicated 120fps High-DPI Canvas 2D layers for continuous zero-banding graphite pencil strokes -->
    <canvas ref="pencilCanvasEl" class="gm-pencil-canvas" aria-hidden="true" />
    <canvas ref="livePencilCanvasEl" class="gm-pencil-canvas" aria-hidden="true" />
    <!-- Textured graphite hover preview dot for Apple Pencil & mouse (no wireframe ring, no cast shadow) -->
    <canvas ref="pencilHoverCanvasEl" class="gm-pencil-hover" aria-hidden="true" />

    <!-- Crisp Vector SVG layer for pen, fineliner, highlighter, and direct-DOM hover cursor (purely visual, pointer-events: none) -->
    <svg
      ref="svgEl"
      width="100%"
      height="100%"
      :viewBox="`0 0 ${board.w} ${board.h}`"
      shape-rendering="geometricPrecision"
      class="gm-surface"
      style="pointer-events: none"
    >
      <defs>
        <clipPath :id="`b-${uid}`">
          <rect x="0" y="0" :width="board.w" :height="board.h" />
        </clipPath>
      </defs>

      <g>
        <g :clip-path="`url(#b-${uid})`">
          <template v-for="(layer, li) in renderedLayers" :key="li">
            <g :mask="layer.erasers.length ? `url(#e-${uid}-${li})` : undefined">
              <defs v-if="layer.erasers.length">
                <mask
                  :id="`e-${uid}-${li}`"
                  maskUnits="userSpaceOnUse"
                  x="0"
                  y="0"
                  :width="board.w"
                  :height="board.h"
                >
                  <rect x="0" y="0" :width="board.w" :height="board.h" fill="#fff" />
                  <path
                    v-for="(c, ci) in layer.erasers"
                    :key="ci"
                    :d="c.d"
                    fill="none"
                    stroke="#000"
                    :stroke-width="c.width"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </mask>
              </defs>

              <template v-for="s in layer.ink" :key="s.id">
                <path
                  v-if="s.d && s.isStroke"
                  :ref="(el) => bindStrokeEl(s.id, el)"
                  :d="s.d"
                  fill="none"
                  :stroke="s.color"
                  :stroke-width="s.size"
                  :stroke-opacity="s.opacity"
                  :stroke-linecap="s.linecap"
                  :stroke-linejoin="s.linejoin"
                  :stroke-miterlimit="s.miterlimit"
                  :style="s.blendMode ? { mixBlendMode: s.blendMode } : undefined"
                />
                <path
                  v-else-if="s.d"
                  :ref="(el) => bindStrokeEl(s.id, el)"
                  :d="s.d"
                  :fill="s.color"
                  :fill-opacity="s.opacity"
                  :style="s.blendMode ? { mixBlendMode: s.blendMode } : undefined"
                />
                <rect
                  v-else-if="s.hiRect"
                  :ref="(el) => bindStrokeEl(s.id, el)"
                  :x="s.hiRect.x"
                  :y="s.hiRect.y"
                  :width="s.hiRect.w"
                  :height="s.hiRect.h"
                  :rx="s.hiRect.rx"
                  :fill="s.color"
                  :fill-opacity="s.opacity"
                  :style="s.blendMode ? { mixBlendMode: s.blendMode } : undefined"
                />
                <circle
                  v-else-if="s.dot"
                  :ref="(el) => bindStrokeEl(s.id, el)"
                  :cx="s.dot.x"
                  :cy="s.dot.y"
                  :r="s.dot.r"
                  :fill="s.color"
                  :fill-opacity="s.opacity"
                  :style="s.blendMode ? { mixBlendMode: s.blendMode } : undefined"
                />
              </template>
            </g>
          </template>

          <!-- Direct-DOM rAF-batched live stroke for vector pens (0 Vue re-renders while drawing!) -->
          <path ref="livePathEl" d="" fill="none" />
          <circle ref="liveDotEl" cx="0" cy="0" r="0" fill="none" />
          <rect ref="liveHiDotEl" x="0" y="0" width="0" height="0" rx="0" fill="none" />
        </g>

        <!-- Direct-DOM 120fps brush / tilted pencil shading ellipse / whole-stroke eraser cursor -->
        <g
          v-if="cursorEnabled"
          ref="cursorGroupEl"
          opacity="0"
          style="transition: opacity 110ms ease"
          pointer-events="none"
        >
          <g ref="cursorTransformEl" transform="translate(-9999 -9999)">
            <ellipse
              v-if="!cursorOnDark"
              ref="cursorOuterEl"
              cx="0"
              cy="0"
              rx="4"
              ry="4"
              fill="none"
              stroke="rgba(255,255,255,0.92)"
              stroke-width="3"
            />
            <ellipse
              ref="cursorInnerEl"
              cx="0"
              cy="0"
              rx="4"
              ry="4"
              :fill="tool.kind === 'eraser' ? (cursorOnDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)') : 'none'"
              :stroke="cursorOnDark ? 'rgba(255,255,255,0.82)' : 'rgba(0,0,0,0.62)'"
              stroke-width="1"
            />
            <!-- Chisel rounded-rectangle cursor for highlighter -->
            <rect
              v-if="!cursorOnDark"
              ref="cursorHiOuterEl"
              x="-4"
              y="-12"
              width="8"
              height="24"
              rx="3"
              fill="none"
              stroke="rgba(255,255,255,0.92)"
              stroke-width="2.6"
              style="display: none"
            />
            <rect
              ref="cursorHiInnerEl"
              x="-4"
              y="-12"
              width="8"
              height="24"
              rx="3"
              fill="#fff01f"
              fill-opacity="0.32"
              :stroke="cursorOnDark ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.62)'"
              stroke-width="1"
              style="display: none"
            />
          </g>
          <template v-if="tool.kind === 'eraser'">
            <path
              v-if="!cursorOnDark"
              ref="cursorCrossOuterEl"
              d=""
              stroke="rgba(255,255,255,0.9)"
              stroke-width="2.5"
            />
            <path
              ref="cursorCrossInnerEl"
              d=""
              :stroke="cursorOnDark ? 'rgba(255,255,255,0.82)' : 'rgba(0,0,0,0.62)'"
              stroke-width="1"
            />
          </template>
        </g>
      </g>
    </svg>
  </div>
</template>
