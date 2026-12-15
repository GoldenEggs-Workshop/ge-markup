import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderPencilRunToPngDataUrl } from '../utils/pencilCanvas.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

test('[P1-27] renderPencilLayerToPng 导出 DPR 下限为 0.5 并在 finally 归零临时 Canvas 释放显存', () => {
  const created = []
  const origDoc = globalThis.document
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') throw new Error(`unexpected tag ${tag}`)
      const canvas = {
        width: 0,
        height: 0,
        maxW: 0,
        maxH: 0,
        getContext() {
          const base = {
            createImageData: (w, h) => ({ data: new Uint8ClampedArray(Math.max(4, (w || 1) * (h || 1) * 4)) }),
            getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, (w || 1) * (h || 1) * 4)) }),
            createPattern: () => ({}),
          }
          return new Proxy(base, {
            get(target, prop) {
              if (prop in target) return target[prop]
              return () => {}
            },
          })
        },
        toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=',
      }
      const proxy = new Proxy(canvas, {
        set(target, prop, value) {
          target[prop] = value
          if (prop === 'width' && value > target.maxW) target.maxW = value
          if (prop === 'height' && value > target.maxH) target.maxH = value
          return true
        },
      })
      created.push(proxy)
      return proxy
    },
  }

  try {
    // 模拟超长页面 4000x8000（32M 像素），导出 DPR 应降到 < 1（下限 0.5），避免超 16.7M Safari 上限变白
    const stroke = {
      id: 1,
      pen: 'pencil',
      color: '#111111',
      size: 4,
      opacity: 1,
      points: [
        [20, 20, 0.5],
        [3980, 7980, 0.5],
      ],
    }
    const res = renderPencilRunToPngDataUrl([stroke], 4000, 8000)
    assert.ok(res?.href?.startsWith('data:image/png'))
    const exportCanvases = created.slice(0, 3)
    for (const c of exportCanvases) {
      assert.equal(c.width, 0, '导出结束必须清零临时 canvas.width 释放显存')
      assert.equal(c.height, 0, '导出结束必须清零临时 canvas.height 释放显存')
      assert.ok(c.maxW < 4000 && c.maxH < 8000, `超长画板应使用 <1 DPR 缩放（实际 ${c.maxW}x${c.maxH}）`)
    }
  } finally {
    globalThis.document = origDoc
  }
})

test('[P1-27][P1-28][P2] DrawSurface 惰性分配与释放、points/DPR 变更重绘、便签保色、触屏删除、StrokeAuthorPill 与 types/README 对齐', () => {
  const ds = readFileSync(resolve(ROOT, 'components/DrawSurface.vue'), 'utf8')
  const mc = readFileSync(resolve(ROOT, 'components/MarkupCanvas.vue'), 'utf8')
  const css = readFileSync(resolve(ROOT, 'styles/markup.css'), 'utf8')
  const pill = readFileSync(resolve(ROOT, 'components/StrokeAuthorPill.vue'), 'utf8')
  const idx = readFileSync(resolve(ROOT, 'index.js'), 'utf8')
  const dts = readFileSync(resolve(ROOT, 'types/index.d.ts'), 'utf8')
  const readme = readFileSync(resolve(ROOT, 'README.md'), 'utf8')

  assert.ok(ds.includes('releasePencilBuffers()'), 'DrawSurface 卸载与空只读层应释放铅笔画布显存')
  assert.ok(ds.includes('cur.points !== n.points') && ds.includes('dpr !== canvasDpr'), 'syncPencilCanvas 必须比对 points 引用与 canvasDpr')
  assert.ok(mc.includes('color: s.color || noteColor'), '编辑旧文字便签应保留原有颜色')
  assert.ok(css.includes('@media (hover: none), (pointer: coarse)'), '触屏端应默认可见文字便签删除按钮')
  assert.ok(pill.includes('.ge-topbar') && pill.includes('.ge-sheet-panel'), 'StrokeAuthorPill 应排除 @goldeneggs/ui 壳层与弹窗选择器')
  assert.ok(!readme.includes('github.com/GoldenEggs-Workshop') && readme.includes('npm install @goldeneggs/markup'), 'README 应使用 npm 安装方式')
  assert.ok(!readme.includes('`C` 铅笔') && readme.includes('`1` 铅笔'), 'README 快捷键应与真实数字键 1-5 对齐')

  // 确认 index.js 中所有导出符号均在 types/index.d.ts 有声明
  const exported = new Set()
  for (const m of idx.matchAll(/export\s*\{([\s\S]*?)\}/g)) {
    for (const raw of m[1].split(',')) {
      const name = raw.trim().split(/\s+as\s+/).pop()?.trim()
      if (name) exported.add(name)
    }
  }
  for (const sym of exported) {
    assert.ok(dts.includes(sym), `types/index.d.ts 漏导符号: ${sym}`)
  }
})
