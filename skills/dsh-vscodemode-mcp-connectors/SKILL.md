---
name: dsh-vscodemode-mcp-connectors
description: 在 DSH 0.2.3-alpha.3 及更新版本上配置、启用和排查官方 MCP：插件页「连接器」安装官方连接器并绑定账号，自定义 MCP 服务器（stdio / streamable-http），profile cordis.patch.yml 里的 mcpManager 行，工具名与按需加载，资源读取，状态与故障排查，以及旧 .mcp.json 的迁移。
whenToUse: 用户要新增、修改、启停或排查 MCP 服务或官方连接器（飞书 / 企业微信 / 钉钉 / 腾讯会议 / Notion / 腾讯文档 / Linear），或问 MCP 工具为什么不可见、连接失败、需要授权、.mcp.json 去哪了时。
---

# dsh-vscodemode-mcp-connectors — 官方 MCP 与连接器

从 DSH `0.2.3-alpha.3` 起，MCP 由 DSH 自己管：Host 端是 `@deepseek-ai/dsh-mcp-manager`（连接、状态、授权、重启），浏览器端是插件页的「连接器」标签（官方连接器 + 自定义 MCP 服务器）。本插件的 MCP 管理界面与项目 MCP 运行时在这个版本线上一律停用，设置 → VSCodeMode →「MCP」页只保留一个跳转入口和只读状态。

## 1. 先认入口

| 要做什么 | 去哪 |
|---|---|
| 装官方连接器（飞书、企业微信、钉钉、腾讯会议、Notion、腾讯文档、Linear） | 插件页「连接器」→ 对应连接器「安装」；开关即启用 |
| 给连接器绑账号、授权、退出登录 | 插件页里打开该连接器的页面 → 账号区块 |
| 加自定义 MCP 服务器（stdio 或 streamable-http） | 插件页「连接器」→「自定义 MCP 服务器」→ 添加 |
| 编辑 / 启停 / 删除自定义服务器 | 同一处；每行右侧是开关，行内可编辑 |
| 用配置文件声明（随 profile / 补丁层分发） | profile 的 `cordis.patch.yml` 加一行 `@deepseek-ai/dsh-mcp-manager/server` |

VSCodeMode 设置里的「打开插件页的连接器」按钮只是跳转，不复制官方界面；官方「连接器」标签的页面、表单、状态都是 DSH 自带的，本插件不改它。

## 2. 自定义服务器的字段

stdio：

```json
{
  "serverName": "codegraph",
  "transport": "stdio",
  "command": "codegraph",
  "args": ["serve", "--mcp"],
  "cwd": "D:/Work/MyProject",
  "env": { "TOKEN": "..." }
}
```

streamable-http：

```json
{
  "serverName": "remote-tools",
  "transport": "streamable-http",
  "url": "https://mcp.example.com/mcp",
  "headers": { "Authorization": "Bearer ..." }
}
```

- `serverName` 必须是 `[A-Za-z0-9_-]{1,32}`，它是工具命名空间；同一个 agent 作用域内重名会被拒绝，先声明的那个继续服务。
- 认证支持三种：不要认证、令牌（写进 `headers` 或账号凭据）、OAuth。OAuth 只能配在 streamable-http 上；配 OAuth 的条目会等到有人显式授权才开始连。
- 连接预算与重连策略在自定义服务器表单的高级项里；`toolLoading: on-demand` 表示工具不预注册，用 `mcp__<serverName>__load_tools` 按需加载。
- 表单里的密码类字段保存后显示为掩码，值存在 DSH 的凭据存储里，不落明文配置文件。

### 2.1 一个服务器顶多个仓库（先查 projectPath，再决定要不要加第二条）

服务器一进程只有一条命令行，所以 `--path`、`cwd` 这类参数都只能填一个：`cwd` 只是子进程的工作目录，写多个目录不成立。

但很多工具的 MCP 接口支持「按调用指定项目」，典型是 codegraph：它的工具都接受可选 `projectPath`，值指向另一个已 `codegraph init` 过的仓库。这种情况只建一条服务器，默认项目由 `--path` 决定，查别的仓库时传 `projectPath` 即可。

```json
{ "serverName": "codegraph", "transport": "stdio", "command": "codegraph",
  "args": ["serve", "--mcp", "--path", "D:/Work/MyProject"] }
```

调用侧：`codegraph_search { "query": "UIManager", "projectPath": "D:/Work/AnotherRepo" }`，不传就用 `--path` 那个项目。

- **先看工具 schema**：有 `projectPath` / `project` / `rootPath` 一类参数，就只建一条，别再复制服务器。
- **确实要建多条的情况**：工具没有按调用切换项目的参数（只能靠 `cwd`/`--path` 定位）、或者两个实例的 URL/凭据不同、或者想用不同命名空间隔离权限。
- 多条服务器时名字必须不同（`serverName` 全局唯一）；一条时名字尽量不带项目后缀。
- 注意默认项目：`projectPath` 漏传就会查默认项目，默认项目最好设成你最常待的仓库。

## 3. 配置文件的写法

profile 层（`~/.dsh/profiles/<profile>/cordis.patch.yml`）或 bundle / `--patch` 覆盖层，一台服务器一行：

