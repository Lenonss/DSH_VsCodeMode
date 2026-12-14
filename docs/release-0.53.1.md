# dsh-vscode-mode v0.53.1 — 去掉 `engines.dsh` 上界，DSH 0.3 起的宿主不再被挡住安装

日期：2026-12-14　上一版：v0.53.0

## 现象

升级到 DSH `0.3.0-rc.1` 的宿主上，插件管理器把 `0.53.0` 标成装不上：

```
新版本需要更新 DSH
0.53.0 需要 engines.dsh >=0.2.3-alpha.3 <0.3.0-0，当前 DSH 为 0.3.0-rc.1
```

版本列表里 `0.53.0` 带着 `latest` 标签，但更新被挡住，只能继续用旧版本。

## 根因

`package.json` 的 `engines.dsh` 写的是 `>=0.2.3-alpha.3 <0.3.0-0`。这个声明由官方两处消费，
两边读的是同一份 `requirements`：

| 消费方 | 行为 |
| --- | --- |
| `dsh-app-boot` 的 `plugin-compatibility.ts` | 有 `engines.dsh` 就只按它判，peer 不参与；不满足判 incompatible，启动时直接跳过该插件 |
| 插件管理器版本页（`versions.tsx`） | 显示 `versionsBlocked` / `versionsBlockedDetail`，即上面那段「新版本需要更新 DSH」，并挡掉更新按钮 |

也就是说：不是安装链路坏了，是插件自己声明了「0.3.0 及以后不要装」。上界这一条从写下那天起
就是单向门——宿主一旦升到 0.3，所有声明了上界的插件版本一起装不上，而放宽声明只需要改一行。

## 本版改动

| 位置 | 内容 |
| --- | --- |
| `package.json` | `engines.dsh` 由 `>=0.2.3-alpha.3 <0.3.0-0` 改为 `>=0.2.3-alpha.3`（只保留下限）；版本号 `0.53.1` |
| `tests/peerDeps.test.ts` | `engines.dsh` 用例改为「不含上限」：`0.3.0-alpha.1` / `0.3.0-rc.1` / `0.3.0` / `1.0.0-rc.1` / `9.0.0-alpha.1` 从「必须拦住」移到「必须放行」，低于下限的 7 个版本仍必须拦住；新增一条断言区间字符串就是 `>=0.2.3-alpha.3`，防止上界再被加回来 |
| `README.md` | 「DSH 版本政策」段落改成只卡下限，并写明 `0.53.0` 被上界挡住这次事故；安装示例三处固定 tag 同步到 `v0.53.1`；更新日志补 `v0.53.0`（原先漏记）与 `v0.53.1` 两行 |
| `docs/version-adaptation.md` | 第 4 节与 15.1 节的取值改为新区间，并补一段「上界为什么必须删」的口径：声明写窄了是单向门，运行时差异由能力探测兜底 |

对外行为只有一处变化：`engines.dsh` 不再挡住 0.3 起的宿主。下限没动，低于
`0.2.3-alpha.3` 的宿主照旧装不上——那批宿主缺 `mcpManager`、React 19 与 `writeBytes`，
插件里对应的旧分支已在 0.48–0.50 删干净，放开下限没有意义。

## 产物

| 产物 | 字节 |
| --- | --- |
| `lib/index.js` | 1,595,553 |
| `lib/client.js` | 1,132,920 |
| `lib/client.rules.js` | 14,162 |
| `lib/client.debug.js` | 18,279 |
| `lib/client.excel.js` | 11,384,075 |
| `lib/client.excelcodec.js` | 1,003,048 |

## 验证

- `tsc -p tsconfig.json --noEmit`：0 error
- vitest：371 个文件通过 + 1 跳过，4498 例通过 / 15 跳过，30.75s（本轮无抖动）
- `node --test tests/nativeOpen.test.mjs`：9/9，11.3s
- `npm run build`：六个产物齐全，字节如上
- 声明层核对口径：`semver.satisfies('0.3.0-rc.1', '>=0.2.3-alpha.3', { includePrerelease: true })` 为
  `true`，`0.2.3-alpha.2` 为 `false` —— 这正是官方闸门与版本页的求值方式，
  `tests/peerDeps.test.ts` 就是照这个口径断言的

## 未覆盖

- **没有在 DSH `0.3.0-rc.1` 上实测**：本机 DSH 是 `0.2.3-alpha.4`，装不了 0.3 宿主，
  所以本版只验证到「声明放行 + 门禁绿 + 构建产物齐全」。`0.3.0-rc.1` 上插件能否完整工作
  （服务名、slot、MCP 连接器等）需要在那台宿主上装一次才知道；本版不替它背书，
  只把「装不上」这个人为拦路移开。
- 未在插件管理器界面点一次更新：那需要 0.3 宿主 + 已发布的新版本，发布后由用户在目标宿主上确认。

## 回滚

回退到 v0.53.0 即可，两者只差 `engines.dsh` 一行与相关文档、测试。
回到旧版后 0.3 起的宿主会重新装不上。本版未改 profile 配置、`cordis.patch.yml`、
依赖清单与持久化数据。
