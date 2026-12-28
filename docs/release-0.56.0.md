# dsh-vscode-mode v0.56.0 — 适配 DSH 0.4.0-rc.1

日期：2026-12-28　上一版：v0.55.1

## 背景

DSH 0.4.0-rc.1 把 Cordis 的 timer 服务键从 `timer` 改为 `std:timer`。插件客户端仍把旧键写进 `inject`，浏览器半因此没有激活；旧布局保留的「文件编辑」页签找不到正文渲染器，右侧栏只剩「这类内容还没有可用的查看方式。」。

DSH 0.4.0-rc.1 的工作区记录也已去掉 `path`，目录改由工作区的默认环境提供。宿主侧规则库、项目片段和技能库仍按旧字段筛选，升级后会漏掉项目目录。

## 改动

- 客户端 `inject` 改用 `std:timer`；延迟调度继续调用 `ctx.timeout`。
- `remote.session`、`remote.settings`、`remote.skills`、`remote.commands`、`remote.userQuestions` 迁到冒号写法，`uiSession.sessionStatus` 同步迁移，不再依赖 rc.1 的临时点号兼容。
- 新增宿主侧工作区目录解析器，通过 `workspaceRegistry.environments.mainDirectory(defaultEnvironmentId)` 读取主目录。规则库、项目片段、技能库共用该入口，兼容多工作区去重、空标题回退和异常环境记录跳过。
- 兼容基线改为 `engines.dsh: "^0.4.0-rc.1"`，包版本升到 `0.56.0`；六项 DSH 开发依赖和锁文件对齐 `0.4.0-rc.1`。
- 更新 README 的安装要求、MCP 说明与更新日志；新增版本契约、客户端服务键、工作区目录解析测试，并把受影响的既有测试替身改成 rc.1 的默认环境形状。

## 验证

| 项 | 结果 |
| --- | --- |
| TypeScript | `npm run typecheck` 通过，0 error，10.33s，退出码 0 |
| 定向回归 | 18 个测试文件，475 条通过、2 条跳过；覆盖版本范围、客户端注入、服务键、工作区解析、规则、片段、技能库、侧栏注册与客户端产物契约 |
| Vitest 全量 | 本机默认并行两次各出现 1 条既有计时超时：第一次 `tests/search.test.ts:338`，隔离 43/43 通过；第二次 `tests/unloadCleanliness.test.ts:165`，隔离 11/11 通过。改用 `pnpm exec vitest run --no-file-parallelism`：386 个文件通过、1 个跳过，4662 条通过、15 条跳过，193.08s，退出码 0 |
| Node 原生测试 | `node --test tests/nativeOpen.test.mjs` 9/9 通过，16.38s，退出码 0 |
| 构建 | `npm run build` 通过，6.15s，退出码 0；`lib/index.js` 1,754,447 B、`lib/client.js` 1,264,541 B，客户端产物校验通过 |
| 构建产物检查 | `lib/client.js` 导出 `inject` 含 `std:timer`；构建包含全部新服务键，宿主包含默认环境与 `mainDirectory` 读取逻辑 |

## 已知缺口与回退边界

- 按用户选择，本次只修改仓库并构建，没有把 `0.56.0` 安装到桌面 profile，也没有启动真实 DSH 0.4.0-rc.1 页面复验。发布上线不等于桌面端已部署；桌面端仍运行 `0.55.1`，安装新版本并重启 Host、刷新页面后才会加载新客户端。
- 构建仍有未改动文件中的 `INVALID_ANNOTATION` 和 tsdown 选项弃用警告，未阻断产物生成与校验。
- `0.56.0` 起不再支持低于 `0.4.0-rc.1` 的 DSH。回退到 `0.55.1` 可恢复旧宿主范围，但 rc.1 的编辑器页签问题会再次出现；本次没有数据格式或持久化状态迁移。
