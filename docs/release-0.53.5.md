# dsh-vscode-mode v0.53.5 — 计划页「回复」按钮：插不上、点完卡在「发送中」

日期：2026-12-14　上一版：v0.53.4

## 一、两个症状

1. **按钮根本不出现**：页脚里没有文案为「复制答复」的按钮时，桥接脚本整段跳过这一页，用户只看得到计划正文，没有「回复」入口。
2. **点完一直发送中**：页面发出 `respond` 消息后按钮置灰、文案改成「发送中…」，等宿主的 `respond-result` 回来才恢复；宿主这一轮没确认（审批已被别处结算、会话切走），按钮和面板忙态就永久停在那里，只能刷新页签。

## 二、改动

| 位置 | 内容 |
| --- | --- |
| `src/client/htmlPlan/planPage.ts` | 文案匹配从「复制答复 / copy response」放宽到 `/copy\|复制\|答复/`；找不到复制按钮时把「回复」按钮 `append` 到页脚末尾，不再整页跳过；`diag` 里补 `no-copy` 标记，便于从日志区分「没挂上」和「挂上了」 |
| 同上 | 页面侧 20 秒自恢复：仍处于「发送中…」就解除禁用、文案还原成「回复并执行 / 回复」，并 `diag("timeout", "no-respond-result")` 落一条现场证据 |
| `src/client/htmlPlan/HtmlPlanPanel.ts` | `sendResponse` 用 `Promise.race` 加 20 秒超时，`busy` 必然释放，提示改成可读的「发送超时：宿主 20 秒内没有确认（答复可能已送达，先刷新页签再操作）」；超时后同样 `postMessage` 回页面，页面按钮与面板忙态一起恢复 |
| 同上 | 发送前/后各落一行诊断（`html-plan respond: start review=… bytes=…`、`done ok=… err=…`），沿用 `edrv.debug` 直连通道——页面按钮没反应时这行是唯一能落盘的现场 |

两处超时窗口都是 20 秒：面板是权威侧，页面只是兜底，面板先恢复并回消息，页面侧那 20 秒实际只作最后防线。

## 三、版本与声明

- 版本 `0.53.5`，补丁版。
- `engines.dsh` 仍只卡下限 `>=0.2.3-alpha.3`。

## 验证

| 项 | 结果 |
| --- | --- |
| `tsc -p tsconfig.json --noEmit` | 0 error |
| 全量 vitest | 375 文件通过 + 1 跳过；4564 通过 / 15 跳过；49.58s |
| `node --test tests/nativeOpen.test.mjs` | 9/9 |
| `npm run build` | `lib/index.js` 1,653,426 B、`lib/client.js` 1,151,883 B、`lib/client.rules.js` 14,162 B、`lib/client.debug.js` 18,279 B |

## 验收缺口

本版没有在真实会话里点过这条链路：按钮在「页脚没有复制按钮」的计划页上是否真的插得上、宿主无响应时 20 秒后两个按钮是否都能点第二次，都只在代码与单测层面确认。宿主侧（`lib/index.js`）本次未改，页面与面板属客户端产物，构建后需整页刷新一次才会加载新 bundle。
