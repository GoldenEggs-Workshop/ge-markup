<script setup>
import { computed } from 'vue'

const props = defineProps({
  peers: { type: Array, default: () => [] },
  board: { type: Object, required: true },
  scale: { type: Number, default: 1 },
})

const items = computed(() => {
  if (!props.peers?.length || !props.board?.w) return []
  return props.peers.map((p) => {
    const bw = p.board?.w || props.board.w
    const bh = p.board?.h || props.board.h
    const sx = bw ? (props.board.w / bw) * props.scale : props.scale
    const sy = bh ? (props.board.h / bh) * props.scale : props.scale
    const x = Math.max(0, Math.min(props.board.w * props.scale, (p.x || 0) * sx))
    const y = Math.max(0, Math.min(props.board.h * props.scale, (p.y || 0) * sy))
    return {
      key: p.peerKey || p.open_id,
      name: p.name || '协作者',
      color: p.color || '#0588f0',
      x,
      y,
    }
  })
})
</script>

<template>
  <div
    v-if="items.length"
    class="gm-cursors-layer"
    :style="{ width: `${board.w * scale}px`, height: `${board.h * scale}px` }"
    aria-hidden="true"
  >
    <div
      v-for="p in items"
      :key="p.key"
      class="gm-peer-cursor"
      :style="{ transform: `translate3d(${p.x}px, ${p.y}px, 0)`, '--gm-peer-color': p.color }"
    >
      <svg width="16" height="18" viewBox="0 0 16 18" fill="none" class="gm-peer-arrow">
        <path
          d="M1.2 1.2L6.4 16.2L8.9 10.1L14.8 7.8L1.2 1.2Z"
          fill="var(--gm-peer-color)"
          stroke="#ffffff"
          stroke-width="1.5"
          stroke-linejoin="round"
        />
      </svg>
      <span class="gm-peer-pill">{{ p.name }}</span>
    </div>
  </div>
</template>
