# PlanSpec v1

AI supplies one JSON object; the generator owns the HTML. The same object also produces the approval Markdown.

## Top-level fields

| Field | Required | Meaning |
|---|---|---|
| `version` | yes | Must be `1`. |
| `title` | yes | Short plan name. |
| `lang` | no | Page language, defaults to `zh-CN`. |
| `summary` | no | One string or string array. |
| `why` | no | Array of user-request strings; rendered in the collapsed “为什么” thread. |
| `changes` | no | `{ new?, changed?, deleted? }` file counts. |
| `gains` | yes | Non-empty array of outcome sentences. Never implementation steps. |
| `claims` | yes | Non-empty array of claims. Up to 3 levels, max 5 children per claim. |
| `shared` | no | Auxiliary claim (`{ claim, blocks?, children? }`). |
| `scope` | no | Auxiliary “不改什么” claim. |
| `open` | no | Initial claim depth; defaults to `1`. |

A claim is `{ id?, claim, blocks?, decisions?, children? }`. Decisions sit under the claim they affect:

```json
{
  "id": "submit-mode",
  "question": "How should generation connect to submission?",
  "options": [
    { "label": "One spec submits directly", "detail": "Also derives the review text", "recommended": true },
    { "label": "Preview first", "detail": "One extra call, separate Markdown" }
  ]
}
```

- Options may be strings or `{ label, detail?, recommended? }`.
- Mark only the recommendation; if none is marked, the first radio is checked.
- Zero options (or one) becomes a free-text answer.
- `multiple: true` renders checkboxes; `allowCustom: false` disables the extra typed answer.

## Block types

| Type | Shape |
|---|---|
| `paragraph` | `{ text }` |
| `quote` | `{ text, via?, from? }` |
| `list` | `{ items: [string \| { text, children? }], ordered? }` |
| `note` | `{ tone?: "info"\|"warn"\|"risk"\|"ok"\|"idea", title?, text }` |
| `code` | `{ code, lang?, caption? }` |
| `source` | `{ src, as?: "code"\|"text", lines?, section?, hl?, caption?, collapsed?, open?, lang? }` |
| `table` | `{ head?, rows: string[][] }` |
| `rule` | `{}` |
| `flow` | `{ caption?, nodes: [{ id, label, sub?, shape?, tone?, detail? }], edges: [{ from, to, label?, dash?, bold?, both? }], grid? }` or `{ dsl }` |
| `machine` | `{ name?, initial?, states: [{ id, label?, final?, description? }], transitions: [{ from, to, event, label? }], grid? }` or `{ dsl }` |
| `calls` | `{ title?, caption?, rows: [{ mark?, depth?, text, loc?, note? }] }` or `{ dsl }` |
| `schema` | `{ lang?, source, title?, caption?, diff? }` |
| `prototype` | `{ html, frame?, width?, theme?, live?, caption?, label? }` |
| `attachments` | `{ files: [{ src, name? }], label?, caption? }` |

### Source references

`source` never carries copied prose. The generator reads the workspace file through the same resolver as `pack.mjs`: paths outside the workspace, secret-looking paths/content, missing sections and size overflows render visible error cards. `lines` is `a-b` or a single line; `section` selects a heading through the next sibling.

### Flow and state machine

Structured fields serialize to the runtime DSL:

```json
{ "type": "flow", "caption": "Two stores feed one worker",
  "nodes": [{ "id": "api", "label": "API" }, { "id": "db", "label": "Messages", "tone": "blue" }],
  "edges": [{ "from": "api", "to": "db", "label": "insert" }],
  "grid": [["api", "db"]] }
```

Keep diagrams under about 12 nodes and 3 columns. Put what the reader should notice in `caption`.

### Prototypes

Use declarative blocks first. If a real interface cannot be represented, put only that component in `prototype.html`:

```json
{ "type": "prototype", "frame": "none", "width": 520, "theme": "dark light",
  "html": "<style>...</style><div>...</div>", "caption": "Sketch of the panel" }
```

- Static prototypes are sanitized; scripts upgrade the block to a sandboxed live prototype.
- Use CSS variables for theme colors instead of fixed hex where possible, and follow `ui-design-baseline.md`.
- Do not include whole-page shell markup, `attachShadow`, pointer-capture math, or `requestFullscreen`.

## Errors

Validation returns exact paths, for example:

```
PlanSpec 校验失败：spec.claims[0].blocks[2].src: 引用块缺少 src；spec.claims[1].options: 至少两个选项，或留空让读者自由填写
```

No file is written on validation failure.
