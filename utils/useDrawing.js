// Pure Vue 3 composable managing strokes + undo/redo history stack.
import { computed, shallowRef } from 'vue'

export function useDrawing(initial = []) {
  const strokes = shallowRef(Array.isArray(initial) ? initial.slice() : [])
  const past = shallowRef([])
  const future = shallowRef([])
  let snapshot = null

  const canUndo = computed(() => past.value.length > 0)
  const canRedo = computed(() => future.value.length > 0)

  function commit(next) {
    const list = Array.isArray(next) ? next : []
    past.value = [...past.value, strokes.value]
    future.value = []
    strokes.value = list
  }

  function begin() {
    snapshot = strokes.value
  }

  function update(next) {
    strokes.value = typeof next === 'function' ? next(strokes.value) : next
  }

  function end() {
    const before = snapshot
    snapshot = null
    if (!before || before === strokes.value) return
    past.value = [...past.value, before]
    future.value = []
  }

  function undo() {
    if (!past.value.length) return false
    const prev = past.value[past.value.length - 1]
    future.value = [strokes.value, ...future.value]
    past.value = past.value.slice(0, -1)
    strokes.value = prev
    return true
  }

  function redo() {
    if (!future.value.length) return false
    const next = future.value[0]
    past.value = [...past.value, strokes.value]
    future.value = future.value.slice(1)
    strokes.value = next
    return true
  }

  function clear() {
    if (!strokes.value.length) return false
    commit([])
    return true
  }

  function reset(next = []) {
    snapshot = null
    strokes.value = Array.isArray(next) ? next.slice() : []
    past.value = []
    future.value = []
  }

  return {
    strokes,
    canUndo,
    canRedo,
    commit,
    begin,
    update,
    end,
    undo,
    redo,
    clear,
    reset,
  }
}
