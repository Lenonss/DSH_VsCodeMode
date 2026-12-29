# dsh-vscode-mode v0.58.4 — 计划页运行时随计划落盘

日期：2026-12-29　上一版：v0.58.3

## 背景

生成的 `plans/<slug>/plan.html` 通过相对路径引用 `runtime/htmlplan.css` 与 `runtime/htmlplan.js`，但生成器只写 `plan.html` 和 `plan.spec.json`。在计划页签里插件会自动打包，但直接打开 HTML 时两份运行时文件缺失，流程图、交互原型、工具条和主题样式都不会渲染。

## 改动

- 生成器写页时把 `htmlplan.css`、`htmlplan.js` 复制到 `plans/<slug>/runtime/`；骨架工具同样补齐。生成页与骨架页直接打开即可完整渲染。
- 运行时读取抽成共享的 `readPlanRuntime`，自动页渲染与落盘共用同一份源文件。
- 同步更新技能说明与回归测试：生成页、骨架都断言两份运行时文件落盘且内容与技能源文件一致。
- 包版本升到 `0.58.4`，README 安装示例与更新日志同步更新。

## 验证

| 项 | 结果 |
| --- | --- |
| TypeScript | `npm run typecheck` 通过，0 error |
| 全量测试 | `npm run test` 通过：Vitest 388 个文件通过、1 个跳过，4717 通过、15 跳过（共 4732 例），47.57s；`node --test` 9/9 通过，20.19s |
| 构建 | `npm run build` 退出码 0；`lib/index.js` 1,807,448 B、`lib/client.js` 1,280,737 B |
| 浏览器冒烟 | 真实 Chrome 直接打开生成的 `plan.html`：阅读进度条与流程图 SVG 正常；原型面板可展开、明暗主题可切换、宽度可调到 `760px`；沙箱内 live 原型点击后计数 `0 → 1` |
| 发布核验 | 由 GitHub Actions Release 工作流执行；发布后独立核对 npm `gitHead`、SRI/shasum、GitHub 资产 SHA-256 与包内入口 |

## 已知缺口与回退边界

- 本版本没有自动把新版本安装到当前运行的 DSH profile；刷新/重启并加载新产物后生效。
- 运行时文件是随计划保存的副本；运行时升级后，旧计划需要重新生成或手动补齐 `runtime/` 才能使用新版运行时。
- 回退到 `v0.58.3` 后，直接打开计划页仍会缺少运行时文件；通过插件计划页签自动打包打开的路径不受影响。
