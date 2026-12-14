<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { clusters, inkCount, MarkupCanvas, toSvg } from '@goldeneggs/markup'

const tab = ref('page') // 'page' | 'doc' | 'board'
const editing = ref(true)
const theme = ref('light')
const twoCol = ref(false)
const showPeerDemo = ref(true)
const showCollaborator = ref(true)
const narrow = ref(typeof window !== 'undefined' ? window.innerWidth < 720 : false)
const stylusInfo = ref(null) // { pressure, tilt }
let stylusTimer = null
const toastMsg = ref('')
let toastTimer = null

function onStylus(info) {
  stylusInfo.value = {
    pressure: Math.round((info?.pressure || 0) * 100),
    tilt: Math.round(info?.tilt || 0),
    hovering: Boolean(info?.hovering),
  }
  clearTimeout(stylusTimer)
  stylusTimer = setTimeout(() => (stylusInfo.value = null), 2000)
}

function showToast(msg) {
  toastMsg.value = msg
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toastMsg.value = ''), 2400)
}

function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme.value
}

// Per-tab local strokes & clear tokens
const myStrokes = ref({ page: [], doc: [], board: [] })
const clearTokens = ref({ page: 0, doc: 0, board: 0 })

// Pre-seeded collaborator layer on Page Overlay (anchored to card-2)
const pagePeerLayer = {
  open_id: 'demo-lin',
  name: '林小蛋',
  avatar: '',
  updated_at: new Date(Date.now() - 8 * 60000).toISOString(),
  board: { w: 1080, h: 560 },
  strokes: [
    {
      id: -101,
      pen: 'highlighter',
      color: '#fff01f',
      size: 22,
      opacity: 0.72,
      anchor: { id: 'card-2', rx: 0.08, ry: 0.22, aw: 330, ah: 185 },
      points: [
        [390, 128, 0.5],
        [430, 127, 0.5],
        [475, 128, 0.5],
        [520, 129, 0.5],
        [558, 128, 0.5],
      ],
    },
    {
      id: -102,
      pen: 'text',
      color: '#e5484d',
      size: 14,
      opacity: 1,
      anchor: { id: 'card-2', rx: 0.1, ry: 0.68, aw: 330, ah: 185 },
      points: [[400, 212, 0.5]],
      text: '这个版本先验收支付闭环，再上灰度！',
    },
  ],
}

// Pre-seeded collaborator layer on Doc Review
const docPeerLayer = {
  open_id: 'demo-chen',
  name: '陈架构',
  avatar: '',
  updated_at: new Date(Date.now() - 22 * 60000).toISOString(),
  board: { w: 800, h: 640 },
  strokes: [
    {
      id: -201,
      pen: 'pen',
      color: '#2563eb',
      size: 5,
      opacity: 1,
      points: [
        [44, 152, 0.5],
        [110, 153, 0.6],
        [195, 151, 0.5],
        [270, 152, 0.5],
      ],
    },
    {
      id: -202,
      pen: 'text',
      color: '#2563eb',
      size: 14,
      opacity: 1,
      points: [[320, 134, 0.5]],
      text: '确认：不引入 React，包体控制在 60KB 以内',
    },
    {
      id: -203,
      pen: 'pen',
      color: '#16a34a',
      size: 8,
      opacity: 0.9,
      points: [
        [52, 342, 0.5],
        [62, 355, 0.6],
        [82, 326, 0.5],
      ],
    },
  ],
}

// Stage measurements
const pageHostEl = ref(null)
const docHostEl = ref(null)
const boardHostEl = ref(null)
const pageBoard = ref({ w: 960, h: 540 })
const docBoard = ref({ w: 760, h: 640 })
const freeBoard = ref({ w: 960, h: 560 })
const layoutKey = ref(0)

function measure(el, target) {
  if (!el) return
  const w = Math.max(300, Math.round(el.clientWidth || 0))
  const h = Math.max(400, Math.round(el.scrollHeight || el.clientHeight || 0))
  if (w !== target.value.w || h !== target.value.h) {
    target.value = { w, h }
    layoutKey.value++
  }
}

