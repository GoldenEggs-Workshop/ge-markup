<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ERASER_SIZES, nearestPresetIndex, OPACITY_PRESETS, PEN_BY_ID, SIZE_LABELS } from '../engine/index.js'
import MorphBar from './MorphBar.vue'
import PenIcon from './PenIcon.vue'

// Authentic Apple PencilKit-inspired Studio Morphing Toolbar (pure Vue 3, native Chinese UI).
// Features pointer-type-aware Apple Pencil Hover, restrained 1-5 barrel silk-screen shortcuts,
// Level-1 quick color dots (moving cleanly into a compact secondary panel only on narrow vertical portrait),
// and 5 fixed brush size presets.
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
  interactToken: { type: Number, default: 0 },
})

const emit = defineEmits(['select', 'toggle-text', 'patch', 'undo', 'redo', 'clear', 'collapse', 'expand'])

const mode = ref('tools') // 'tools' | 'brush' | ('ink' only in vertical narrow portrait)
const dockEl = ref(null)

// Cancel native iPadOS UIKit tap/double-tap/Scribble gesture recognizers on instant-action toolbar buttons
// so quick Apple Pencil tool taps never arm Safari's post-tap dead zone before the next canvas stroke.
function onDockTouchStart(e) {
  const btn = e.target?.closest?.('[data-instant]')
  if (btn && !btn.disabled) {
    e.preventDefault()
  }
}

onMounted(() => {
  dockEl.value?.addEventListener('touchstart', onDockTouchStart, { passive: false })
})

watch(
  () => props.collapsed,
  (c) => {
    if (c) mode.value = 'tools'
    clearHover()
  },
)

watch(
  () => props.interactToken,
  () => {
    if (mode.value !== 'tools') mode.value = 'tools'
  },
)

watch(mode, () => {
  clearHover()
})

const vertical = computed(() => props.placement !== 'bottom')
watch(vertical, (v) => {
  if (!v && mode.value === 'ink') mode.value = 'tools'
})

const isEraser = computed(() => !props.textMode && props.tool.active === 'eraser')
const activeSize = computed(() => (isEraser.value ? props.tool.eraserSize : props.tool.size))
const sizePresets = computed(() =>
  isEraser.value ? ERASER_SIZES : PEN_BY_ID[props.tool.active]?.sizes || PEN_BY_ID.pen.sizes,
)
const activeSizeIdx = computed(() => nearestPresetIndex(sizePresets.value, activeSize.value))
const SIZE_DOT_PX = [6, 9, 12, 15, 19]
const brushDotPx = computed(() => SIZE_DOT_PX[activeSizeIdx.value] ?? 12)
const panelIds = computed(() => (vertical.value ? ['tools', 'ink', 'brush'] : ['tools', 'brush']))

// 5 curated quick colors (墨色/暖纸白 / 红色 / 蓝色 / 绿色 / 黄色或荧光黄).
const quickSwatches = computed(() => {
  const s = props.swatches || []
  const yellow = props.tool.active === 'highlighter' ? '#fff01f' : s[4] || '#d97706'
  return [
    { hex: s[0] || '#111111', name: props.theme === 'dark' ? '暖纸白' : '墨黑' },
    { hex: s[2] || '#e5484d', name: '红色' },
    { hex: s[7] || '#2563eb', name: '蓝色' },
    { hex: s[5] || '#16a34a', name: '绿色' },
    { hex: yellow, name: props.tool.active === 'highlighter' ? '荧光黄' : '黄色' },
  ]
})

function pickSwatch(hex) {
  emit('patch', { color: hex })
  if (vertical.value && mode.value === 'ink') mode.value = 'tools'
}

function pickSizePreset(val) {
  emit('patch', isEraser.value ? { eraserSize: val } : { size: val })
}

function pickOpacityPreset(val) {
  emit('patch', { opacity: val })
}

function isOpacityActive(val) {
  return Math.abs((props.tool.opacity ?? 1) - val) < 0.08
}

function onToolClick(id) {
  const alreadyActive = !props.textMode && props.tool.active === id
  if (alreadyActive) {
    mode.value = mode.value === 'brush' ? 'tools' : 'brush'
    return
  }
  emit('select', id)
}

