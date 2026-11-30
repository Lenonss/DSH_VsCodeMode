# dsh-vscode-mode v0.45.0 — 计划页统一外壳与决策表格 + 计划模式状态跨重启 + UI 材料页本地服务与素材收集

日期：2026-11-30　上一版：v0.44.0

## 背景

三件事一起收口：HTML 计划页的版式此前由插件代码里拼字符串决定，作者页与自动页各一套，已经分叉；
计划模式「开着没开」在宿主重启后不可信；UI 材料页依赖插件工具，素材还得用户自己贴路径。

## 一、HTML 计划页：模板外壳、决策表格、作者页统一版式

```
技能 templates/plan-shell.html（固定框架：title / header / main / 运行时 / 答复条）
  ├─ 自动页：Markdown 解析出的主张树与决策填进 {{main}}
  └─ 作者页：打包后只保留 <header> 与 <main>，外壳换成同一份模板
```

- 新增 `templates/plan-shell.html`：页面框架从代码搬到文件，槽位 `{{title}} {{header}} {{main}} {{extra}} {{style}} {{script}} {{feedback}}`；模板缺失回落内置壳。
- 决策清单支持三列表格：首列问题、其余列选项（最多 5 个）；表格优先，读不到再退回 `问题 | A | B` 的列表与段落写法；子小节里的表格同样生效。
- 自动页输出 `<doc-plan open="1">`：一级主张默认展开，正文与代码块直接可见；运行时缺省值不动，作者页行为不变。
- 作者页统一套壳：`edrv.planPage.pack` 保留作者页 header/main 与页级 `<style>`/`<script>`（mock 样式仍生效），换掉 `<html>/<head>/<body>` 外壳；没有 `<main>` 的页面原样返回。
- 结构定位前先遮掉注释、脚本与样式（等长替换、偏移不变）：正文或注释里出现 `<main>` 字面量不会再切错；骨架注释里就有这个坑，已用单测锁住。
- 新增工具 `html_plan_page(slug, title?, overwrite?)`：按 `templates/plan.html` 铺 `plans/<slug>/plan.html`，模型只填 `<main>`；已存在不覆盖。

## 二、HTML 计划模式：状态落盘与收尾

- 新增 `src/htmlPlanState.ts` + `paths.htmlPlanModeFile`：每会话「是否活跃」写 `~/.dsh/dsh-vscode-mode/cache/user/html-plan-mode.v1.json`；重启后旁车优先、投影兜底，历史分页折出错的活跃态不再影响准入。
- 命令入口先写旁车状态（进入/`off` 都先落盘），规则段落与退出工具准入同步生效。
- 官方 `/plan` 打开时本模式让位：订阅投影 `plan` 变更，只在真实命令事件上触发。
- 用户没点按钮、直接打字接管审批（`ASK_CANCELLED`）时退出模式并结束本轮，返回 `{ approved: false, exited }`，模型按普通跟进处理。
- `/html-plan off` 偶发失败重试一次，避免模式因瞬时错误挂在开着状态；客户端提示支持 RPC 回传的 `notice`。

## 三、UI 材料页：技能本地服务 + 素材自动收集

- 材料收集改由技能自带 Node 服务执行（`runtime/intake.mjs --serve --wait-submit`），不依赖安装或启用插件：服务只监听 `127.0.0.1`，提交成功输出 `UI_INTAKE_REQUEST` 后退出；`--resume` 迁移旧预览页、`--stop` 结束收集。
- 素材自动收集：本机浏览器里做模板匹配（把上传的素材图当模板在效果图上定位），支持手工框选与项目候选确认；模型只服务「标签」，给候选缩略图写一句文字。匹配不上、未覆盖的空白区域单独列出。
- 清单新增 `collection.needs`（必要性、分类、`guid`/`spriteName`/`rect`/`border`/哈希与用户选定 `choice`），服务端单字段上限对 `collection` 放宽到 256 KB。
- 读图设置弹窗：接口地址、模型名、密钥（可加密保存在本机），拉取模型目录与连通性测试；接口地址占位符去掉外部 URL 字面量，母版保持自包含。
- 新增运行时模块 `asset-api / asset-cache / asset-models / asset-settings / asset-vision` 及自检；`references/intake.md` 与 `SKILL.md` 同步。

## 验证

- `npm run typecheck`：0 error
- `npm run test`：vitest 378 文件（376 通过 + 2 跳过）、4630 通过 / 22 跳过，44.7s；`node --test` 9/9
- 首轮 `search` / `loader` 各挂 1 例计时抖动（5006ms / 8828ms 超时），隔离重跑 46/46 全绿、均不在本次 diff
- ui-kit 自检：`intake.mjs --selftest` 6/6、`--selftest-http` 19 checks、`asset-*/standalone` `node --test` 26/26
- `npm run build`：`lib/index.js` 1,699,542 B、`lib/client.js` 1,388,538 B
