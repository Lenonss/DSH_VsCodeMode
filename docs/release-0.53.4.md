# dsh-vscode-mode v0.53.4 — 修好 `ctx.fs` 写盘通道，并纳入自动思考强度与计划附件入提示

日期：2026-12-14　上一版：v0.53.3

## 一、主线：`ctx.fs.writeBytes` 之前一次都没成功过

### 现象

日志里只出现一句（整个进程生命周期只提示一次）：

```
[dsh-vscode-mode] ctx.fs 写入不可用，已回落 node:fs：TypeError: Cannot read properties of undefined (reading 'startsWith')
```

插件照常能用，因为每次写入都静默回落到 `node:fs`。

### 根因

宿主 `writeBytes` 的第一个参数是 `resolve()` 产出的目标对象，不是路径字符串：

```ts
writeBytes(target: FsTarget, data: Uint8Array, expected?, signal?, sandboxPolicy?)
// FsTarget = { targetKey, displayPath }
```

`src/hostWrite.ts` 从 0.48.0 起直接传 `'D:\...\a.txt'`，宿主读 `target.displayPath` 得到
`undefined`，进 `expandHomePrefix()` 的 `requested.startsWith(...)` 抛上面那句 `TypeError`；
而写盘门面把任何异常都当成「沙箱拒绝」，只提示一次就回落。于是这条通道**从上线那天起从未生效**，
「失败回落」的兜底把签名错误整套掩盖了。

### 改动

| 位置 | 内容 |
| --- | --- |
| `src/hostWrite.ts` | 写入改为 `writeBytes(await resolve(path), bytes)`；绑定宿主时同时要求 `resolve` 与 `writeBytes`，缺一个按「没有这条通道」处理（直接 node:fs）；两个方法都挂在服务对象上调用，保住宿主实现依赖的 `this` |
| `tests/hostWrite.test.ts` | 假宿主按真实契约实现（`writeBytes` 收到非对象就抛同一个 `TypeError`），断言传进去的是 resolve 的目标而不是路径；新增「只有 writeBytes、没有 resolve」与「resolve 失败回落」两例 |

`flag` / `mode`（`wx`、`0o600`）仍然只走 `node:fs`：文件系统服务里没有这两个语义的等价物。

## 二、同版纳入的在做的功能

| 功能 | 落点 |
| --- | --- |
| 自动思考强度 | `src/shared/thinkingLevel.ts`（三档低/中/高，逐模型映射到该模型自己的 wire 档位）、`thinkScore.ts`（特征折算 0–100 分再分档）、`thinkFeatures.ts`（只读 prompt 与工具参数）、`src/think/`（`agent/created` 后挂 pre-step，先写 `modelSelection`、写不动再 `model.select()`；可选任务模型首轮 AI 评估，失败/超时回落启发式）、`src/client/think/store.ts` + `ThinkingLevelSettings.ts`（设置「通用」页签分组与快捷菜单胶囊，开关即时生效） |
| 计划附件随消息送达 | 附件落盘清单写进系统提示（`htmlPlanStatusText` 活跃时附带，用户界面看不到）；参考图以内容块形式随用户消息一起发出；规则正文新增「参考图」段并删掉旧的附件说明段生成器 |
| 测试验收读附件 | `stageCheckFiles` 先给 attachment store 的方法绑定接收者再调用——宿主是 class 实例，方法内部读 `this.root`，摘下来直接调用会丢 `this` |

## 三、版本与声明

- 版本 `0.53.4`。工作区里另一批改动原本把版本写成 `0.54.0`，本版按补丁版发出，`0.54.0` 留给后续。
- `engines.dsh` 保持只卡下限 `>=0.2.3-alpha.3`。期间它被加回过上界 `<0.3.1-0`，与
  `tests/peerDeps.test.ts` 里「不含上限」的断言、以及 0.53.1 那次新宿主装不上的教训冲突，
  已撤销——声明写窄是单向门，放宽只需一行，写窄了只能另发版本。

## 验证

| 项 | 结果 |
| --- | --- |
| `tsc -p tsconfig.json --noEmit` | 0 error |
| 全量 vitest | 375 文件通过 + 1 跳过；4564 通过 / 15 跳过；50.44s |
| `node --test tests/nativeOpen.test.mjs` | 9/9 |
| `npm run build` | `lib/index.js` 1,653,426 B、`lib/client.js` 1,151,164 B、`lib/client.rules.js` 14,162 B、`lib/client.debug.js` 18,279 B |

## 验收缺口

本版没有实机验收：思考强度在真实会话里的档位切换与 AI 评估、设置页供应商卡片、快捷菜单胶囊、
计划页参考图显示，都只在单测层面验证过。发布环境需要重新装配插件（重启 DSH 或在插件管理器里
关一次再开）才会加载新宿主代码。
