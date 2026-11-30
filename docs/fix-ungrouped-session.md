# 修复「新建会话掉进未分组」

日期：2026-11-30

## 一、目标与根因

**目标**：插件自己新建的会话不再出现在侧栏「未分组」，而是直接进对应工作区。

**根因**：DSH 的 `session/create` 里 `workspaceId` 与 `cwd` 互斥，传哪个走哪条路。只传 `cwd` 时网关只把会话建在那个目录，**完全不挂载工作区**，会话不会进任何 workspace 的 `sessionIds`，侧栏只能把它归到「未分组」。而 DSH 的补登记只在首次初始化跑一次，之后没有「把已有会话加进工作区」的接口，所以一旦漏了就永远漏。

插件侧有三条路只传 `cwd`：

| 调用方 | 文件与位置 |
| --- | --- |
| AI 深度分析建旁路会话 | `src/client/addToConversation.ts:568` `newDraftSession` |
| 快捷菜单 `ensureSession` | `src/client/index.ts:428` |
| SVN 面板 | `src/client/sidebar/panels/SvnPanel.ts:902` |

后两条最终都走 `newDraftSession`，所以**只改它一处就能覆盖全部**。

## 二、改动清单

工作副本路径：`D:\Work\ToolsDev\DeepSeekHarnessPlugin\packages\dsh-edit-review`

> 注意：`packages\dsh-vscode-mode`（version 0.1.28）是旧副本，发布的包是 `packages\dsh-edit-review`（`name` 同样是 `dsh-vscode-mode`）。别改错目录。

### 2.1 `src/client/addToConversation.ts`

**（1）加导入**（第 10 行附近，紧跟 `appUrl` 导入）

```ts
import { normalizeWsPath } from './state/scopeStore.js'
```

复用项目既有的路径归一化口径（`\` 转 `/`、去尾斜杠、盘符路径整体小写），不新造比较逻辑。

**（2）新增 `workspaceIdOf` 与 `createPayloadOf`**（放在 `apiSessionCreate` 之前）

```ts
/**
 * 按已注册工作区反查工作区 id（路径口径与编辑区作用域键一致：`normalizeWsPath`）。
 *
 * 只给 `cwd` 建会话时网关不会挂载工作区（`session/create` 的 workspaceId 与 cwd 互斥，
 * 传哪个走哪条），会话因此不进任何工作区的 sessionIds，侧栏只能落到「未分组」。
 * 这里先按路径命中已有工作区，命中就改传 workspaceId。
 *
 * 只认路径完全相同：Host 侧 `attachSession` 要求会话 header.cwd 等于工作区路径，
 * 传 workspaceId 会让网关把会话 cwd 取成工作区路径；若 `cwd` 只是工作区的子目录，
 * 硬挂会把工作目录抬到工作区根，副作用大于收益，故不匹配、继续只传 cwd。
 * @author ddj 2026年11月30号
 * @param ctx 客户端服务上下文
 * @param cwd 目标工作区目录
 * @returns 命中的工作区 id；未注册/不可用返回 undefined
 */
export function workspaceIdOf(ctx: CtxLike, cwd: string | undefined): string | undefined {
  const key = normalizeWsPath(cwd)
  if (!key) return undefined
  try {
    const workspaces = ctx.get('workspaces') as
      | { list?: { getSnapshot?: () => { items?: Array<{ workspaceId?: unknown; path?: unknown }> } } }
      | undefined
    const items = workspaces?.list?.getSnapshot?.()?.items ?? []
    for (const item of items) {
      const id = item?.workspaceId
      if (typeof id !== 'string' || !id) continue
      if (normalizeWsPath(typeof item?.path === 'string' ? item.path : undefined) === key) return id
    }
  } catch { /* 服务面缺失：调用方回退 cwd */ }
  return undefined
}

