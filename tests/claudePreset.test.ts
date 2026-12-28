/**
 * 内置 Claude Code 预设：模块契约、文案随包发布、bundle patch 的声明指向。
 *
 * 背景：预设原先由第三方 dsh-claude-preset 声明，DSH 0.2.3-alpha.2 把 Office 工具包
 * 改名为 dsh-tool-document 后，旧声明里的 tool-office 行导入失败，整条预设被判为
 * 「加载失败」并从预设选择器里消失。预设收进本包后，这些断言守住三件事：
 * 模块仍可加载、Office 行用新包名、子插件行指向本包而不是第三方包。
 * @author ddj 2026年11月30号
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CLAUDE_CODE_PROMPT } from '../src/claudePresetPrompt.js'
import { SHADOWED_PROMPT_SECTIONS, TOOL_DESCRIPTION_BUILDERS } from '../src/claudePresetTools.js'
import { CLAUDE_CODE_COMPACTION_INSTRUCTION } from '../src/claudePresetCompaction.js'
import { declaredOffices } from '../src/presetAudit.js'
import * as preset from '../src/claudePreset.js'

/** 本包 bundle patch 原文：声明了预设行与两处子插件引用。 */
const PATCH = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')

describe('内置 Claude Code 预设模块', () => {
  it('导出 cordis 预设插件契约', () => {
    expect(preset.name).toBe('claude-code-prompt')
    expect(preset.inject).toContain('systemPrompt')
    expect(typeof preset.apply).toBe('function')
  })

  it('提示词、工具描述与段落覆盖随包发布', () => {
    expect(CLAUDE_CODE_PROMPT.length).toBeGreaterThan(5000)
    expect(Object.keys(TOOL_DESCRIPTION_BUILDERS).length).toBeGreaterThanOrEqual(10)
    expect(SHADOWED_PROMPT_SECTIONS.length).toBeGreaterThan(0)
  })

  it('压缩后端保留 9 段式摘要结构', () => {
    expect(CLAUDE_CODE_COMPACTION_INSTRUCTION).toContain('<summary>')
    expect(CLAUDE_CODE_COMPACTION_INSTRUCTION).toContain('9. Context for Continuing Work')
  })
})

describe('bundle patch 的预设声明', () => {
  it('子插件行指向本包，不再引用第三方包', () => {
    expect(PATCH).toContain("name: 'dsh-vscode-mode/claude-preset'")
    expect(PATCH).toContain("name: 'dsh-vscode-mode/claude-preset/compaction'")
    expect(PATCH).not.toContain("name: 'dsh-claude-preset'")
    expect(PATCH).not.toContain("name: 'dsh-claude-preset/compaction'")
  })

  it('Office 行用改名后的 tool-document', () => {
    expect(PATCH).toContain('- id: tool-document')
    expect(PATCH).toContain("name: '@deepseek-ai/dsh-tool-document'")
    expect(PATCH).not.toContain("name: '@deepseek-ai/dsh-tool-office'")
  })

  it('Office 行只声明一代包名，自检据此判定覆盖是否过期', () => {
    // 预设自检拿「随包声明」当基准：这里多写一代会让过期覆盖逃过检测。
    expect(declaredOffices(PATCH)).toEqual(['@deepseek-ai/dsh-tool-document'])
  })

  it('delegation 只保留子代理，不再声明已移除的 workflow', () => {
    expect(PATCH).not.toContain('workflow-ptc')
    expect(PATCH).not.toContain('tool-workflow')
    expect(PATCH).not.toContain('workflowEngine')
    expect(PATCH).toMatch(/- id: tool-subagent\r?\n/)
    expect(PATCH).toContain('- id: tool-subagent-fork')
  })

  it('保留 preset id，历史默认值与会话继续有效', () => {
    expect(PATCH).toContain('id: claude-code')
  })
})
