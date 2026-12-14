/**
 * 特征抽取的单测：路径识别、文件/语言/目录、技能与 MCP、意图与并列要求。
 * @author ddj 2026年12月14号
 */
import { describe, expect, it } from 'vitest'
import { featuresOf, pathsOf } from '../src/shared/thinkFeatures.js'
import type { ToolSample } from '../src/shared/thinkingLevel.js'

/** 造一次工具调用。 */
function call(name: string, args: unknown, failed = false): ToolSample {
  const text = typeof args === 'string' ? args : JSON.stringify(args)
  return { name, argsSize: text.length, args: text, ...(failed ? { failed } : {}) }
}

describe('pathsOf', () => {
  it('识别 Windows 与 POSIX 路径，去重并去反斜杠转义', () => {
    const args = JSON.stringify({ path: 'D:\\Work\\A.cs', other: 'src/b.lua', same: 'D:\\Work\\A.cs' })
    expect(pathsOf(args)).toEqual(['D:/Work/A.cs', 'src/b.lua'])
  })

  it('没有扩展名的字符串不算文件', () => {
    expect(pathsOf('{"path":"D:/Work/src"}')).toEqual([])
  })
})

describe('featuresOf', () => {
  it('空输入给出零特征', () => {
    const features = featuresOf({})
    expect(features.promptChars).toBe(0)
    expect(features.intents).toEqual([])
    expect(features.toolCount).toBe(0)
    expect(features.turn).toBe(1)
  })

  it('识别意图与并列要求', () => {
    const prompt = '请重构这块逻辑：\n- 拆成两个文件\n- 同时修掉旧接口\n另外补测试'
    const features = featuresOf({ prompt })
    expect(features.intents).toContain('refactor')
    expect(features.demands).toBeGreaterThanOrEqual(2)
  })

  it('汇总写操作、命令、失败与简单工具占比', () => {
    const samples = [
      call('read', { path: 'a.ts' }),
      call('edit', { path: 'b.ts' }),
      call('pwsh', { command: 'pnpm test' }),
      call('mcp__codegraph__codegraph_search', { query: 'x' }, true),
    ]
    const features = featuresOf({ samples })
    expect(features.toolCount).toBe(4)
    expect(features.writeCount).toBe(1)
    expect(features.cmdCount).toBe(1)
    expect(features.failed).toBe(1)
    expect(features.simpleRatio).toBeCloseTo(0.75)
  })

  it('抽文件种类、语言、目录与重复编辑', () => {
    const samples = [
      call('read', { path: 'D:/Work/Game/A.cs' }),
      call('edit', { path: 'D:/Work/Game/A.cs' }),
      call('read', { path: 'D:/Work/Tool/b.lua' }),
    ]
    const features = featuresOf({ samples })
    expect(features.fileKinds.sort()).toEqual(['cs', 'lua'])
    expect(features.languages.sort()).toEqual(['csharp', 'lua'])
    expect(features.dirRoots.length).toBe(2)
    expect(features.repeated).toBe(1)
  })

  it('抽技能名与 MCP 服务器', () => {
    const samples = [
      call('skill', { name: 'svn-workflow' }),
      call('mcp__unityMCP__manage_gameobject', { action: 'create' }),
      call('mcp__codegraph__codegraph_search', { query: 'x' }),
    ]
    const features = featuresOf({ samples })
    expect(features.skills).toEqual(['svn-workflow'])
    expect(features.mcpServers.sort()).toEqual(['codegraph', 'unityMCP'])
    expect(features.mcpWrites).toBe(1)
  })

  it('上下文比例越界夹到 0–1', () => {
    expect(featuresOf({ contextRatio: 1.4 }).contextRatio).toBe(1)
    expect(featuresOf({ contextRatio: -1 }).contextRatio).toBe(0)
  })
})