function measureAll() {
  measure(pageHostEl.value, pageBoard)
  measure(docHostEl.value, docBoard)
  measure(boardHostEl.value, freeBoard)
}

watch(twoCol, () => {
  requestAnimationFrame(() => {
    measureAll()
    layoutKey.value++
  })
})

function reobserve() {
  ro?.disconnect()
  ro = new ResizeObserver(measureAll)
  if (pageHostEl.value) ro.observe(pageHostEl.value)
  if (docHostEl.value) ro.observe(docHostEl.value)
  if (boardHostEl.value) ro.observe(boardHostEl.value)
  measureAll()
}

watch(tab, async () => {
  await nextTick()
  reobserve()
  layoutKey.value++
})

// Animated mock remote collaborator cursor
const mockPeers = shallowRef([])
let peerRaf = 0
function startPeerLoop() {
  const t0 = performance.now()
  const step = (now) => {
    if (showPeerDemo.value) {
      const a = (now - t0) / 1400
      const b = activeBoard.value
      mockPeers.value = [
        {
          peerKey: 'demo-lin',
          name: '林小蛋（实时演示）',
          color: '#0588f0',
          board: b,
          x: b.w * 0.52 + Math.cos(a) * Math.min(180, b.w * 0.22),
          y: b.h * 0.44 + Math.sin(a * 1.4) * Math.min(110, b.h * 0.22),
        },
      ]
    } else if (mockPeers.value.length) {
      mockPeers.value = []
    }
    peerRaf = requestAnimationFrame(step)
  }
  peerRaf = requestAnimationFrame(step)
}

const activeBoard = computed(() =>
  tab.value === 'page' ? pageBoard.value : tab.value === 'doc' ? docBoard.value : freeBoard.value,
)

const activeLayers = computed(() => {
  if (!showCollaborator.value) return []
  if (tab.value === 'page') return [pagePeerLayer]
  if (tab.value === 'doc') return [docPeerLayer]
  return []
})

const currentMine = computed(() => myStrokes.value[tab.value] || [])
const totalInkCount = computed(
  () => inkCount(currentMine.value) + activeLayers.value.reduce((n, l) => n + inkCount(l.strokes), 0),
)

// Doc sidebar clusters
const docMarks = computed(() => {
  const out = []
  if (showCollaborator.value) {
    for (const c of clusters(docPeerLayer.strokes)) {
      out.push({ key: `peer-${Math.round(c.top)}`, who: docPeerLayer.name, color: '#2563eb', box: c })
    }
  }
  for (const c of clusters(myStrokes.value.doc)) {
    out.push({ key: `me-${Math.round(c.top)}`, who: '我', color: '#e5484d', box: c })
  }
  return out.sort((a, b) => a.box.top - b.box.top)
})

const flashBox = ref(null)
let flashTimer = null
function jumpDocMark(m) {
  flashBox.value = {
    color: m.color,
    left: Math.max(0, m.box.left - 10),
    top: Math.max(0, m.box.top - 10),
    width: Math.max(48, m.box.right - m.box.left + 20),
    height: Math.max(32, m.box.bottom - m.box.top + 20),
  }
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => (flashBox.value = null), 1250)
}

function onChange(next) {
  myStrokes.value = { ...myStrokes.value, [tab.value]: next }
}

function clearCurrent() {
  clearTokens.value = { ...clearTokens.value, [tab.value]: clearTokens.value[tab.value] + 1 }
  showToast('已清空当前画布中我的标注（可 Ctrl+Z 撤销）')
}

function exportSvg() {
  const all = [...activeLayers.value.flatMap((l) => l.strokes || []), ...currentMine.value]
  if (!all.length) return showToast('当前画布还没有笔迹，先画几笔吧')
  const svg = toSvg(all, activeBoard.value, {
    background: theme.value === 'dark' ? '#151519' : '#ffffff',
    includeText: true,
    fallbackTextColor: theme.value === 'dark' ? '#f2f1ef' : '#111111',
  })
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `ge-markup-${tab.value}.svg`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  showToast(`已导出 ge-markup-${tab.value}.svg`)
}

