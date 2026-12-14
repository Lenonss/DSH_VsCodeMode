# dsh-vscode-mode v0.53.2 — 过期预设覆盖不再无感知，并给「宿主再改名」留下告警

日期：2026-12-14　上一版：v0.53.1

## 这一版修的不是声明本身

先把事实说清楚：**本包的内置 Claude Code 预设声明一直是对的**——`cordis.patch.yml` 里那行用的是
改名后的 `@deepseek-ai/dsh-tool-document`，`tests/claudePreset.test.ts` 也一直断言「必须用新名、
禁止出现旧名」。用户侧的故障不是插件写错了包名，而是另外两件事：

| 缺口 | 表现 |
| --- | --- |
| 用户 profile 里有一份**过期副本** | 新建会话直接失败，只看到一句 `agent-preset/invalid: tool-document (@deepseek-ai/dsh-tool-office): never started` |
| 这份副本**插件完全发现不了** | 插件自己的条目照常启动，日志里没有任何线索指向「你抄的覆盖过期了」 |

## 故障链路

1. 桌面端宿主还只有旧包名（`@deepseek-ai/dsh-tool-office`）时，用户手工在
   `~/.dsh/profiles/desktop/cordis.patch.yml` 写了一份 `preset-claude-code` 覆盖块，把 office 行写回旧名。
2. 宿主升级后包名改成 `@deepseek-ai/dsh-tool-document`。
3. profile 用户层按 **entry id** 覆盖 bundle 预设，`config` 是**整段替换**（不是深合并），
   于是本包正确的声明被整块顶掉。
4. 那份旧名声明导入失败 → `agent-preset-registry` 的 `auditRows` 判 `never started`
   → 整条预设 invalid → 新建会话失败。

也就是说：**覆盖会随宿主包名变动而腐化，而腐化之后本包没有任何感知手段。**

## 本版改动

| 位置 | 内容 |
| --- | --- |
| `src/presetAudit.ts`（新增） | 装配期只读自检：从当前 profile 用户层 `cordis.patch.yml` 里取出 `preset-claude-code` 条目块，比对其中 `name:` 引用的 Office 包名与本包随宿主声明的那一代；不一致时用 `ctx.logger.warn` 打一条中文告警，点名「profile 用户层覆盖了 bundle 自带预设」并给出「删掉该 entry 整段后重启 DSH」的修法。**只读，绝不改用户配置。** 路径走本包既有的 `findProfileDir`（`profileContext` → `DSH_HOME/profiles`），不硬编码绝对路径 |
| `src/index.ts` | `apply()` 里调用 `auditPresetUser(ctx)`（位置在 `bindHostLog` / `bindHostFs` 之后） |
| `tests/presetAudit.test.ts`（新增） | 14 例：块定位（含 `insert` 内嵌写法、前后条目不被吞）、包名提取（忽略注释行与注释里的包名）、过期判定（旧名命中 / 新名不告警 / 无该 entry 不告警 / 无 Office 行不告警 / 读不到随包声明不告警）、端到端（临时 profile 写旧名覆盖 → 恰好一条告警，且文件字节未被改动） |
| `tests/claudePreset.test.ts` | 新增一条断言：`declaredOffices(PATCH)` 必须恰好是 `['@deepseek-ai/dsh-tool-document']` —— 随包声明只准有一代包名，多写一代会让过期覆盖逃过检测 |
| `docs/pitfalls.md` | 新增 §15「不要把 bundle 自带预设复制进 profile 用户层」：现象 / 根因 / 定案 / 为什么不直接探测宿主装没装 / 回归 |
| `docs/version-adaptation.md` | 新增 §17：`name` 为什么不能写 `!!js` 表达式的三条验证证据与最终口径 |
| `README.md` | 安装示例固定 tag 同步 `v0.53.2`；更新日志新增本版一行 |

### 为什么不用 `!!js` 探针让 office 行自适应

原计划是让 patch 里那一行在 `dsh-tool-document` / `dsh-tool-office` 之间挑一个，做法是
`name: !!js …`。验证结果是**做不到**，三条证据一致：

| 验证方式 | 结果 |
| --- | --- |
| 直接调官方 loader 的 `validateOptions({ name: { __jsExpr: '…' } })` | `[{"message":"name must be a string","path":["name"]}]`（换成字符串返回 `[]`） |
| 桌面端 `0.3.0-rc.1` 的 `app.asar` 内同一函数 | 源码逐字相同，且带注释 `only \`disabled\` takes an expression` |
| `dsh --profile web --patch <临时文件> --dump-config` | 退出码 0、原样打印 `name: !!js "…"` —— **dump-config 不校验 name 类型**，不能当验收依据 |

