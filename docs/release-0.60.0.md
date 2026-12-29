# dsh-vscode-mode v0.60.0 — 计划页打包失败自动修复

日期：2026-12-29　上一版：v0.59.0

## 背景

HTML 计划模式下，手写或旧格式的作者页打包失败时，页签只显示原页和一条报错，用户得手工改 HTML。这一版让宿主在打包失败时调用 DSH 设置里的辅助模型自动修复页面，验证通过才写回原文件，失败时改用标准页显示。

## 改动

- **自动修复流程**：`edrv.planPage.pack` 遇到打包脚本校验失败时返回可修复标记；开关开启时页签调用 `edrv.planPage.repair`，宿主把作者页源码和打包报错交给辅助模型，最多尝试 2 次。候选页只在系统临时目录试打包，沿用原打包脚本的 `--root` 围栏与安全检查；通过后才把原页备份为 `plan.html.bak` 并写回原页，任何失败都不改动工作区文件。
- **辅助模型接入**：插件通过 `@deepseek-ai/dsh-auxiliary-model` 的 `bindSlot` 声明独立任务 `html-plan-repair`（偏好行 `auxiliary-model-html-plan-repair`），默认跟随共用的辅助模型，可在「设置 → 模型 → 辅助模型 → 计划页修复」单独指定模型与推理档位；服务不可用时跳过修复，不改用主模型。模型可顺带润色文案与排版，但须保留原有主张与决策。
- **开关与设置**：新增 `planRepair` 设置项（默认开启），在插件「AI 配置」页签底部「计划页打包修复」可关闭；设置页提示修复会把页面内容发给辅助模型所在的提供方并可能产生费用。
- **页签反馈**：打包失败时显示「正在用辅助模型自动修复…」，成功后提示已写回原页与备份路径；修复失败时自动改用标准页显示（原页仍可点「看作者页」切回），并保留「重试修复」按钮，手动重试只试 1 次、不受自动开关影响。
- 包版本升到 `0.60.0`，README 能力说明、安装示例、更新日志与本说明同步更新；`tests/settingsAdaptive.test.ts` 的设置字段总数同步为 30。

## 验证

| 项 | 结果 |
| --- | --- |
| TypeScript | `npm run typecheck` 通过，0 error，15.68s |
| 全量测试 | `npm run test`：Vitest 397 个文件通过、1 个跳过，4798 通过、15 跳过（共 4813 例），53.44s；`node --test` 9/9 通过，20.45s；总耗时 76.07s |
| 构建 | `npm run build` 通过，8.58s；`lib/index.js` 1,836,767 B、`lib/client.js` 1,300,790 B、`lib/client.model.js` 755,426 B、`lib/client.media.js` 7,731 B |
| 发布核验 | 由 GitHub Actions Release 工作流执行；发布后独立核对 npm `gitHead`、SRI/shasum、GitHub 资产 SHA-256 与包内入口 |

## 发布记录

- 发布提交 `7aa2bc4d6cb4580c478ec7c5f443408196e441e9`，标签 `v0.60.0` 已推送。
- GitHub Actions：CI `52493069296` 成功（2m03s）；Release `52493075474` attempt1 一次成功（12m10s：Publish 09:42:34Z 开始、09:43:01Z 完成，Verify 09:43:01Z→09:51:38Z 通过）。
- npm registry：`version=0.60.0`、`gitHead=7aa2bc4…`、`latest=0.60.0`、`fileCount=929`、`unpackedSize=102,705,805`；实包 26,353,551 B，SRI/shasum 与元数据一致（sha256 `4031458c…`），入口 `lib/index.js`、`lib/client.js`、`lib/client.model.js`、`lib/client.media.js` 齐全，含 `html-plan-repair`、`planRepair`、`edrv.planPage.repair` 与页签新文案。
- GitHub Release 资产 26,353,637 B，sha256 `0c98df5a…` 与 API digest 一致；npm 与 GitHub 两包各 929 条，仅 `lib/client.js` 字节不同（minify/CSS 收集顺序差异），`lib/index.js`、`lib/client.model.js`、`lib/client.media.js`、`package.json` 逐字节相同。

## 已知缺口与回退边界

- 自动修复依赖 DSH 辅助模型服务与可用的模型提供方；服务不可用或调用失败时不修复，按原逻辑显示原页与报错，修复失败时 HTML 计划模式改用标准页。
- 自动修复默认开启；不需要时可在插件「AI 配置」页签关闭，关闭后失败时仍可手动「重试修复」一次。修复会把作者页源码和打包报错发给辅助模型所在的提供方并可能产生费用。
- 本次发布在独立会话完成验证，未在真实 DSH 会话里触发真实辅助模型调用，也未在真实 GUI 中复验设置开关与页签三态；发布不会自动把新版本安装到当前 profile。