let ro = null
function onResize() {
  narrow.value = window.innerWidth < 720
  measureAll()
}

onMounted(() => {
  reobserve()
  window.addEventListener('resize', onResize)
  startPeerLoop()
})

onBeforeUnmount(() => {
  ro?.disconnect()
  window.removeEventListener('resize', onResize)
  cancelAnimationFrame(peerRaf)
  clearTimeout(toastTimer)
  clearTimeout(flashTimer)
})

const cards = [
  { id: 'card-1', title: '金蛋科研平台 · rdboard', tag: '架构定稿', tone: 'ok', pct: 85, owner: '陈架构', desc: '纯 Vue 3 + Vite 8 统一承载独立游戏 6 阶段研发与通用项目协作，直连共享 GameDash。' },
  { id: 'card-2', title: '小游戏平台 · minigamedash', tag: '去 React 完成', tone: 'ok', pct: 100, owner: '林小蛋', desc: '全量接入 @goldeneggs/ui 与 @goldeneggs/markup，批注包体直降 87%（-354 KB）。' },
  { id: 'card-3', title: '统一批注引擎 · ge-markup', tag: 'v0.2.1 体验中', tone: 'warn', pct: 96, owner: 'YongHuM1ng', desc: '零 React、Studio 变形胶囊、4 种手绘笔具（压感/倾斜/等宽/荧光）、碰线整条擦除、一级快捷色与 5 档固定粗细，原生适配 Apple Pencil 悬停。' },
]
</script>

