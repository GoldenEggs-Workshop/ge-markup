<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  dotRadius,
  eraseLayers,
  nextId,
  PEN_BY_ID,
  pencilEffectiveOpacity,
  polylinePath,
  runPoints,
  strokeAvgTilt,
  strokeHitsSegment,
  strokePath,
} from '../engine/index.js'
import { isPaleHex } from '../utils/colors.js'
import { getGraphiteTile, graphiteKey } from '../utils/graphite.js'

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

const uid = `gm${Math.random().toString(36).slice(2, 9)}`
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
  const d = strokePath(st.pen, st.size || 4, pts, true, st.shape)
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
  const half = (st.size || 4) * 0.5
  const b = { minX: minX - half, minY: minY - half, maxX: maxX + half, maxY: maxY + half }
  boundsCache.set(pts, { size: st.size, b })
  return b
}

// Direct DOM element map for zero-re-render 120fps eraser hover & drag dimming!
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
let straight = null
let realPressure = false
let liveRaf = 0
let liveDirty = false
let lastLiveTs = 0
let lastCursorTs = 0
let lastStylusTs = 0
let lastHoverX = -9999
let lastHoverY = -9999
let lastHoverTilt = 0
let lastHoverAzimuth = null
let cursorVisible = false
let cachedMetric = null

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
  if (e.pointerType === 'pen' && !sawPen.value) sawPen.value = true
  // Palm rejection: once a stylus is detected, ignore accidental finger touches.
  return e.pointerType === 'touch' && sawPen.value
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
  const tilt = tiltDeg > 24 ? Math.min(1, Math.round(((tiltDeg - 24) / 36) * 100) / 100) : 0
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
  if (stylus.tilt > 0) {
    return stylus.azimuth !== null
      ? [x, y, stylus.pressure, stylus.tilt, stylus.azimuth]
      : [x, y, stylus.pressure, stylus.tilt]
  }
  return [x, y, stylus.pressure]
}

// GPU-cached procedural paper-tooth graphite patterns (zero CPU feTurbulence filters!)
const graphitePatterns = computed(() => {
  const map = new Map()
  const add = (color, shading) => {
    const key = graphiteKey(color, shading)
    if (map.has(key)) return
    const url = getGraphiteTile(color, shading)
    if (!url) return
    map.set(key, { id: `gp-${uid}-${map.size}`, key, url })
  }
  const list = Array.isArray(props.strokes) ? props.strokes : []
  for (let i = 0; i < list.length; i++) {
    const st = list[i]
    if (!st || st.erase || st.pen !== 'pencil') continue
    add(st.color || '#111111', strokeAvgTilt(st) > 0.22)
  }
  // Pre-warm both upright & shading patterns for active pencil color so live strokes never mutate <defs>.
  if (props.tool.kind === 'pen' && props.tool.pen === 'pencil') {
    const c = props.tool.color || '#111111'
    add(c, false)
    add(c, true)
  }
  return map
})

const graphitePatternList = computed(() => [...graphitePatterns.value.values()])

