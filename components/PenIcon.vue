<script setup>
// Authentic 3D-shaded Studio tool illustrations (adapted from drawesome ToolIcon, MIT).
// Four distinct pens + eraser: pencil (铅笔), pen (普通笔), fineliner (针管笔), highlighter (荧光笔), eraser (橡皮擦).
defineProps({
  id: { type: String, required: true }, // 'pencil' | 'pen' | 'fineliner' | 'highlighter' | 'eraser'
  color: { type: String, default: '#111111' },
  size: { type: Number, default: 30 },
  badge: { type: [Number, String], default: undefined },
})

const W = 30
const H = 88
const APEX = 5
const SHOULDER = 31
const BAND_TOP = 32.6
const BASE = SHOULDER + 2.6
const FLARE = SHOULDER - 1
const CUT = 17.6
const GRAPHITE = `M15 ${APEX} ${15 + (10 * (CUT - APEX)) / (FLARE - APEX)} ${CUT}H${15 - (10 * (CUT - APEX)) / (FLARE - APEX)}Z`

const uid = `ti${Math.random().toString(36).slice(2, 9)}`
const g = {
  barrel: `b-${uid}`,
  facet: `f-${uid}`,
  tipShade: `t-${uid}`,
  metal: `m-${uid}`,
  rubber: `r-${uid}`,
}
</script>

