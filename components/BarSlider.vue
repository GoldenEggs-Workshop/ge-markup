<script setup>
import { computed, ref } from 'vue'

// Custom tactile slider with sunken groove, smooth curve, checkerboard transparency, and floating knob.
const props = defineProps({
  label: { type: String, required: true },
  value: { type: Number, required: true },
  min: { type: Number, required: true },
  max: { type: Number, required: true },
  curve: { type: Number, default: 1 },
  display: { type: String, required: true },
  color: { type: String, default: '#111111' },
  checker: { type: Boolean, default: false },
  vertical: { type: Boolean, default: false },
})

const emit = defineEmits(['change'])

const trackEl = ref(null)
const tracking = ref(false)
const hoverKind = ref('') // '' | 'pen' | 'mouse'
const hoverPct = ref(null)
let dragging = false
let pressedAt = 0

const KNOB = 16

function ratioAt(clientX, clientY) {
  const el = trackEl.value
  if (!el) return pct.value
  const r = el.getBoundingClientRect()
  const usable = Math.max(1, (props.vertical ? r.height : r.width) - KNOB)
  const along = props.vertical ? r.bottom - clientY - KNOB / 2 : clientX - r.left - KNOB / 2
  return Math.min(1, Math.max(0, along / usable))
}

function valueAt(clientX, clientY) {
  const t = ratioAt(clientX, clientY)
  return props.min + (props.max - props.min) * Math.pow(t, props.curve)
}

const pct = computed(() => {
  const ratio = Math.min(1, Math.max(0, (props.value - props.min) / (props.max - props.min || 1)))
  return Math.pow(ratio, 1 / props.curve)
})

const at = computed(() => `calc(${KNOB / 2}px + ${pct.value} * (100% - ${KNOB}px))`)
const knobStyle = computed(() => (props.vertical ? { bottom: at.value } : { left: at.value }))
const fillStyle = computed(() => ({
  ...(props.vertical ? { height: at.value } : { width: at.value }),
  background: props.color,
}))

const hoverAt = computed(() =>
  hoverPct.value === null ? null : `calc(${KNOB / 2}px + ${hoverPct.value} * (100% - ${KNOB}px))`,
)
const hoverMarkStyle = computed(() =>
  hoverAt.value === null ? null : props.vertical ? { bottom: hoverAt.value } : { left: hoverAt.value },
)

function onPointerEnter(e) {
  if (e.pointerType === 'touch') return
  hoverKind.value = e.pointerType === 'pen' ? 'pen' : 'mouse'
  if (!dragging) hoverPct.value = ratioAt(e.clientX, e.clientY)
}

function onPointerDown(e) {
  e.preventDefault()
  try {
    e.currentTarget.setPointerCapture(e.pointerId)
  } catch {}
  dragging = true
  tracking.value = false
  hoverPct.value = null
  pressedAt = props.vertical ? e.clientY : e.clientX
  emit('change', valueAt(e.clientX, e.clientY))
}

function onPointerMove(e) {
  if (!dragging) {
    if (e.pointerType !== 'touch') {
      hoverKind.value = e.pointerType === 'pen' ? 'pen' : 'mouse'
      hoverPct.value = ratioAt(e.clientX, e.clientY)
    }
    return
  }
  const pos = props.vertical ? e.clientY : e.clientX
  if (Math.abs(pos - pressedAt) > 4) tracking.value = true
  emit('change', valueAt(e.clientX, e.clientY))
}

function onPointerEnd(e) {
  dragging = false
  tracking.value = false
  if (e && e.pointerType !== 'touch' && hoverKind.value) {
    hoverPct.value = ratioAt(e.clientX, e.clientY)
  }
}

function onPointerLeave() {
  hoverKind.value = ''
  hoverPct.value = null
}

function onKeydown(e) {
  const step = (props.max - props.min) / 50
  const up = props.vertical ? 'ArrowUp' : 'ArrowRight'
  const down = props.vertical ? 'ArrowDown' : 'ArrowLeft'
  if (e.key === up) {
    e.preventDefault()
    emit('change', Math.min(props.max, props.value + step))
  } else if (e.key === down) {
    e.preventDefault()
    emit('change', Math.max(props.min, props.value - step))
  }
}
</script>

<template>
  <div class="gm-slider-field" :class="{ 'is-vertical': vertical }">
    <div class="gm-slider-head">
      <span class="gm-slider-label">{{ label }}</span>
      <span class="gm-slider-value">{{ display }}</span>
    </div>
    <div
      ref="trackEl"
      class="gm-slider-track"
      :class="{ 'is-vertical': vertical }"
      :data-dragging="tracking || undefined"
      :data-hover="hoverKind || undefined"
      role="slider"
      :aria-label="label"
      :aria-valuemin="min"
      :aria-valuemax="max"
      :aria-valuenow="value"
      :aria-valuetext="display"
      tabindex="0"
      @pointerenter="onPointerEnter"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerEnd"
      @pointercancel="onPointerEnd"
      @pointerleave="onPointerLeave"
      @keydown="onKeydown"
    >
      <span class="gm-slider-groove">
        <span v-if="checker" class="gm-slider-checker" />
        <span class="gm-slider-fill" :style="fillStyle" />
        <span v-if="!tracking && hoverMarkStyle" class="gm-slider-hover-mark" :style="hoverMarkStyle" />
      </span>
      <span class="gm-slider-knob" :style="knobStyle" />
    </div>
  </div>
</template>
