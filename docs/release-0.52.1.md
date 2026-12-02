# dsh-vscode-mode v0.52.1 — 编辑器复制回到「复制原文」，引用只在输入框落 chip

日期：2026-12-02　上一版：v0.52.0

## 现象

用户实报：在编辑器里复制 `docs/gui-acceptance.md` 第 141 行（整行选中 → Ctrl+C），
粘到第 142 行，落下来的不是那一行内容，而是 `@docs/gui-acceptance.md L141`。
同一次粘贴还把原来的空行顶掉了，文件里留下一句引用文本。

## 根因

- `src/client/refCopy.ts` 的复制拦截把 `text/plain` **整段改写**成引用串：只要选区是「整行」或「跨行」，
  剪贴板里就不再是原文。而整行选中恰好是「复制一行」最常见的操作（`Home`→`Shift+End`、点行槽、
  三击都算整行），普通编辑动线因此被打断。
- 上一版之前的缓解是「单行只有整行选中才算引用」，把半行复制放行了，但没碰到真正的冲突点：
  引用文本和选区原文不能挤在同一个 `text/plain` 里。

## 本版改动

| 位置 | 内容 |
| --- | --- |
| `src/client/refCopy.ts` | 复制一律把**选区原文**写进 `text/plain`；同一路径与行范围记在内存里（60 秒有效、粘贴文本须与复制时一致），不再改写剪贴板成引用串。多光标多选区、半行、空选区一概不接管，交还原生复制 |
| `src/client/refIntake.ts` | 粘贴进对话输入框时先认这次复制（`matchCopiedRef`），命中就落引用 chip；认不出再走原来的「`@路径` 文本 / 非图片文件」判定 |
| `tests/refCopy.test.ts`（新增） | 8 例：整行 / 跨行 / 半行 / 多光标 / 空选区 / 命中与不命中 / CRLF 归一 / 过期失效 |
| `tests/refIntake.test.ts` | 12 例，新增「输入框粘贴刚复制的原文 → chip」「编辑器内粘贴 → 放行」两条集成用例；假 DOM 夹具提到模块级复用 |
| `docs/pitfalls.md` | 第 6 节按这次事故重写：剪贴板只装原文，引用走内存旁路 |
| `docs/gui-acceptance.md` | 3.3 期望改为「粘贴回编辑器得到那一行原文」，3.5 明确「粘到别处是原文」，并清掉被这次粘贴污染的第 142 行 |

对外行为有两处变化：

- 编辑器里 `Ctrl+C` 拿到的永远是选区原文，粘回编辑器 / 记事本 / 终端都一样；
- 「复制 → 粘进对话输入框 → 变成引用 chip」仍然保留，但改为靠 60 秒内的内存记录兑现，
  而不是靠改写剪贴板。超过 60 秒再粘贴，得到的是原文。

## 产物

| 产物 | 字节 |
| --- | --- |
| `lib/index.js` | 1,591,133 |
| `lib/client.js` | 1,132,920 |
| `lib/client.rules.js` | 14,162 |
| `lib/client.debug.js` | 18,279 |
| `lib/client.excel.js` | 11,384,075 |
| `lib/client.excelcodec.js` | 1,003,048 |

## 验证

- `npm run typecheck`：0 error
- `npm run test`：vitest 371 个文件（370 通过 + 1 跳过）、4489 例（4474 通过 / 15 跳过）、26.49s；
  `node --test tests/nativeOpen.test.mjs` 9/9（10.7s）
  - 首跑挂在已知抖动 `tests/dapFakeAdapter.test.ts`（`waitFor 超时`，`onAck` 用例），
    隔离重跑 7/7 绿、失败用例不在本批 diff，重跑全量即绿
- `npm run build`：六个产物齐全（`index.js` + `client.js` + rules/debug/excel/excelcodec），
  无新增告警；构建产物里已确认写入的是选区原文（`setData('text/plain', <选区文本>)`）与 `60s` 过期窗
- 回归口径：新增用例全部在 `tests/refCopy.test.ts` 与 `tests/refIntake.test.ts`，
  改动只碰复制与粘贴接线，没有动编辑器保存、搜索替换、SVN 与计划模式

## 未覆盖

- 没有在真机上按一次 `Ctrl+C` / `Ctrl+V`：报障当时两个浏览器标签页都没开着编辑器，
  而刷新用户正在看的页面会打断会话，所以本版发布前只做到「单测 + 构建产物核对」。复现步骤留给用户：
  打开任一文件 → 整行选中第 N 行 → `Ctrl+C` → 下一行 `Ctrl+V` → 应得到那一行原文；
  再把它粘进对话输入框 → 应出现 `@相对路径 LN` 的 chip。

## 回滚

回退到 v0.52.0 即可。本版未改 profile 配置、`cordis.patch.yml`、持久化数据与依赖。
回到旧版后编辑器复制会重新变回「整行/跨行复制得到引用文本」。
