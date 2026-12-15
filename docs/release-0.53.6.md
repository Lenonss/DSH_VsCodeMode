# dsh-vscode-mode v0.53.6 — 内置 EmmyLua 与可选 Lua 语言服务器

日期：2026-12-15　上一版：v0.53.5

## 一、内置 EmmyLua

- 插件随包携带 `assets/lsp/win32-x64/emmylua_ls.exe`，服务器版本 `0.25.1`，来自本机已安装的 VSCode-EmmyLua `0.9.41` 扩展，二进制未修改。
- 文件大小 19,508,224 字节，SHA-256 `b7ecf06d5d107a35eac413a509fb6a4e13abee4b708ea2620f9b4dc20542e78b`。
- 服务器项目 `emmylua-analyzer-rust` 采用 MIT 许可，许可证原文随包放在 `assets/lsp/LICENSE-emmylua-analyzer-rust.txt`，来源与哈希写入 `THIRD-PARTY-NOTICE.md`。
- 未保存解析方案时优先使用内置 EmmyLua；内置文件缺失时保留原有的 VS Code 扩展发现和 LuaLS 检测路径。

## 二、三种 Lua 解析方案

设置页「语言服务器」新增三选一：

| 方案 | 行为 |
| --- | --- |
| 内置 EmmyLua | 只启动插件随包的 `emmylua_ls.exe`；缺失时明确提示，不悄悄换用其他服务器 |
| 官方 Lua LSP（LuaLS） | 只查找 `sumneko.lua` 扩展目录、插件扩展目录与 PATH 中的 `lua-language-server`；找不到时提示去市场安装或改用自定义方案 |
| 自定义 Lua LSP | 只启动填写的程序，支持可执行文件绝对路径、PATH 命令名和逐行启动参数；参数原样作为子进程参数传入，不经过 shell 拼接；缺路径或命令不存在时直接报错 |

- 旧配置没有 `mode` 但填过路径或命令时，按「自定义」处理，保持向后兼容。
- `source` 新增 `bundled`，编辑器状态栏与设置页会显示「内置」及实际服务器名称/版本。
- 「重新检测」只重新解析当前选中的方案；官方方案不会因为本机存在 EmmyLua 而回退。

## 三、配置持久化与切换

- 用户配置保存到 `~/.dsh/dsh-vscode-mode/config/lsp.json`，不在自动清扫的缓存目录里。
- 读取时校验 JSON 与字段；文件损坏记录告警并回落插件组合配置。写入使用临时文件加改名，并按调用顺序串行化。
- 优先级为「用户配置 > 插件 `languageServers` 配置 > 默认值」。
- `edrv.lsp.configUpdate` 保存流程为：校验输入 → 写盘成功 → 更新内存配置 → 清理发现缓存 → 重置 Lua 服务器与文档跟踪 → 通知编辑器重新同步。写盘失败保留原方案。
- 切换只影响 Lua 服务器；C# 服务器不重启。C# 的路由解析与启动方式未改，仅随统一配置存储获得持久化能力。

## 四、计划页心跳看门狗（随本地改动一并发布）

- 计划页宿主定时发送 `ping`，页面桥接脚本回 `pong`；超过 9 秒没有收到 `ready`/`pong` 时自动重建计划页，连续自动刷新最多 2 次，带 5 秒冷却。
- 面板侧操作超过 20 秒未返回时恢复 `busy` 状态并触发自动刷新；发送答复、填入输入框、批准/继续规划/退出都走同一超时恢复逻辑。
- 页面侧原有的 20 秒按钮恢复继续保留，作为最后兜底。

## 五、版本与声明

- 版本 `0.53.6`，补丁版。
- `engines.dsh` 仍只卡下限 `>=0.2.3-alpha.3`。
- 内置服务器目前只随 Windows x64 包分发；macOS / Linux 使用官方 LuaLS 或自定义路径。

## 六、验证

| 项 | 结果 |
| --- | --- |
| `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit` | 0 error |
| 受影响 LSP 测试（5 文件） | 127/127 通过，2.90s |
| 全量 `npm run test` | 376 文件通过 + 1 跳过；4581 用例通过 / 15 跳过；39.69s；`node --test` 9/9（41.6s） |
| `npm run build` | 通过；`lib/index.js` 1,662,511 B、`lib/client.js` 1,157,507 B、`lib/client.rules.js` 14,162 B、`lib/client.debug.js` 18,279 B |
| 内置 `emmylua_ls.exe` 真实 LSP 握手 | hover 有内容；定义跳到函数声明行；补全返回 `name` |
| 当前 GUI 设置页三方案切换 | 官方方案选中 LuaLS `3.19.1` 并在页面刷新后保留；自定义空路径给出缺失提示，填写路径后为手动配置；恢复默认内置后 `source=bundled`、`providerName=EmmyLua（内置）` |
| 编辑器真实 Lua 文件 | 打开 Lua 文件后状态栏显示「LSP lua · 已就绪 · 内置」 |

## 七、验收缺口

- 计划页心跳看门狗本版只在代码与单测层面确认，未在真实会话里等待 9 秒失联并观察自动重建；发布前刷新页面时「计划预览」页签已不在，因此本项未做真实浏览器验收。
- macOS / Linux 未打包内置服务器二进制，无法在本机验证其他平台的内置方案缺失提示。
- 本地全量测试前两轮出现 `tests/archiveDb.test.ts` 定向计时在并行负载下超时；该文件隔离重跑 13/13 通过（8.9s），第三轮全量通过。CI 会在干净环境再次验证。
