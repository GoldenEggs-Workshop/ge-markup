<script setup>
defineProps({
  id: { type: String, required: true },
  color: { type: String, default: 'currentColor' },
  size: { type: Number, default: 20 },
})
</script>

<template>
  <!-- 7 tactile pen tips + eraser + text + utility icons (zero external icon font dependency) -->
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    class="gm-icon"
    aria-hidden="true"
  >
    <!-- Pencil -->
    <template v-if="id === 'pencil'">
      <path d="M16.5 3.5L20.5 7.5L8.5 19.5L3.5 20.5L4.5 15.5L16.5 3.5Z" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" />
      <path d="M14.2 5.8L18.2 9.8" stroke="currentColor" stroke-width="1.5" />
      <path d="M4.5 15.5L8.5 19.5L3.5 20.5L4.5 15.5Z" :fill="color" />
    </template>

    <!-- Pen (Rollerball) -->
    <template v-else-if="id === 'pen'">
      <path d="M12 3.2L15.6 11.2L14.5 19.5H9.5L8.4 11.2L12 3.2Z" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" />
      <path d="M12 3.2L14.3 8.4H9.7L12 3.2Z" :fill="color" />
      <line x1="9.1" y1="13.5" x2="14.9" y2="13.5" stroke="currentColor" stroke-width="1.4" />
    </template>

    <!-- Fineliner -->
    <template v-else-if="id === 'fineliner'">
      <path d="M12 2.5V6.5" :stroke="color" stroke-width="1.8" stroke-linecap="round" />
      <path d="M9.6 6.5H14.4L15.2 11.5V20H8.8V11.5L9.6 6.5Z" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" />
      <line x1="8.8" y1="11.5" x2="15.2" y2="11.5" :stroke="color" stroke-width="2" />
    </template>

    <!-- Marker -->
    <template v-else-if="id === 'marker'">
      <path d="M9.2 4.2L14.8 3V7.5H9.2V4.2Z" :fill="color" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
      <rect x="7.4" y="7.5" width="9.2" height="13" rx="2" stroke="currentColor" stroke-width="1.65" />
      <rect x="9.8" y="10.8" width="4.4" height="5.4" rx="1" :fill="color" fill-opacity="0.85" />
    </template>

    <!-- Highlighter -->
    <template v-else-if="id === 'highlighter'">
      <path d="M8.5 5.6L15.5 3.4V8.5H8.5V5.6Z" :fill="color" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
      <path d="M7 8.5H17L16.2 20.5H7.8L7 8.5Z" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" />
      <rect x="7.3" y="11.5" width="9.4" height="3.2" :fill="color" fill-opacity="0.9" />
    </template>

    <!-- Brush -->
    <template v-else-if="id === 'brush'">
      <path d="M12 2.8C14.8 5.8 15.6 8.2 15.2 10.5H8.8C8.4 8.2 9.2 5.8 12 2.8Z" :fill="color" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
      <rect x="8.8" y="10.5" width="6.4" height="3" stroke="currentColor" stroke-width="1.5" />
      <path d="M9.5 13.5H14.5L13.8 21H10.2L9.5 13.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
    </template>

    <!-- Fountain Pen -->
    <template v-else-if="id === 'fountain'">
      <path d="M12 2.6L16.2 11.4L13.8 16.5H10.2L7.8 11.4L12 2.6Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
      <line x1="12" y1="2.8" x2="12" y2="9.8" stroke="currentColor" stroke-width="1.4" />
      <circle cx="12" cy="10.4" r="1.4" :fill="color" />
      <rect x="9.6" y="16.5" width="4.8" height="4.2" rx="1" stroke="currentColor" stroke-width="1.5" />
    </template>

    <!-- Eraser -->
    <template v-else-if="id === 'eraser'">
      <path d="M15.2 4.3L20.7 9.8C21.3 10.4 21.3 11.4 20.7 12L12.7 20H7.2L3.3 16.1C2.7 15.5 2.7 14.5 3.3 13.9L13 4.3C13.6 3.7 14.6 3.7 15.2 4.3Z" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" />
      <line x1="8.8" y1="8.5" x2="15.8" y2="15.5" stroke="currentColor" stroke-width="1.5" />
      <line x1="12" y1="20" x2="20.5" y2="20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </template>

    <!-- Text -->
    <template v-else-if="id === 'text'">
      <path d="M5 6.5V5H19V6.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      <line x1="12" y1="5" x2="12" y2="19" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <line x1="9" y1="19" x2="15" y2="19" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </template>

    <!-- Undo -->
    <template v-else-if="id === 'undo'">
      <path d="M7.5 9H15C17.8 9 20 11.2 20 14C20 16.8 17.8 19 15 19H11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <path d="M10.5 5.5L6.8 9L10.5 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </template>

    <!-- Redo -->
    <template v-else-if="id === 'redo'">
      <path d="M16.5 9H9C6.2 9 4 11.2 4 14C4 16.8 6.2 19 9 19H13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <path d="M13.5 5.5L17.2 9L13.5 12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </template>

    <!-- Clear -->
    <template v-else-if="id === 'clear'">
      <path d="M4.5 7H19.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
      <path d="M9.5 4H14.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
      <path d="M6.8 7L7.6 19.2C7.7 19.7 8.1 20 8.6 20H15.4C15.9 20 16.3 19.7 16.4 19.2L17.2 7" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" />
      <line x1="10.2" y1="10.5" x2="10.2" y2="16.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      <line x1="13.8" y1="10.5" x2="13.8" y2="16.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
    </template>

    <!-- Collapse -->
    <template v-else-if="id === 'collapse'">
      <path d="M6.5 9.5L12 15L17.5 9.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
    </template>

    <!-- Expand / Draw FAB -->
    <template v-else>
      <path d="M16.5 3.5L20.5 7.5L8.5 19.5L3.5 20.5L4.5 15.5L16.5 3.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
    </template>
  </svg>
</template>