// Instant zero-focus-steal activation for tool/color/size/opacity buttons:
// Switching tools on pointerdown with preventDefault() + blur() stops iPadOS Safari from focusing the
// <button>, running a synthetic click gesture recognizer, or dropping/cancelling the very first Apple Pencil
// stroke immediately after switching tools (also eliminates two-hand finger-tap + Pencil-down race!).
let lastInstantTs = 0

function blurActiveControl(el = null) {
  el?.blur?.()
  if (typeof document !== 'undefined') {
    const ae = document.activeElement
    if (ae && ae !== document.body && typeof ae.blur === 'function') ae.blur()
  }
}

function onInstantDown(e, fn) {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  clearHover(e.currentTarget)
  blurActiveControl(e.currentTarget)
  lastInstantTs = Date.now()
  fn()
}

function onInstantClick(e, fn) {
  // Preserve keyboard accessibility (Enter / Space) while ignoring pointer clicks already handled on pointerdown.
  if (Date.now() - lastInstantTs < 450) return
  blurActiveControl(e.currentTarget)
  fn()
}

function onActionClick(e, fn) {
  blurActiveControl(e.currentTarget)
  fn()
}

// Direct-DOM pointer-type-aware hover engine:
// Works natively with iPadOS Apple Pencil Hover (where @media (hover: hover) is false) and desktop mouse,
// triggers ZERO Vue re-renders at 120Hz, and ignores finger touch events so iOS never sticks hover states.
let hoveredEl = null

function clearHover(target = null) {
  if (target) {
    target.removeAttribute('data-hover')
    if (hoveredEl === target) hoveredEl = null
    return
  }
  if (hoveredEl) {
    hoveredEl.removeAttribute('data-hover')
    hoveredEl = null
  }
}

const hoverListeners = {
  onPointerenter: (e) => {
    if (e.pointerType === 'touch') return
    const el = e.currentTarget
    if (hoveredEl && hoveredEl !== el) hoveredEl.removeAttribute('data-hover')
    if (el && !el.disabled) {
      el.setAttribute('data-hover', e.pointerType === 'pen' ? 'pen' : 'mouse')
      hoveredEl = el
    }
  },
  onPointerleave: (e) => {
    clearHover(e.currentTarget)
  },
  onPointercancel: (e) => {
    clearHover(e.currentTarget)
  },
  onPointerdown: (e) => {
    if (e.pointerType === 'touch') clearHover(e.currentTarget)
  },
  onPointerup: (e) => {
    e.currentTarget?.blur?.()
  },
}

onBeforeUnmount(() => {
  dockEl.value?.removeEventListener('touchstart', onDockTouchStart)
  clearHover()
})
</script>

