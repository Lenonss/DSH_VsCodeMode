/**
 * DSH 0.4.0-rc.1 工作区目录解析测试：只从默认环境读取主目录，不再读取工作区 path。
 * 作者 ddj 2026年12月28号
 */
import { describe, expect, it } from 'vitest'
import { listWorkspaceDirs } from '../src/workspaceDirs.js'
import { fakeWorkspaces } from './workspaceFixture.js'

/** @private @author ddj 2026年12月28号 @param registry workspaceRegistry 替身 @returns 仅暴露该服务的上下文。 */
function ctxWith(registry: unknown): any {
  return { get: (name: string) => name === 'workspaceRegistry' ? registry : undefined }
}

describe('listWorkspaceDirs', () => {
  it('按默认环境 id 读取主目录并返回标题', () => {
    const registry = fakeWorkspaces([
      { path: 'D:/ws/A', title: '项目 A' },
      { path: 'D:/ws/B', title: '项目 B' },
    ])
    expect(registry.list()[0]).not.toHaveProperty('path')
    expect(listWorkspaceDirs(ctxWith(registry))).toEqual([
      { path: 'D:/ws/A', title: '项目 A' },
      { path: 'D:/ws/B', title: '项目 B' },
    ])
  })

  it('标题为空时回退目录名，共享主目录的多个工作区只保留首个', () => {
    const registry = fakeWorkspaces([
      { path: 'D:/ws/A', title: '' },
      { path: 'd:/ws/a/', title: '重复项' },
      { path: 'D:/ws/B' },
    ])
    expect(listWorkspaceDirs(ctxWith(registry))).toEqual([
      { path: 'D:/ws/A', title: 'A' },
      { path: 'D:/ws/B', title: 'B' },
    ])
  })

  it('环境缺失、读取抛错或记录不完整的项跳过，不影响其他工作区', () => {
    const registry = {
      list: () => [
        { id: 'ws-bad', title: '坏记录', defaultEnvironmentId: 'env-missing' },
        { id: 'ws-empty', title: '空目录', defaultEnvironmentId: 'env-empty' },
        { id: 'ws-no-env', title: '缺环境' },
        { id: 'ws-ok', title: '可用', defaultEnvironmentId: 'env-ok' },
      ],
      environments: {
        mainDirectory: (id: string) => {
          if (id === 'env-missing') throw new Error('unknown environment')
          if (id === 'env-empty') return ''
          return 'D:/ws/OK'
        },
      },
    }
    expect(listWorkspaceDirs(ctxWith(registry))).toEqual([{ path: 'D:/ws/OK', title: '可用' }])
  })

  it('注册表、环境服务或主目录方法缺失时返回空列表', () => {
    expect(listWorkspaceDirs(ctxWith(undefined))).toEqual([])
    expect(listWorkspaceDirs(ctxWith({ list: () => [] }))).toEqual([])
    expect(listWorkspaceDirs(ctxWith({ list: () => [{ defaultEnvironmentId: 'env-1' }], environments: {} }))).toEqual([])
    expect(listWorkspaceDirs({ get: () => ({ list: () => 'broken', environments: { mainDirectory: () => 'D:/ws/A' } }) })).toEqual([])
  })
})
