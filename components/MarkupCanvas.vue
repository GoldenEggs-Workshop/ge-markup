<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  buildHitEntry,
  centerlinePath,
  dotRadius,
  ERASER_SIZES,
  highlighterStampMetrics,
  NARROW_PEN_IDS,
  nextId,
  PEN_BY_ID,
  pencilEffectiveOpacity,
  PENS,
  stepPresetSize,
  strokePath,
} from '../engine/index.js'
import {
  adaptColorForTheme,
  adaptStrokeForTheme,
  colorOf,
  DARK_INK,
  IMAGE_SWATCHES,
  LIGHT_INK,
  SITE_SWATCHES_DARK,
  SITE_SWATCHES_LIGHT,
} from '../utils/colors.js'
import { captureAnchor, resolveStrokePoints } from '../utils/anchors.js'
import { isTextStroke } from '../utils/clusters.js'
import { useDrawing } from '../utils/useDrawing.js'
import DrawSurface from './DrawSurface.vue'
import MarkupToolbar from './MarkupToolbar.vue'
import PeerCursors from './PeerCursors.vue'
import StrokeAuthorPill from './StrokeAuthorPill.vue'
import TextNotesLayer from './TextNotesLayer.vue'

const props = defineProps({
  board: { type: Object, required: true }, // { w, h }
  scale: { type: Number, default: 1 },
  layers: { type: Array, default: () => [] },
  initialStrokes: { type: Array, default: () => [] },
  me: { type: Object, default: null }, // { id, name, avatar, color }
  ink: { type: String, default: '' },
  editing: { type: Boolean, default: false },
  canEdit: { type: Boolean, default: true },
  theme: { type: String, default: 'light' },
  adaptiveInk: { type: Boolean, default: false },
  narrow: { type: Boolean, default: false },
  showMine: { type: Boolean, default: true },
  hideDock: { type: Boolean, default: false },
  showDockWhenCollapsed: { type: Boolean, default: true },
  suppressShortcuts: { type: Boolean, default: false },
  peers: { type: Array, default: () => [] },
  liveStrokes: { type: Array, default: () => [] },
  anchorRoot: { type: Object, default: null },
  layoutKey: { type: Number, default: 0 },
  clearToken: { type: Number, default: 0 },
})

const emit = defineEmits(['change', 'update:editing', 'cursor', 'stroke-live', 'stroke-commit', 'clear', 'stylus'])

const layersEl = ref(null)
const drawing = useDrawing(props.initialStrokes)

const defaultInk = props.ink || (props.theme === 'dark' ? DARK_INK : LIGHT_INK)
const tool = reactive({
  active: 'pen',
  color: defaultInk,
  size: PEN_BY_ID.pen.defaultSize,
  opacity: PEN_BY_ID.pen.defaultOpacity,
  eraserSize: ERASER_SIZES[1],
})

const inkColor = ref(defaultInk)
const inks = reactive({})
const textMode = ref(false)
const draftNote = ref(null)
const interactToken = ref(0)
const tuned = {}
let lastPen = 'pen'
let customInkPicked = false
let draftCommitted = false
let lastCursorTs = 0

// Keep ink synced with light/dark theme transitions.
watch(
  () => [props.theme, props.ink, props.adaptiveInk],
  ([theme, ink, adaptive]) => {
    if (ink) return
    const nextDefault = theme === 'dark' ? DARK_INK : LIGHT_INK
    if (!customInkPicked) {
      inkColor.value = nextDefault
      if (tool.active !== 'eraser' && !PEN_BY_ID[tool.active]?.defaultColor) {
        tool.color = nextDefault
      }
      return
    }
    if (adaptive) {
      inkColor.value = adaptColorForTheme(inkColor.value, theme, true)
      if (tool.active !== 'eraser' && !PEN_BY_ID[tool.active]?.defaultColor) {
        tool.color = adaptColorForTheme(tool.color, theme, true)
      }
    }
  },
)