function graphiteFill(color, shading) {
  const entry = graphitePatterns.value.get(graphiteKey(color, shading))
  return entry ? `url(#${entry.id})` : color || '#111111'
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
  if (props.tool.kind === 'pen' && props.tool.pen === 'pencil' && tilt > 0.05) {
    const preset = PEN_BY_ID.pencil
    const sideBoost = Math.max(rx * (preset.tiltSpread || 3.8), preset.tiltMinSide || 9.5) * Math.pow(tilt, 1.1)
    rx = rx + sideBoost
    ry = ry + sideBoost * 0.42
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
  livePathEl.value?.setAttribute('d', '')
  liveDotEl.value?.setAttribute('r', '0')
}

function renderLiveDom() {
  liveRaf = 0
  if (!liveDirty || !drawingNow || props.tool.kind !== 'pen' || !pointsBuf.length) return
  liveDirty = false
  const preset = PEN_BY_ID[props.tool.pen] || PEN_BY_ID.pen
  const size = props.tool.size || preset.defaultSize
  const shape = {
    ...(props.tool.shape || {}),
    simulatePressure: preset.ignorePressure ? false : !realPressure,
  }
  const d = strokePath(preset.id, size, pointsBuf, false, shape)
  const isGraphite = preset.texture === 'graphite'
  const color = props.tool.color || '#111111'
  const tempStroke = isGraphite
    ? { pen: 'pencil', opacity: props.tool.opacity ?? preset.defaultOpacity, points: pointsBuf, shape }
    : null
  const isShading = isGraphite && strokeAvgTilt(tempStroke) > 0.22
  const fill = isGraphite ? graphiteFill(color, isShading) : color
  const opacity = String(isGraphite ? pencilEffectiveOpacity(tempStroke) : (props.tool.opacity ?? 1))
  const blend = preset.blend === 'multiply' ? 'multiply' : ''

  const pathNode = livePathEl.value
  const dotNode = liveDotEl.value
  if (d && pathNode) {
    pathNode.setAttribute('d', d)
    pathNode.setAttribute('fill', fill)
    pathNode.setAttribute('fill-opacity', opacity)
    pathNode.style.mixBlendMode = blend
    dotNode?.setAttribute('r', '0')
  } else if (dotNode && pointsBuf.length) {
    pathNode?.setAttribute('d', '')
    dotNode.setAttribute('cx', String(pointsBuf[0][0]))
    dotNode.setAttribute('cy', String(pointsBuf[0][1]))
    dotNode.setAttribute('r', String(dotRadius(size)))
    dotNode.setAttribute('fill', fill)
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
  if (hoverEraseId !== null && !erasingIdSet.has(hoverEraseId)) {
    const prevEl = strokeElMap.get(hoverEraseId)
    if (prevEl) prevEl.style.opacity = ''
  }
  hoverEraseId = nextId
  if (nextId !== null && !erasingIdSet.has(nextId)) {
    const nextEl = strokeElMap.get(nextId)
    if (nextEl) nextEl.style.opacity = '0.42'
  }
}

function clearEraseVisuals() {
  if (hoverEraseRaf) {
    cancelAnimationFrame(hoverEraseRaf)
    hoverEraseRaf = 0
  }
  setHoverEraseDom(null)
  for (const id of erasingIdSet) {
    const el = strokeElMap.get(id)
    if (el) el.style.opacity = ''
  }
  erasingIdSet.clear()
}

// Whole-stroke object eraser: fast AABB pre-filter + exact segment hit test + direct-DOM fade (0 Vue re-renders!)
function sweepErase(ax, ay, bx, by) {
  const radius = Math.max(6, (props.tool.size || 18) / 2)
  const minX = Math.min(ax, bx) - radius
  const maxX = Math.max(ax, bx) + radius
  const minY = Math.min(ay, by) - radius
  const maxY = Math.max(ay, by) + radius
  const list = Array.isArray(props.strokes) ? props.strokes : []
  for (let i = 0; i < list.length; i++) {
    const st = list[i]
    if (!st || st.erase || st.pen === 'text' || erasingIdSet.has(st.id)) continue
    const b = cachedStrokeBounds(st)
    if (!b || b.maxX < minX || b.minX > maxX || b.maxY < minY || b.minY > maxY) continue
    if (strokeHitsSegment(st, ax, ay, bx, by, radius)) {
      erasingIdSet.add(st.id)
      const el = strokeElMap.get(st.id)
      if (el) el.style.opacity = '0.16'
    }
  }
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
  if (activePointer !== null) return
  e.preventDefault()
  refreshMetric()
  emit('interact')
  activePointer = e.pointerId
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
  const stylus = extractStylus(e)
  if (stylus.hasRealPressure) realPressure = true
  if (stylus.isPen) emitStylusThrottled({ pressure: stylus.pressure, tilt: stylus.tiltDeg, hovering: false })
  pointsBuf = [makePoint(x, y, stylus)]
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
        ...(stylus.tilt > 0
          ? run.map(([rx, ry, rp]) =>
              stylus.azimuth !== null ? [rx, ry, rp, stylus.tilt, stylus.azimuth] : [rx, ry, rp, stylus.tilt],
            )
          : run),
      ]
      changed = true
      continue
    }

    straight = null
    const last = pointsBuf[pointsBuf.length - 1]
    const minDist = stylus.tilt > 0.2 ? 2.6 : 1.8
    if (last && Math.hypot(pt.x - last[0], pt.y - last[1]) < minDist) continue
    pointsBuf.push(makePoint(pt.x, pt.y, stylus))
    changed = true
  }

  if (changed) {
    scheduleLiveDom()
    emitLiveThrottled(pointsBuf)
  }
}

function endGesture(e) {
  if (e && e.pointerId !== activePointer) return
  activePointer = null

  if (erasingNow) {
    erasingNow = false
    lastErasePt = null
    const ids = [...erasingIdSet]
    clearEraseVisuals()
    if (ids.length) emit('erase', ids)
    return
  }

  if (!drawingNow) return
  drawingNow = false
  straight = null
  const pts = pointsBuf
  pointsBuf = []
  clearLiveDom()
  if (!pts.length) return
  emit('commit', buildStroke(pts))
}

