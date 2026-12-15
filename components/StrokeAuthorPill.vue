<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { dotRadius, pointHitsEntry, strokePath } from '../engine/index.js'
import { formatShortTime } from '../utils/clusters.js'

const props = defineProps({
  entries: { type: Array, default: () => [] },
  hostEl: { type: Object, default: null },
  board: { type: Object, required: true },
  scale: { type: Number, default: 1 },
})

const pillEl = ref(null)
const hoveredEntry = shallowRef(null)
const visible = ref(false)

let clearTimer = null
let rafId = 0
let hoverKey = ''

function hideNow() {
  clearTimeout(clearTimer)
  if (visible.value) visible.value = false
}

function hideSoon() {
  if (!visible.value) return
  clearTimeout(clearTimer)
  clearTimer = setTimeout(() => {
    visible.value = false
  }, 36)
}

function positionPill(lx, ly, s) {
  const el = pillEl.value
  if (!el || !props.board?.w || !props.board?.h) return
  const maxW = props.board.w * s
  const maxH = props.board.h * s
  const flipBelow = ly < 48
  const px = Math.round(Math.max(8, Math.min(maxW - 180, lx + 14)))
  const py = Math.round(Math.max(8, Math.min(maxH - 34, flipBelow ? ly + 18 : ly - 36)))
  el.style.transform = `translate3d(${px}px, ${py}px, 0)`
}

function onMove(e) {
  if (!props.entries.length || !props.board?.w || !props.board?.h) return
  if (e.pointerType === 'touch' || e.buttons > 0) {
    hideNow()
    return
  }
  const target = e.target
  if (
    target instanceof Element &&
    target.closest(
      '.ge-topbar, .ge-rail, .ge-mobile-nav, .ge-sheet-scrim, .ge-sheet-panel, .ge-cmd-backdrop, .ge-notif-panel, .ge-confirm-dialog, .m3-scrim, .m3-topbar, .m3-rail, .m3-bottom-nav, .gm-dock, .overlay, .modal, .gm-text-editor, .gm-text-note',
    )
  ) {
    hideNow()
    return
  }
  const clientX = e.clientX
  const clientY = e.clientY
  if (rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    const host = props.hostEl
    if (!host) return
    const rect = host.getBoundingClientRect()
    const s = props.scale || 1
    const lx = clientX - rect.left
    const ly = clientY - rect.top
    if (lx < 0 || ly < 0 || lx > props.board.w * s || ly > props.board.h * s) {
      hideSoon()
      return
    }
    const bx = lx / s
    const by = ly / s
    let hit = null
    for (let i = props.entries.length - 1; i >= 0; i--) {
      if (pointHitsEntry(bx, by, props.entries[i])) {
        hit = props.entries[i]
        break
      }
    }
    if (hit) {
      clearTimeout(clearTimer)
      positionPill(lx, ly, s)
      if (hoverKey !== hit.hitKey) {
        hoverKey = hit.hitKey
        hoveredEntry.value = hit
      }
      if (!visible.value) visible.value = true
    } else {
      hideSoon()
    }
  })
}

watch(
  () => [props.entries.length, props.board?.w, props.board?.h],
  ([len]) => {
    if (!len) {
      hoverKey = ''
      visible.value = false
    }
  },
)

onMounted(() => {
  window.addEventListener('pointermove', onMove, { passive: true })
  window.addEventListener('pointerdown', hideNow, { passive: true })
  window.addEventListener('scroll', hideNow, { passive: true, capture: true })
  window.addEventListener('blur', hideNow)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerdown', hideNow)
  window.removeEventListener('scroll', hideNow, true)
  window.removeEventListener('blur', hideNow)
  clearTimeout(clearTimer)
  if (rafId) cancelAnimationFrame(rafId)
})

const halo = computed(() => {
  const st = hoveredEntry.value?.stroke
  if (!st) return null
  const d = strokePath(st.pen || 'pen', st.size || 4, st.points, false, st.shape)
  return {
    d,
    point: st.points[0],
    size: st.size || 4,
    color: hoveredEntry.value.author.color,
  }
})

const timeLabel = computed(() =>
  hoveredEntry.value && !hoveredEntry.value.author.mine
    ? formatShortTime(hoveredEntry.value.author.updatedAt)
    : '',
)
</script>

<template>
  <svg
    v-if="halo"
    class="gm-hover-halo-svg"
    :class="{ 'is-visible': visible }"
    :viewBox="`0 0 ${board.w} ${board.h}`"
    :style="{ width: `${board.w * scale}px`, height: `${board.h * scale}px` }"
    aria-hidden="true"
  >
    <path
      v-if="halo.d"
      :d="halo.d"
      :fill="halo.color"
      :fill-opacity="0.22"
      :stroke="halo.color"
      stroke-width="4"
      :stroke-opacity="0.28"
      stroke-linejoin="round"
      stroke-linecap="round"
    />
    <circle
      v-else
      :cx="halo.point[0]"
      :cy="halo.point[1]"
      :r="dotRadius(halo.size) + 3"
      :fill="halo.color"
      :fill-opacity="0.28"
    />
  </svg>

  <div
    ref="pillEl"
    class="gm-author-pill"
    :class="{ 'is-visible': visible && !!hoveredEntry }"
    role="status"
    :aria-hidden="!(visible && hoveredEntry)"
    :style="{ '--gm-author-color': hoveredEntry?.author?.color || '#111111' }"
  >
    <template v-if="hoveredEntry">
      <span class="gm-sap-avatar" aria-hidden="true">
        <img v-if="hoveredEntry.author.avatar" :src="hoveredEntry.author.avatar" alt="" />
        <template v-else>{{ (hoveredEntry.author.name || '?')[0] }}</template>
      </span>
      <span class="gm-sap-name">{{ hoveredEntry.author.name }}</span>
      <span v-if="hoveredEntry.author.mine" class="gm-sap-tag">我</span>
      <span v-else-if="timeLabel" class="gm-sap-time">{{ timeLabel }}</span>
    </template>
  </div>
</template>