<template>
  <header class="topbar">
    <div class="brand">
      <span class="brand-badge">ge-markup v0.2.1</span>
      <div>
        <div class="brand-title">@goldeneggs/markup 交互演示</div>
        <div class="brand-sub">纯 Vue 3 · Studio 胶囊 · 4 种笔具 · 碰线整条擦除 · 一级常用色 · 5 档粗细 · Apple Pencil 悬停</div>
      </div>
    </div>

    <nav class="tabs" role="tablist" aria-label="演示场景">
      <button type="button" class="tab-btn" :class="{ active: tab === 'page' }" @click="tab = 'page'">页面批注</button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'doc' }" @click="tab = 'doc'">文档审稿</button>
      <button type="button" class="tab-btn" :class="{ active: tab === 'board' }" @click="tab = 'board'">自由画板</button>
    </nav>

    <div class="controls">
      <button type="button" class="pill-btn" :class="{ primary: editing }" @click="editing = !editing">
        <span v-if="editing" class="dot" />
        {{ editing ? '批注中（点击完成）' : '开启批注' }}
      </button>
      <button type="button" class="pill-btn" :class="{ active: showPeerDemo }" @click="showPeerDemo = !showPeerDemo">
        {{ showPeerDemo ? '隐藏演示光标' : '模拟协作者光标' }}
      </button>
      <button v-if="tab !== 'board'" type="button" class="pill-btn" :class="{ active: showCollaborator }" @click="showCollaborator = !showCollaborator">
        {{ showCollaborator ? '隐藏他人图层' : '显示他人图层' }}
      </button>
      <button type="button" class="pill-btn" @click="toggleTheme">
        {{ theme === 'dark' ? '切浅色' : '切深色' }}
      </button>
      <button type="button" class="pill-btn" @click="exportSvg">导出 SVG</button>
      <button type="button" class="pill-btn" @click="clearCurrent">清空我的 ({{ inkCount(currentMine) }})</button>
    </div>
  </header>

  <div v-if="toastMsg" class="toast-banner" role="status">{{ toastMsg }}</div>

  <main class="main-wrap">
    <div class="hint-bar">
      <div>
        <strong>直接用鼠标 / 压感笔在下方区域作画</strong> · 当前共 <strong>{{ totalInkCount }}</strong> 条批注
        <span v-if="stylusInfo" style="margin-left: 8px; padding: 2px 8px; border-radius: 999px; background: rgba(34,197,94,0.14); color: #15803d; font-weight: 600">
          {{ stylusInfo.hovering ? `Apple Pencil 悬停 · 倾斜 ${stylusInfo.tilt}°` : `压感笔落笔 · 笔压 ${stylusInfo.pressure}% · 倾斜 ${stylusInfo.tilt}°` }}
        </span>
      </div>
      <div class="hint-keys">
        <span><kbd>C</kbd> 铅笔</span>
        <span><kbd>P</kbd> 普通笔</span>
        <span><kbd>F</kbd> 针管笔</span>
        <span><kbd>H</kbd> 荧光笔</span>
        <span><kbd>E</kbd> 整条擦除</span>
        <span><kbd>T</kbd> 文字</span>
        <span><kbd>Shift</kbd> 直线</span>
        <span><kbd>⌘Z</kbd> 撤销</span>
      </div>
    </div>

    <!-- Scene 1: Page Overlay with DOM Anchor Tracking -->
    <section v-if="tab === 'page'" ref="pageHostEl" class="page-stage">
      <div class="stage-header">
        <div>
          <h2>页面覆盖批注（DOM 锚点 + 深浅色墨水自适应）</h2>
          <p>在任意卡片上圈画或按 T 打文字，再点右侧「切换卡片列数」或右上角「切深色」，观察笔迹自动跟着卡片走、黑墨自动反白。</p>
        </div>
        <button type="button" class="pill-btn" style="position: relative; z-index: 20" @click="twoCol = !twoCol">
          切换卡片列数（当前 {{ twoCol ? '2 列' : '3 列' }}）
        </button>
      </div>

      <div class="card-grid" :class="{ 'two-col': twoCol }">
        <article v-for="c in cards" :key="c.id" :data-anchor-id="c.id" class="demo-card">
          <div class="card-top">
            <h3 class="card-title">{{ c.title }}</h3>
            <span class="card-tag" :class="c.tone">{{ c.tag }}</span>
          </div>
          <p class="card-desc">{{ c.desc }}</p>
          <div class="progress-bar">
            <div class="progress-fill" :style="{ width: `${c.pct}%` }" />
          </div>
          <div class="card-foot">
            <span>负责人：{{ c.owner }}</span>
            <span>进度 {{ c.pct }}%</span>
          </div>
        </article>
      </div>

      <div data-anchor-id="footer-tip" class="anchor-note">
        提示：关闭顶部「批注中」后，画布会完全让出鼠标事件（<code>pointer-events: none</code>），页面滚动与按钮点击 100% 透传，悬停在已有笔迹上仍可查看归属人浮标。
      </div>

      <MarkupCanvas
        v-if="pageBoard.w"
        key="page"
        :board="pageBoard"
        :scale="1"
        :layers="activeLayers"
        :initial-strokes="myStrokes.page"
        :me="{ id: 'me', name: '我', color: '#e5484d' }"
        :editing="editing"
        :theme="theme"
        :adaptive-ink="true"
        :narrow="narrow"
        :peers="mockPeers"
        :anchor-root="pageHostEl"
        :layout-key="layoutKey"
        :clear-token="clearTokens.page"
        @change="onChange"
        @update:editing="editing = $event"
        @stylus="onStylus"
      />
    </section>

    <!-- Scene 2: Document Review -->
    <section v-else-if="tab === 'doc'" class="doc-layout">
      <div ref="docHostEl" class="doc-sheet">
        <h1>金蛋应用体系 · 批注组件评审稿</h1>
        <p>本文档演示 <strong>文档/图片审稿模式</strong>：固定纸面坐标系、多人图层叠加、右侧批注聚类快速定位，以及一键导出矢量 SVG。</p>

        <h3>1. 为什么剥离 React 与 drawesome？</h3>
        <p>原方案为了复用 1 个批注浮层，被迫把 <strong>React 19 + ReactDOM + drawesome（共 405 KB）</strong> 整套塞进 Vue 3 项目，并维护 1,216 行 React/Vue 桥接岛与 MutationObserver 汉化补丁。</p>

        <h3>2. 纯 Vue 3 @goldeneggs/markup 核心指标</h3>
        <ul>
          <li><strong>零 React 依赖</strong>：仅 peer 依赖 Vue 3.5+，核心 chunk 仅 50 KB（17 KB gzip），削减 87%；</li>
          <li><strong>100% 数据兼容</strong>：保留 MIT 协议纯 JS 手绘几何算法，数据库中已存历史笔迹无缝渲染；</li>
          <li><strong>原生中文工具栏</strong>：4 种笔具、碰线整条擦除、一级常用色、5 档固定粗细、文字标记，并原生适配 Apple Pencil 悬停反馈。</li>
        </ul>

        <h3>3. 验收要点</h3>
        <p>请在左侧任意段落划荧光笔、用签字笔圈出重点或按 <code>T</code> 键写下批注，右侧「批注位置」会自动聚类，点击即可定位并闪烁高亮。</p>

        <div
          v-if="flashBox"
          class="mark-flash"
          :style="{ left: `${flashBox.left}px`, top: `${flashBox.top}px`, width: `${flashBox.width}px`, height: `${flashBox.height}px`, '--c': flashBox.color }"
        />

        <MarkupCanvas
          v-if="docBoard.w"
          key="doc"
          :board="docBoard"
          :scale="1"
          :layers="activeLayers"
          :initial-strokes="myStrokes.doc"
          :me="{ id: 'me', name: '我', color: '#e5484d' }"
          :editing="editing"
          :theme="theme"
          :adaptive-ink="true"
          :narrow="narrow"
          :peers="mockPeers"
          :layout-key="layoutKey"
          :clear-token="clearTokens.doc"
          @change="onChange"
          @update:editing="editing = $event"
          @stylus="onStylus"
        />
      </div>

      <aside class="doc-panel">
        <h3>批注聚类跳转（{{ docMarks.length }} 处）</h3>
        <p v-if="!docMarks.length" style="font-size: 12.5px; color: var(--muted)">在左侧文档画几笔试试</p>
        <ul v-else class="mark-list">
          <li v-for="(m, idx) in docMarks" :key="m.key">
            <button type="button" class="mark-item" @click="jumpDocMark(m)">
              <span style="display: inline-flex; align-items: center; gap: 7px">
                <span class="mark-swatch" :style="{ background: m.color }" />
                <strong>{{ m.who }}</strong>
                <span style="color: var(--muted)">第 {{ idx + 1 }} 处</span>
              </span>
              <span style="color: var(--muted)">{{ m.box.count }} 笔</span>
            </button>
          </li>
        </ul>
      </aside>
    </section>

    <!-- Scene 3: Freeboard -->
    <section v-else ref="boardHostEl" class="freeboard-stage">
      <div v-if="!inkCount(myStrokes.board)" class="freeboard-watermark">
        <strong>自由手绘画板</strong>
        <span>铅笔（石墨纹理 + 压感 + 倾斜扫面）· 普通笔（压感）· 针管笔（恒定等宽）· 荧光笔（正片叠底）· 橡皮碰线整条擦除 · 再次点击选中笔切换 5 档粗细</span>
      </div>

      <MarkupCanvas
        v-if="freeBoard.w"
        key="board"
        :board="freeBoard"
        :scale="1"
        :layers="[]"
        :initial-strokes="myStrokes.board"
        :me="{ id: 'me', name: '我', color: '#e5484d' }"
        :editing="editing"
        :theme="theme"
        :adaptive-ink="true"
        :narrow="narrow"
        :peers="mockPeers"
        :layout-key="layoutKey"
        :clear-token="clearTokens.board"
        @change="onChange"
        @update:editing="editing = $event"
        @stylus="onStylus"
      />
    </section>
  </main>
</template>
