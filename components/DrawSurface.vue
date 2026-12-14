<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  centerlinePath,
  dotRadius,
  eraseLayers,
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
import { drawPencilStroke, safeCanvasDpr, stampPencilSegment } from '../utils/pencilCanvas.js'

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

const uid = `gm${Math.random().toString(36).slice(2, 9)}`
const pencilCanvasEl = ref(null)
const svgEl = ref(null)
const livePathEl = ref(null)
const liveDotEl = ref(null)
const cursorGroupEl = ref(null)
const cursorTransformEl = ref(null)
const cursorOuterEl = ref(null)
const cursorInnerEl = ref(null)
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
      ? centerlinePath(pts, preset.id === 'highlighter' ? 0.58 : 0.55)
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
let lastPenTs = 0
let straight = null
let realPressure = false
let liveRaf = 0
let liveDirty = false
let pencilCarry = 0
let pencilStampedCount = 0
let pencilFullRedrawLive = false
let lastLiveTs = 0
let lastCursorTs = 0
let lastStylusTs = 0
let lastHoverX = -9999
let lastHoverY = -9999
let lastHoverTilt = 0
let lastHoverAzimuth = null
let cursorVisible = false
let cachedMetric = null
let canvasDpr = 1
let canvasW = 0
let canvasH = 0
const strokeFilter = createStrokeFilter({ minCutoff: 1.8, beta: 0.015, dCutoff: 2.5 })

function refreshMetric() {
  const el = svgEl.value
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
    lastPenTs = Date.now()
    if (!sawPen.value) sawPen.value = true
    return false
  }
  // Time-windowed palm rejection: ignore stray finger/palm touches while Apple Pencil is active or recently hovering.
  return e.pointerType === 'touch' && Date.now() - lastPenTs < 2500
}

