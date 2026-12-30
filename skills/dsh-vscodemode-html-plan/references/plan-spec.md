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
| `assignments` | yes | Non-empty array of `{ role, task, deliverable, scope?, dependsOn? }`: who does what and what they hand back. Small tasks list one main-agent entry; large or context-heavy work must list a subagent entry too. |
| `claims` | yes | Non-empty array of claims. Up to 3 levels, max 5 children per claim. |
| `shared` | no | Auxiliary claim (`{ claim, blocks?, children? }`). |
| `scope` | no | Auxiliary “不改什么” claim. |
| `open` | no | Initial claim depth; defaults to `1`. |
| `pageScript` | no | String or string array; runs after `DOMContentLoaded` and can call `window.HtmlPlan.ui`. |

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
| `prototype` | `{ html, live?, frame?, width?, widths?, fit?, thumbnail?, theme?, caption?, label? }` |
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

### Prototypes: live by default for any UI or interaction plan

When a plan touches interface, layout, buttons, forms, dialogs, state changes, drag, animation, an editor, or a panel, include at least one **live** prototype. A static mock, flow diagram, or paragraph is only a supplement; it does not satisfy the UI preview requirement unless the user explicitly asked for no visual preview.

```json
{
  "type": "prototype",
  "frame": "none",
  "width": 1180,
  "widths": [760, 1180, 1392],
  "fit": "width",
  "theme": "dark light",
  "thumbnail": true,
  "live": true,
  "caption": "Click the tabs, drag the divider, and switch theme/width from the toolbar.",
  "html": "<style>...</style><div>...</div><script>...</script>"
}
```

Put a complete runnable component in `html` with two or three observable interactions. For shared state, dragging, scrubbing, or the inspector helper, add a top-level `pageScript` (runs after `DOMContentLoaded`):

```json
"pageScript": "const proto = HtmlPlan.ui.mock(document.querySelector('doc-mock[proto]')); const bag = HtmlPlan.ui.state(proto, { open: true }); HtmlPlan.ui.on(proto.root, '[data-action]', 'click', (ev, hit) => { /* update state and DOM */ });"
```

- `widths` accepts up to eight widths from 240 to 4000; `fit` is `width` or `natural`; `thumbnail` keeps the inspect button visible on wide prototypes.
- Static prototypes are sanitized; `live: true` or a `<script>` in `html` runs the prototype in a nested sandbox. Use CSS variables for theme colors and follow `ui-design-baseline.md`.
- Do not include whole-page shell markup, `attachShadow`, pointer-capture math, or `requestFullscreen`. `pageScript` runs in the plan-page sandbox, not in the parent DSH window.
- Full copyable example: `examples/ui-prototype-plan.spec.json`.

## Errors

Validation returns exact paths, for example:

```
PlanSpec 校验失败：spec.claims[0].blocks[2].src: 引用块缺少 src；spec.claims[1].options: 至少两个选项，或留空让读者自由填写
```

No file is written on validation failure.