// Close text mode & inline editor when exiting annotation mode.
watch(
  () => props.editing,
  (ed) => {
    if (!ed) {
      textMode.value = false
      draftNote.value = null
    }
  },
)

// External clear trigger (e.g. topbar clear button).
watch(
  () => props.clearToken,
  () => {
    drawing.clear()
    draftNote.value = null
    emit('clear')
  },
)

// Emit stroke updates to parent (skip initial seed).
let firstStrokeSync = true
watch(
  () => drawing.strokes.value,
  (next) => {
    if (firstStrokeSync) {
      firstStrokeSync = false
      return
    }
    emit('change', next)
  },
)

const placement = computed(() => (props.narrow ? 'left' : 'bottom'))
const shouldRenderDock = computed(
  () => props.canEdit && !props.hideDock && (props.editing || props.showDockWhenCollapsed),
)
const pens = computed(() => (props.narrow ? NARROW_PEN_IDS.map((id) => PEN_BY_ID[id]) : PENS))
const swatches = computed(() =>
  props.adaptiveInk ? (props.theme === 'dark' ? SITE_SWATCHES_DARK : SITE_SWATCHES_LIGHT) : IMAGE_SWATCHES,
)

function inkFor(id) {
  return inks[id] ?? PEN_BY_ID[id]?.defaultColor ?? inkColor.value
}

function selectTool(id) {
  textMode.value = false
  draftNote.value = null
  if (id === 'eraser') {
    tool.active = 'eraser'
    return
  }
  const preset = PEN_BY_ID[id]
  if (!preset) return
  lastPen = id
  const last = tuned[id]
  tool.active = id
  tool.size = last?.size ?? preset.defaultSize
  tool.opacity = last?.opacity ?? preset.defaultOpacity
  tool.color = inkFor(id)
}

function patchTool(p) {
  if (p.color) {
    if (tool.active === 'eraser') selectTool(lastPen)
    customInkPicked = true
    if (PEN_BY_ID[tool.active]?.defaultColor) inks[tool.active] = p.color
    else inkColor.value = p.color
    tool.color = p.color
  }
  if (p.size !== undefined) tool.size = p.size
  if (p.opacity !== undefined) tool.opacity = p.opacity
  if (p.eraserSize !== undefined) tool.eraserSize = p.eraserSize
  if ((p.size !== undefined || p.opacity !== undefined) && tool.active !== 'eraser') {
    tuned[tool.active] = { size: tool.size, opacity: tool.opacity }
  }
}

function handleClear() {
  drawing.clear()
  draftNote.value = null
  emit('clear')
}

const surfaceTool = computed(() =>
  tool.active === 'eraser'
    ? { kind: 'eraser', size: tool.eraserSize }
    : { kind: 'pen', pen: tool.active, color: tool.color, size: tool.size, opacity: tool.opacity },
)

const drawOnlyStrokes = computed(() => drawing.strokes.value.filter((s) => s && s.pen !== 'text'))

const displayMyDrawStrokes = computed(() => {
  void props.layoutKey
  return drawOnlyStrokes.value.map((raw) => {
    const positioned = props.anchorRoot ? resolveStrokePoints(raw, props.board, props.board, props.anchorRoot) : raw
    return adaptStrokeForTheme(positioned, props.theme, props.adaptiveInk)
  })
})

const otherRenderedLayers = computed(() => {
  void props.layoutKey
  return (props.layers || []).map((layer) => {
    const strokes = (layer.strokes || [])
      .filter((s) => s && s.pen !== 'text')
      .map((raw) => {
        const s = props.anchorRoot ? resolveStrokePoints(raw, layer.board, props.board, props.anchorRoot) : raw
        return adaptStrokeForTheme(s, props.theme, props.adaptiveInk)
      })
    const targetBoard = props.anchorRoot ? props.board : layer.board || props.board
    return {
      key: layer.open_id,
      board: targetBoard,
      strokes,
    }
  })
})

