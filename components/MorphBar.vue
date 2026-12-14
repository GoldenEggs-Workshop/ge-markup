<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

// Smooth morphing floating capsule (adapted from drawesome MorphBar, MIT).
const props = defineProps({
  active: { type: String, required: true },
  vertical: { type: Boolean, default: false },
  side: { type: String, default: undefined },
  collapsed: { type: Boolean, default: false },
  panelIds: { type: Array, required: true },
})

const emit = defineEmits(['expand', 'expand-hover', 'expand-leave'])

const panelEls = new Map()
const extent = ref(null)
const settled = ref(false)
const collapsedHover = ref('') // '' | 'pen' | 'mouse'
let ro = null
let rafId = 0

function onExpandEnter(e) {
  if (e.pointerType === 'touch') return
  collapsedHover.value = e.pointerType === 'pen' ? 'pen' : 'mouse'
  emit('expand-hover', { el: e.currentTarget, pointerType: e.pointerType })
}

function onExpandLeave() {
  collapsedHover.value = ''
  emit('expand-leave')
}

function onExpandDown() {
  collapsedHover.value = ''
  emit('expand-leave', true)
}

watch(
  () => props.collapsed,
  (c) => {
    if (!c) collapsedHover.value = ''
  },
)

function setPanelRef(id, el) {
  if (el) panelEls.set(id, el)
  else panelEls.delete(id)
}

function measure() {
  const el = panelEls.get(props.active)
  if (!el) return
  extent.value = props.vertical ? el.scrollHeight : el.scrollWidth
}

function attachObserver() {
  ro?.disconnect()
  ro = null
  const el = panelEls.get(props.active)
  if (!el) return
  measure()
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(measure)
    ro.observe(el)
  }
}

watch(
  () => [props.active, props.vertical],
  async () => {
    await nextTick()
    attachObserver()
  },
)

onMounted(async () => {
  await nextTick()
  attachObserver()
  rafId = requestAnimationFrame(() => {
    settled.value = true
  })
})

onBeforeUnmount(() => {
  ro?.disconnect()
  if (rafId) cancelAnimationFrame(rafId)
})

const barStyle = computed(() => {
  if (extent.value === null) return { visibility: 'hidden' }
  const style = {}
  if (!props.collapsed) {
    if (props.vertical) style.height = `${extent.value}px`
    else style.width = `${extent.value}px`
  }
  if (!settled.value) style.transition = 'none'
  return style
})
</script>

<template>
  <div
    class="gm-morph-bar"
    :class="{ 'is-vertical': vertical, 'is-collapsed': collapsed }"
    :data-side="side"
    :data-collapsed-hover="collapsed && collapsedHover ? collapsedHover : undefined"
    :style="barStyle"
  >
    <div class="gm-morph-clip">
      <div
        v-for="id in panelIds"
        :key="id"
        :ref="(el) => setPanelRef(id, el)"
        class="gm-morph-panel"
        :data-active="id === active && !collapsed ? '' : undefined"
        :aria-hidden="id === active && !collapsed ? undefined : 'true'"
      >
        <slot :name="id" />
      </div>
    </div>

    <div class="gm-morph-collapsed-content" :data-shown="collapsed ? '' : undefined">
      <slot name="collapsed" />
    </div>

    <button
      v-if="collapsed"
      type="button"
      class="gm-morph-expand-hit"
      aria-label="展开标注工具"
      @pointerenter="onExpandEnter"
      @pointerleave="onExpandLeave"
      @pointercancel="onExpandLeave"
      @pointerdown="onExpandDown"
      @click="emit('expand')"
    />
  </div>
</template>
