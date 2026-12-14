<script setup>
import { computed } from 'vue'
import PenIcon from './PenIcon.vue'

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

const isEraser = computed(() => !props.textMode && props.tool.active === 'eraser')
const activeColor = computed(() => (props.tool.active === 'eraser' ? '#888888' : props.tool.color))
const currentSize = computed(() => (isEraser.value ? props.tool.eraserSize : props.tool.size))
const sizeMin = computed(() => (isEraser.value ? 8 : 1))
const sizeMax = computed(() => (isEraser.value ? 80 : 64))
const opacityPct = computed(() => Math.round((props.tool.opacity ?? 1) * 100))

function onSizeInput(e) {
  const v = Number(e.target.value)
  if (!Number.isFinite(v)) return
  if (isEraser.value) emit('patch', { eraserSize: v })
  else emit('patch', { size: v })
}

function onOpacityInput(e) {
  const v = Number(e.target.value)
  if (!Number.isFinite(v)) return
  emit('patch', { opacity: Math.max(0.1, Math.min(1, v / 100)) })
}
</script>

<template>
  <div
    class="gm-dock"
    :data-theme="theme"
    :data-placement="placement"
    :class="{ 'is-narrow': narrow, 'is-collapsed': collapsed }"
  >
    <!-- Collapsed floating toggle button -->
    <button
      v-if="collapsed"
      type="button"
      class="gm-fab"
      title="展开标注工具"
      aria-label="展开标注工具"
      @click="emit('expand')"
    >
      <PenIcon :id="textMode ? 'text' : tool.active" :color="activeColor" :size="22" />
    </button>

    <!-- Expanded studio dock -->
    <div v-else class="gm-dock-stack" role="toolbar" aria-label="标注工具栏">
      <!-- Settings strip: swatches, size, opacity -->
      <div class="gm-settings-bar">
        <div v-if="!isEraser" class="gm-swatches" role="radiogroup" aria-label="墨水颜色">
          <button
            v-for="hex in swatches"
            :key="hex"
            type="button"
            class="gm-swatch"
            :class="{ 'is-active': tool.color?.toLowerCase() === hex.toLowerCase() }"
            :style="{ '--gm-swatch': hex }"
            :title="`墨水颜色 ${hex}`"
            :aria-label="`墨水颜色 ${hex}`"
            :aria-checked="tool.color?.toLowerCase() === hex.toLowerCase()"
            role="radio"
            @click="emit('patch', { color: hex })"
          />
        </div>

        <template v-if="!textMode">
          <span v-if="!isEraser" class="gm-sep" aria-hidden="true" />
          <label class="gm-slider-wrap" :title="isEraser ? '橡皮大小（快捷键 [ / ]）' : '笔迹粗细（快捷键 [ / ]）'">
            <span class="gm-slider-lbl">{{ isEraser ? '橡皮' : '粗细' }}</span>
            <input
              type="range"
              class="gm-range"
              :min="sizeMin"
              :max="sizeMax"
              step="1"
              :value="currentSize"
              :aria-label="isEraser ? '橡皮大小' : '笔迹粗细'"
              @input="onSizeInput"
            />
            <span class="gm-slider-val">{{ currentSize }}</span>
          </label>
        </template>

        <template v-if="!narrow && !textMode && !isEraser">
          <span class="gm-sep" aria-hidden="true" />
          <label class="gm-slider-wrap" title="透明度">
            <span class="gm-slider-lbl">透明</span>
            <input
              type="range"
              class="gm-range gm-range-sm"
              min="10"
              max="100"
              step="5"
              :value="opacityPct"
              aria-label="透明度"
              @input="onOpacityInput"
            />
            <span class="gm-slider-val">{{ opacityPct }}%</span>
          </label>
        </template>
      </div>

      <!-- Main pen & action tray -->
      <div class="gm-tray">
        <div class="gm-tool-group" role="group" aria-label="画笔工具">
          <button
            v-for="p in pens"
            :key="p.id"
            type="button"
            class="gm-tool-btn"
            :class="{ 'is-active': !textMode && tool.active === p.id }"
            :title="narrow ? p.name : `${p.name} (${p.key.toUpperCase()})`"
            :aria-label="p.name"
            :aria-pressed="!textMode && tool.active === p.id"
            @click="emit('select', p.id)"
          >
            <PenIcon :id="p.id" :color="inkFor(p.id)" :size="20" />
            <span v-if="!narrow" class="gm-tool-name">{{ p.name }}</span>
          </button>

          <button
            type="button"
            class="gm-tool-btn"
            :class="{ 'is-active': isEraser }"
            :title="narrow ? '橡皮擦' : '橡皮擦 (E)'"
            aria-label="橡皮擦"
            :aria-pressed="isEraser"
            @click="emit('select', 'eraser')"
          >
            <PenIcon id="eraser" :size="20" />
            <span v-if="!narrow" class="gm-tool-name">橡皮</span>
          </button>

          <button
            type="button"
            class="gm-tool-btn"
            :class="{ 'is-active': textMode }"
            :title="narrow ? '文字标记' : '文字标记：点击任意位置输入文字 (T)'"
            aria-label="文字标记"
            :aria-pressed="textMode"
            @click="emit('toggle-text')"
          >
            <PenIcon id="text" :size="19" />
            <span v-if="!narrow" class="gm-tool-name">{{ textMode ? '文字中' : '文字' }}</span>
          </button>
        </div>

        <span class="gm-sep gm-sep-tray" aria-hidden="true" />

        <div class="gm-action-group" role="group" aria-label="画布操作">
          <button
            type="button"
            class="gm-act-btn"
            :disabled="!canUndo"
            title="撤销 (Ctrl+Z)"
            aria-label="撤销"
            @click="emit('undo')"
          >
            <PenIcon id="undo" :size="18" />
          </button>
          <button
            type="button"
            class="gm-act-btn"
            :disabled="!canRedo"
            title="重做 (Ctrl+Shift+Z)"
            aria-label="重做"
            @click="emit('redo')"
          >
            <PenIcon id="redo" :size="18" />
          </button>
          <button
            v-if="showClear && !narrow"
            type="button"
            class="gm-act-btn is-danger"
            :disabled="!hasStrokes"
            title="清空我的标注"
            aria-label="清空画布"
            @click="emit('clear')"
          >
            <PenIcon id="clear" :size="18" />
          </button>
          <button
            type="button"
            class="gm-act-btn"
            title="收起工具栏"
            aria-label="收起工具栏"
            @click="emit('collapse')"
          >
            <PenIcon id="collapse" :size="18" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