function onSurfaceCommit(stroke) {
  let finalStroke = stroke
  if (!finalStroke.erase && finalStroke.pen !== 'text' && !finalStroke.anchor && finalStroke.points?.length && props.anchorRoot) {
    const anchor = captureAnchor(finalStroke.points[0], props.anchorRoot)
    if (anchor) finalStroke = { ...finalStroke, anchor }
  }
  drawing.commit([...drawing.strokes.value, finalStroke])
  if (finalStroke.points?.length) {
    emit('stroke-commit', { board: props.board, stroke: finalStroke })
  }
}

function onSurfaceErase(erasedIds) {
  if (!Array.isArray(erasedIds) || !erasedIds.length) return
  const drop = new Set(erasedIds)
  const next = drawing.strokes.value.filter((s) => !s || !drop.has(s.id))
  if (next.length !== drawing.strokes.value.length) {
    drawing.commit(next)
  }
}

function onSurfaceLive(stroke) {
  if (!stroke?.points?.length) return
  let liveStroke = stroke
  if (!liveStroke.erase && !liveStroke.anchor && props.anchorRoot) {
    const anchor = captureAnchor(liveStroke.points[0], props.anchorRoot)
    if (anchor) liveStroke = { ...liveStroke, anchor }
  }
  emit('stroke-live', { board: props.board, stroke: liveStroke, mode: 'persistent' })
}

function onSurfaceCursor(c) {
  emit('cursor', {
    x: c.x,
    y: c.y,
    board: props.board,
    tool: textMode.value ? 'text' : tool.active,
    active: c.active,
  })
}

function onTextSurfacePointerMove(e) {
  if (!props.editing || !props.board?.w) return
  const now = Date.now()
  if (now - lastCursorTs < 50) return
  lastCursorTs = now
  const rect = e.currentTarget.getBoundingClientRect()
  const s = props.scale || 1
  const x = Math.round(((e.clientX - rect.left) / s) * 10) / 10
  const y = Math.round(((e.clientY - rect.top) / s) * 10) / 10
  emit('cursor', { x, y, board: props.board, tool: 'text', active: e.buttons > 0 })
}

function onTextSurfaceClick(e) {
  if (!props.editing || !textMode.value) return
  if (draftNote.value) {
    commitDraftNote()
    return
  }
  const rect = e.currentTarget.getBoundingClientRect()
  const s = props.scale || 1
  const x = (e.clientX - rect.left) / s
  const y = (e.clientY - rect.top) / s
  draftCommitted = false
  draftNote.value = {
    x,
    y,
    text: '',
    editId: null,
    color: adaptColorForTheme(tool.active === 'eraser' ? inkColor.value : tool.color || inkColor.value, props.theme, props.adaptiveInk),
  }
}

function onEditNote({ stroke, x, y }) {
  textMode.value = true
  draftCommitted = false
  draftNote.value = {
    x,
    y,
    text: stroke.text,
    editId: stroke.id,
    color: adaptColorForTheme(stroke.color || inkColor.value, props.theme, props.adaptiveInk),
  }
}

function onDeleteNote(noteId) {
  drawing.commit(drawing.strokes.value.filter((s) => s.id !== noteId))
}

function commitDraftNote() {
  const cur = draftNote.value
  if (!cur || draftCommitted) return
  draftCommitted = true
  const text = String(cur.text || '').trim().slice(0, 500)
  const { x, y, editId } = cur
  draftNote.value = null
  if (!text) {
    if (editId != null) {
      drawing.commit(drawing.strokes.value.filter((s) => s.id !== editId))
    }
    return
  }
  const noteColor = tool.active === 'eraser' ? inkColor.value : tool.color || inkColor.value
  if (editId != null) {
    const next = drawing.strokes.value.map((s) => (s.id === editId ? { ...s, text, color: noteColor } : s))
    drawing.commit(next)
    return
  }
  const anchor = props.anchorRoot ? captureAnchor([x, y], props.anchorRoot) : null
  const note = {
    id: nextId(),
    pen: 'text',
    color: noteColor,
    size: 15,
    opacity: 1,
    points: [[Math.round(x * 10) / 10, Math.round(y * 10) / 10, 0.5]],
    text,
    ...(anchor ? { anchor } : {}),
  }
  drawing.commit([...drawing.strokes.value, note])
  emit('stroke-commit', { board: props.board, stroke: note })
}

