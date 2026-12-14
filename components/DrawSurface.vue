<script setup>
import { computed, ref, shallowRef } from 'vue'
import { dotRadius, eraseLayers, nextId, PEN_BY_ID, polylinePath, runPoints, strokePath } from '../engine/index.js'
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

const emit = defineEmits(['commit', 'live', 'cursor', 'stylus'])

const uid = `gm${Math.random().toString(36).slice(2, 9)}`
const svgEl = ref(null)
const current = shallowRef([])
const hover = ref(null)
const lastHover = ref(null)

let drawingNow = false
let pointsBuf = []
let activePointer = null
let sawPen = false
let straight = null
let realPressure = false
let lastLiveTs = 0
let lastCursorTs = 0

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
  if (e.pointerType === 'pen') sawPen = true
  // Palm rejection: once a stylus is detected, ignore accidental finger touch events.
  return e.pointerType === 'touch' && sawPen
}

function detectStylusPressure(e) {
  if (e.pointerType !== 'pen') return false
  if (typeof e.pressure === 'number' && e.pressure > 0 && e.pressure !== 0.5) {
    realPressure = true
    return true
  }
  return realPressure
}

function buildStroke(pts, id = nextId()) {
  if (props.tool.kind === 'eraser') {
    return {
      id,
      pen: 'pen',
      color: '#000',
      size: props.tool.size || 28,
      opacity: 1,
      points: pts,
      erase: true,
    }
  }
  return {
    id,
    pen: props.tool.pen || 'pen',
    color: props.tool.color || '#111111',
    size: props.tool.size || 5,
    opacity: props.tool.opacity ?? 1,
    points: pts,
    shape: { ...(props.tool.shape || {}), simulatePressure: !realPressure },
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

function onPointerDown(e) {
  if (ignoreEvent(e)) return
  if (activePointer !== null) return
  e.preventDefault()
  activePointer = e.pointerId
  try {
    svgEl.value?.setPointerCapture(e.pointerId)
  } catch {}
  const { x, y } = toBoard(e.clientX, e.clientY)
  drawingNow = true
  straight = null
  realPressure = false
  if (detectStylusPressure(e)) {
    emit('stylus', { pressure: e.pressure, tiltX: e.tiltX || 0, tiltY: e.tiltY || 0 })
  }
  const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5
  const p = [x, y, pressure]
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
  }
  emitCursorThrottled(x, y, e.buttons > 0)
  if (!drawingNow || e.pointerId !== activePointer) return

  // Use getCoalescedEvents for 120Hz/240Hz Apple Pencil & graphics tablet fidelity.
  const batch = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
  const samples = batch.length ? batch : [e]

  let changed = false
  for (const ev of samples) {
    if (detectStylusPressure(ev)) {
      emit('stylus', { pressure: ev.pressure, tiltX: ev.tiltX || 0, tiltY: ev.tiltY || 0 })
    }
    const pt = toBoard(ev.clientX, ev.clientY)
    const pressure = ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 0.5
    const pts = pointsBuf

    if (e.shiftKey) {
      if (!straight) {
        straight = {
          anchor: pts[pts.length - 1] ?? [pt.x, pt.y, pressure],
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
      const tip = [straight.anchor[0] + cos * along, straight.anchor[1] + sin * along, pressure]
      pointsBuf = [...straight.settled, ...runPoints(straight.anchor, tip, pressure)]
      changed = true
      continue
    }

    straight = null
    const last = pts[pts.length - 1]
    const minDist = realPressure ? 0.8 : 1.1
    if (last && Math.hypot(pt.x - last[0], pt.y - last[1]) < minDist) continue
    pointsBuf = [...pts, [pt.x, pt.y, pressure]]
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
  endGesture(e)
}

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
      return {
        id: st.id ?? i,
        d: strokePath(st.pen, st.size || 4, st.points, true, st.shape),
        color: st.color || '#111111',
        opacity: st.opacity ?? 1,
        blend: preset.blend === 'multiply',
        dot: st.points?.length ? { x: st.points[0][0], y: st.points[0][1], r: dotRadius(st.size || 4) } : null,
      }
    }),
  }))
})

const liveEraserCut = computed(() => {
  if (props.tool.kind !== 'eraser' || !current.value.length) return null
  return { d: polylinePath(current.value), width: props.tool.size || 28 }
})

const livePenPath = computed(() => {
  if (props.tool.kind !== 'pen' || !current.value.length) return null
  const penId = props.tool.pen || 'pen'
  const size = props.tool.size || 5
  const d = strokePath(penId, size, current.value, false, {
    ...(props.tool.shape || {}),
    simulatePressure: !realPressure,
  })
  const preset = PEN_BY_ID[penId] || PEN_BY_ID.pen
  return {
    d,
    dot: !d && current.value.length ? { x: current.value[0][0], y: current.value[0][1], r: dotRadius(size) } : null,
    color: props.tool.color || '#111111',
    opacity: props.tool.opacity ?? 1,
    blend: preset.blend === 'multiply',
  }
})

const overBoard = computed(() => {
  const h = hover.value
  return !!h && h.x >= 0 && h.y >= 0 && h.x <= props.board.w && h.y <= props.board.h
})

const cursorOnDark = computed(() => {
  if (props.background && props.background !== 'transparent' && props.background !== 'checker') {
    return !isPaleHex(props.background)
  }
  return props.theme === 'dark'
})

const cursorRadius = computed(() => Math.max((props.tool.size || 5) / 2, 3.5))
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
          <g
            :mask="
              layer.erasers.length || (liveEraserCut && li === renderedLayers.length - 1)
                ? `url(#e-${uid}-${li})`
                : undefined
            "
          >
            <defs v-if="layer.erasers.length || (liveEraserCut && li === renderedLayers.length - 1)">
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
                <path
                  v-if="liveEraserCut && li === renderedLayers.length - 1"
                  :d="liveEraserCut.d"
                  fill="none"
                  stroke="#000"
                  :stroke-width="liveEraserCut.width"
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
                :style="s.blend ? { mixBlendMode: 'multiply' } : undefined"
              />
              <circle
                v-else-if="s.dot"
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

        <template v-if="livePenPath">
          <path
            v-if="livePenPath.d"
            :d="livePenPath.d"
            :fill="livePenPath.color"
            :fill-opacity="livePenPath.opacity"
            :style="livePenPath.blend ? { mixBlendMode: 'multiply' } : undefined"
          />
          <circle
            v-else-if="livePenPath.dot"
            :cx="livePenPath.dot.x"
            :cy="livePenPath.dot.y"
            :r="livePenPath.dot.r"
            :fill="livePenPath.color"
            :fill-opacity="livePenPath.opacity"
            :style="livePenPath.blend ? { mixBlendMode: 'multiply' } : undefined"
          />
        </template>
      </g>

      <!-- Crisp Apple-style brush / eraser cursor -->
      <g
        v-if="!disabled && showBrushCursor && lastHover"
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
          :fill="tool.kind === 'eraser' ? (cursorOnDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)') : 'none'"
          :stroke="cursorOnDark ? 'rgba(255,255,255,0.78)' : 'rgba(0,0,0,0.62)'"
          stroke-width="1"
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
            :stroke="cursorOnDark ? 'rgba(255,255,255,0.78)' : 'rgba(0,0,0,0.62)'"
            stroke-width="1"
          />
        </template>
      </g>
    </g>
  </svg>
</template>
