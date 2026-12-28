# HTML 计划页设计基线

这份清单整理自 [philomelcc/dsh-ui-design](https://github.com/philomelcc/dsh-ui-design)（MIT）。运行时只需要这份随包基线；它不联网、不依赖该插件已安装。若当前会话提供 `ui_design` 工具，写特殊 `prototype.html` 前可用它搜索更具体的 demo 和适用场景。

## 1. 配色与层级

- 页面采用“极简墨白”作为浅色底：近白纸面、深墨正文、细灰边框；深色主题单独设计，不把浅色直接反色。
- 只用一种强调蓝标记当前项、可操作和待决定；成功、警告、危险只承载对应语义，不做装饰。
- 层次来自字重、留白、1px 边框和浅表面差。深色底上的阴影几乎不可见，用表面亮一档和边框分层。
- 浅色/纸质主题里表面和背景可能接近同色，卡片与输入框必须留可见边框或混一档文字色加深表面。

参考 token（计划页运行时已内置，原型可直接使用）：浅色纸面 `#F7F7F8`、表面 `#FFFFFF`、主文字 `#121316`、次文字 `#62666F`、边框 `#D9DBDF`、强调 `#1F55D6`；深色纸面 `#15161A`、表面 `#1D1F24`、主文字 `#F2F3F5`、强调 `#8EB2FF`。深色主题的强调文字放在亮蓝上要用深字，不能写死白字。

## 2. 阅读与目录

- 正文限宽约 68 个字符，中文用系统无衬线字体，代码用等宽字体；标题靠字重与字号对比，不依赖装饰字体。
- 长计划顶部放 3px 阅读进度条，只跟随真实滚动位置；内容不足一屏时隐藏，不假造进度。
- 锚点目录在桌面侧边常驻，当前项用强调色竖线、加粗和浅底标出；窄屏收进底部面板。目录项保持 3–8 个清晰入口，深层内容按需折叠。
- 滚动条用细条、无箭头；只有不支持 WebKit 伪元素的浏览器才用 `scrollbar-width` 标准回退，同时写会让 Chromium 忽略自定义滚动条。

## 3. 提示与决策

- 常驻提示块用浅语义底、1px 语义边框和 SVG 线性图标；不要用左侧 3px 粗色条，也不要用字符 `✓` 代替图标。
- 一个提示块只讲一件事，一屏最多约两条；瞬时反馈才用浮层 Toast。
- 待决定卡把问题、说明、推荐和选中态放在一张卡里。选项有说明时可用卡片式单选项；选中态用强调边框、轻底色和清晰的单选标记，不只换文字颜色。
- 每个单选组都有默认推荐项；保留原生输入控件的键盘与读屏语义。进入控件和按钮时要有可见的 `outline` 焦点环。

## 4. 按钮、工具条与浮层

- 原型工具条把主题和宽度预设做成同一条分段控件；当前段有独立浅底和描边，其它段文字降一级。
- 浮层与底部操作条只在需要时使用阴影；不把每块内容都做成同样的圆角卡片。
- 手机上点击目标至少约 44px；底部操作条留出安全区，并给正文增加底部留白，避免遮住最后一条决策。
- 图标用内联 SVG 和 `currentColor`；箭头、勾、关闭不要依赖不同字体的字符形状。

## 5. 动效与无障碍

- 动效只回应真实操作（展开、切换、聚焦）；切换颜色和边框用约 0.12–0.2 秒，减少动效模式下关闭过渡和动画。
- 展开行保留 `aria-expanded`，当前目录项保留 `aria-current`，进度条保留 `progressbar` 值；弹层支持 Esc 关闭并恢复触发位置。
- 原型若使用脚本，只在受控沙箱运行；不要访问父页面数据、`localStorage`，也不要调用 `requestFullscreen`。

## 6. 给计划页作者的检查单

1. 计划涉及界面或交互时，是否至少有一个 `prototype` 且 `live: true`？只放静态图或流程图不算完成。
2. 原型里是否有 2~3 个能实际操作的核心交互（切换、输入、拖拽、滑杆或展开），caption 是否说明可以点什么？
3. 是否设置 `theme: "dark light"`，并按需要配置 `widths`、`fit`、`thumbnail`？
4. 需要拖拽、滑杆或共享状态时，是否用顶层 `pageScript` 调用 `window.HtmlPlan.ui`，而不是自己写 `attachShadow` 或 pointer capture？
5. 浅色和深色下，正文、次要文字、按钮和输入框边框都能分辨吗？图标是否 SVG、焦点是否可见、键盘能否操作？

## 7. 可直接照抄的界面计划片段

```json
{
  "version": 1,
  "title": "可折叠参数面板",
  "gains": ["能直接在原型里展开面板并切换主题。"],
  "claims": [{
    "claim": "参数面板支持折叠和主题切换。",
    "blocks": [{
      "type": "prototype",
      "frame": "none",
      "width": 960,
      "widths": [760, 960, 1180],
      "fit": "width",
      "theme": "dark light",
      "thumbnail": true,
      "live": true,
      "caption": "点「参数」折叠面板；点「主题」切换明暗。",
      "html": "<style>.app{padding:16px;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:12px}.panel{display:none}.panel.open{display:block}</style><div class=\"app\"><button data-action=\"toggle\">参数</button><button data-action=\"theme\">主题</button><div class=\"panel\">这里是参数内容</div></div>"
    }],
    "decisions": []
  }],
  "pageScript": "const proto = HtmlPlan.ui.mock(document.querySelector('doc-mock[proto]')); const bag = HtmlPlan.ui.state(proto, { open: false }); HtmlPlan.ui.on(proto.root, '[data-action]', 'click', (ev, hit) => { const action = hit.dataset.action; if (action === 'toggle') { const open = !bag.get('open'); bag.set('open', open); proto.root.querySelector('.panel').classList.toggle('open', open); } if (action === 'theme') { const next = proto.root.getAttribute('data-theme') === 'light' ? 'dark' : 'light'; proto.setTheme(next); } });"
}
```

如果用户明确说不要视觉预览，才可省略原型；否则界面任务只写文字、静态 `doc-mock` 或流程图都视为未完成。
