# @goldeneggs/markup

纯 **Vue 3** 轻量协同批注与涂鸦画布库（零 React 依赖、零外部运行时依赖），适用于页面覆盖批注、图片/Markdown 审稿批注和多人实时协作场景。

## 特性

- **零 React / 零外部依赖**：仅依赖 `vue >= 3.5`（peerDependency），整包体积 ~25 KB JS（约 8 KB gzip）。
- **4 支精准分工的笔具 + 真实压感与倾斜**：
  - **铅笔（`C`）**：石墨纸纹颗粒 + 真实压感 + 倾斜扫面（`tiltX` / `tiltY` 放平自动变宽柔化）；
  - **普通笔（`P`）**：带真实压感的顺滑墨线（鼠标自动速度模拟压感）；
  - **针管笔（`F`）**：零压感、绝对固定粗细精密线条；
  - **荧光笔（`H`）**：斜切平头、半透明正片叠底划重点不遮字；
  - **整条擦除（`E`）**：对象橡皮擦，碰到线条即刻整条擦除（拖动中半透明预览，松手一次性入撤销栈）；
  - **文字标记（`T`）**、120Hz/240Hz `getCoalescedEvents()` 高刷采样、防手掌误触、Shift 45° 直线锁定与独立 SVG 导出。
- **原生全中文 Studio 变形胶囊工具栏 + Apple Pencil 悬停适配**：
  - 立体 3D 着色笔具、平滑宽幅变形胶囊（`MorphBar`）、3D 滚动提示气泡，浅/深色主题与窄屏侧边栏无缝适配；
  - **一级快捷色板**：5 个常用颜色直接摆在一级工具栏一点切换，右侧保留色轮入口展开全色板与取色器；
  - **5 档固定粗细**：`极细 / 细 / 中 / 粗 / 极粗` 5 档圆点直选（不做无级拖动，再次点击当前选中笔即可快速切档），搭配 4 档不透明度；
  - **原生 Apple Pencil 悬停**：基于 `PointerEvent`（`pointerType === 'pen'`）驱动悬停抬笔、微倾跟随、快速提示气泡、橡皮悬停整条目标预览与铅笔倾斜范围预览，不依赖 iPadOS 上失效的 `@media (hover: hover)`，且手指触摸永不粘滞。
- **完整协同能力**：
  - 文字标记（`T` 快捷键、点击输入、`Enter` 提交、`Shift+Enter` 换行、点击编辑与删除）；
  - DOM 元素锚点（`[data-anchor-id]`）自动跟随响应式卡片；
  - 中性墨色深浅色自适应反色（`adaptive-ink`）；
  - 远端实时光标（`PeerCursors`）与流式笔迹（`live-strokes`）；
  - 被动悬停笔迹归属高亮与作者浮标（`StrokeAuthorPill`）。

## 安装

```json
{
  "dependencies": {
    "@goldeneggs/markup": "https://github.com/GoldenEggs-Workshop/ge-markup/archive/refs/tags/v0.2.1.tar.gz"
  }
}
```

## 快速上手

```js
import '@goldeneggs/markup/styles/markup.css'
import { MarkupCanvas } from '@goldeneggs/markup'
```

```vue
<MarkupCanvas
  :board="{ w: 1000, h: 720 }"
  :scale="1"
  :layers="otherLayers"
  :initial-strokes="myStrokes"
  :editing="editing"
  :theme="theme"
  adaptive-ink
  @change="onStrokesChange"
  @update:editing="editing = $event"
  @stroke-commit="onCommit"
/>
```

## 快捷键

- `C` 铅笔 · `P` 普通笔 · `F` 针管笔 · `H` 荧光笔 · `E` 整条擦除 · `T` 文字标记
- `[` / `]` 减小/增大笔刷粗细
- `Shift` + 拖动：锁定 45° 直线
- `Ctrl/Cmd + Z` 撤销 · `Ctrl/Cmd + Shift + Z` / `Ctrl/Cmd + Y` 重做

## 协议

MIT License. 自由手绘几何引擎改编自 [drawesome](https://github.com/benjitaylor/drawesome)（MIT License），详见 [NOTICE](./NOTICE)。
