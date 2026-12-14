<script setup>
import { computed, ref, shallowRef } from 'vue'
import {
  dotRadius,
  eraseLayers,
  nextId,
  PEN_BY_ID,
  pencilEffectiveOpacity,
  polylinePath,
  runPoints,
  strokeHitsSegment,
  strokePath,
} from '../engine/index.js'
import { isPaleHex } from '../utils/colors.js'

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
const current = shallowRef([])
const erasingIds = shallowRef(new Set())
const hover = ref(null)
const lastHover = ref(null)
const sawPen = ref(false)
const hoverTilt = ref(0)

let drawingNow = false
let erasingNow = false
let lastErasePt = null
let pointsBuf = []
let activePointer = null
let straight = null
let realPressure = false
let lastLiveTs = 0
let lastCursorTs = 0
let lastStylusTs = 0

function toBoard(clientX, clientY) {
  const el = svgEl.value
  if (!el || !props.board?.w || !props.board?.h) return { x: 0, y: 0 }
  const rect = el.getBoundingClientRect()
  const scale = Math.min(rect.width / props.board.w, rect.height / props.board.h) || 1
  const offsetX = (rect.width - props.board.w * scale) / 2
  const offsetY = (rect.height - props.board.h * scale) / 2
  return {
    x: (clientX - rect.left - offsetX) / scale,
    y: (clientY - rect.top - offsetY) / scale,
  }
}

function ignoreEvent(e) {
  if (props.disabled) return true
  if (e.pointerType === 'pen') sawPen.value = true
  // Palm rejection: once a stylus is detected, ignore accidental finger touches.
  return e.pointerType === 'touch' && sawPen.value
}

// Compute normalized stylus tilt (0 = upright <= 18 deg, 1 = laid flat >= 66 deg for pencil shading).
function extractStylus(e) {
  if (e.pointerType !== 'pen') {
    return { isPen: false, hasRealPressure: false, pressure: 0.5, tilt: 0, tiltDeg: 0 }
  }
  const hasPressureVal = typeof e.pressure === 'number' && e.pressure > 0
  const rawP = hasPressureVal ? e.pressure : 0.5
  const hasRealPressure = e.buttons > 0 && hasPressureVal && rawP !== 0.5
  const tiltDeg = Math.hypot(e.tiltX || 0, e.tiltY || 0)
  const tilt = tiltDeg > 18 ? Math.min(1, Math.round(((tiltDeg - 18) / 48) * 100) / 100) : 0
  return { isPen: true, hasRealPressure, pressure: rawP, tilt, tiltDeg: Math.round(tiltDeg) }
}

function emitStylusThrottled(info) {
  const now = Date.now()
  if (now - lastStylusTs < 40) return
  lastStylusTs = now
  emit('stylus', info)
}

function makePoint(x, y, stylus) {
  return stylus.tilt > 0 ? [x, y, stylus.pressure, stylus.tilt] : [x, y, stylus.pressure]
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
  if (now - lastLiveTs < 50) return
  lastLiveTs = now
  emit('live', buildStroke(pts, 0))
}

function emitCursorThrottled(x, y, active) {
  const now = Date.now()
  if (now - lastCursorTs < 50) return
  lastCursorTs = now
  emit('cursor', {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    active,
  })
}

// Whole-stroke object eraser: sweeps segment (ax, ay) -> (bx, by) and marks touched strokes for deletion.
function sweepErase(ax, ay, bx, by) {
  const radius = Math.max(6, (props.tool.size || 20) / 2)
  const list = Array.isArray(props.strokes) ? props.strokes : []
  let added = false
  const next = new Set(erasingIds.value)
  for (let i = 0; i < list.length; i++) {
    const st = list[i]
    if (!st || st.erase || st.pen === 'text' || next.has(st.id)) continue
    if (strokeHitsSegment(st, ax, ay, bx, by, radius)) {
      next.add(st.id)
      added = true
    }
  }
  if (added) erasingIds.value = next
}

