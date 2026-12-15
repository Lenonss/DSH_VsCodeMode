# dsh-vscode-mode v0.53.7 — 文件搜索按源码优先重排

日期：2026-12-15　上一版：v0.53.6

## 背景

在大型 Unity 工程里用 Ctrl+P 搜 `GSD`，结果顶部只有 `GuideSystemData.json` 和 Wrap 文件，`GuideSystemData.lua` 不显示。原因是搜索先按 rg 遍历顺序截到 500 条，再进入排序；大工程里 `.json`、`.meta` 等文件先占满名额，真正的源码被提前丢掉。同时原来的排序只看名字匹配，不看文件类型。

## 改动

- `src/search/ripgrep.ts`：文件搜索读取全部命中，不再按到达顺序截断；输出上限从 4 MB 提到 64 MB；只有按 chunkname 定向查找仍保留 50 条上限。
- `src/search/fallback.ts`：`fs.listDir` 回退路径不再走到 500 条就停，完整遍历后交给排序层。
- `src/search/orchestrator.ts`：先对完整工作区命中排序再截断到前 50 条，并把有界结果写入缓存；命中超过 50 条时继续如实标记 `truncated`。
- `src/search/fileKinds.ts`（新增）：按最终扩展名分三层——源码 0（`.lua` `.cs` `.ts` `.tsx` `.js` `.cpp` `.h` `.py` `.sh` `.md` 等），配置和数据 1（`.json` `.xml` `.yaml` `.txt` `.csv` 等），元数据、生成物、二进制和未知扩展名 2（`.meta` `.prefab` `.asset` `.unity` 等）。`GuideSystemData.lua.meta` 归第 2 层，不继承 `.lua` 的优先级。
- `src/search/ranker.ts`：排序键为匹配等级 → 类型层级 → 边界和紧凑度 → 起止位置 → 路径深度和字母序。完全同名、前缀、包含、模糊仍按此顺序；模糊匹配只在文件名主体上做，不再消耗扩展名里的字符。`.meta` 等文件只降权不隐藏，显式输入完整后缀仍能排到第一。
- 内容搜索、DAP 定向查找、排除规则、客户端列表和设置项不变。

## 验证

| 项 | 结果 |
| --- | --- |
| `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` | 0 error |
| `node node_modules/vitest/vitest.mjs run tests/search.test.ts` | 43/43 通过，1.20s |
| 真 rg 回归：600 个 `aaa/noise-*-g-s-d.json` 加一个深层 `GuideSystemData.lua`，搜 `GSD` | 找到 601 个候选，`.lua` 排第一 |
| `npm run test` 全量 | 376 文件通过 + 1 跳过；4587 用例通过 / 15 跳过；38.89s；`node --test` 9/9 |
| `npm run build` | 通过，host 与 client 产物校验通过 |

> 全量首轮有 2 项计时超时：新增真实 rg 回归在并行负载下超过默认 5 秒，已放宽到 20 秒；`archiveDb.test.ts` 的既有高批次计时在并行负载下超时，定向重跑 13/13 通过，第二轮全量全部通过。

## 发布与验收缺口

- 改动只在单测、真 rg 临时目录和构建层面验证；当前运行的 DSH Host 未重启，真实 GUI 的 Ctrl+P 列表尚未复验，升级后需重启 Host 并刷新页面。
- 搜索会先读完所有命中的候选再排序，极宽泛的两字查询在超大工程里可能比旧版多花一点时间；候选输出仍受 64 MB 上限保护，超出时标记 `truncated`。
- 可回退到 v0.53.6；本版没有数据格式迁移或配置变更。
