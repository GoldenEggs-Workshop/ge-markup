<script setup>
import { onBeforeUnmount, onMounted } from 'vue'

const props = defineProps({
  editing: { type: Boolean, default: false },
  hideLayers: { type: Boolean, default: false },
  persistentCount: { type: Number, default: 0 },
  peerCount: { type: Number, default: 0 },
  myCount: { type: Number, default: 0 },
  showClear: { type: Boolean, default: false },
  editLabel: { type: String, default: '标注' },
  doneLabel: { type: String, default: '完成标注' },
  editTitle: { type: String, default: '开启全页标注（快捷键 D）' },
  doneTitle: { type: String, default: '完成标注（Esc / D）' },
  showLayersTitle: { type: String, default: '显示批注图层' },
  hideLayersTitle: { type: String, default: '隐藏批注图层' },
  clearTitle: { type: String, default: '清空我在本页的持久标注' },
  shortcut: { type: Boolean, default: false },
  suppressed: { type: Boolean, default: false },
  modalSelector: { type: String, default: '[role="dialog"], dialog[open], [data-ge-modal]' },
})

const emit = defineEmits(['toggle-edit', 'toggle-layers', 'clear'])

function hasOpenModal() {
  if (typeof document === 'undefined' || !props.modalSelector) return false
  return Boolean(document.querySelector(props.modalSelector))
}

function onKeydown(e) {
  if (!props.shortcut || props.suppressed) return
  const el = document.activeElement
  const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
  if (typing) return

  if (!e.metaKey && !e.ctrlKey && !e.altKey && String(e.key || '').toLowerCase() === 'd') {
    if (hasOpenModal()) return
    e.preventDefault()
    emit('toggle-edit')
    return
  }

  if (e.key === 'Escape' && props.editing && !hasOpenModal()) {
    e.preventDefault()
    emit('toggle-edit')
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div class="gm-annot-group">
    <button
      type="button"
      class="gm-annot-btn"
      :class="editing ? 'is-filled' : 'is-outlined'"
      :aria-pressed="editing"
      :title="editing ? doneTitle : editTitle"
      @click="emit('toggle-edit')"
    >
      <svg v-if="editing" class="gm-annot-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="20 6 9 17 4 12" />
      </svg>
      <svg v-else class="gm-annot-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
      </svg>
      <span class="gm-annot-lbl">{{ editing ? doneLabel : editLabel }}</span>
      <span
        v-if="peerCount > 0"
        class="gm-annot-live"
        :title="`${peerCount} 位协作者正在标注`"
      />
      <span v-else-if="!editing && persistentCount > 0" class="gm-annot-cnt">
        {{ persistentCount > 99 ? '99+' : persistentCount }}
      </span>
    </button>

    <button
      v-if="editing || persistentCount > 0"
      type="button"
      class="gm-annot-icon-btn"
      :aria-pressed="!hideLayers"
      :aria-label="hideLayers ? showLayersTitle : hideLayersTitle"
      :title="hideLayers ? showLayersTitle : hideLayersTitle"
      @click="emit('toggle-layers')"
    >
      <svg v-if="hideLayers" class="gm-annot-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </svg>
      <svg v-else class="gm-annot-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    </button>

    <button
      v-if="showClear && editing && myCount > 0"
      type="button"
      class="gm-annot-icon-btn"
      :aria-label="clearTitle"
      :title="clearTitle"
      @click="emit('clear')"
    >
      <svg class="gm-annot-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="3 6 5 6 21 6" />
        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
        <path d="M10 11v6" />
        <path d="M14 11v6" />
        <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
.gm-annot-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.gm-annot-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 32px;
  padding: 0 11px;
  border-radius: var(--ge-radius-pill, 9999px);
  border: 1px solid var(--ge-border-strong, rgba(0, 0, 0, 0.15));
  background: transparent;
  color: var(--ge-fg, #18181b);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.gm-annot-btn.is-outlined:hover {
  background: var(--ge-hover, rgba(0, 0, 0, 0.04));
}

.gm-annot-btn.is-filled {
  background: var(--ge-primary, #18181b);
  border-color: var(--ge-primary, #18181b);
  color: var(--ge-on-primary, #ffffff);
}

.gm-annot-btn.is-filled:hover {
  background: var(--ge-primary-hover, #27272a);
  border-color: var(--ge-primary-hover, #27272a);
}

.gm-annot-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: var(--ge-radius-pill, 9999px);
  background: transparent;
  color: var(--ge-fg-muted, #6b6b70);
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.gm-annot-icon-btn:hover {
  background: var(--ge-hover, rgba(0, 0, 0, 0.04));
  color: var(--ge-fg, #18181b);
}

.gm-annot-btn:focus-visible,
.gm-annot-icon-btn:focus-visible {
  outline: 2px solid var(--ge-primary, #18181b);
  outline-offset: 2px;
}

.gm-annot-ico {
  width: 15px;
  height: 15px;
  flex: none;
}

.gm-annot-live {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ge-accent, #10b981);
  flex: none;
}

.gm-annot-cnt {
  min-width: 17px;
  height: 17px;
  padding: 0 5px;
  border-radius: var(--ge-radius-pill, 9999px);
  background: var(--ge-surface-high, #efefef);
  color: var(--ge-fg, #18181b);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

@media (max-width: 720px) {
  .gm-annot-lbl {
    display: none;
  }
  .gm-annot-btn {
    padding: 0 9px;
  }
}
</style>