/**
 * 组装 session/create 载荷：工作区与 cwd 互斥（同传会被网关拒绝）。
 * @author ddj 2026年11月30号
 * @param workspaceId 已命中的工作区 id
 * @param cwd 工作区目录（无工作区时使用）
 * @returns 载荷；两者都缺时为空对象
 */
function createPayloadOf(workspaceId: string | undefined, cwd: string | undefined): { workspaceId?: string; cwd?: string } {
  if (workspaceId) return { workspaceId }
  return cwd ? { cwd } : {}
}
```

**（3）`apiSessionCreate` 改收载荷对象**（原第 449 行附近）

签名 `async function apiSessionCreate(cwd: string | undefined)` → `async function apiSessionCreate(payload: { workspaceId?: string; cwd?: string })`，函数体里 `payload: cwd ? { cwd } : {}` → `payload`。

**（4）`newDraftSession` 三处传参改用同一份载荷**（原第 517 行附近）

```ts
export async function newDraftSession(
  ctx: CtxLike,
  cwd: string | undefined,
  knownWorkspaceId?: string,
): Promise<DraftSessionResult> {
  const workspaceId = knownWorkspaceId || workspaceIdOf(ctx, cwd)
  const payload = createPayloadOf(workspaceId, cwd)
  // 主路径
  const sessions = ctx.get('sessions') as { create?: (opts?: { workspaceId?: string; cwd?: string }) => unknown } | undefined
  if (typeof sessions?.create === 'function') {
    const created = await sessions.create(Object.keys(payload).length ? payload : undefined)
    // …id 解析保持原样…
  }
  // Legacy remote 通道
  const receipt = rpcOk(await remote.create(slotArg(payload)))
  // wire 兜底
  const id = await apiSessionCreate(payload)
```

关键点：`sessions.create` 在主路径与 remote 兜底、wire 兜底三条通道里**用同一份 payload**，不出现「主路径带了 workspaceId、兜底又退回 cwd」的不一致。

**（5）接口与实现补可选参数**（原第 567、726 行）

```ts
// 接口
startDraftSession(cwd?: string, workspaceId?: string): Promise<DraftSessionResult>

// 实现
const startDraftSession: AddToConversation['startDraftSession'] = async (cwd, workspaceId) => {
  const result = await newDraftSession(ctx, cwd, workspaceId)
```

### 2.2 `src/client/openFlow.ts`

第 324 行，回落时别丢掉调用方已经算好的工作区：

```ts
// 改前
const draft = await newDraftSession(ctx as CtxLike, opts.cwd)
// 改后
const draft = await newDraftSession(ctx as CtxLike, opts.cwd, opts.workspaceId)
```

`openFlow` 的上游 `spawnInWorkspace` 已经按 `ws.workspaceId` 传参，只有回落这一支把 workspaceId 丢了。

### 2.3 `tests/svnAiPlan.test.ts`

`describe('newDraftSession')` 里原来的 5 个用例保留，新增 5 个把新契约锁死：

| 用例 | 断言重点 |
| --- | --- |
| cwd 命中已注册工作区 | `create` 收到 `[{ workspaceId: 'ws-pop' }]`，**不带 cwd** |
| 调用方已知 workspaceId | 优先用已知 id，不再按 cwd 反查 |
| wire 直调命中工作区 | `body.payload` 为 `{ workspaceId }` |
| cwd 只是工作区子目录 | **仍传 cwd**，不硬挂（防把工作目录抬到工作区根） |
| cwd 与任何工作区无关 | 仍传 `{ cwd }`，不编造工作区 |

## 三、验证

在工作副本里依次执行：

```bash
npm run typecheck                 # tsc -p tsconfig.json --noEmit，应为 0 error
npx vitest run tests/svnAiPlan.test.ts tests/openFlow.test.ts tests/addToConversation.test.ts tests/svnDeepTask.test.ts
npm test                          # 全量
npm run build                     # tsdown + check-client-artifacts
```

本次实测结果：typecheck 0 error；定向 4 个文件 162/162 通过（含新增的两条自检 warn 用例）；
全量 `npm test` 368 个文件通过 / 1 跳过，4441 passed / 15 skipped，退出码 0；build 通过，
`lib/client.js` 1,132,933 字节，已含新逻辑。

浏览器侧确认（刷新页面后）：用 SVN 面板或快捷菜单触发一次新建会话，侧栏应直接出现在 `IslandSplash_ZDev2` 分组下，不再落未分组。

## 四、发布

1. 版本号：本地 `package.json` 现在是 0.50.0，而 npm 上最新只到 0.46.1（0.47~0.50 的 release 文档已写但还没发）。**如果 0.50.0 还没发布，把这次并进去即可**；如果 0.50.0 已发，则升到 0.51.0。
2. 补一份 `docs/release-<version>.md`，按既有格式（背景 / 改动 / 验证）。核心一句：`newDraftSession` 建会话时按路径反查已注册工作区并改传 `workspaceId`，修掉插件自建会话掉进「未分组」。
3. `npm run build && npm publish`（registry 已是 `https://registry.npmjs.org/`）。
4. 本机 profile 用的是 `link:` 指向工作副本，改完 build 刷新页面就生效，不需要重装；其他机器才需要升级 npm 包。

## 五、风险与回滚

| 风险 | 说明 | 处理 |
| --- | --- | --- |
| 工作目录被抬到工作区根 | 传 `workspaceId` 时网关用工作区路径当会话 cwd | 已用「只认路径完全相同」规避；子目录继续走 cwd |
| 网关参数校验 | `workspaceId` 与 `cwd` 同传会 `gateway/bad-request` | `createPayloadOf` 保证二选一 |
| 工作区列表未就绪 | 快照为空 → 反查不到 → 退回 cwd | 与改前行为一致，不回归 |
| 回滚 | 单文件两处逻辑 + 一处调用参数 | `git checkout -- src/client/addToConversation.ts src/client/openFlow.ts`，重新 build |

工作副本里还有其他人大量未提交改动（`package.json`、`src/compat.ts`、`src/client/index.ts` 等），提交时只挑上述 3 个文件。

## 六、本次没有覆盖的部分

**已经漏登记的 31 个历史会话不会被追溯处理**。这次修的是源头，之后新建的不会再有；已经掉进未分组的仍然在里面。

补历史需要**先退出 DSH** 再改 `C:\Users\1\.dsh\storages\workspace.json`：该文件每个 unit 只有一个进程内写者、写入用临时文件加 rename，没有跨进程锁，运行期间手改会被内存里的旧状态覆盖。改法是往 `IslandSplash_ZDev2`（id `cb1f0de0-27d8-4abf-93b1-e1566ce60cf4`）的 `sessionIds` 头部补 id，`updatedAt` 会随之刷新。

## 七、可选加固

建完会话后回读一次工作区成员，发现没挂上就打一条 warn：

```ts
// 建会话成功后（仅 workspaceId 分支）
const ids = ctx.get('workspaces')?.list?.getSnapshot?.()?.items
  ?.find((it) => it.workspaceId === workspaceId)?.sessionIds ?? []
if (!ids.includes(id)) console.warn('[dsh-vscode-mode] 会话未挂进工作区', id, workspaceId)
```

好处是下次再漏能立刻在 Console 抓到，不用等你在侧栏发现。代价是多一次快照读取，非热路径，可以接受。要不要加由你定，不加也不影响本次修复。

**结论：已加**（`warnIfUnattached`，三条建会话通道成功返回前各调一次）。实现上比上面的草稿收紧了一处：只在快照确实给出 `sessionIds` 数组时判断，拿不到数组（旧宿主、快照未就绪）直接沉默，避免放假警报。对应两条用例锁在 `tests/svnAiPlan.test.ts`。
