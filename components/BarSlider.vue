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
let dragging = false
let pressedAt = 0

const KNOB = 16

function valueAt(clientX, clientY) {
  const el = trackEl.value
  if (!el) return props.value
  const r = el.getBoundingClientRect()
  const usable = Math.max(1, (props.vertical ? r.height : r.width) - KNOB)
  const along = props.vertical ? r.bottom - clientY - KNOB / 2 : clientX - r.left - KNOB / 2
  const t = Math.min(1, Math.max(0, along / usable))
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

function onPointerDown(e) {
  e.preventDefault()
  try {
    e.currentTarget.setPointerCapture(e.pointerId)
  } catch {}
  dragging = true
  tracking.value = false
  pressedAt = props.vertical ? e.clientY : e.clientX
  emit('change', valueAt(e.clientX, e.clientY))
}

function onPointerMove(e) {
  if (!dragging) return
  const pos = props.vertical ? e.clientY : e.clientX
  if (Math.abs(pos - pressedAt) > 4) tracking.value = true
  emit('change', valueAt(e.clientX, e.clientY))
}

function onPointerEnd() {
  dragging = false
  tracking.value = false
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
      role="slider"
      :aria-label="label"
      :aria-valuemin="min"
      :aria-valuemax="max"
      :aria-valuenow="value"
      :aria-valuetext="display"
      tabindex="0"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerEnd"
      @pointercancel="onPointerEnd"
      @keydown="onKeydown"
    >
      <span class="gm-slider-groove">
        <span v-if="checker" class="gm-slider-checker" />
        <span class="gm-slider-fill" :style="fillStyle" />
      </span>
      <span class="gm-slider-knob" :style="knobStyle" />
    </div>
  </div>
</template>