`!!js` 标量是 `{ __jsExpr: '…' }` 标记对象，插值只作用在 `config` 上（`interpolate(fiber.ctx, config)`），
`disabled` 才单独求值。`name` 必须是字面字符串。

所以按预案放弃这一条：**保留硬编码的新包名**，把兜底换成第 1 条启动告警。另一条候选方案是
「两行同声明 + 互补 `disabled` 表达式」（`auditRows` 对 disabled 条目直接 `continue`，不会判 never started），
但它会把「探针解析失败」变成**静默丢能力**——桌面端 profile 的 `node_modules/@deepseek-ai` 里只有
`cosmokit`、`schemastery`，宿主包在 `app.asar` 里，从插件位置 `createRequire` 解析必然失败。
这条方案要成立，得先证明 loader 上下文里的 `createRequire(baseUrl)` 能在真宿主上解析 `@deepseek-ai/*`，
本轮不做，留作后续可选。

### 为什么不直接探测「宿主装了这个包吗」

同一个原因：桌面端 profile 解析不到宿主包，按「解析不到即过期」判会把**正常环境全部误报**。
所以自检的口径是「用户层覆盖是否与本包随宿主声明的那一代一致」，纯文本比对、零依赖、可单测。

## 产物

| 产物 | 字节 | 对比 0.53.1 |
| --- | --- | --- |
| `lib/index.js` | 1,601,251 | +5,698（新增自检模块） |
| `lib/client.js` | 1,132,920 | 不变（本版未改客户端） |
| `lib/client.excel.js` | 11,384,075 | 不变 |

## 验证

- `tsc -p tsconfig.json --noEmit`：0 error
- 受影响测试：`tests/presetAudit.test.ts` + `tests/claudePreset.test.ts`，**21/21 通过，1.4s**
  （14 + 7 例；其中 `presetAudit` 14 例）
- 全量 vitest 第一轮：373 个文件（371 通过 + 1 跳过 + 1 失败）、4,528 例（4,511 通过 / 15 跳过），
  46.1s——失败的是 `tests/unloadCleanliness.test.ts` 的两例（`LSP provider 卸载（G4）`：
  一例 5s 超时、一例 `disposed` 少一项）。**该文件不在本批 diff**，隔离重跑 11/11 全绿（183ms），
  与本仓既有抖动锚点记录一致（技能里已登记「并发全量下偶挂，隔离重跑即绿，不改测试」）。
- 全量 vitest 第二轮：**372 个文件通过 + 1 跳过、4,513 例通过 / 15 跳过，31.7s**（无抖动）
- `node --test tests/nativeOpen.test.mjs`：9/9，11.8s
- `npm run build`：六个产物齐全，字节如上；`lib/index.js` 内已含新告警文本，
  包根 `cordis.patch.yml` 仍在 `files` 清单里（自检读的就是这一份）
- 解析器对**真实故障文件**的验证：拿用户机器上被删掉的那份 60 KB 备份
  （`cordis.patch.yml.bak-20261214-103041-office-preset`）跑一遍，命中 1 个块（7,208 字符）、
  取出 `['@deepseek-ai/dsh-tool-office']`、生成的告警文案正确——不是只在自己构造的小样本上绿

## 未覆盖

- **没有在 DSH `0.3.0-rc.1` 桌面端实测「装新版本后新建会话正常」**：本机桌面端 profile 只能在应用内升级，
  且用户机器上的那份过期覆盖已被删除；本版验证到「告警逻辑正确 + 门禁绿 + 构建产物齐全」。
  真机复验方式：装新版本 → 新建会话应正常；再人为把该覆盖块写回旧名 → 日志出现一条中文告警，
  且 `cordis.patch.yml` 未被改动。
- 未验证「宿主再改名一次」的场景：那需要下一版宿主，本版只保证出问题时**有告警**，
  不保证自动适配（`name` 无法写表达式）。

## 回滚

回退到 v0.53.1 即可。本版未改 profile 配置、未改 `cordis.patch.yml` 声明、未改依赖清单，
新增的只有一个启动期只读自检模块与相应测试文档；回滚后过期覆盖依旧存在时，
用户重新只看到那句 `never started`。
