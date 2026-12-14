<script setup>
import { nextTick, ref, watch } from 'vue'

const props = defineProps({
  notes: { type: Array, default: () => [] },
  board: { type: Object, required: true },
  scale: { type: Number, default: 1 },
  editing: { type: Boolean, default: false },
  draftNote: { type: Object, default: null }, // { x, y, text, editId, color }
})

const emit = defineEmits(['edit-note', 'delete-note', 'update-draft', 'commit-draft', 'cancel-draft'])

const textareaEl = ref(null)

watch(
  () => [props.draftNote?.x, props.draftNote?.y, props.draftNote?.editId],
  async ([x]) => {
    if (x == null) return
    await nextTick()
    const el = textareaEl.value
    if (!el) return
    el.focus()
    const len = el.value.length
    el.setSelectionRange(len, len)
  },
)

function onNoteClick(n, e) {
  if (!props.editing || !n.mine) return
  e.stopPropagation()
  emit('edit-note', { stroke: n.stroke, x: n.point[0], y: n.point[1] })
}

function onDeleteClick(n, e) {
  e.stopPropagation()
  emit('delete-note', n.stroke.id)
}

function onEditorKeydown(e) {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    emit('cancel-draft')
  } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    e.stopPropagation()
    emit('commit-draft')
  }
}
</script>

<template>
  <div
    v-if="notes.length || (editing && draftNote)"
    class="gm-text-layer"
    :style="{ width: `${board.w * scale}px`, height: `${board.h * scale}px` }"
  >
    <div
      v-for="n in notes"
      :key="n.key"
      class="gm-text-note"
      :class="{ 'is-editable': editing && n.mine }"
      :style="{
        left: `${Math.max(4, Math.min(board.w * scale - 40, n.point[0] * scale))}px`,
        top: `${Math.max(4, Math.min(board.h * scale - 24, n.point[1] * scale))}px`,
        '--gm-note-color': n.color || '#111111',
        pointerEvents: editing && n.mine ? 'auto' : 'none',
      }"
      @click="onNoteClick(n, $event)"
    >
      <span class="gm-text-note-bar" aria-hidden="true" />
      <div class="gm-text-note-body">
        <span v-if="!n.mine && n.author" class="gm-text-note-author">{{ n.author }}</span>
        <div
          class="gm-text-note-content"
          :style="{ fontSize: `${Math.max(12, Math.min(28, Math.round((n.stroke.size || 15) * scale)))}px` }"
        >
          {{ n.stroke.text }}
        </div>
      </div>
      <button
        v-if="editing && n.mine"
        type="button"
        class="gm-text-note-del"
        title="删除文字标记"
        aria-label="删除文字标记"
        @click="onDeleteClick(n, $event)"
      >
        ×
      </button>
    </div>

    <div
      v-if="editing && draftNote"
      class="gm-text-editor"
      :style="{
        left: `${Math.max(8, Math.min(board.w * scale - 240, draftNote.x * scale))}px`,
        top: `${Math.max(8, Math.min(board.h * scale - 88, draftNote.y * scale))}px`,
        '--gm-note-color': draftNote.color || '#111111',
      }"
      @click.stop
    >
      <textarea
        ref="textareaEl"
        class="gm-text-textarea"
        rows="2"
        maxlength="500"
        placeholder="输入文字标记…（Enter 提交，Shift+Enter 换行）"
        :value="draftNote.text"
        @input="emit('update-draft', $event.target.value)"
        @keydown="onEditorKeydown"
        @blur="emit('commit-draft')"
      />
    </div>
  </div>
</template>
