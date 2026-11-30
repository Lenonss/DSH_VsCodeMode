/**
 * dsh-vscode-mode client — 通用进度条。
 *
 * DSH 0.2.3-alpha.3 起插件指引要求"用户等待或持续关注的耗时操作必须显示进度条"。
 * 编辑器内原本已有一条确定态进度条（EditorView 的 loadingBody）；这里把它抽成面板与
 * 弹窗也能用的同一个元素：算得出百分比就给确定态，算不出就给不确定态（仍带 role/aria）。
 * 作者 ddj 2026年11月30号
 */
import React from 'react'

/**
 * 造一个进度条元素。
 * @public @author ddj 2026年11月30号
 * @param percent 完成百分比（0–100）；缺省或非有限数表示"算不出"，渲染不确定态
 * @param label 无障碍名称（读屏与自动化测试用）
 * @returns 进度条元素
 */
export function progressBar(percent?: number, label = '处理进度'): React.ReactElement {
  const known = typeof percent === 'number' && Number.isFinite(percent)
  const value = known ? Math.max(0, Math.min(100, percent as number)) : 0

  return React.createElement('div', {
    className: 'edrv-progress' + (known ? '' : ' edrv-progress--indeterminate'),
    role: 'progressbar',
    'aria-label': label,
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': known ? Math.round(value) : undefined,
  }, React.createElement('div', {
    className: 'edrv-progress-value',
    style: known ? { width: value + '%' } : undefined,
  }))
}
