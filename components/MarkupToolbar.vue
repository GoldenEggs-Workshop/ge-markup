<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import BarSlider from './BarSlider.vue'
import MorphBar from './MorphBar.vue'
import PenIcon from './PenIcon.vue'

// Authentic Apple PencilKit-inspired Studio Morphing Toolbar (pure Vue 3, native Chinese UI).
const props = defineProps({
  placement: { type: String, default: 'bottom' }, // 'bottom' | 'left'
  collapsed: { type: Boolean, default: false },
  theme: { type: String, default: 'light' },
  narrow: { type: Boolean, default: false },
  pens: { type: Array, required: true },
  swatches: { type: Array, required: true },
  tool: { type: Object, required: true }, // { active, color, size, opacity, eraserSize }
  textMode: { type: Boolean, default: false },
  inkFor: { type: Function, required: true },
  canUndo: { type: Boolean, default: false },
  canRedo: { type: Boolean, default: false },
  hasStrokes: { type: Boolean, default: false },
  showClear: { type: Boolean, default: true },
})

const emit = defineEmits(['select', 'toggle-text', 'patch', 'undo', 'redo', 'clear', 'collapse', 'expand'])

const mode = ref('tools') // 'tools' | 'brush' | 'ink' | 'spectrum'
const canPickScreen = ref(false)
const hexText = ref(props.tool.color || '#111111')
let editingHex = false
let pickingScreen = false

onMounted(() => {
  canPickScreen.value = typeof window !== 'undefined' && 'EyeDropper' in window
})

watch(
  () => props.tool.color,
  (c) => {
    if (!editingHex && c) hexText.value = c
  },
)

watch(
  () => props.collapsed,
  (c) => {
    if (c) mode.value = 'tools'
  },
)

const vertical = computed(() => props.placement !== 'bottom')
const isEraser = computed(() => !props.textMode && props.tool.active === 'eraser')
const activeSize = computed(() => (isEraser.value ? props.tool.eraserSize : props.tool.size))
const maxSize = computed(() => (isEraser.value ? 100 : 64))
const brushDotPx = computed(() => 6 + (activeSize.value / maxSize.value) * 16)
const panelIds = ['tools', 'ink', 'spectrum', 'brush']

function isLightHex(hex) {
  const m = /^#?([\da-f]{6})$/i.exec(String(hex || '').trim())
  if (!m) return false
  const n = parseInt(m[1], 16)
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.62
}