function onPointerDown(e) {
  if (ignoreEvent(e)) return
  if (activePointer !== null) return
  e.preventDefault()
  emit('interact')
  activePointer = e.pointerId
  try {
    svgEl.value?.setPointerCapture(e.pointerId)
  } catch {}
  const { x, y } = toBoard(e.clientX, e.clientY)

  if (props.tool.kind === 'eraser') {
    erasingNow = true
    lastErasePt = { x, y }
    erasingIds.value = new Set()
    sweepErase(x, y, x, y)
    return
  }

  drawingNow = true
  straight = null
  realPressure = false
  const stylus = extractStylus(e)
  if (stylus.hasRealPressure) realPressure = true
  if (stylus.isPen) emitStylusThrottled({ pressure: stylus.pressure, tilt: stylus.tiltDeg, hovering: false })
  const p = makePoint(x, y, stylus)
  pointsBuf = [p]
  current.value = [p]
  emitLiveThrottled(pointsBuf)
}

function onPointerMove(e) {
  if (ignoreEvent(e)) return
  const { x, y } = toBoard(e.clientX, e.clientY)
  if (e.pointerType !== 'touch') {
    hover.value = { x, y }
    lastHover.value = { x, y }
    if (e.pointerType === 'pen') {
      const hoverStylus = extractStylus(e)
      hoverTilt.value = hoverStylus.tilt
      if (e.buttons === 0) {
        emitStylusThrottled({ pressure: 0, tilt: hoverStylus.tiltDeg, hovering: true })
      }
    } else if (hoverTilt.value !== 0) {
      hoverTilt.value = 0
    }
  }
  emitCursorThrottled(x, y, e.buttons > 0)
  if (e.pointerId !== activePointer) return

  // High-refresh 120Hz/240Hz Apple Pencil & tablet sampling via getCoalescedEvents.
  const batch = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
  const samples = batch.length ? batch : [e]

  if (erasingNow) {
    for (const ev of samples) {
      const pt = toBoard(ev.clientX, ev.clientY)
      const prev = lastErasePt || pt
      sweepErase(prev.x, prev.y, pt.x, pt.y)
      lastErasePt = pt
    }
    return
  }

  if (!drawingNow) return

  let changed = false
  for (const ev of samples) {
    const stylus = extractStylus(ev)
    if (stylus.hasRealPressure) realPressure = true
    if (stylus.isPen) emitStylusThrottled({ pressure: stylus.pressure, tilt: stylus.tiltDeg, hovering: false })
    const pt = toBoard(ev.clientX, ev.clientY)
    const pts = pointsBuf

    if (e.shiftKey) {
      if (!straight) {
        straight = {
          anchor: pts[pts.length - 1] ?? makePoint(pt.x, pt.y, stylus),
          heading: null,
          settled: pts,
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
        ...(stylus.tilt > 0 ? run.map(([rx, ry, rp]) => [rx, ry, rp, stylus.tilt]) : run),
      ]
      changed = true
      continue
    }

    straight = null
    const last = pts[pts.length - 1]
    const minDist = realPressure ? 0.8 : 1.1
    if (last && Math.hypot(pt.x - last[0], pt.y - last[1]) < minDist) continue
    pointsBuf = [...pts, makePoint(pt.x, pt.y, stylus)]
    changed = true
  }

  if (changed) {
    current.value = pointsBuf
    emitLiveThrottled(pointsBuf)
  }
}

function endGesture(e) {
  if (e && e.pointerId !== activePointer) return
  activePointer = null

  if (erasingNow) {
    erasingNow = false
    lastErasePt = null
    const ids = [...erasingIds.value]
    erasingIds.value = new Set()
    if (ids.length) emit('erase', ids)
    return
  }

  if (!drawingNow) return
  drawingNow = false
  straight = null
  const pts = pointsBuf
  pointsBuf = []
  current.value = []
  if (!pts.length) return
  emit('commit', buildStroke(pts))
}

function onPointerLeave(e) {
  hover.value = null
  hoverTilt.value = 0
  endGesture(e)
}

const overBoard = computed(() => {
  const h = hover.value
  return !!h && h.x >= 0 && h.y >= 0 && h.x <= props.board.w && h.y <= props.board.h
})

// Preview which whole stroke will be erased when Apple Pencil or mouse hovers over it in eraser mode.
const hoverEraseIds = computed(() => {
  if (props.disabled || props.tool.kind !== 'eraser' || !overBoard.value || erasingIds.value.size) return null
  const h = hover.value
  const radius = Math.max(6, (props.tool.size || 18) / 2)
  const list = Array.isArray(props.strokes) ? props.strokes : []
  let hits = null
  for (let i = 0; i < list.length; i++) {
    const st = list[i]
    if (!st || st.erase || st.pen === 'text') continue
    if (strokeHitsSegment(st, h.x, h.y, h.x, h.y, radius)) {
      if (!hits) hits = new Set()
      hits.add(st.id)
    }
  }
  return hits
})

const renderedLayers = computed(() => {
  const all = Array.isArray(props.strokes) ? props.strokes : []
  const fading = erasingIds.value
  const hoverFade = hoverEraseIds.value
  return eraseLayers(all).map((layer) => ({
    erasers: layer.erasers.map((i) => ({
      d: polylinePath(all[i].points),
      width: all[i].size,
    })),
    ink: layer.ink.map((i) => {
      const st = all[i]
      const preset = PEN_BY_ID[st.pen] || PEN_BY_ID.pen
      const isGraphite = preset.texture === 'graphite'
      const baseOpacity = isGraphite ? pencilEffectiveOpacity(st) : (st.opacity ?? 1)
      const opacity = fading.has(st.id)
        ? Math.min(0.16, baseOpacity * 0.22)
        : hoverFade?.has(st.id)
          ? baseOpacity * 0.45
          : baseOpacity
      return {
        id: st.id ?? i,
        d: strokePath(st.pen, st.size || 4, st.points, true, st.shape),
        color: st.color || '#111111',
        opacity,
        blend: preset.blend === 'multiply',
        graphite: isGraphite,
        dot: st.points?.length ? { x: st.points[0][0], y: st.points[0][1], r: dotRadius(st.size || 4) } : null,
      }
    }),
  }))
})

const livePenPath = computed(() => {
  if (props.tool.kind !== 'pen' || !current.value.length) return null
  const preset = PEN_BY_ID[props.tool.pen] || PEN_BY_ID.pen
  const size = props.tool.size || preset.defaultSize
  const shape = {
    ...(props.tool.shape || {}),
    simulatePressure: preset.ignorePressure ? false : !realPressure,
  }
  const d = strokePath(preset.id, size, current.value, false, shape)
  const isGraphite = preset.texture === 'graphite'
  const tempStroke = isGraphite
    ? { pen: 'pencil', opacity: props.tool.opacity ?? preset.defaultOpacity, points: current.value, shape }
    : null
  return {
    d,
    dot: !d && current.value.length ? { x: current.value[0][0], y: current.value[0][1], r: dotRadius(size) } : null,
    color: props.tool.color || '#111111',
    opacity: isGraphite ? pencilEffectiveOpacity(tempStroke) : (props.tool.opacity ?? 1),
    blend: preset.blend === 'multiply',
    graphite: isGraphite,
  }
})

const cursorOnDark = computed(() => {
  if (props.background && props.background !== 'transparent' && props.background !== 'checker') {
    return !isPaleHex(props.background)
  }
  return props.theme === 'dark'
})

const cursorRadius = computed(() => {
  let base = (props.tool.size || 5) / 2
  if (props.tool.kind === 'pen' && props.tool.pen === 'pencil' && hoverTilt.value > 0) {
    base *= 1 + hoverTilt.value * (PEN_BY_ID.pencil.tiltSpread || 0)
  }
  return Math.max(base, 3.5)
})

const cursorEnabled = computed(() => !props.disabled && (props.showBrushCursor || sawPen.value))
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
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="endGesture"
    @pointercancel="endGesture"
    @pointerleave="onPointerLeave"
    @contextmenu.prevent
  >
    <defs>
      <!-- Realistic paper-tooth graphite texture filter for pencil strokes -->
      <filter :id="`gr-${uid}`" x="-4%" y="-4%" width="108%" height="108%" color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="noise" />
        <feComponentTransfer in="noise" result="grain">
          <feFuncA type="discrete" tableValues="0.24 0.54 0.84 1 1" />
        </feComponentTransfer>
        <feComposite in="SourceGraphic" in2="grain" operator="in" />
      </filter>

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
                :d="s.d"
                :fill="s.color"
                :fill-opacity="s.opacity"
                :filter="s.graphite ? `url(#gr-${uid})` : undefined"
                :style="s.blend ? { mixBlendMode: 'multiply' } : undefined"
              />
              <circle
                v-else-if="s.dot"
                :cx="s.dot.x"
                :cy="s.dot.y"
                :r="s.dot.r"
                :fill="s.color"
                :fill-opacity="s.opacity"
                :filter="s.graphite ? `url(#gr-${uid})` : undefined"
                :style="s.blend ? { mixBlendMode: 'multiply' } : undefined"
              />
            </template>
          </g>
        </template>

        <template v-if="livePenPath">
          <path
            v-if="livePenPath.d"
            :d="livePenPath.d"
            :fill="livePenPath.color"
            :fill-opacity="livePenPath.opacity"
            :filter="livePenPath.graphite ? `url(#gr-${uid})` : undefined"
            :style="livePenPath.blend ? { mixBlendMode: 'multiply' } : undefined"
          />
          <circle
            v-else-if="livePenPath.dot"
            :cx="livePenPath.dot.x"
            :cy="livePenPath.dot.y"
            :r="livePenPath.dot.r"
            :fill="livePenPath.color"
            :fill-opacity="livePenPath.opacity"
            :filter="livePenPath.graphite ? `url(#gr-${uid})` : undefined"
            :style="livePenPath.blend ? { mixBlendMode: 'multiply' } : undefined"
          />
        </template>
      </g>

      <!-- Crisp brush / whole-stroke object eraser cursor (supports Apple Pencil Hover tilt preview) -->
      <g
        v-if="cursorEnabled && lastHover"
        :opacity="overBoard ? 1 : 0"
        style="transition: opacity 120ms ease"
        pointer-events="none"
      >
        <circle
          v-if="!cursorOnDark"
          :cx="lastHover.x"
          :cy="lastHover.y"
          :r="cursorRadius"
          fill="none"
          stroke="rgba(255,255,255,0.92)"
          stroke-width="3"
        />
        <circle
          :cx="lastHover.x"
          :cy="lastHover.y"
          :r="cursorRadius"
          :fill="tool.kind === 'eraser' ? (cursorOnDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)') : 'none'"
          :stroke="cursorOnDark ? 'rgba(255,255,255,0.82)' : 'rgba(0,0,0,0.62)'"
          stroke-width="1"
          :stroke-dasharray="tool.kind === 'eraser' ? '3 2.5' : undefined"
        />
        <template v-if="tool.kind === 'eraser'">
          <path
            v-if="!cursorOnDark"
            :d="`M${lastHover.x - 3} ${lastHover.y}h6M${lastHover.x} ${lastHover.y - 3}v6`"
            stroke="rgba(255,255,255,0.9)"
            stroke-width="2.5"
          />
          <path
            :d="`M${lastHover.x - 3} ${lastHover.y}h6M${lastHover.x} ${lastHover.y - 3}v6`"
            :stroke="cursorOnDark ? 'rgba(255,255,255,0.82)' : 'rgba(0,0,0,0.62)'"
            stroke-width="1"
          />
        </template>
      </g>
    </g>
  </svg>
</template>