function cancelDraftNote() {
  draftCommitted = true
  draftNote.value = null
}

const allTextNotes = computed(() => {
  void props.layoutKey
  const out = []
  for (const layer of props.layers || []) {
    for (const s of layer.strokes || []) {
      if (!isTextStroke(s)) continue
      const resolved = props.anchorRoot ? resolveStrokePoints(s, layer.board, props.board, props.anchorRoot) : s
      out.push({
        key: `other:${layer.open_id}:${s.id}`,
        stroke: s,
        point: resolved.points[0],
        color: adaptColorForTheme(s.color || LIGHT_INK, props.theme, props.adaptiveInk),
        author: layer.name || '',
        mine: false,
      })
    }
  }
  if (props.showMine || props.editing) {
    for (const s of drawing.strokes.value) {
      if (!isTextStroke(s)) continue
      if (draftNote.value && draftNote.value.editId === s.id) continue
      const resolved = props.anchorRoot ? resolveStrokePoints(s, props.board, props.board, props.anchorRoot) : s
      out.push({
        key: `mine:${s.id}`,
        stroke: s,
        point: resolved.points[0],
        color: adaptColorForTheme(s.color || inkColor.value, props.theme, props.adaptiveInk),
        author: '',
        mine: true,
      })
    }
  }
  return out
})

const liveSvgPaths = computed(() => {
  void props.layoutKey
  const onDark = props.theme === 'dark'
  const out = []
  for (const item of props.liveStrokes || []) {
    const raw = item?.stroke
    if (!raw || raw.erase || raw.pen === 'text' || !raw.points?.length) continue
    const s = props.anchorRoot ? resolveStrokePoints(raw, item.board, props.board, props.anchorRoot) : raw
    const preset = PEN_BY_ID[s.pen] || PEN_BY_ID.pen
    const size = s.size || preset.defaultSize || 4
    const isStroke = preset.renderKind === 'stroke'
    const isHighlighter = preset.id === 'highlighter'
    const d = isStroke
      ? centerlinePath(s.points, { sharpCorners: isHighlighter })
      : strokePath(preset.id, size, s.points, false, s.shape)
    const pt0 = s.points[0]
    let hiRect = null
    if (isHighlighter && !d && pt0) {
      const { w, h, rx } = highlighterStampMetrics(size)
      hiRect = { x: pt0[0] - w / 2, y: pt0[1] - h / 2, w, h, rx }
    }
    const isMultiply = preset.blend === 'multiply'
    const baseOpacity = preset.texture === 'graphite' ? pencilEffectiveOpacity(s) : (s.opacity ?? preset.defaultOpacity ?? 1)
    out.push({
      key: item.key || item.id,
      d,
      isStroke,
      size,
      linecap: preset.linecap || 'round',
      linejoin: preset.linejoin || 'round',
      miterlimit: preset.miterlimit || undefined,
      blendMode: isMultiply ? (onDark ? 'screen' : 'multiply') : '',
      hiRect,
      point: pt0,
      r: dotRadius(size),
      color: adaptColorForTheme(s.color || item.color || LIGHT_INK, props.theme, props.adaptiveInk),
      opacity: isMultiply && onDark ? Math.round(baseOpacity * 0.65 * 100) / 100 : baseOpacity,
    })
  }
  return out
})