function onPointerLeave(e) {
  lastHoverTilt = 0
  lastHoverAzimuth = null
  updateCursorDom(0, 0, false)
  setHoverEraseDom(null)
  endGesture(e)
}

watch(
  () => [props.tool.kind, props.tool.pen, props.tool.size],
  () => {
    if (props.tool.kind !== 'eraser') setHoverEraseDom(null)
    if (cursorVisible) updateCursorDom(lastHoverX, lastHoverY, true, lastHoverTilt, lastHoverAzimuth)
  },
)

watch(
  () => [props.board.w, props.board.h],
  invalidateMetric,
)

onMounted(() => {
  window.addEventListener('resize', invalidateMetric, { passive: true })
  window.addEventListener('scroll', invalidateMetric, { passive: true, capture: true })
})

onBeforeUnmount(() => {
  clearLiveDom()
  clearEraseVisuals()
  window.removeEventListener('resize', invalidateMetric)
  window.removeEventListener('scroll', invalidateMetric, { capture: true })
})

const renderedLayers = computed(() => {
  const all = Array.isArray(props.strokes) ? props.strokes : []
  return eraseLayers(all).map((layer) => ({
    erasers: layer.erasers.map((i) => ({
      d: polylinePath(all[i].points),
      width: all[i].size,
    })),
    ink: layer.ink.map((i) => {
      const st = all[i]
      const preset = PEN_BY_ID[st.pen] || PEN_BY_ID.pen
      const isGraphite = preset.texture === 'graphite'
      const isShading = isGraphite && strokeAvgTilt(st) > 0.22
      const opacity = isGraphite ? pencilEffectiveOpacity(st) : (st.opacity ?? 1)
      const color = st.color || '#111111'
      return {
        id: st.id ?? i,
        d: cachedStrokePath(st),
        fill: isGraphite ? graphiteFill(color, isShading) : color,
        opacity,
        blend: preset.blend === 'multiply',
        dot: st.points?.length ? { x: st.points[0][0], y: st.points[0][1], r: dotRadius(st.size || 4) } : null,
      }
    }),
  }))
})
</script>

<template>
  <svg
    ref="svgEl"
    width="100%"
    height="100%"
    :viewBox="`0 0 ${board.w} ${board.h}`"
    class="gm-surface"
    :style="{
      pointerEvents: disabled ? 'none' : undefined,
      touchAction: disabled ? 'auto' : 'none',
      userSelect: disabled ? 'auto' : 'none',
      WebkitUserSelect: disabled ? 'auto' : 'none',
      cursor: disabled ? 'default' : showBrushCursor ? 'none' : 'crosshair',
    }"
    @pointerenter="onPointerEnter"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="endGesture"
    @pointercancel="endGesture"
    @pointerleave="onPointerLeave"
    @contextmenu.prevent
  >
    <defs>
      <!-- GPU-cached procedural paper-tooth graphite tiles (zero CPU feTurbulence filters!) -->
      <pattern
        v-for="gp in graphitePatternList"
        :id="gp.id"
        :key="gp.key"
        width="128"
        height="128"
        patternUnits="userSpaceOnUse"
      >
        <image :href="gp.url" width="128" height="128" />
      </pattern>

      <pattern v-if="background === 'checker'" :id="`c-${uid}`" width="16" height="16" patternUnits="userSpaceOnUse">
        <rect width="16" height="16" fill="#fff" />
        <rect width="8" height="8" fill="#ececec" />
        <rect x="8" y="8" width="8" height="8" fill="#ececec" />
      </pattern>

      <clipPath :id="`b-${uid}`">
        <rect x="0" y="0" :width="board.w" :height="board.h" />
      </clipPath>
    </defs>

    <g>
      <rect
        v-if="background && background !== 'transparent'"
        x="0"
        y="0"
        :width="board.w"
        :height="board.h"
        :fill="background === 'checker' ? `url(#c-${uid})` : background"
      />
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
                v-if="s.d"
                :ref="(el) => bindStrokeEl(s.id, el)"
                :d="s.d"
                :fill="s.fill"
                :fill-opacity="s.opacity"
                :style="s.blend ? { mixBlendMode: 'multiply' } : undefined"
              />
              <circle
                v-else-if="s.dot"
                :ref="(el) => bindStrokeEl(s.id, el)"
                :cx="s.dot.x"
                :cy="s.dot.y"
                :r="s.dot.r"
                :fill="s.fill"
                :fill-opacity="s.opacity"
                :style="s.blend ? { mixBlendMode: 'multiply' } : undefined"
              />
            </template>
          </g>
        </template>

        <!-- Direct-DOM rAF-batched live stroke (0 Vue re-renders while drawing!) -->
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
</template>
