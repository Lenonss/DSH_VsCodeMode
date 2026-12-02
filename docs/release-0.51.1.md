# dsh-vscode-mode v0.51.1 — 拖拽遮罩不再卡死，外部文件改走原生附件

日期：2026-12-02　上一版：v0.51.0

## 现象

编辑器里开着文件时，从系统文件管理器拖一个文件进对话窗口，松手后界面一直停在全屏
「文件或图片拖动到此处即可添加」的遮罩上，点不动也关不掉，只能刷新页面。

## 根因

- 引用接入（`src/client/refIntake.ts`）为了不让浏览器把拖入的文件当成页面打开，在 document
  捕获阶段就 `preventDefault()` + `stopPropagation()` 接管了 `drop`；
- DSH 附件组件的全屏遮罩靠 document 级的 `dragenter` / `dragleave` 计数维持，只在它自己的
  `drop` 或 window 的 `dragend` 里复位；
- 事件被截断后这两条路都收不到，遮罩便永远不收起。监听只在编辑器视图挂载时才挂上，
  所以现象总是出现在「开着文件编辑」的时候。

## 本版改动

| 位置 | 内容 |
| --- | --- |
| `src/client/refIntake.ts` | 新增 `endHostDrag()`：接管 `drop` 后补发一次 `dragend`，让宿主按「拖拽已结束」复位遮罩（不触发它的附件接入，不会重复添加） |
| `src/client/refIntake.ts` | `isRefDrop` 改为 `dropIntent`：只接管资源管理器写入了 `text/x-edrv-path` 的内部拖拽，系统文件管理器拖入的文件一律放行给宿主 |
| `src/client/refIntake.ts` | `dragRefItems` 去掉按文件名兜底的分支——外部文件不再走这条路，留着是死代码 |
| `tests/refIntake.test.ts` | 10 例：接管判定（内部路径 / 系统文件放行）、路径解析、接管后补发 `dragend`、区外放行不打扰 |
| `docs/gui-acceptance.md` | 3.9 收窄为「粘贴工作区外的非图片文件」，新增 3.14 / 3.15 两条拖拽验收 |

对外行为有一处变化：从系统文件管理器拖进来的文件（含图片）现在作为附件出现在输入框。
以前是按文件名去工作区猜路径转引用，猜不中只在编辑器状态栏留一句提示，输入框里什么也看不到。
从插件自己的文件树拖出的文件仍然转引用 chip。

## 产物

| 产物 | 字节 |
| --- | --- |
| `lib/index.js` | 1,589,582 |
| `lib/client.js` | 1,132,930 |
| `lib/client.rules.js` | 14,162 |
| `lib/client.debug.js` | 18,279 |
| `lib/client.excel.js` | 11,384,075 |
| `lib/client.excelcodec.js` | 1,003,048 |

## 验证

- `tsc -p tsconfig.json --noEmit`：0 error
- 全量 `vitest run`：370 个文件（369 通过 + 1 跳过）、4474 例（4459 通过 / 15 跳过）、25.68s
- `node --test tests/nativeOpen.test.mjs`：9/9
- `tsdown` + `check-client-artifacts`：六个产物齐全，告警仍是既有的 `@__PURE__` 注解位置提示与
  `external` / `noExternal` 弃用提示，本版未新增
- 真机浏览器冒烟（本机 DSH 0.2.3-alpha.3，编辑器开着多份文件）：
  1. 改前复现：拖 `.txt` 进输入框，`drop` 到不了 document，遮罩停留，输入框里既无附件也无引用；
  2. 改后：拖 `.txt` 进输入框 → 出现「外部报告.txt / TXT 14B」附件卡片，松手即收遮罩；
  3. 拖图片同样落成附件卡片；
  4. 冒烟产生的附件已从草稿里删除，草稿保持为空。

## 未覆盖

- 没有用真实 Windows 资源管理器手动拖一次：自动化只能合成 `DragEvent`，系统级拖拽的
  `isTrusted` 行为、`dataTransfer.types` 的实际顺序未在真机核对（判定只看是否含 `Files` /
  `text/x-edrv-path`，不依赖顺序）。
- 从插件文件树拖出文件 → 引用 chip 这条路径只由单测覆盖，本版没在真机上再点一次。
- 粘贴外部文件仍是按文件名解析转引用（3.6 的既定行为），与拖拽不一致；要统一需另开版本。

## 回滚

回退到 v0.51.0 即可。本版未改 profile 配置、`cordis.patch.yml`、持久化数据与依赖。