const hitEntries = computed(() => {
  // Disable passive stroke attribution hit-testing while actively sketching/erasing (keeps Apple Pencil 120fps).
  if (props.editing) return []
  void props.layoutKey
  const out = []
  for (const layer of props.layers || []) {
    const author = {
      openId: layer.open_id || '',
      name: layer.name || '协作者',
      avatar: layer.avatar || '',
      color: colorOf(layer.open_id || ''),
      updatedAt: layer.updated_at || '',
      mine: false,
    }
    for (const raw of layer.strokes || []) {
      if (!raw || raw.erase || raw.pen === 'text') continue
      const resolved = props.anchorRoot ? resolveStrokePoints(raw, layer.board, props.board, props.anchorRoot) : raw
      const entry = buildHitEntry(resolved, author, `other:${layer.open_id}:${raw.id}`)
      if (entry) out.push(entry)
    }
  }
  if (props.showMine || props.editing) {
    const myAuthor = {
      openId: props.me?.id || 'me',
      name: props.me?.name || '我',
      avatar: props.me?.avatar || '',
      color: props.me?.color || colorOf(props.me?.id || ''),
      updatedAt: '',
      mine: true,
    }
    for (const raw of drawOnlyStrokes.value) {
      if (!raw || raw.erase || raw.pen === 'text') continue
      const resolved = props.anchorRoot ? resolveStrokePoints(raw, props.board, props.board, props.anchorRoot) : raw
      const entry = buildHitEntry(resolved, myAuthor, `mine:${raw.id}`)
      if (entry) out.push(entry)
    }
  }
  return out
})

