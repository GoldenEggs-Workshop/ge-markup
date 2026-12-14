# @goldeneggs/markup

纯 **Vue 3** 轻量协同批注与涂鸦画布库（零 React 依赖、零外部运行时依赖），适用于页面覆盖批注、图片/Markdown 审稿批注和多人实时协作场景。

## 特性

- **零 React / 零外部依赖**：仅依赖 `vue >= 3.5`（peerDependency），整包体积 ~25 KB JS（约 8 KB gzip）。
- **高质量手绘引擎**：保留 MIT 协议纯 JS 自由手绘算法（7 种笔具：铅笔 / 签字笔 / 针管笔 / 马克笔 / 荧光笔 / 画刷 / 钢笔），支持压感/速度模拟、Shift 45° 直线锁定、SVG 橡皮擦遮罩与独立 SVG 导出。
- **原生全中文悬浮工具栏**：内置精简 Studio 风格工具条，无需任何外部图标字体或 DOM 汉化补丁，自动适配浅/深色主题与窄屏布局。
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
    "@goldeneggs/markup": "https://github.com/GoldenEggs-Workshop/ge-markup/archive/refs/tags/v0.1.0.tar.gz"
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

- `C` 铅笔 · `P` 签字笔 · `F` 针管笔 · `M` 马克笔 · `H` 荧光笔 · `B` 画刷 · `G` 钢笔
- `E` 橡皮擦 · `T` 文字标记
- `[` / `]` 减小/增大笔刷粗细
- `Shift` + 拖动：锁定 45° 直线
- `Ctrl/Cmd + Z` 撤销 · `Ctrl/Cmd + Shift + Z` / `Ctrl/Cmd + Y` 重做

## 协议

MIT License. 自由手绘几何引擎改编自 [drawesome](https://github.com/benjitaylor/drawesome)（MIT License），详见 [NOTICE](./NOTICE)。