<template>
  <div
    ref="dockEl"
    class="gm-dock"
    :data-theme="theme"
    :data-placement="placement"
    @dblclick.prevent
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

        <!-- Panel 1: Main Tools + Inline Quick Colors -->
        <template #tools>
          <span class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round"
              data-instant=""
              :disabled="!canUndo"
              aria-label="撤销"
              v-bind="hoverListeners"
              @pointerdown="(e) => canUndo && onInstantDown(e, () => emit('undo'))"
              @click="(e) => onInstantClick(e, () => emit('undo'))"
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
              data-instant=""
              :disabled="!canRedo"
              aria-label="重做"
              v-bind="hoverListeners"
              @pointerdown="(e) => canRedo && onInstantDown(e, () => emit('redo'))"
              @click="(e) => onInstantClick(e, () => emit('redo'))"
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
              v-bind="hoverListeners"
              @click="(e) => onActionClick(e, () => emit('clear'))"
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

          <!-- 3D Studio Pens (tap active pen again to pick 5-stop size) -->
          <button
            v-for="p in pens"
            :key="p.id"
            type="button"
            class="gm-tb-tool"
            data-instant=""
            :data-active="!textMode && tool.active === p.id ? '' : undefined"
            :aria-label="`${p.name} (${p.shortcut})`"
            :aria-pressed="!textMode && tool.active === p.id"
            v-bind="hoverListeners"
            @pointerdown="(e) => onInstantDown(e, () => onToolClick(p.id))"
            @click="(e) => onInstantClick(e, () => onToolClick(p.id))"
          >
            <PenIcon
              :id="p.id"
              :color="inkFor(p.id)"
              :shortcut="p.shortcut"
            />
          </button>

          <!-- 3D Studio Whole-Stroke Eraser -->
          <button
            type="button"
            class="gm-tb-tool"
            data-instant=""
            :data-active="isEraser ? '' : undefined"
            aria-label="整条擦除 (5)"
            :aria-pressed="isEraser"
            v-bind="hoverListeners"
            @pointerdown="(e) => onInstantDown(e, () => onToolClick('eraser'))"
            @click="(e) => onInstantClick(e, () => onToolClick('eraser'))"
          >
            <PenIcon
              id="eraser"
              :color="tool.color"
              shortcut="5"
            />
          </button>

          <span class="gm-tb-divider" />

          <!-- Integrated Text Mode Button -->
          <span class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round gm-tb-text-btn"
              data-instant=""
              :data-active="textMode ? '' : undefined"
              aria-label="文字标记"
              :aria-pressed="textMode"
              v-bind="hoverListeners"
              @pointerdown="(e) => onInstantDown(e, () => emit('toggle-text'))"
              @click="(e) => onInstantClick(e, () => emit('toggle-text'))"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3.5 4.2V3.2h9v1" />
                <path d="M8 3.2v9.6" />
                <path d="M5.8 12.8h4.4" />
              </svg>
            </button>
          </span>

          <!-- Live Brush Size Dot -> morphs to 5-preset Thickness panel -->
          <span class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round"
              data-instant=""
              :aria-label="isEraser ? '擦除范围（5档）' : '笔刷粗细（5档）'"
              v-bind="hoverListeners"
              @pointerdown="(e) => onInstantDown(e, () => (mode = 'brush'))"
              @click="(e) => onInstantClick(e, () => (mode = 'brush'))"
            >
              <span
                class="gm-tb-brush-dot"
                :style="{
                  width: `${brushDotPx}px`,
                  height: `${brushDotPx}px`,
                  background: isEraser ? '#9e9c97' : tool.color,
                  opacity: isEraser ? 1 : tool.opacity,
                }"
              />
            </button>
          </span>

          <span class="gm-tb-divider" />

          <!-- Normal horizontal mode: 5 inline quick color circles directly on Level 1 (no secondary color panel) -->
          <div v-if="!vertical" class="gm-tb-qcolors" role="group" aria-label="快捷选色">
            <button
              v-for="q in quickSwatches"
              :key="q.hex"
              type="button"
              class="gm-tb-qcolor"
              data-instant=""
              :data-active="!isEraser && tool.color?.toLowerCase() === q.hex.toLowerCase() ? '' : undefined"
              :style="{ background: q.hex }"
              :aria-label="q.name"
              :aria-pressed="!isEraser && tool.color?.toLowerCase() === q.hex.toLowerCase()"
              v-bind="hoverListeners"
              @pointerdown="(e) => onInstantDown(e, () => pickSwatch(q.hex))"
              @click="(e) => onInstantClick(e, () => pickSwatch(q.hex))"
            />
          </div>

          <!-- Narrow portrait vertical rail: single active-color dot opening the 5 quick colors secondary panel -->
          <span v-else class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round"
              data-instant=""
              aria-label="快捷选色"
              v-bind="hoverListeners"
              @pointerdown="(e) => onInstantDown(e, () => (mode = 'ink'))"
              @click="(e) => onInstantClick(e, () => (mode = 'ink'))"
            >
              <span class="gm-tb-color-trigger" :style="{ background: tool.color }" />
            </button>
          </span>

          <span class="gm-tb-divider" />

          <!-- Collapse bar -->
          <span class="gm-tb-seated">
            <button
              type="button"
              class="gm-tb-round"
              aria-label="收起工具栏"
              v-bind="hoverListeners"
              @click="(e) => onActionClick(e, () => emit('collapse'))"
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

        <!-- Panel 2 (Mobile Portrait Vertical Only): Compact 5 Quick Colors -->
        <template v-if="vertical" #ink>
          <div class="gm-tb-row gm-morph-centered">
            <button
              type="button"
              class="gm-tb-round"
              data-instant=""
              aria-label="返回工具栏"
              v-bind="hoverListeners"
              @pointerdown="(e) => onInstantDown(e, () => (mode = 'tools'))"
              @click="(e) => onInstantClick(e, () => (mode = 'tools'))"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9.8 3.6 5.4 8l4.4 4.4" />
              </svg>
            </button>
            <span class="gm-tb-divider" />
            <div class="gm-tb-qcolors gm-tb-qcolors-vert" role="group" aria-label="快捷选色">
              <button
                v-for="q in quickSwatches"
                :key="q.hex"
                type="button"
                class="gm-tb-qcolor"
                data-instant=""
                :data-active="!isEraser && tool.color?.toLowerCase() === q.hex.toLowerCase() ? '' : undefined"
                :style="{ background: q.hex }"
                :aria-label="q.name"
                :aria-pressed="!isEraser && tool.color?.toLowerCase() === q.hex.toLowerCase()"
                v-bind="hoverListeners"
                @pointerdown="(e) => onInstantDown(e, () => pickSwatch(q.hex))"
                @click="(e) => onInstantClick(e, () => pickSwatch(q.hex))"
              />
            </div>
          </div>
        </template>

        <!-- Panel 3: 5 Fixed Thickness Presets + 4 Discrete Opacity Chips (Zero Stepless Sliders) -->
        <template #brush>
          <div class="gm-tb-row gm-morph-centered gm-tb-tail">
            <button
              type="button"
              class="gm-tb-round"
              data-instant=""
              aria-label="返回工具栏"
              v-bind="hoverListeners"
              @pointerdown="(e) => onInstantDown(e, () => (mode = 'tools'))"
              @click="(e) => onInstantClick(e, () => (mode = 'tools'))"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9.8 3.6 5.4 8l4.4 4.4" />
              </svg>
            </button>
            <span class="gm-tb-divider" />
            <div class="gm-tb-sizes" role="radiogroup" :aria-label="isEraser ? '擦除范围档位' : '笔刷粗细档位'">
              <button
                v-for="(sz, idx) in sizePresets"
                :key="sz"
                type="button"
                role="radio"
                class="gm-tb-size-btn"
                data-instant=""
                :data-active="activeSizeIdx === idx ? '' : undefined"
                :aria-checked="activeSizeIdx === idx"
                :aria-label="`${SIZE_LABELS[idx]} ${sz}`"
                v-bind="hoverListeners"
                @pointerdown="(e) => onInstantDown(e, () => pickSizePreset(sz))"
                @click="(e) => onInstantClick(e, () => pickSizePreset(sz))"
              >
                <span
                  class="gm-tb-size-dot"
                  :style="{
                    width: `${SIZE_DOT_PX[idx]}px`,
                    height: `${SIZE_DOT_PX[idx]}px`,
                    background: isEraser ? '#9e9c97' : tool.color,
                    opacity: isEraser ? 1 : tool.opacity,
                  }"
                />
              </button>
            </div>
            <template v-if="!isEraser && !narrow">
              <span class="gm-tb-divider" />
              <div class="gm-tb-alphas" role="radiogroup" aria-label="不透明度档位">
                <button
                  v-for="op in OPACITY_PRESETS"
                  :key="op"
                  type="button"
                  role="radio"
                  class="gm-tb-alpha-btn"
                  data-instant=""
                  :data-active="isOpacityActive(op) ? '' : undefined"
                  :aria-checked="isOpacityActive(op)"
                  :aria-label="`不透明度 ${Math.round(op * 100)}%`"
                  v-bind="hoverListeners"
                  @pointerdown="(e) => onInstantDown(e, () => pickOpacityPreset(op))"
                  @click="(e) => onInstantClick(e, () => pickOpacityPreset(op))"
                >
                  {{ Math.round(op * 100) }}%
                </button>
              </div>
            </template>
          </div>
        </template>
      </MorphBar>
    </div>
  </div>
</template>