// Read stylus tilt (0..90 deg from vertical) & azimuth (radians) from BOTH Pointer Events Level 3
// (altitudeAngle / azimuthAngle — native Apple Pencil on iPadOS Safari) and Level 2 (tiltX / tiltY).
function readTiltFromEvent(e) {
  if (!e) return { tiltDeg: 0, azimuth: null }
  let altTiltDeg = 0
  if (typeof e.altitudeAngle === 'number' && Number.isFinite(e.altitudeAngle)) {
    const fromVert = (Math.PI / 2 - e.altitudeAngle) * (180 / Math.PI)
    if (fromVert > 0.5 && fromVert <= 90) altTiltDeg = fromVert
  }
  const tx = typeof e.tiltX === 'number' && Number.isFinite(e.tiltX) ? e.tiltX : 0
  const ty = typeof e.tiltY === 'number' && Number.isFinite(e.tiltY) ? e.tiltY : 0
  const xyTiltDeg = Math.min(90, Math.hypot(tx, ty))
  const tiltDeg = Math.max(altTiltDeg, xyTiltDeg)

  let azimuth = null
  if (tiltDeg > 1) {
    if (
      typeof e.azimuthAngle === 'number' &&
      Number.isFinite(e.azimuthAngle) &&
      (e.azimuthAngle !== 0 || altTiltDeg > 1)
    ) {
      azimuth = e.azimuthAngle
    } else if (xyTiltDeg > 1) {
      azimuth = Math.atan2(ty, tx)
    }
  }
  return { tiltDeg, azimuth }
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

// High-DPI Canvas 2D pencil layer management (authentic granular 2B graphite + 120fps O(1) incremental stamping)
function getPencilCtx() {
  const canvas = pencilCanvasEl.value
  const w = Math.max(1, Math.round(props.board?.w || 0))
  const h = Math.max(1, Math.round(props.board?.h || 0))
  if (!canvas || !w || !h) return null
  const dpr = safeCanvasDpr(w, h)
  const bw = Math.round(w * dpr)
  const bh = Math.round(h * dpr)
  if (canvas.width !== bw || canvas.height !== bh || canvasDpr !== dpr || canvasW !== w || canvasH !== h) {
    canvas.width = bw
    canvas.height = bh
    canvasDpr = dpr
    canvasW = w
    canvasH = h
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return ctx
}

function redrawPencilCanvas() {
  const ctx = getPencilCtx()
  if (!ctx) return
  ctx.clearRect(0, 0, canvasW, canvasH)
  const list = Array.isArray(props.strokes) ? props.strokes : []
  for (let i = 0; i < list.length; i++) {
    const st = list[i]
    if (!st || st.erase || st.pen !== 'pencil') continue
    const scale = erasingIdSet.has(st.id) ? 0.16 : hoverEraseId === st.id ? 0.42 : 1
    drawPencilStroke(ctx, st, scale, canvasDpr)
  }
  ctx.globalAlpha = 1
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

function updateCursorDom(x, y, visible, tilt = 0, azimuth = null) {
  const grp = cursorGroupEl.value
  if (!grp) return
  if (!visible || !cursorEnabled.value) {
    if (cursorVisible) {
      grp.setAttribute('opacity', '0')
      cursorVisible = false
    }
    return
  }
  const inBounds = x >= 0 && y >= 0 && x <= props.board.w && y <= props.board.h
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

  let rx = Math.max((props.tool.size || 5) / 2, 3.5)
  let ry = rx
  let deg = 0
  let tilted = false
  if (props.tool.kind === 'pen' && props.tool.pen === 'pencil' && tilt > 0.02) {
    const sz = props.tool.size || 3
    rx = Math.max(sz * 3.4, 15) * (0.38 + tilt * 0.92) * 0.5
    ry = Math.max(sz * 1.15, 4.4) * (0.72 + tilt * 0.42) * 0.5
    deg = azimuth !== null ? Math.round((azimuth * 180) / Math.PI) : 0
    tilted = true
  }

  cursorTransformEl.value?.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${deg})`)
  const rxStr = rx.toFixed(1)
  const ryStr = ry.toFixed(1)
  if (cursorOuterEl.value) {
    cursorOuterEl.value.setAttribute('rx', rxStr)
    cursorOuterEl.value.setAttribute('ry', ryStr)
  }
  if (cursorInnerEl.value) {
    cursorInnerEl.value.setAttribute('rx', rxStr)
    cursorInnerEl.value.setAttribute('ry', ryStr)
    if (props.tool.kind === 'eraser') cursorInnerEl.value.setAttribute('stroke-dasharray', '3 2.5')
    else if (tilted) cursorInnerEl.value.setAttribute('stroke-dasharray', '2 2')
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
}

function renderLiveDom() {
  liveRaf = 0
  if (!liveDirty || !drawingNow || props.tool.kind !== 'pen' || !pointsBuf.length) return
  liveDirty = false
  const preset = PEN_BY_ID[props.tool.pen] || PEN_BY_ID.pen
  const size = props.tool.size || preset.defaultSize
  const color = props.tool.color || '#111111'

  // Pencil renders incrementally in O(1) on the Canvas 2D micro-graphite particle engine!
  if (preset.texture === 'graphite') {
    const ctx = getPencilCtx()
    if (!ctx) return
    const opts = {
      color,
      size,
      opacity: props.tool.opacity ?? preset.defaultOpacity,
      simulatePressure: !realPressure,
      dpr: canvasDpr,
    }
    if (pencilFullRedrawLive) {
      pencilFullRedrawLive = false
      redrawPencilCanvas()
      pencilCarry = 0
      if (pointsBuf.length === 1) {
        stampPencilSegment(ctx, pointsBuf[0], pointsBuf[0], opts, 0, 0)
      } else {
        for (let i = 1; i < pointsBuf.length; i++) {
          pencilCarry = stampPencilSegment(ctx, pointsBuf[i - 1], pointsBuf[i], opts, pencilCarry, i)
        }
      }
      pencilStampedCount = pointsBuf.length
      ctx.globalAlpha = 1
      return
    }
    if (pencilStampedCount === 0) {
      stampPencilSegment(ctx, pointsBuf[0], pointsBuf[0], opts, 0, 0)
      pencilStampedCount = 1
    }
    while (pencilStampedCount < pointsBuf.length) {
      pencilCarry = stampPencilSegment(
        ctx,
        pointsBuf[pencilStampedCount - 1],
        pointsBuf[pencilStampedCount],
        opts,
        pencilCarry,
        pencilStampedCount,
      )
      pencilStampedCount++
    }
    ctx.globalAlpha = 1
    return
  }

  const opacity = String(props.tool.opacity ?? preset.defaultOpacity)
  const blend = preset.blend === 'multiply' ? 'multiply' : ''
  const pathNode = livePathEl.value
  const dotNode = liveDotEl.value

  // Uniform-width pens (fineliner & highlighter) render as C1-smooth Quadratic Bezier centerlines.
  if (preset.renderKind === 'stroke') {
    const d = centerlinePath(pointsBuf, preset.id === 'highlighter' ? 0.58 : 0.55)
    if (d && pathNode) {
      pathNode.setAttribute('d', d)
      pathNode.setAttribute('fill', 'none')
      pathNode.setAttribute('stroke', color)
      pathNode.setAttribute('stroke-width', String(size))
      pathNode.setAttribute('stroke-opacity', opacity)
      pathNode.setAttribute('stroke-linecap', preset.linecap || 'round')
      pathNode.setAttribute('stroke-linejoin', 'round')
      pathNode.style.mixBlendMode = blend
      dotNode?.setAttribute('r', '0')
    } else if (dotNode && pointsBuf.length) {
      pathNode?.setAttribute('d', '')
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
  } else if (dotNode && pointsBuf.length) {
    pathNode?.setAttribute('d', '')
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
  // Never let an orphaned/stale pointerId or resting palm lock out Apple Pencil on iPadOS Safari!
  if (activePointer !== null && activePointer !== e.pointerId) {
    if (e.pointerType === 'pen' || activePointerType === 'touch' || Date.now() - lastActiveTs > 450) {
      endGesture()
    } else {
      return
    }
  }
  e.preventDefault()
  if (typeof window !== 'undefined') {
    const sel = window.getSelection?.()
    if (sel && !sel.isCollapsed) sel.removeAllRanges()
  }
  refreshMetric()
  emit('interact')
  activePointer = e.pointerId
  activePointerType = e.pointerType || ''
  lastActiveTs = Date.now()
  try {
    svgEl.value?.setPointerCapture(e.pointerId)
  } catch {}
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
  pencilFullRedrawLive = false
  strokeFilter.reset()
  const stylus = extractStylus(e)
  if (stylus.hasRealPressure) realPressure = true
  if (stylus.isPen) emitStylusThrottled({ pressure: stylus.pressure, tilt: stylus.tiltDeg, hovering: false })
  const f = strokeFilter.filter(x, y, stylus.pressure, e.timeStamp || performance.now())
  pointsBuf = [makePoint(f.x, f.y, { ...stylus, pressure: f.pressure })]
  scheduleLiveDom()
  emitLiveThrottled(pointsBuf)
}

function onPointerMove(e) {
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
    updateCursorDom(x, y, true, lastHoverTilt, lastHoverAzimuth)
    if (props.tool.kind === 'eraser' && !erasingNow) scheduleHoverErasePreview()
  }
  emitCursorThrottled(x, y, e.buttons > 0)
  if (e.pointerId !== activePointer) return
  lastActiveTs = Date.now()

  // High-refresh 120Hz/240Hz Apple Pencil & tablet sampling via getCoalescedEvents.
  const batch = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
  const samples = batch.length ? batch : [e]

  if (erasingNow) {
    for (let i = 0; i < samples.length; i++) {
      const pt = toBoard(samples[i].clientX, samples[i].clientY)
      const prev = lastErasePt || pt
      sweepErase(prev.x, prev.y, pt.x, pt.y)
      lastErasePt = pt
    }
    return
  }

  if (!drawingNow) return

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
    const f = strokeFilter.filter(pt.x, pt.y, stylus.pressure, ev.timeStamp || e.timeStamp || performance.now())
    const last = pointsBuf[pointsBuf.length - 1]
    const minDist = props.tool.pen === 'pencil' ? (stylus.tilt > 0.02 ? 2.4 : 1.6) : 2.0
    if (last && Math.hypot(f.x - last[0], f.y - last[1]) < minDist) continue
    pointsBuf.push(makePoint(f.x, f.y, { ...stylus, pressure: f.pressure }))
    changed = true
  }

  if (changed) {
    scheduleLiveDom()
    emitLiveThrottled(pointsBuf)
  }
}

function endGesture(e) {
  if (e && activePointer !== null && e.pointerId !== undefined && e.pointerId !== activePointer) return
  activePointer = null
  activePointerType = ''

  if (erasingNow) {
    erasingNow = false
    lastErasePt = null
    const ids = [...erasingIdSet]
    clearEraseVisuals()
    if (ids.length) emit('erase', ids)
    return
  }

  if (!drawingNow) return
  // Flush any pending live pencil segments before committing so there's zero frame flicker.
  if (liveDirty) renderLiveDom()
  drawingNow = false
  straight = null
  const pts = pointsBuf
  pointsBuf = []
  pencilCarry = 0
  pencilStampedCount = 0
  pencilFullRedrawLive = false
  clearLiveDom()
  if (!pts.length) return
  emit('commit', buildStroke(pts))
}

function onPointerLeave(e) {
  lastHoverTilt = 0
  lastHoverAzimuth = null
  updateCursorDom(0, 0, false)
  setHoverEraseDom(null)
  // On iPadOS, pointerleave can fire transiently during pointer capture — only end if no buttons are pressed.
  if (!e || e.buttons === 0) endGesture(e)
}

// Critical iPadOS Safari defense: non-passive touchstart/touchmove preventDefault stops native text-selection
// highlight ("Select All"), magnifying loupe, and Scribble from hijacking Apple Pencil strokes!
function onTouchGuard(e) {
  if (!props.disabled) e.preventDefault()
}

function onGlobalPointerEnd(e) {
  if (activePointer !== null && e.pointerId === activePointer) endGesture(e)
}

function onWindowBlur() {
  if (activePointer !== null) endGesture()
}

watch(
  () => [props.tool.kind, props.tool.pen, props.tool.size],
  () => {
    if (props.tool.kind !== 'eraser') setHoverEraseDom(null)
    if (cursorVisible) updateCursorDom(lastHoverX, lastHoverY, true, lastHoverTilt, lastHoverAzimuth)
  },
)

watch(
  () => [props.strokes, props.board.w, props.board.h, props.theme],
  () => {
    invalidateMetric()
    redrawPencilCanvas()
  },
  { flush: 'post' },
)

onMounted(() => {
  redrawPencilCanvas()
  const el = svgEl.value
  if (el) {
    el.addEventListener('touchstart', onTouchGuard, { passive: false })
    el.addEventListener('touchmove', onTouchGuard, { passive: false })
  }
  window.addEventListener('resize', invalidateMetric, { passive: true })
  window.addEventListener('scroll', invalidateMetric, { passive: true, capture: true })
  window.addEventListener('pointerup', onGlobalPointerEnd, { passive: true })
  window.addEventListener('pointercancel', onGlobalPointerEnd, { passive: true })
  window.addEventListener('blur', onWindowBlur)
})

onBeforeUnmount(() => {
  clearLiveDom()
  clearEraseVisuals()
  const el = svgEl.value
  if (el) {
    el.removeEventListener('touchstart', onTouchGuard)
    el.removeEventListener('touchmove', onTouchGuard)
  }
  window.removeEventListener('resize', invalidateMetric)
  window.removeEventListener('scroll', invalidateMetric, { capture: true })
  window.removeEventListener('pointerup', onGlobalPointerEnd)
  window.removeEventListener('pointercancel', onGlobalPointerEnd)
  window.removeEventListener('blur', onWindowBlur)
})

// Vector SVG layers handle pen, fineliner, and highlighter (pencil renders on the dedicated Canvas 2D layer).
const renderedLayers = computed(() => {
  const all = Array.isArray(props.strokes) ? props.strokes : []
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
          return {
            id: st.id ?? i,
            d: cachedStrokePath(st),
            isStroke,
            size: st.size || preset.defaultSize || 4,
            linecap: preset.linecap || 'round',
            color: st.color || '#111111',
            opacity: st.opacity ?? preset.defaultOpacity ?? 1,
            blend: preset.blend === 'multiply',
            dot: st.points?.length ? { x: st.points[0][0], y: st.points[0][1], r: dotRadius(st.size || 4) } : null,
          }
        }),
    }))
    .filter((l) => l.ink.length > 0)
})

const wrapStyle = computed(() => {
  if (!props.background || props.background === 'transparent') return undefined
  if (props.background === 'checker') {
    return {
      background: 'repeating-conic-gradient(#ececec 0% 25%, #fff 0% 50%) 0 0 / 16px 16px',
    }
  }
  return { background: props.background }
})
</script>

<template>
  <div class="gm-surface-wrap" :style="wrapStyle">
    <!-- Dedicated 120fps High-DPI Canvas 2D layer for realistic granular graphite pencil strokes -->
    <canvas ref="pencilCanvasEl" class="gm-pencil-canvas" aria-hidden="true" />

    <!-- Crisp Vector SVG layer for pen, fineliner, highlighter, and direct-DOM hover cursor -->
    <svg
      ref="svgEl"
      width="100%"
      height="100%"
      :viewBox="`0 0 ${board.w} ${board.h}`"
      shape-rendering="geometricPrecision"
      class="gm-surface"
      :style="{
        pointerEvents: disabled ? 'none' : undefined,
        touchAction: disabled ? 'auto' : 'none',
        userSelect: disabled ? 'auto' : 'none',
        WebkitUserSelect: disabled ? 'auto' : 'none',
        WebkitTouchCallout: disabled ? 'default' : 'none',
        cursor: disabled ? 'default' : showBrushCursor ? 'none' : 'crosshair',
      }"
      @pointerenter="onPointerEnter"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="endGesture"
      @pointercancel="endGesture"
      @lostpointercapture="endGesture"
      @pointerleave="onPointerLeave"
      @selectstart.prevent
      @contextmenu.prevent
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
                  stroke-linejoin="round"
                  :style="s.blend ? { mixBlendMode: 'multiply' } : undefined"
                />
                <path
                  v-else-if="s.d"
                  :ref="(el) => bindStrokeEl(s.id, el)"
                  :d="s.d"
                  :fill="s.color"
                  :fill-opacity="s.opacity"
                  :style="s.blend ? { mixBlendMode: 'multiply' } : undefined"
                />
                <circle
                  v-else-if="s.dot"
                  :ref="(el) => bindStrokeEl(s.id, el)"
                  :cx="s.dot.x"
                  :cy="s.dot.y"
                  :r="s.dot.r"
                  :fill="s.color"
                  :fill-opacity="s.opacity"
                  :style="s.blend ? { mixBlendMode: 'multiply' } : undefined"
                />
              </template>
            </g>
          </template>

          <!-- Direct-DOM rAF-batched live stroke for vector pens (0 Vue re-renders while drawing!) -->
          <path ref="livePathEl" d="" fill="none" />
          <circle ref="liveDotEl" cx="0" cy="0" r="0" fill="none" />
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