```yaml
- insert:
    - id: mcp-server-docs
      name: '@deepseek-ai/dsh-mcp-manager/server'
      config:
        serverName: docs
        transport: streamable-http
        url: https://mcp.example.com/mcp
```

- 行里用 `disabled: true` 关掉这一台（Loader 卸载这一行，工具随之撤销）。
- 行配置**不接受** `enabled`：注册存在即启用，复制 `enabled: false` 反而会把服务器启动起来。
- 改一行只重启那一台；一行写错也只影响那一台，其余照常服务。

## 4. 怎么用

- 工具名是 `mcp__<serverName>__<原始工具名>`。原始工具名里的特殊字符会被规范化到函数名允许的字符集。
- 工具若带按调用选目标的参数（如 codegraph 的 `projectPath`），换仓库查时传它，不要为每个仓库复制服务器（见 §2.1）。
- 按需加载的服务器只注册一个加载器 `mcp__<serverName>__load_tools`，系统提示里列出该服务器当前的工具目录；要用的工具先加载进本 agent 作用域，工具换代后已加载的工具自动重新注册。
- 纯资源服务器不提供工具是合法的：用 `list_mcp_resources`、`list_mcp_resource_templates`、`read_mcp_resource` 读内容。
- 服务器若还声明了指令（instructions），会作为该服务器命名空间的提示段注入，不与其他服务器的段混在一起。

## 5. 状态与排错

管理面报告的每台服务器状态：

| 状态 | 含义与处理 |
|---|---|
| `connected` | 已连上且当前工具代次注册完成；带工具数与连上时刻 |
| `connecting` | 首次连接进行中；`attempt: 0` 表示第一次尝试 |
| `reconnecting` | 失败后退避重连中；带已失败次数、上限与下次重试时刻，看 `lastError` |
| `waiting-credentials` | 配置引用的凭据缺失；补上凭据记录后自动重试 |
| `waiting-authorization` | OAuth 没有可用授权；去连接器页面走授权，再不行就重新授权 |
| `failed`（`gave-up`） | 本轮重试预算用尽，工具已撤销；修好配置或手动重启 |
| `failed`（`reconnect-disabled`） | 关了自动重连且连接已丢；手动重启或改重连策略 |
| `failed`（`unclosed-generation`） | 上次连接没能确认关闭，阻塞替换；重启 Host 才能彻底干净 |
| `disabled` | 这一台被关掉了，不建连接 |
| 清理失败记录 | 条目已删除但关闭未确认；状态会继续保留，别当它是可用服务 |

排错顺序：先看状态与 `lastError`，再确认 `serverName` 没重名、stdio 的 `command` 能直接执行、HTTP 的 URL 用 `http://` 或 `https://` 开头且 headers 没写错，最后才怀疑网络或对端。

两个界面上的坑：

- **服务器行不能原地改名**：保存时会报 `the server row cannot be edited: it is gone, the form cannot read it, or the draft renames it`。改名 = 删掉这一行再按新名字加回来，中间会断开一次。
- **改配置等于换实例**：条目内容一变就重建实例，正在跑的连接会断；只想临时换默认项目也要接受一次重连。

## 6. 从项目 `.mcp.json` 迁过来

官方 MCP 只有 profile / 组合层配置，没有项目级 `.mcp.json`。本插件在新版本线上不再读取项目根目录的 `.mcp.json`，那里配的服务器不会自动出现。

迁移做法：先看这个工具是否支持按调用指定项目（§2.1）。支持就只建一条服务器，其余仓库靠参数切；不支持才把 `.mcp.json` 里每台服务器照第 2 节的字段逐条填进「自定义 MCP 服务器」。想让整团队共享，就写进仓库里的 profile 补丁层（第 3 节）。`env` / `headers` 里的凭据要重新填一次（官方存在凭据存储里，不读旧文件里的明文）。

例：旧配置里三个仓库各有 `codegraph-xxx`，迁完通常只剩一条 `codegraph`；查哪个仓库就传 `projectPath`，前提是那个仓库已经 `codegraph init` 过。

旧版（`< 0.2.3-alpha.3`）仍由本插件管理：全局在设置「我的 MCP」，项目在 `.mcp.json`。那套说明见同组技能 `dsh-vscodemode-mcp`，新版本上不会出现在技能目录里。

## 7. 与本插件的关系

- 设置 → VSCodeMode →「MCP」：显示官方接管说明、跳转按钮和官方服务器只读状态；没有增删改。
- 会话列表的悬浮详情：显示官方 MCP 的健康摘要（全局范围，与会话无关），有失败或连接中才在行首出现标记。
- 插件不再注册 `discover_project_mcp`，也不再维护项目 MCP 作用域隔离；工具可见性完全由官方 manager 的注册与授权决定。

## 8. 维护位置

- `src/officialMcp.ts`：版本闸门（`>= 0.2.3-alpha.3` 即官方接管），Host 与客户端共用同一个结论。
- `src/mcpManagerBridge.ts`：官方 manager 的形状适配（列表、状态映射、重启、探测、授权）。
- `src/rpc.ts` 的 `mcp.manager.*` 与 `mcp.official`：客户端只读取状态与闸门，写操作都在官方界面里做。
- `src/client/ui/OfficialMcpPanel.ts`：设置页的映射面板；`src/client/ui/McpSessionStatus.ts`：会话行摘要。