function onKeydown(e) {
  if (!props.editing || props.suppressShortcuts) return
  const el = document.activeElement
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
  const meta = e.metaKey || e.ctrlKey
  const k = e.key.toLowerCase()
  if (meta && k === 'z') {
    e.preventDefault()
    return e.shiftKey ? drawing.redo() : drawing.undo()
  }
  if (meta && k === 'y') {
    e.preventDefault()
    return drawing.redo()
  }
  if (meta || e.altKey) return
  if (k === 't') {
    e.preventDefault()
    textMode.value = !textMode.value
    return
  }
  if (k === '[' || k === ']') {
    e.preventDefault()
    const delta = k === ']' ? 1 : -1
    if (tool.active === 'eraser') {
      tool.eraserSize = stepPresetSize(ERASER_SIZES, tool.eraserSize, delta)
    } else {
      const presets = PEN_BY_ID[tool.active]?.sizes || PEN_BY_ID.pen.sizes
      tool.size = stepPresetSize(presets, tool.size, delta)
      tuned[tool.active] = { size: tool.size, opacity: tool.opacity }
    }
    return
  }
  if (k === '5') return selectTool('eraser')
  const pen = pens.value.find((p) => p.shortcut === k)
  if (pen) selectTool(pen.id)
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

const staticTool = { kind: 'pen', pen: 'pen', color: LIGHT_INK, size: 4, opacity: 1 }
</script>

<template>
  <div ref="layersEl" class="gm-layers">
    <!-- Other collaborators' read-only layers -->
    <div
      v-for="layer in otherRenderedLayers"
      :key="layer.key"
      class="gm-layer-box"
      :data-layer="layer.key"
      :style="{ width: `${layer.board.w * scale}px`, height: `${layer.board.h * scale}px` }"
    >
      <DrawSurface
        :strokes="layer.strokes"
        :board="layer.board"
        background="transparent"
        :tool="staticTool"
        :disabled="true"
        :show-brush-cursor="false"
        :theme="theme"
      />
    </div>

    <!-- Active editable layer -->
    <div
      v-if="canEdit"
      class="gm-layer-box"
      :style="{
        width: `${board.w * scale}px`,
        height: `${board.h * scale}px`,
        pointerEvents: editing && !textMode ? 'auto' : 'none',
        visibility: showMine || editing ? 'visible' : 'hidden',
      }"
    >
      <DrawSurface
        :strokes="displayMyDrawStrokes"
        :board="board"
        background="transparent"
        :tool="surfaceTool"
        :disabled="!editing || textMode"
        :show-brush-cursor="!narrow && !textMode"
        :theme="theme"
        @commit="onSurfaceCommit"
        @erase="onSurfaceErase"
        @live="onSurfaceLive"
        @cursor="onSurfaceCursor"
        @stylus="emit('stylus', $event)"
        @interact="interactToken++"
      />
    </div>

    <!-- Click-to-place text annotation capture plane -->
    <div
      v-if="canEdit && editing && textMode"
      class="gm-layer-box gm-text-capture"
      :style="{ width: `${board.w * scale}px`, height: `${board.h * scale}px` }"
      @pointermove="onTextSurfacePointerMove"
      @click="onTextSurfaceClick"
    />

    <!-- Anchored text notes + inline floating editor -->
    <TextNotesLayer
      :notes="allTextNotes"
      :board="board"
      :scale="scale"
      :editing="editing"
      :draft-note="draftNote"
      @edit-note="onEditNote"
      @delete-note="onDeleteNote"
      @update-draft="(v) => draftNote && (draftNote = { ...draftNote, text: v })"
      @commit-draft="commitDraftNote"
      @cancel-draft="cancelDraftNote"
    />

    <!-- Streaming remote in-progress strokes -->
    <svg
      v-if="liveSvgPaths.length"
      class="gm-layer-box gm-live-svg"
      :viewBox="`0 0 ${board.w} ${board.h}`"
      :style="{ width: `${board.w * scale}px`, height: `${board.h * scale}px` }"
      aria-hidden="true"
    >
      <template v-for="p in liveSvgPaths" :key="p.key">
        <path
          v-if="p.d && p.isStroke"
          :d="p.d"
          fill="none"
          :stroke="p.color"
          :stroke-width="p.size"
          :stroke-opacity="p.opacity"
          :stroke-linecap="p.linecap"
          :stroke-linejoin="p.linejoin"
          :stroke-miterlimit="p.miterlimit"
          :style="p.blendMode ? { mixBlendMode: p.blendMode } : undefined"
          class="gm-live-path"
        />
        <path
          v-else-if="p.d"
          :d="p.d"
          :fill="p.color"
          :fill-opacity="p.opacity"
          :style="p.blendMode ? { mixBlendMode: p.blendMode } : undefined"
          class="gm-live-path"
        />
        <rect
          v-else-if="p.hiRect"
          :x="p.hiRect.x"
          :y="p.hiRect.y"
          :width="p.hiRect.w"
          :height="p.hiRect.h"
          :rx="p.hiRect.rx"
          :fill="p.color"
          :fill-opacity="p.opacity"
          :style="p.blendMode ? { mixBlendMode: p.blendMode } : undefined"
        />
        <circle
          v-else
          :cx="p.point[0]"
          :cy="p.point[1]"
          :r="p.r"
          :fill="p.color"
          :fill-opacity="p.opacity"
          :style="p.blendMode ? { mixBlendMode: p.blendMode } : undefined"
        />
      </template>
    </svg>

    <!-- Real-time collaborator cursors -->
    <PeerCursors :peers="peers" :board="board" :scale="scale" />

    <!-- Hover stroke attribution pill + causal halo (active in passive reading mode) -->
    <StrokeAuthorPill v-if="!editing" :entries="hitEntries" :host-el="layersEl" :board="board" :scale="scale" />

    <!-- Floating studio dock (teleported to body so overflow:hidden containers never clip it) -->
    <Teleport to="body">
      <MarkupToolbar
        v-if="shouldRenderDock"
        :placement="placement"
        :collapsed="!editing"
        :theme="theme"
        :narrow="narrow"
        :pens="pens"
        :swatches="swatches"
        :tool="tool"
        :text-mode="textMode"
        :ink-for="inkFor"
        :can-undo="drawing.canUndo.value"
        :can-redo="drawing.canRedo.value"
        :has-strokes="drawing.strokes.value.length > 0"
        :show-clear="!narrow"
        :interact-token="interactToken"
        @select="selectTool"
        @toggle-text="textMode = !textMode"
        @patch="patchTool"
        @undo="drawing.undo()"
        @redo="drawing.redo()"
        @clear="handleClear"
        @collapse="emit('update:editing', false)"
        @expand="emit('update:editing', true)"
      />
    </Teleport>
  </div>
</template>
