/**
 * 测试用工作区注册表：按 DSH 0.4.0-rc.1 的默认环境模型提供主目录。
 * 作者 ddj 2026年12月28号
 */

/** 一个测试工作区的期望目录与标题。 */
export interface WorkspaceFixtureRow {
  path: string
  title?: string
}

/**
 * 构造最小 workspaceRegistry；目录只存在于默认环境中，工作区记录本身不带 path。
 * @author ddj 2026年12月28号
 * @param rows 测试工作区
 * @returns 可交给宿主侧读取的注册表替身
 */
export function fakeWorkspaces(rows: readonly WorkspaceFixtureRow[]) {
  const directories = new Map<string, string>()
  for (let index = 0; index < rows.length; index += 1) directories.set('env-' + (index + 1), rows[index].path)
  return {
    list: () => rows.map((row, index) => ({
      id: 'ws-' + (index + 1),
      title: row.title ?? '',
      defaultEnvironmentId: 'env-' + (index + 1),
    })),
    environments: {
      mainDirectory: (id: string) => directories.get(id),
    },
  }
}
