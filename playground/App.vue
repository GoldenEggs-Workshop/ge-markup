<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { inkCount, MarkupCanvas, toSvg } from '@goldeneggs/markup'

const editing = ref(true)
const theme = ref('light')
const narrow = ref(typeof window !== 'undefined' ? window.innerWidth < 720 : false)
const strokes = ref([])
const clearToken = ref(0)
const stageEl = ref(null)
const board = ref({ w: 1200, h: 720 })
const stylusInfo = ref(null) // { pressure, tilt, hovering }
const toastMsg = ref('')

let stylusTimer = null
let toastTimer = null
let ro = null

function onStylus(info) {
  stylusInfo.value = {
    pressure: Math.round((info?.pressure || 0) * 100),
    tilt: Math.round(info?.tilt || 0),
    hovering: Boolean(info?.hovering),
  }
  clearTimeout(stylusTimer)
  stylusTimer = setTimeout(() => (stylusInfo.value = null), 2000)
}

function showToast(msg) {
  toastMsg.value = msg
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toastMsg.value = ''), 2000)
}

function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme.value
}

function clearBoard() {
  clearToken.value++
  showToast('已清空（可 ⌘Z 撤销）')
}

function exportSvg() {
  if (!strokes.value.length) return showToast('画板还是空的，先画几笔吧')
  const svg = toSvg(strokes.value, board.value, {
    background: theme.value === 'dark' ? '#151519' : '#ffffff',
    includeText: true,
    fallbackTextColor: theme.value === 'dark' ? '#f2f1ef' : '#111111',
  })
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'ge-markup-board.svg'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  showToast('已导出 SVG')
}

function measure() {
  const el = stageEl.value
  if (!el) return
  const w = Math.max(320, Math.round(el.clientWidth || 0))
  const h = Math.max(320, Math.round(el.clientHeight || 0))
  if (w !== board.value.w || h !== board.value.h) {
    board.value = { w, h }
  }
}

function onResize() {
  narrow.value = window.innerWidth < 720
  measure()
}

onMounted(() => {
  measure()
  ro = new ResizeObserver(measure)
  if (stageEl.value) ro.observe(stageEl.value)
  window.addEventListener('resize', onResize, { passive: true })
})

onBeforeUnmount(() => {
  ro?.disconnect()
  window.removeEventListener('resize', onResize)
  clearTimeout(stylusTimer)
  clearTimeout(toastTimer)
})
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <div class="top-left">
        <span class="brand-badge">ge-markup v0.3.15</span>
        <span class="stylus-slot" :class="{ active: !!stylusInfo }" aria-live="polite">
          <template v-if="stylusInfo">
            {{ stylusInfo.hovering ? `悬停 · 倾斜 ${String(stylusInfo.tilt).padStart(2, '0')}°` : `笔压 ${String(stylusInfo.pressure).padStart(3, ' ')}% · 倾斜 ${String(stylusInfo.tilt).padStart(2, '0')}°` }}
          </template>
          <template v-else>
            笔迹 {{ inkCount(strokes) }}
          </template>
        </span>
      </div>

      <div class="controls">
        <button type="button" class="pill-btn" @touchstart.prevent @pointerdown.prevent="toggleTheme">
          {{ theme === 'dark' ? '浅色' : '深色' }}
        </button>
        <button type="button" class="pill-btn" @click="exportSvg">导出 SVG</button>
        <button type="button" class="pill-btn" @touchstart.prevent @pointerdown.prevent="clearBoard">清空</button>
      </div>
    </header>

    <div v-if="toastMsg" class="toast-banner" role="status">{{ toastMsg }}</div>

    <main ref="stageEl" class="canvas-stage">
      <MarkupCanvas
        v-if="board.w"
        :board="board"
        :scale="1"
        :initial-strokes="strokes"
        :editing="editing"
        :theme="theme"
        :adaptive-ink="true"
        :narrow="narrow"
        :clear-token="clearToken"
        @change="strokes = $event"
        @update:editing="editing = $event"
        @stylus="onStylus"
      />
    </main>
  </div>
</template>
