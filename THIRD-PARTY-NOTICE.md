# 第三方代码声明

## dsh-claude-preset 1.0.1

本包内置的 Claude Code Agent 预设有三个模块收录自
[dsh-claude-preset](https://github.com/killher1/dsh-claude-preset) 1.0.1（MIT）：

| 本包文件 | 来源文件 | 作用 |
| --- | --- | --- |
| `src/claudePresetPrompt.ts` | `prompt-text.js` | Claude Code 行为系统提示词 |
| `src/claudePresetTools.ts` | `tool-descriptions.js` | 13 项核心工具描述与提示词段落覆盖 |
| `src/claudePresetCompaction.ts` | `compaction.js` | 9 段式上下文压缩后端 |
| `src/claudePreset.ts` | `index.js` | 绑定会话、按 Agent 影子工具的预设插件 |

`cordis.patch.yml` 里的 `preset-claude-code` 声明同样改编自该包的 `cordis.patch.yml`。

### 为什么收录进来

DSH 0.2.3-alpha.2 把 Office 工具包 `@deepseek-ai/dsh-tool-office` 改名为
`@deepseek-ai/dsh-tool-document`（工具 `office_*` → `document_*`）。第三方声明仍写旧包名，
那一行导入失败后整条预设被判为「加载失败」，预设选择器里不再可选、会话里也无法切换。
把预设收进本包后，这条声明由本包维护，不再受第三方发版节奏影响。

### 改了什么

- 三个模块的正文逐字保留，仅调整本包内的导入路径（`./prompt-text.js` → `./claudePresetPrompt.js`，
  `./tool-descriptions.js` → `./claudePresetTools.js`）并加文件头注明出处；文件以 `@ts-nocheck` 标注，
  不参与类型检查。
- `cordis.patch.yml` 的预设声明中，子插件行改为指向本包（`dsh-vscode-mode/claude-preset`、
  `dsh-vscode-mode/claude-preset/compaction`），Office 行改为 `tool-document` /
  `@deepseek-ai/dsh-tool-document`。preset id 仍为 `claude-code`。

### 许可

```
MIT License

Copyright (c) 2026 dsh-claude-preset contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## EmmyLua Language Server（emmylua-analyzer-rust）

本包内置的 `assets/lsp/win32-x64/emmylua_ls.exe` 来自本机已安装的
[VSCode-EmmyLua](https://github.com/EmmyLua/VSCode-EmmyLua) `0.9.41` 扩展，服务器自报版本 `0.25.1`，
未修改二进制。服务器项目为 [emmylua-analyzer-rust](https://github.com/CppCXY/emmylua-analyzer-rust)，采用 MIT 许可，
许可证原文见 `assets/lsp/LICENSE-emmylua-analyzer-rust.txt`。

- 文件：`assets/lsp/win32-x64/emmylua_ls.exe`
- 大小：19,508,224 字节
- SHA-256：`b7ecf06d5d107a35eac413a509fb6a4e13abee4b708ea2620f9b4dc20542e78b`

```
MIT License

Copyright (c) 2024-2026 CppCXY

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
