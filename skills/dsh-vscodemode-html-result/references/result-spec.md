# ResultSpec v1

ResultSpec 是一份 JSON 对象，描述结果页的标题、正文块和确认问题。生成器校验后输出 `result.html`。

## 1. 字段

| 字段 | 必填 | 类型 | 说明 |
|---|---|---|---|
| `version` | 是 | 数字 | 固定为 `1` |
| `title` | 是 | 字符串 | 结果标题，非空 |
| `lang` | 否 | 字符串 | 页面语言，默认 `zh-CN` |
| `summary` | 否 | 字符串或字符串数组 | 标题下的摘要段落 |
| `blocks` | 否 | 块数组 | 正文内容，块类型复用 html-plan；与 `decisions` 至少要有一个非空 |
| `decisions` | 否 | 确认问题数组 | 确认卡，结构见下表；与 `blocks` 至少要有一个非空 |
| `pageScript` | 否 | 字符串或字符串数组 | 页面脚本，在 `DOMContentLoaded` 后执行；总长不超过 64 KB |

## 2. 确认问题

`decisions` 每项沿用 html-plan 决策卡结构：

| 字段 | 必填 | 类型 | 说明 |
|---|---|---|---|
| `id` | 否 | 字符串 | 控件名，只允许字母、数字、点、下划线和短横线；省略时自动生成 |
| `question` | 是 | 字符串 | 要用户回答的问题 |
| `options` | 否 | 数组 | 选项字符串或 `{ label, detail?, recommended? }`；写 1 个会报错，至少 2 个或留空让用户自由填写 |
| `multiple` | 否 | 布尔 | `true` 为多选，默认单选 |
| `allowCustom` | 否 | 布尔 | `false` 时不显示自由填写框 |
| `neutral` | 否 | 布尔 | 中性样式 |
| `kind` | 否 | 字符串 | 卡片标签，默认 `confirm` |

页面回复条会把用户的选择和填写文字作为普通消息发回当前会话。

## 3. 块类型

`blocks` 的块类型与 html-plan 相同，完整字段和手写 HTML 写法见 [../../dsh-vscodemode-html-plan/references/blocks.md](../../dsh-vscodemode-html-plan/references/blocks.md)。

| type | 用途 | 关键字段 |
|---|---|---|
| `paragraph` | 短段落 | `text` |
| `quote` | 引用 | `text`、`from?`、`via?` |
| `rule` | 分隔线 | 无 |
| `list` | 有序或无序列表，可嵌套 | `items`、`ordered?` |
| `note` | 提示块 | `tone`、`title?`、`text` |
| `code` | 代码片段 | `lang?`、`code`、`caption?` |
| `source` | 引用工作区文件，只写路径 | `src`、`as?`、`lines?`、`section?`、`hl?`、`caption?`、`collapsed?` |
| `table` | 表格 | `head?`、`rows` |
| `flow` | 流程图 | `nodes`、`edges`、`caption?`，或 `dsl` |
| `machine` | 状态机 | `states`、`transitions`、`initial?`，或 `dsl` |
| `calls` | 调用树 | `rows` 或 `dsl`、`caption?` |
| `schema` | 数据结构 | `lang?`、`source`、`title?`、`caption?` |
| `prototype` | 可点界面原型 | `html`、`live?`、`frame?`、`width?`、`theme?`、`caption?` |
| `attachments` | 附件 | `files: [{ src, name? }]`、`label?`、`caption?` |

## 4. 确认验收示例

```json
{
  "version": 1,
  "title": "接口迁移验收",
  "lang": "zh-CN",
  "summary": ["旧接口已迁到 v2，12 个用例全部通过。", "请确认是否合并。"],
  "blocks": [
    { "type": "paragraph", "text": "本次迁移覆盖 **12** 个用例。" },
    {
      "type": "table",
      "head": ["范围", "用例", "结果"],
      "rows": [["读取", "6", "通过"], ["写入", "6", "通过"]]
    },
    { "type": "note", "tone": "warn", "title": "注意", "text": "旧接口保留到月底。" },
    { "type": "source", "src": "src/api/v2.ts", "lines": "1-40", "caption": "新接口实现" }
  ],
  "decisions": [
    {
      "id": "accept",
      "kind": "confirm",
      "question": "这次验收是否通过？",
      "options": [
        { "label": "通过，可以合并", "detail": "按当前结果合入主干", "recommended": true },
        { "label": "退回修改", "detail": "在回复里写明要改的地方" }
      ]
    }
  ]
}
```

## 5. 校验错误示例

```json
{
  "version": 2,
  "title": "",
  "blocks": [],
  "decisions": []
}
```

校验返回：

```text
ResultSpec 校验失败：spec.version: 目前只支持 version: 1；spec.title: 缺少结果标题；spec.blocks: blocks 与 decisions 至少要写一个
```

确认问题只写一个选项也会报错：

```json
{
  "version": 1,
  "title": "验收",
  "decisions": [{ "question": "是否通过？", "options": ["通过"] }]
}
```

```text
ResultSpec 校验失败：spec.decisions[0].options: 至少两个选项，或留空让读者自由填写
```