function normaliseHex(input) {
  const hex = String(input || '').trim().replace(/^#/, '')
  if (/^[\da-f]{3}$/i.test(hex)) {
    return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`.toLowerCase()
  }
  if (/^[\da-f]{6}$/i.test(hex)) return `#${hex.toLowerCase()}`
  return null
}

function onHexInput(e) {
  const raw = e.target.value
  hexText.value = raw
  const parsed = normaliseHex(raw)
  if (parsed) {
    emit('patch', { color: parsed })
    if (isEraser.value) emit('select', 'pen')
  }
}

function onHexBlur() {
  editingHex = false
  hexText.value = props.tool.color || '#111111'
}

async function pickFromScreen() {
  if (pickingScreen || typeof window === 'undefined' || !window.EyeDropper) return
  pickingScreen = true
  try {
    const { sRGBHex } = await new window.EyeDropper().open()
    if (sRGBHex) {
      emit('patch', { color: sRGBHex })
      if (isEraser.value) emit('select', 'pen')
    }
  } catch {
  } finally {
    pickingScreen = false
  }
}

function pickSwatch(hex) {
  emit('patch', { color: hex })
  if (isEraser.value) emit('select', 'pen')
}

// Smooth rolling Chinese tooltip (adapted from drawesome Tooltip, MIT)
const tip = ref(null) // { label, hint, x, y, at }
const tipLeaving = ref(null)
const tipClosing = ref(false)
const tipSwap = ref(0)
let tipOpen = false
let delayTimer = null
let leaveTimer = null
let settleTimer = null
let exitTimer = null

function clearTipTimers() {
  clearTimeout(delayTimer)
  clearTimeout(leaveTimer)
  clearTimeout(settleTimer)
  clearTimeout(exitTimer)
}

function showTip(el, label, hint = '') {
  if (props.narrow || !el) return
  clearTimeout(delayTimer)
  clearTimeout(leaveTimer)
  clearTimeout(exitTimer)
  tipClosing.value = false
  const place = () => {
    const r = el.getBoundingClientRect()
    const at = props.placement === 'left' ? 'right' : 'top'
    const x = Math.round(at === 'right' ? r.right + 12 : r.left + r.width / 2)
    const y = Math.round(at === 'top' ? r.top - 10 : r.top + r.height / 2)
    if (tip.value && tip.value.label !== label) {
      tipLeaving.value = { label: tip.value.label, hint: tip.value.hint }
      tipSwap.value++
      clearTimeout(settleTimer)
      settleTimer = setTimeout(() => (tipLeaving.value = null), 260)
    }
    tip.value = { label, hint, x, y, at }
    tipOpen = true
  }
  if (tipOpen) place()
  else delayTimer = setTimeout(place, 320)
}

function hideTip(immediate = false) {
  clearTimeout(delayTimer)
  clearTimeout(leaveTimer)
  const go = () => {
    tipClosing.value = true
    clearTimeout(exitTimer)
    exitTimer = setTimeout(() => {
      tipOpen = false
      tip.value = null
      tipLeaving.value = null
      tipClosing.value = false
    }, 160)
  }
  if (immediate) go()
  else leaveTimer = setTimeout(go, 120)
}

function tipBind(label, hint = '') {
  return {
    onPointerenter: (e) => {
      if (e.pointerType === 'touch') return
      showTip(e.currentTarget, label, hint)
    },
    onPointerleave: () => hideTip(false),
    onPointerdown: () => hideTip(true),
  }
}

onBeforeUnmount(clearTipTimers)
</script>

<template>
  <div
    class="gm-dock"
    :data-theme="theme"
    :data-placement="placement"
  >
    <div class="gm-toolbar-wrap" :data-placement="placement">
      <MorphBar
        :active="mode"
        :panel-ids="panelIds"
        :vertical="vertical"
        :side="vertical ? placement : undefined"
        :collapsed="collapsed"
        :class="vertical ? ['gm-tb-vertical', placement === 'left' ? 'gm-tb-left' : 'gm-tb-right'] : ''"
        @expand="emit('expand')"
      >
        <!-- Collapsed circular floating badge with 3D peeking studio pen -->
        <template #collapsed>
          <span class="gm-tb-peek">
            <PenIcon
              :id="tool.active === 'eraser' ? 'eraser' : tool.active"
              :color="tool.color"
              :size="42"
            />
          </span>
        </template>

        <!-- Panel 1: Main Tools -->
        <template #tools>
          <span class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round"
              :disabled="!canUndo"
              aria-label="撤销"
              v-bind="tipBind('撤销', '⌘Z')"
              @click="emit('undo')"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2.8 5.5h6.9a3.6 3.6 0 0 1 0 7.2H6.2" />
                <path d="M5.4 2.9 2.8 5.5l2.6 2.6" />
              </svg>
            </button>
          </span>

          <span class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round"
              :disabled="!canRedo"
              aria-label="重做"
              v-bind="tipBind('重做', '⇧⌘Z')"
              @click="emit('redo')"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M13.2 5.5H6.3a3.6 3.6 0 0 0 0 7.2h3.5" />
                <path d="M10.6 2.9l2.6 2.6-2.6 2.6" />
              </svg>
            </button>
          </span>

          <span v-if="showClear && !narrow" class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round"
              data-tone="danger"
              :disabled="!hasStrokes"
              aria-label="清空"
              v-bind="tipBind('清空全部')"
              @click="emit('clear')"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class="gm-trash-icon" aria-hidden="true">
                <path d="M4.9 7.5v3.9a2.3 2.3 0 0 0 2.3 2.3h1.6a2.3 2.3 0 0 0 2.3-2.3V7.5" />
                <g class="gm-trash-lid">
                  <path d="M3.5 5.6h9" />
                  <path d="M6.8 5.6V4.5a1.2 1.2 0 0 1 1.2-1.2 1.2 1.2 0 0 1 1.2 1.2v1.1" />
                </g>
              </svg>
            </button>
          </span>

          <span class="gm-tb-divider" />

          <!-- 3D Studio Pens -->
          <button
            v-for="p in pens"
            :key="p.id"
            type="button"
            class="gm-tb-tool"
            :data-active="!textMode && tool.active === p.id ? '' : undefined"
            :aria-label="p.name"
            :aria-pressed="!textMode && tool.active === p.id"
            v-bind="tipBind(p.name, p.key.toUpperCase())"
            @click="emit('select', p.id)"
          >
            <PenIcon
              :id="p.id"
              :color="inkFor(p.id)"
              :badge="!textMode && tool.active === p.id ? activeSize : undefined"
            />
          </button>

          <!-- 3D Studio Eraser -->
          <button
            type="button"
            class="gm-tb-tool"
            :data-active="isEraser ? '' : undefined"
            aria-label="橡皮擦"
            :aria-pressed="isEraser"
            v-bind="tipBind('橡皮擦', 'E')"
            @click="emit('select', 'eraser')"
          >
            <PenIcon
              id="eraser"
              :color="tool.color"
              :badge="isEraser ? activeSize : undefined"
            />
          </button>

          <span class="gm-tb-divider" />

          <!-- Integrated Text Mode Button -->
          <span class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round gm-tb-text-btn"
              :data-active="textMode ? '' : undefined"
              aria-label="文字标记"
              :aria-pressed="textMode"
              v-bind="tipBind(textMode ? '文字标记中' : '文字标记', 'T')"
              @click="emit('toggle-text')"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3.5 4.2V3.2h9v1" />
                <path d="M8 3.2v9.6" />
                <path d="M5.8 12.8h4.4" />
              </svg>
            </button>
          </span>

          <!-- Live Brush Size Dot -> morphs to BarSlider panel -->
          <span class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round"
              :aria-label="isEraser ? '橡皮大小' : '粗细与透明度'"
              v-bind="tipBind(isEraser ? '橡皮大小' : '粗细与透明度')"
              @click="mode = 'brush'"
            >
              <span
                class="gm-tb-brush-dot"
                :style="{
                  width: `${brushDotPx}px`,
                  height: `${brushDotPx}px`,
                  background: isEraser ? '#c9c7c2' : tool.color,
                  opacity: isEraser ? 1 : tool.opacity,
                }"
              />
            </button>
          </span>

          <!-- Conic Color Wheel -> morphs to Swatches panel -->
          <span class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round"
              :aria-label="`颜色 — ${tool.color}`"
              v-bind="tipBind('颜色')"
              @click="mode = 'ink'"
            >
              <span class="gm-tb-wheel">
                <span class="gm-tb-wheel-ink" :style="{ background: tool.color }" />
              </span>
            </button>
          </span>

          <span class="gm-tb-divider" />

          <!-- Collapse bar -->
          <span class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round"
              aria-label="收起工具栏"
              v-bind="tipBind('收起工具栏')"
              @click="emit('collapse')"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M6.6 2.9v3.7H2.9" />
                <path d="M2.6 2.6 6.6 6.6" />
                <path d="M9.4 13.1V9.4h3.7" />
                <path d="M13.4 13.4 9.4 9.4" />
              </svg>
            </button>
          </span>
        </template>

        <!-- Panel 2: Color Swatches -->
        <template #ink>
          <div class="gm-tb-row gm-morph-centered gm-tb-ink-row">
            <button
              type="button"
              class="gm-tb-round"
              aria-label="返回工具栏"
              v-bind="tipBind('返回')"
              @click="mode = 'tools'"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9.8 3.6 5.4 8l4.4 4.4" />
              </svg>
            </button>
            <span class="gm-tb-divider" />
            <div class="gm-tb-swatches">
              <button
                v-for="c in swatches"
                :key="c"
                type="button"
                class="gm-tb-chip"
                :data-active="tool.color?.toLowerCase() === c.toLowerCase() ? '' : undefined"
                :style="{ background: c }"
                :aria-label="`颜色 ${c}`"
                :title="c"
                @click="pickSwatch(c)"
              >
                <svg
                  class="gm-tb-tick"
                  viewBox="0 0 16 16"
                  fill="none"
                  :stroke="isLightHex(c) ? '#111' : '#fff'"
                  stroke-width="2.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3.6 8.4 6.7 11.5 12.4 5.2" />
                </svg>
              </button>
            </div>
            <template v-if="!narrow">
              <span class="gm-tb-divider" />
              <button
                type="button"
                class="gm-tb-custom"
                aria-label="自定义颜色"
                v-bind="tipBind('自定义颜色')"
                @click="mode = 'spectrum'"
              >
                <span />
              </button>
            </template>
          </div>
        </template>

        <!-- Panel 3: Custom Hex + EyeDropper -->
        <template #spectrum>
          <div class="gm-tb-row gm-morph-centered">
            <button
              type="button"
              class="gm-tb-round"
              aria-label="返回色板"
              v-bind="tipBind('返回色板')"
              @click="mode = 'ink'"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9.8 3.6 5.4 8l4.4 4.4" />
              </svg>
            </button>
            <span class="gm-tb-divider" />
            <span class="gm-tb-preview" :style="{ background: tool.color }" aria-hidden="true" />
            <span v-if="!vertical" class="gm-tb-hex">
              <span aria-hidden="true">#</span>
              <input
                :value="hexText.replace(/^#/, '').toUpperCase()"
                spellcheck="false"
                autocomplete="off"
                inputmode="text"
                maxlength="6"
                aria-label="十六进制颜色"
                @focus="editingHex = true"
                @input="onHexInput"
                @blur="onHexBlur"
                @keydown.stop
                @keydown.enter="$event.target.blur()"
              />
            </span>
            <button
              v-if="canPickScreen"
              type="button"
              class="gm-tb-round"
              aria-label="屏幕取色"
              v-bind="tipBind('屏幕取色')"
              @click="pickFromScreen"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m14.6 6.6 3-3a2.1 2.1 0 1 1 3 3l-3 3 .4.4a2.1 2.1 0 1 1-3 3l-3.4-3.4a2.1 2.1 0 1 1 3-3l.4.4Z" />
                <path d="M5 20v-2.6l7.2-7.2" />
                <path d="m4 21 .9-.9h2.6l7.2-7.2" />
              </svg>
            </button>
          </div>
        </template>

        <!-- Panel 4: Tactile Size & Opacity BarSliders -->
        <template #brush>
          <div class="gm-tb-row gm-morph-centered gm-tb-tail">
            <button
              type="button"
              class="gm-tb-round"
              aria-label="返回工具栏"
              v-bind="tipBind('返回')"
              @click="mode = 'tools'"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9.8 3.6 5.4 8l4.4 4.4" />
              </svg>
            </button>
            <span class="gm-tb-divider" />
            <BarSlider
              :vertical="vertical"
              :label="isEraser ? '橡皮大小' : '粗细'"
              :value="activeSize"
              :min="isEraser ? 8 : 1"
              :max="maxSize"
              :curve="2"
              :display="String(Math.round(activeSize))"
              :color="isEraser ? '#c9c7c2' : tool.color"
              @change="(n) => emit('patch', isEraser ? { eraserSize: Math.round(n) } : { size: Math.max(1, Math.round(n * 10) / 10) })"
            />
            <template v-if="!isEraser && !narrow">
              <span class="gm-tb-divider" />
              <BarSlider
                :vertical="vertical"
                label="透明度"
                :value="tool.opacity"
                :min="0.08"
                :max="1"
                :display="`${Math.round(tool.opacity * 100)}%`"
                :color="tool.color"
                :checker="true"
                @change="(opacity) => emit('patch', { opacity })"
              />
            </template>
          </div>
        </template>
      </MorphBar>
    </div>

    <!-- Floating rolling Chinese tooltip -->
    <div
      v-if="tip"
      class="gm-tip-anchor"
      :style="{ transform: `translate3d(${tip.x}px, ${tip.y}px, 0)` }"
    >
      <div
        class="gm-tip"
        :data-at="tip.at"
        :data-closing="tipClosing ? '' : undefined"
        role="tooltip"
      >
        <div v-if="tipLeaving" :key="`out-${tipSwap}`" class="gm-tip-face" data-leaving>
          <span class="gm-tip-label">{{ tipLeaving.label }}</span>
          <kbd v-if="tipLeaving.hint" class="gm-tip-hint">{{ tipLeaving.hint }}</kbd>
        </div>
        <div :key="`in-${tipSwap}`" class="gm-tip-face">
          <span class="gm-tip-label">{{ tip.label }}</span>
          <kbd v-if="tip.hint" class="gm-tip-hint">{{ tip.hint }}</kbd>
        </div>
      </div>
    </div>
  </div>
</template>
