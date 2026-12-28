/**
 * HTML 计划模式兜底页测试：Markdown 子集渲染、页面外壳、运行时资产与体积上限。
 * @author ddj 2026年11月25号
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  AUTO_PAGE_MARKDOWN_CAP,
  hasGainsSection,
  parsePlanDoc,
  planRuntimeAssets,
  renderAutoPlanPage,
  renderInline,
  renderPlanMarkdown,
} from '../src/planAutoPage.js'
import { BUILTIN_PLAN_SHELL, planSkillFile, PLAN_SHELL_FILE } from '../src/planPageShell.js'

const ASSETS = { css: 'body{color:#111}', js: 'console.log("htmlplan")', shell: BUILTIN_PLAN_SHELL }

describe('renderInline', () => {
  it('转义 HTML，并渲染行内代码、粗体、斜体与 http 链接', () => {
    expect(renderInline('a < b & c')).toBe('a &lt; b &amp; c')
    expect(renderInline('`x<y`')).toBe('<code>x&lt;y</code>')
    expect(renderInline('**粗** 与 *斜*')).toBe('<strong>粗</strong> 与 <em>斜</em>')
    expect(renderInline('[文档](https://example.com/x)')).toBe('<a href="https://example.com/x" rel="noreferrer noopener">文档</a>')
  })

  it('非 http 链接保留为纯文本，不生成可点击地址', () => {
    expect(renderInline('[本地](../secret.md)')).toBe('[本地](../secret.md)')
  })
})

describe('renderPlanMarkdown', () => {
  it('首个标题作 title，其余标题改 h2/h3，并剥掉页面标记行', () => {
    const markdown = [
      '# 计划：加个模式',
      '',
      'HTML 计划页：plans/x/plan.packed.html',
      '',
      '## 目标',
      '一句正文。',
      '',
      '### 细节',
      '- 第一项',
      '- 第二项',
    ].join('\n')
    const { title, body } = renderPlanMarkdown(markdown)
    expect(title).toBe('计划：加个模式')
    expect(body).toContain('<h2>目标</h2>')
    expect(body).toContain('<h3>细节</h3>')
    expect(body).toContain('<ul><li>第一项</li><li>第二项</li></ul>')
    expect(body).not.toContain('HTML 计划页')
  })

  it('围栏代码原样转义，表格生成 thead/tbody', () => {
    const markdown = [
      '# 标题',
      '',
      '```ts',
      'const a = "<b>"',
      '```',
      '',
      '| 名称 | 值 |',
      '| --- | --- |',
      '| a | 1 |',
    ].join('\n')
    const { body } = renderPlanMarkdown(markdown)
    expect(body).toContain('<pre><code class="language-ts">const a = &quot;&lt;b&gt;&quot;</code></pre>')
    expect(body).toContain('<thead><tr><th>名称</th><th>值</th></tr></thead>')
    expect(body).toContain('<tbody><tr><td>a</td><td>1</td></tr></tbody>')
  })

  it('没有标题时用默认名；引用与分隔线也能渲染', () => {
    expect(renderPlanMarkdown('> 引用一段\n\n---').title).toBe('计划')
    const { body } = renderPlanMarkdown('> 引用一段\n\n---')
    expect(body).toContain('<blockquote>引用一段</blockquote>')
    expect(body).toContain('<hr>')
  })
})

describe('renderAutoPlanPage', () => {
  it('输出 packed 外壳：内联样式与脚本、关闭 Respond 条、无外部运行时引用', () => {
    const html = renderAutoPlanPage('# 计划：测试\n\n## 小节\n正文', ASSETS)
    expect(html).toContain('data-htmlplan-packed')
    expect(html).toContain('<style data-htmlplan>')
    expect(html).toContain('body{color:#111}')
    expect(html).toContain('<script data-htmlplan>')
    expect(html).toContain('console.log("htmlplan")')
    expect(html).toContain('data-feedback="off"')
    expect(html).toContain('<title>测试</title>')
    expect(html).not.toContain('runtime/htmlplan.css')
    expect(html).not.toContain('runtime/htmlplan.js')
  })

  it('脚本里的 </script 被转义，避免截断页面', () => {
    const html = renderAutoPlanPage('# x', { ...ASSETS, js: 'const a = "</script>"' })
    expect(html).toContain('<\\/script>')
  })

  it('超过上限直接报错', () => {
    expect(() => renderAutoPlanPage('x'.repeat(AUTO_PAGE_MARKDOWN_CAP + 1), ASSETS)).toThrow(/上限/)
  })
})

describe('planRuntimeAssets', () => {
  it('能读到技能自带的样式、脚本与外壳模板（随包资产在位）', async () => {
    const assets = await planRuntimeAssets()
    expect(assets.css).toContain('.nw-')
    expect(assets.js).toContain('HtmlPlan')
    expect(assets.shell).toContain('{{main}}')
    expect(assets.shell).toContain('{{header}}')
  })
})

describe('renderAutoPlanPage · 结构化计划页', () => {
  const PLAN = [
    '# 计划：完善 ui-builder 规范',
    '',
    '一句摘要。',
    '',
    '## 为什么',
    '',
    '- 命名靠人记，常写错前缀。',
    '',
    '## 新建预制体统一根节点命名。',
    '',
    '根节点写成 `prefab_ui_` 加业务名。',
    '',
    '## 决策清单',
    '',
    '1. 前缀写法 | `prefab_ui_` 加驼峰 | 直接拼接',
    '',
    '## 不改什么',
    '',
    '- 不批量重命名旧预制体。',
  ].join('\n')

  it('按正文生成主张树、决策与不改什么，并打开答复条', () => {
    const html = renderAutoPlanPage(PLAN, ASSETS)
    expect(html).toContain('<h1>完善 ui-builder 规范</h1>')
    expect(html).toContain('<doc-plan open="1">')
    expect(html).toContain('<details class="thread"><summary>为什么 · 1 个诉求</summary>')
    expect(html).toContain('<p>新建预制体统一根节点命名。</p>')
    expect(html).toContain('<ul><li>不批量重命名旧预制体。</li></ul>')
    expect(html).toContain('<doc-claim aux="scope">')
    expect(html).toContain('<doc-ask id="d1" kind="decision">')
    expect(html).toContain('<input type="radio" name="d1" value="prefab_ui_ 加驼峰" checked>')
    expect(html).toContain('data-feedback="on"')
  })

  it('决策项没有选项时给自由填写框', () => {
    const html = renderAutoPlanPage('# 计划：加缓存\n\n## 决策清单\n\n1. 缓存放哪', ASSETS)
    expect(html).toContain('<textarea name="d1"')
    expect(html).not.toContain('<div class="opts-row">')
  })

  it('标题里出现「选择」不误判成决策小节', () => {
    const html = renderAutoPlanPage('# 计划：x\n\n## 文字按效果图选择 TMP 样式。\n\n正文', ASSETS)
    expect(html).not.toContain('<doc-ask')
    expect(html).toContain('<p>文字按效果图选择 TMP 样式。</p>')
  })

  it('没有小节标题时退回文档式渲染，不臆造主张树', () => {
    const html = renderAutoPlanPage('# 计划：纯文档\n\n一段正文。\n\n- 一项', ASSETS)
    expect(html).not.toContain('<doc-plan')
    expect(html).toContain('<ul><li>一项</li></ul>')
    expect(html).toContain('data-feedback="off"')
  })

  it('正文按转义输出，代码块不会截断页面', () => {
    const html = renderAutoPlanPage('# 计划：x\n\n## 代码\n\n```html\n<b>&</b>\n```', ASSETS)
    expect(html).toContain('<textarea class="src" hidden>&lt;b&gt;&amp;&lt;/b&gt;</textarea>')
  })

  it('外壳取自技能目录的 templates/plan-shell.html', async () => {
    const assets = await planRuntimeAssets()
    expect(assets.shell).toBe(readFileSync(planSkillFile(PLAN_SHELL_FILE), 'utf8'))
  })
})

describe('renderAutoPlanPage · 决策清单的表格写法', () => {
  const TABLE_PLAN = [
    '# 计划：某活动断网点击拦截',
    '',
    '摘要一段。',
    '',
    '## 断网时只飘字。',
    '',
    '正文与代码块。',
    '',
    '## 决策清单',
    '',
    '| 问题 | 选项A | 选项B |',
    '| --- | --- | --- |',
    '| 断网时点什么 | 只飘字 | 打开界面 |',
    '| 判定来源 | 本地网络 | 活动配置 |',
    '',
    '## 不改什么',
    '',
    '- 不动别的模块。',
  ].join('\n')

  it('三列表格的每一行生成一张决策卡，选项取第 2、3 列', () => {
    const html = renderAutoPlanPage(TABLE_PLAN, ASSETS)
    expect((html.match(/<doc-ask /g) ?? []).length).toBe(2)
    expect(html).toContain('<input type="radio" name="d1" value="只飘字" checked>')
    expect(html).toContain('<input type="radio" name="d1" value="打开界面">')
    expect(html).toContain('<input type="radio" name="d2" value="本地网络" checked>')
    expect(html).toContain('<input type="radio" name="d2" value="活动配置">')
    expect(html).toContain('data-feedback="on"')
  })

  it('不改什么仍排在决策之后', () => {
    const html = renderAutoPlanPage(TABLE_PLAN, ASSETS)
    expect(html.indexOf('<doc-claim aux="scope">')).toBeGreaterThan(html.indexOf('name="d2"'))
  })

  it('只有两列时降级成自由填写框', () => {
    const plan = '# 计划：x\n\n## 决策清单\n\n| 问题 | 答案 |\n| --- | --- |\n| 缓存放哪 | 内存 |'
    const html = renderAutoPlanPage(plan, ASSETS)
    expect(html).toContain('<textarea name="d1"')
    expect(html).not.toContain('<div class="opts-row">')
  })

  it('表格写在决策小节的子小节里也能读出来', () => {
    const plan = [
      '# 计划：x',
      '',
      '## 决策清单',
      '',
      '### 断网判定',
      '',
      '| 问题 | 选项A | 选项B |',
      '| --- | --- | --- |',
      '| 点什么 | 只飘字 | 打开界面 |',
    ].join('\n')
    const html = renderAutoPlanPage(plan, ASSETS)
    expect((html.match(/<doc-ask /g) ?? []).length).toBe(1)
    expect(html).toContain('<input type="radio" name="d1" value="只飘字" checked>')
  })

  it('决策小节之外的表格仍然当表格显示，不生成决策卡', () => {
    const plan = '# 计划：x\n\n## 改动范围\n\n| 文件 | 改动 |\n| --- | --- |\n| a.ts | 加一行 |'
    const html = renderAutoPlanPage(plan, ASSETS)
    expect(html).not.toContain('<doc-ask')
    expect(html).toContain('<tbody><tr><td>a.ts</td><td>加一行</td></tr></tbody>')
  })
})

describe('renderAutoPlanPage · 决策就地挂载', () => {
  const PLAN = [
    '# 计划：导出面板',
    '',
    '## 面板加一版导出预览。',
    '',
    '正文证据。',
    '',
    '### 决策：预览放在哪',
    '',
    '预览位置 | 右侧栏 | 底部抽屉',
    '',
    '### 导出实现不动。',
    '',
    '只是一条子主张。',
    '',
    '## 不改什么',
    '',
    '- 不动导出实现。',
  ].join('\n')

  it('决策卡落在它所属的主张里，位置在后面的子主张之前', () => {
    const html = renderAutoPlanPage(PLAN, ASSETS)
    const claimAt = html.indexOf('<p>面板加一版导出预览。</p>')
    const askAt = html.indexOf('<doc-ask id="d1"')
    const subAt = html.indexOf('<p>导出实现不动。</p>')
    expect(claimAt).toBeGreaterThan(-1)
    expect(askAt).toBeGreaterThan(claimAt)
    expect(askAt).toBeLessThan(subAt)
  })

  it('页尾不再多出一条决策清单主张', () => {
    const html = renderAutoPlanPage(PLAN, ASSETS)
    expect((html.match(/<doc-ask /g) ?? []).length).toBe(1)
    expect(html).not.toContain('待拍板的决策')
  })

  it('只有就地决策时也打开答复条', () => {
    expect(renderAutoPlanPage(PLAN, ASSETS)).toContain('data-feedback="on"')
  })

  it('就地决策读不出选项时退回普通子主张，不丢内容', () => {
    const plan = '# 计划：x\n\n## 有主张。\n\n正文。\n\n### 决策：还没写选项'
    const html = renderAutoPlanPage(plan, ASSETS)
    expect(html).not.toContain('<doc-ask')
    expect(html).toContain('<p>决策：还没写选项</p>')
  })

  it('页尾清单与就地决策共用一套编号，不撞 id', () => {
    const plan = [
      '# 计划：x',
      '',
      '## 有主张。',
      '',
      '正文。',
      '',
      '### 决策：先在主张里问',
      '',
      '放哪 | 左边 | 右边',
      '',
      '## 决策清单',
      '',
      '跨主张 | 现在做 | 以后做',
    ].join('\n')
    const html = renderAutoPlanPage(plan, ASSETS)
    expect(html).toContain('<doc-ask id="d1" kind="decision">')
    expect(html).toContain('<doc-ask id="d2" kind="decision">')
  })
})

describe('renderAutoPlanPage · 流程图围栏', () => {
  const PLAN = [
    '# 计划：保存流程',
    '',
    '## 保存走两步。',
    '',
    '```flow caption="保存流程"',
    'draft = 草稿',
    'send  = 发送',
    'draft -> send : 点发送',
    '```',
  ].join('\n')

  it('```flow 变成 doc-flow，DSL 进 text/plain 脚本', () => {
    const html = renderAutoPlanPage(PLAN, ASSETS)
    expect(html).toContain('<doc-flow caption="保存流程">')
    expect(html).toContain('<script type="text/plain">')
    expect(html).toContain('draft -> send : 点发送')
    expect(html).not.toContain('<doc-code lang="flow"')
  })

  it('```machine 变成 doc-machine', () => {
    const plan = '# 计划：状态\n\n## 有生命周期。\n\n```machine\nmachine m initial a\nstate a\nstate b final\na -> b : go\n```'
    expect(renderAutoPlanPage(plan, ASSETS)).toContain('<doc-machine>')
  })

  it('DSL 里的 </script 被转义，不截断页面', () => {
    const plan = '# 计划：x\n\n## 有图。\n\n```flow\na = </script>\n```'
    expect(renderAutoPlanPage(plan, ASSETS)).toContain('<\\/script>')
  })

  it('流程图 DSL 不会混进「为什么」或决策文本', () => {
    const plan = [
      '# 计划：x',
      '',
      '## 为什么',
      '',
      '- 想要一张流程图。',
      '',
      '## 有一张图。',
      '',
      '```flow',
      '放哪 | 左边 | 右边',
      '```',
    ].join('\n')
    const html = renderAutoPlanPage(plan, ASSETS)
    expect(html).toContain('<doc-flow>')
    expect(html).not.toContain('<doc-ask')
    expect(html).toContain('为什么 · 1 个诉求')
  })
})

describe('renderAutoPlanPage · 收益模块', () => {
  const PLAN = [
    '# 计划：加发送定时',
    '',
    '## 做完你能得到什么',
    '',
    '- 发消息前可以先定好时间，不用守着点发送。',
    '- 待发消息在列表里看得见，也能撤回。',
    '',
    '## 用户能选择发送时间。',
    '',
    '「稍后发送」只保存时间。',
    '',
    '## 不改什么',
    '',
    '- 不改普通发送。',
  ].join('\n')

  it('收益小节渲染成 doc-gains，排在主张树之前且不占主张编号', () => {
    const doc = parsePlanDoc(PLAN)
    expect(doc.gains?.title).toBe('做完你能得到什么')
    expect(doc.claims.map((claim) => claim.title)).toEqual(['用户能选择发送时间。'])
    const html = renderAutoPlanPage(PLAN, ASSETS)
    expect(html).toContain('<doc-gains>')
    expect(html.indexOf('<doc-gains>')).toBeLessThan(html.indexOf('<doc-plan'))
    expect(html).toContain('<li>发消息前可以先定好时间，不用守着点发送。</li>')
    expect(html).not.toContain('<p>做完你能得到什么</p>')
    expect(html).toContain('<p>用户能选择发送时间。</p>')
  })

  it('兼容「收益」「得到什么」「outcome」等标题，子小节内容并入模块', () => {
    const zh = renderAutoPlanPage('# 计划：x\n\n## 收益\n\n- 更省事。\n\n## 主张。\n\n依据。', ASSETS)
    expect(zh).toContain('<doc-gains>\n<ul><li>更省事。</li></ul>\n</doc-gains>')
    expect(zh).not.toContain('<p>收益</p>')
    const ask = renderAutoPlanPage('# 计划：x\n\n## 做完计划玩家可以得到什么？\n\n- 更省时。\n\n## 主张。\n\n依据。', ASSETS)
    expect(ask).toContain('<doc-gains>')
    const en = renderAutoPlanPage('# Plan: x\n\n## Outcomes\n\n- Ships sooner.\n\n## One claim.\n\nEvidence.', ASSETS)
    expect(en).toContain('<doc-gains>')
    const sub = renderAutoPlanPage('# 计划：x\n\n## 收益\n\n- 更快。\n\n### 补充\n\n- 更稳。\n\n## 主张。\n\n依据。', ASSETS)
    expect(sub).toContain('<li>更稳。</li>')
  })

  it('文档兜底页也把收益小节渲染成模块', () => {
    const html = renderAutoPlanPage('# 计划：纯文档\n\n## 做完你能得到什么\n\n- 更快拿到结果。\n\n一段正文。', ASSETS)
    expect(html).not.toContain('<doc-plan')
    expect(html).toContain('<doc-gains>')
    expect(html).toContain('<li>更快拿到结果。</li>')
    expect(html).not.toContain('<h2>做完你能得到什么</h2>')
  })

  it('没有收益小节时不输出空模块', () => {
    const html = renderAutoPlanPage('# 计划：x\n\n## 一条主张。\n\n依据。', ASSETS)
    expect(html).not.toContain('<doc-gains>')
  })

  it('hasGainsSection 只认正文标题，代码块里的示例不算', () => {
    expect(hasGainsSection('# 计划：x\n\n## 做完你能得到什么\n\n- 结果。')).toBe(true)
    expect(hasGainsSection('# 计划：x\n\n## 得到什么？\n\n- 结果。')).toBe(true)
    expect(hasGainsSection('# 计划：x\n\n```md\n## 做完你能得到什么\n```\n')).toBe(false)
    expect(hasGainsSection('# 计划：x\n\n## 一个主张\n\n依据。')).toBe(false)
    expect(hasGainsSection('# 计划：x\n\n## 收益提升了 30%。\n\n依据。')).toBe(false)
  })

  it('运行时自带 doc-gains 渲染器与样式，骨架含占位模块', async () => {
    const assets = await planRuntimeAssets()
    expect(assets.js).toContain("define('doc-gains'")
    expect(assets.js).toContain("GAINS_TITLE = '做完你能得到什么'")
    expect(assets.css).toContain('doc-gains')
    expect(readFileSync(planSkillFile('templates/plan.html'), 'utf8')).toContain('<doc-gains>')
  })
})