<template>
  <svg
    :width="size"
    :height="(size / W) * H"
    :viewBox="`0 0 ${W} ${H}`"
    fill="none"
    aria-hidden="true"
    style="display: block; overflow: visible"
  >
    <defs>
      <linearGradient :id="g.barrel" x1="0" :x2="W" y1="0" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0.167" stop-color="var(--studio-1)" />
        <stop offset="0.21" stop-color="var(--studio-2)" />
        <stop offset="0.33" stop-color="var(--studio-3)" />
        <stop offset="0.44" stop-color="var(--studio-4)" />
        <stop offset="0.58" stop-color="var(--studio-5)" />
        <stop offset="0.71" stop-color="var(--studio-6)" />
        <stop offset="0.765" stop-color="var(--studio-7)" />
        <stop offset="0.805" stop-color="var(--studio-8)" />
        <stop offset="0.833" stop-color="var(--studio-1)" />
      </linearGradient>

      <linearGradient :id="g.facet" x1="0" :x2="W" y1="0" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0.167" stop-color="var(--pfacet-1)" />
        <stop offset="0.3" stop-color="var(--pfacet-2)" />
        <stop offset="0.387" stop-color="var(--pfacet-2)" />
        <stop offset="0.387" stop-color="var(--pfacet-3)" />
        <stop offset="0.52" stop-color="var(--pfacet-3)" />
        <stop offset="0.613" stop-color="var(--pfacet-4)" />
        <stop offset="0.613" stop-color="var(--pfacet-5)" />
        <stop offset="0.75" stop-color="var(--pfacet-5)" />
        <stop offset="0.833" stop-color="var(--pfacet-6)" />
      </linearGradient>

      <linearGradient :id="g.tipShade" x1="0" x2="1" y1="0" y2="0">
        <stop offset="0" stop-color="#000" stop-opacity="0.16" />
        <stop offset="0.07" stop-color="#000" stop-opacity="0.02" />
        <stop offset="0.2" stop-color="#fff" stop-opacity="0.18" />
        <stop offset="0.33" stop-color="#fff" stop-opacity="0.05" />
        <stop offset="0.52" stop-color="#000" stop-opacity="0" />
        <stop offset="0.72" stop-color="#000" stop-opacity="0.08" />
        <stop offset="0.87" stop-color="#000" stop-opacity="0.15" />
        <stop offset="0.95" stop-color="#fff" stop-opacity="0.05" />
        <stop offset="1" stop-color="#000" stop-opacity="0.14" />
      </linearGradient>

      <linearGradient :id="g.metal" x1="0" :x2="W" y1="0" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0.167" stop-color="var(--smetal-1)" />
        <stop offset="0.24" stop-color="var(--smetal-2)" />
        <stop offset="0.33" stop-color="var(--smetal-3)" />
        <stop offset="0.42" stop-color="var(--smetal-4)" />
        <stop offset="0.58" stop-color="var(--smetal-5)" />
        <stop offset="0.71" stop-color="var(--smetal-6)" />
        <stop offset="0.765" stop-color="var(--smetal-7)" />
        <stop offset="0.805" stop-color="var(--smetal-8)" />
        <stop offset="0.833" stop-color="var(--smetal-1)" />
      </linearGradient>

      <linearGradient :id="g.rubber" x1="0" :x2="W" y1="0" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#d08b7c" />
        <stop offset="0.18" stop-color="#f3b8a8" />
        <stop offset="0.46" stop-color="#f8ccbe" />
        <stop offset="0.78" stop-color="#e5a091" />
        <stop offset="1" stop-color="#c9806f" />
      </linearGradient>
    </defs>

    <!-- 1. Studio Pencil (faceted hexagonal wooden pencil + sharpened 3-panel cone + graphite tip) -->
    <template v-if="id === 'pencil'">
      <path :d="`M5 ${SHOULDER + 1.5}a1.5 1.5 0 0 1 1.5-1.5h17a1.5 1.5 0 0 1 1.5 1.5V${H}H5Z`" :fill="`url(#${g.facet})`" />
      <path :d="`M5 ${BAND_TOP}h20v5H5Z`" :fill="color" />
      <path :d="`M5 ${BAND_TOP}h20v5H5Z`" :fill="`url(#${g.tipShade})`" />
      <path :d="`M5.3 ${BAND_TOP + 0.3}h19.4v4.4H5.3Z`" fill="none" stroke="rgba(0,0,0,0.1)" stroke-width="0.4" />
      <path :d="`M5 ${BAND_TOP}V${FLARE}L15 ${APEX} 11.6 ${BAND_TOP}Z`" fill="#ead6b2" />
      <path :d="`M11.6 ${BAND_TOP} 15 ${APEX} 18.4 ${BAND_TOP}Z`" fill="#f2e4c5" />
      <path :d="`M18.4 ${BAND_TOP} 15 ${APEX} 25 ${FLARE}V${BAND_TOP}Z`" fill="#e1c79c" />
      <path :d="GRAPHITE" :fill="color" />
      <path :d="`M10.6 ${CUT} 15 ${APEX} 13.17 ${CUT}Z`" fill="rgba(0,0,0,0.04)" />
      <path :d="`M13.17 ${CUT} 15 ${APEX} 16.83 ${CUT}Z`" fill="rgba(255,255,255,0.06)" />
      <path :d="`M16.83 ${CUT} 15 ${APEX} 19.4 ${CUT}Z`" fill="rgba(0,0,0,0.09)" />
      <path :d="GRAPHITE" fill="none" stroke="rgba(0,0,0,0.1)" stroke-width="0.4" />
    </template>

    <!-- 2. Studio Fineliner (stepped metal collar + short steel needle tube + tiny fiber nib at very top) -->
    <template v-else-if="id === 'fineliner'">
      <path :d="`M5 ${SHOULDER + 1.5}a1.5 1.5 0 0 1 1.5-1.5h17a1.5 1.5 0 0 1 1.5 1.5V${H}H5Z`" :fill="`url(#${g.barrel})`" />
      <path :d="`M5 ${BAND_TOP}h20v5H5Z`" :fill="color" />
      <path :d="`M5 ${BAND_TOP}h20v5H5Z`" :fill="`url(#${g.tipShade})`" />
      <path :d="`M5.3 ${BAND_TOP + 0.3}h19.4v4.4H5.3Z`" fill="none" stroke="rgba(0,0,0,0.1)" stroke-width="0.4" />
      <!-- Dark stepped grip collar -->
      <path :d="`M5 ${BASE}V${FLARE}L9.6 25.5h10.8L25 ${FLARE}V${BASE}Z`" fill="var(--tool-collar)" />
      <path :d="`M5 ${BASE}V${FLARE}L9.6 25.5h10.8L25 ${FLARE}V${BASE}Z`" :fill="`url(#${g.tipShade})`" />
      <!-- Metallic stepped cone -->
      <path d="M10.4 25.5l1.4-4.5h6.4l1.4 4.5Z" :fill="`url(#${g.metal})`" />
      <path d="M10.4 25.5l1.4-4.5h6.4l1.4 4.5Z" :fill="`url(#${g.tipShade})`" />
      <!-- Short metallic needle sleeve -->
      <path d="M13.5 21V14.2h3V21Z" :fill="`url(#${g.metal})`" />
      <path d="M13.5 21V14.2h3V21Z" :fill="`url(#${g.tipShade})`" />
      <path d="M13.5 14.2h3" stroke="rgba(0,0,0,0.22)" stroke-width="0.45" />
      <!-- Tiny micro ink nib protruding just at the top -->
      <path d="M14.1 14.2v-2.7a0.9 0.9 0 0 1 1.8 0v2.7Z" :fill="color" />
      <path d="M14.1 14.2v-2.7a0.9 0.9 0 0 1 1.8 0v2.7Z" :fill="`url(#${g.tipShade})`" />
    </template>

    <!-- 3. Studio Highlighter (chisel tip) -->
    <template v-else-if="id === 'highlighter'">
      <path :d="`M5 ${SHOULDER + 1.5}a1.5 1.5 0 0 1 1.5-1.5h17a1.5 1.5 0 0 1 1.5 1.5V${H}H5Z`" :fill="`url(#${g.barrel})`" />
      <path :d="`M5 ${BAND_TOP}h20v5H5Z`" :fill="color" />
      <path :d="`M5 ${BAND_TOP}h20v5H5Z`" :fill="`url(#${g.tipShade})`" />
      <path :d="`M5.3 ${BAND_TOP + 0.3}h19.4v4.4H5.3Z`" fill="none" stroke="rgba(0,0,0,0.1)" stroke-width="0.4" />
      <path d="M8.4 24V13a1.2 1.2 0 0 1 .8-1.1l11.2-3.9a1.2 1.2 0 0 1 1.2 1.1V24Z" :fill="color" />
      <path d="M8.4 24V13a1.2 1.2 0 0 1 .8-1.1l11.2-3.9a1.2 1.2 0 0 1 1.2 1.1V24Z" :fill="`url(#${g.tipShade})`" />
      <path :d="`M5 ${BASE}V${FLARE}L8.2 22h13.6L25 ${FLARE}V${BASE}Z`" fill="var(--tool-collar)" />
      <path :d="`M5 ${BASE}V${FLARE}L8.2 22h13.6L25 ${FLARE}V${BASE}Z`" :fill="`url(#${g.tipShade})`" />
    </template>

    <!-- 4. Studio Eraser (compact stubby pink rubber + sleek metal ferrule + studio sleeve) -->
    <template v-else-if="id === 'eraser'">
      <path :d="`M5 ${SHOULDER + 1.5}a1.5 1.5 0 0 1 1.5-1.5h17a1.5 1.5 0 0 1 1.5 1.5V${H}H5Z`" :fill="`url(#${g.barrel})`" />
      <!-- Compact exposed pink rubber (only 11px tall, cleanly proportioned) -->
      <path d="M6.4 17a4.2 4.2 0 0 1 4.2-4.2h8.8a4.2 4.2 0 0 1 4.2 4.2v7.2H6.4Z" :fill="`url(#${g.rubber})`" />
      <path d="M6.4 17a4.2 4.2 0 0 1 4.2-4.2h8.8a4.2 4.2 0 0 1 4.2 4.2v7.2H6.4Z" :fill="`url(#${g.tipShade})`" />
      <!-- Compact metallic collar/ferrule -->
      <path d="M5 23.6h20v8.2H5Z" :fill="`url(#${g.metal})`" />
      <path d="M5 23.6h20v8.2H5Z" :fill="`url(#${g.tipShade})`" />
      <path d="M5 23.6h20v0.8H5Z" fill="rgba(0,0,0,0.16)" />
      <path d="M5 31h20v0.8H5Z" fill="rgba(0,0,0,0.12)" />
    </template>

    <!-- 5. Studio Pen (tapered tip + collar + color band) -->
    <template v-else>
      <path :d="`M5 ${SHOULDER + 1.5}a1.5 1.5 0 0 1 1.5-1.5h17a1.5 1.5 0 0 1 1.5 1.5V${H}H5Z`" :fill="`url(#${g.barrel})`" />
      <path :d="`M5 ${BAND_TOP}h20v5H5Z`" :fill="color" />
      <path :d="`M5 ${BAND_TOP}h20v5H5Z`" :fill="`url(#${g.tipShade})`" />
      <path :d="`M5.3 ${BAND_TOP + 0.3}h19.4v4.4H5.3Z`" fill="none" stroke="rgba(0,0,0,0.1)" stroke-width="0.4" />
      <path :d="`M15 ${APEX} 19.4 25H10.6Z`" :fill="color" />
      <path :d="`M15 ${APEX} 19.4 25H10.6Z`" :fill="`url(#${g.tipShade})`" />
      <path :d="`M15 ${APEX} 19.4 25H10.6Z`" fill="none" stroke="rgba(0,0,0,0.1)" stroke-width="0.4" />
      <path :d="`M5 ${BASE}V${FLARE}L9.4 21.4h11.2L25 ${FLARE}V${BASE}Z`" fill="var(--tool-collar)" />
      <path :d="`M5 ${BASE}V${FLARE}L9.4 21.4h11.2L25 ${FLARE}V${BASE}Z`" :fill="`url(#${g.tipShade})`" />
    </template>

    <!-- Subtle numeric size gauge printed on the active barrel -->
    <text
      v-if="badge !== undefined"
      :x="W / 2"
      :y="SHOULDER + 21"
      text-anchor="middle"
      font-size="8.5"
      font-weight="600"
      fill="var(--gauge-ink, rgba(0,0,0,0.42))"
      style="letter-spacing: -0.02em"
    >
      {{ Math.round(Number(badge)) }}
    </text>
  </svg>
</template>
