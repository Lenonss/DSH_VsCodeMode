# dsh-vscode-mode v0.46.1 — 补发第三方许可声明

日期：2026-11-30　上一版：v0.46.0

## 背景

v0.46.0 把 Claude Code 预设（dsh-claude-preset 1.0.1，MIT）收进本包，但 `package.json` 的
`files` 没有包含 `THIRD-PARTY-NOTICE.md`。npm 只自动带 `LICENSE` 与 `README`，于是 0.46.0 的
安装包里缺了第三方代码要求的版权与许可声明——MIT 要求随分发附带这份声明。

## 改动

- `files` 增加 `THIRD-PARTY-NOTICE.md`，安装包里能看到收录来源、改动范围与 MIT 全文。
- 版本升为 0.46.1，无代码、依赖或行为变化。

## 验证

- `npm run typecheck` / `npm run test` / `npm run build` 与 0.46.0 同基线
- `npm pack --dry-run` 的文件清单里出现 `THIRD-PARTY-NOTICE.md`，`lib/claude-preset.js`
  与 `lib/claude-preset-compaction.js` 仍在
