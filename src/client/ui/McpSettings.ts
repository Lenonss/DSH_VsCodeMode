// @ts-nocheck
/**
 * dsh-vscode-mode client — VSCodeMode 设置区：通用 / 编辑器 / 集成 / Agent 配置 / 语言服务 / 诊断。
 * （快捷键统一由 DSH 官方快捷键机制管理：通用页只提供「打开官方快捷键配置」跳转入口。）
 * 「Agent 配置」内置 MCP / 规则 / AI 配置二级工具栏；MCP 只渲染官方连接器映射。
 * 「集成」内置系统集成 / SVN / 安装与更新二级工具栏，与 Agent 配置共用 SettingsSubTabs。
 * 作者 ddj 2026年08月22号 / 2026年08月26号 / 2026年08月27号 / 2026年11月30号 / 2026年12月18号
 */
import React from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { SettingRow, SettingGroup, SettingNotice } from './SettingsUi.js'
import { rpc } from '../rpc.js'
import '../styles/mcp.css'
import { availableOpeners, AUTO_OPEN_TOOL } from '../fileOpeners.js'
import { SettingsContext } from '../settingsContext.js'
import { openOfficialShortcuts } from '../shortcutsOfficial.js'
import { normalizeSidebarMinWidth, SIDEBAR_MIN_DEFAULT } from '../sidebarMin.js'
import { EDITOR_LIMIT_CEIL, EDITOR_LIMIT_DEFAULT, normalizeMaxOpenEditors } from '../../shared/editorLimit.js'
import { TORTOISE_DIR_DEFAULT } from '../../shared/svn.js'
import { DEFAULT_NATIVE_CSV, cleanNativeCsv } from '../../shared/nativeOpen.js'
import { LspSettings } from './LspSettings.js'
import { PerfSettings } from './PerfSettings.js'
import { IntegrationSettings } from './IntegrationSettings.js'
import { IntegrationTabs } from './IntegrationTabs.js'
import { ThinkingLevelSettings } from './ThinkingLevelSettings.js'
import { IconTabGeneral, IconTabEditor, IconTabIntegration, IconTabMcp, IconTabLanguage, IconTabDiag } from './icons.js'
import { UniverCacheSettings } from '../univer/UniverCacheSettings.js'
import { OfficialMcpPanel } from './OfficialMcpPanel.js'
import { AgentSettings } from './AgentSettings.js'


/** 通用设置的分组 id（页面按页签只渲染自己那几组）。 */
const GENERAL_GROUPS = ['fileopen', 'editor', 'native', 'interaction', 'capture', 'shortcuts', 'install', 'svn', 'integration']

/** 顶层页签：等宽图标条，顺序即展示顺序。 */
const SETTINGS_TABS = [
  { id: 'general', label: '通用', icon: IconTabGeneral },
  { id: 'editor', label: '编辑器', icon: IconTabEditor },
  { id: 'integrations', label: '集成', icon: IconTabIntegration },
  { id: 'agent', label: 'Agent 配置', icon: IconTabMcp },
  { id: 'language', label: '语言服务', icon: IconTabLanguage },
  { id: 'diag', label: '诊断', icon: IconTabDiag },
]

/** 通用设置：文件打开器 + 编辑器布局 + 交互开关 + 改动捕获 + 快捷键 + 安装更新 + SVN/系统集成。 */
function GeneralSettings({ registry, getShortcuts, groups = GENERAL_GROUPS }) {
  /** @author ddj 2026年11月30号 @param id 分组 id. @returns 该分组是否在本页渲染。 */
  const show = (id) => groups.includes(id)
  const [tool, setTool] = React.useState(AUTO_OPEN_TOOL)
  const [busyKey, setBusyKey] = React.useState('')
  const [error, setError] = React.useState('')
  const [devForm, setDevForm] = React.useState(null)
  const [devBusy, setDevBusy] = React.useState(false)
  const [devMessage, setDevMessage] = React.useState('')
  const [updateState, setUpdateState] = React.useState(null) // { current, latest, hasUpdate }
  const [updateBusy, setUpdateBusy] = React.useState(false)
  const [updateMessage, setUpdateMessage] = React.useState('')
  const [minW, setMinW] = React.useState(SIDEBAR_MIN_DEFAULT)
  const [minDraft, setMinDraft] = React.useState(null) // 输入草稿（null=跟随已保存值；blur/Enter 提交）
  const [limit, setLimit] = React.useState(EDITOR_LIMIT_DEFAULT)
  const [limitDraft, setLimitDraft] = React.useState(null) // 页签上限草稿（同上提交语义）
  const [nativeSaved, setNativeSaved] = React.useState(DEFAULT_NATIVE_CSV) // 原生打开范围已保存值
  const [nativeDraft, setNativeDraft] = React.useState(null) // 原生打开范围草稿（同上提交语义）
  const [refIntakeOn, setRefIntakeOn] = React.useState(true) // 引用接入（拖拽/粘贴/复制 → 引用 chip）
  const [searchReplaceOn, setSearchReplaceOn] = React.useState(true) // 搜索面板全局替换
  const [extWatchOn, setExtWatchOn] = React.useState(true) // 外部改动实时捕获（watch）
  const [extScanOn, setExtScanOn] = React.useState(true) // 外部改动补扫（启动对齐与定时）
  const [kbMessage, setKbMessage] = React.useState('') // 打开官方快捷键弹窗的失败说明（空 = 未失败）
  const settings = React.useContext(SettingsContext)
  const snapshot = settings?.getSnapshot?.()
  const loading = !snapshot || snapshot.status === 'loading'
  const unavailable = snapshot?.status === 'unavailable' || !settings
  const notReady = snapshot?.status !== 'ready'
  /** 全部控件共用的禁用判据（不含写入中：写入只锁当前那一行）。 */
  const fieldDisabled = loading || unavailable || notReady || snapshot?.writable === false
  React.useEffect(() => {
    const onChange = () => {
      const snap = settings?.getSnapshot?.()
      const next = snap?.value?.fileOpenTool
      if (typeof next === 'string') setTool(next)
      setMinW(normalizeSidebarMinWidth(snap?.value?.sidebarMinWidth))
      setLimit(normalizeMaxOpenEditors(snap?.value?.maxOpenEditors))
      const native = snap?.value?.nativeOpenExts
      setNativeSaved(cleanNativeCsv(native))
      setRefIntakeOn(snap?.value?.refIntake !== false)
      setSearchReplaceOn(snap?.value?.searchReplace !== false)
      setExtWatchOn(snap?.value?.externalWatch !== false)
      setExtScanOn(snap?.value?.externalScan !== false)
    }
    onChange()
    return settings?.subscribe?.(onChange)
  }, [settings])
  React.useEffect(() => {
    rpc('vscode.devFormGet', {}).then((result) => {
      if (result.ok) setDevForm(result.devForm)
    }).catch(() => { /* 开发形态查询失败静默 */ })
  }, [])
  const save = (value) => {
    setTool(value); setBusyKey('fileOpenTool'); setError('')
    if (!settings?.set) { setError('设置服务不可用'); setBusyKey(''); return }
    settings.set('fileOpenTool', value).catch((e) => setError(String(e))).finally(() => setBusyKey(''))
  }
  /** 提交侧边栏最小宽度（归一化夹取 180–560 后持久化）。 */
  const saveMinW = (raw) => {
    const next = normalizeSidebarMinWidth(raw)
    setMinW(next); setBusyKey('sidebarMinWidth'); setError('')
    if (!settings?.set) { setError('设置服务不可用'); setBusyKey(''); return }
    settings.set('sidebarMinWidth', next).catch((e) => setError(String(e))).finally(() => setBusyKey(''))
  }
  /** 结束输入（blur/Enter）时提交草稿。 */
  const commitMinW = () => {
    if (minDraft === null) return
    setMinDraft(null)
    saveMinW(minDraft)
  }
  /** 提交页签数量上限（归一化夹取 0–50 后持久化；0 = 不限制）。 */
  const saveLimit = (raw) => {
    const next = normalizeMaxOpenEditors(raw)
    setLimit(next); setBusyKey('maxOpenEditors'); setError('')
    if (!settings?.set) { setError('设置服务不可用'); setBusyKey(''); return }
    settings.set('maxOpenEditors', next).catch((e) => setError(String(e))).finally(() => setBusyKey(''))
  }
  /** 结束输入（blur/Enter）时提交页签上限草稿。 */
  const commitLimit = () => {
    if (limitDraft === null) return
    setLimitDraft(null)
    saveLimit(limitDraft)
  }
  /** 提交原生打开范围（清理插件已支持音视频后缀；空串回落默认让位清单后持久化）。 */
  const saveNative = (raw) => {
    const next = cleanNativeCsv(raw)
    setNativeSaved(next); setNativeDraft(null); setBusyKey('nativeOpenExts'); setError('')
    if (!settings?.set) { setError('设置服务不可用'); setBusyKey(''); return }
    settings.set('nativeOpenExts', next).catch((e) => setError(String(e))).finally(() => setBusyKey(''))
  }
  /** 结束输入（blur/Enter）时提交原生打开范围草稿。 */
  const commitNative = () => {
    if (nativeDraft === null) return
    saveNative(nativeDraft)
  }
  /**
   * 提交布尔开关（引用接入 / 搜索替换）。
   * @author ddj 2026年11月15号
   * @param key 设置字段名
   * @param value 新值（true/false）
   * @param apply 乐观写入本地状态的函数（失败时用 !value 回滚）
   * @returns 无（失败经 error 状态提示）
   * @sideEffects 写设置文档；客户端特性读取由 index.ts 的设置桥同拍推送
   */
  const saveToggle = (key, value, apply) => {
    apply(value)
    setBusyKey(key)
    setError('')
    if (!settings?.set) {
      setError('设置服务不可用')
      apply(!value)
      setBusyKey('')
      return
    }
    settings.set(key, value).catch((e) => {
      setError(String(e))
      apply(!value)
    }).finally(() => setBusyKey(''))
  }
  const closeDevForm = () => {
    if (!window.confirm('关闭开发形态：插件将切换为正式版安装（版本依赖 + 删除工作区链接），pnpm 装配后需重启 DSH 生效。确认关闭？')) return
    setDevBusy(true)
    setDevMessage('')
    rpc('vscode.devFormSet', { enabled: false }).then((result) => {
      if (!result.ok) { setDevMessage('关闭失败：' + String(result.error)); return }
      setDevForm(result.devForm)
      setDevMessage(result.restart ? '已切换为正式版，重启 DSH 后生效。' : '已关闭开发形态。')
    }).catch((e) => setDevMessage('关闭失败：' + String(e))).finally(() => setDevBusy(false))
  }
  /** 检查 npm registry 是否有比当前版本更新的发布（结果落 updateState）。 */
  const runUpdateCheck = () => {
    setUpdateBusy(true)
    setUpdateMessage('')
    rpc('vscode.updateCheck', {}).then((result) => {
      if (!result.ok) { setUpdateMessage('检查失败：' + String(result.error)); return }
      setUpdateState({ current: result.current ?? '', latest: result.latest ?? '', hasUpdate: result.hasUpdate === true })
      setUpdateMessage(result.hasUpdate ? '发现新版本 v' + result.latest : '已是最新版本。')
    }).catch((e) => setUpdateMessage('检查失败：' + String(e))).finally(() => setUpdateBusy(false))
  }
  /** 触发官方 pluginManager「先删后装」自我更新（页面会断开，成功与否均不再回报本页）。 */
  const runSelfUpdate = () => {
    const target = updateState?.latest ?? ''
    if (!window.confirm('更新到 v' + target + '：更新中插件会先卸载再安装，页面将短暂断开，完成后请刷新页面或重启 DSH。\n注意：若安装失败（如断网），插件会保持未安装状态，可在官方插件管理页重新安装恢复。确认更新？')) return
    setUpdateBusy(true)
    setUpdateMessage('')
    rpc('vscode.updateSelf', {}).then((result) => {
      if (!result.ok) { setUpdateMessage('更新失败：' + String(result.error)); setUpdateBusy(false); return }
      setUpdateMessage('更新已开始，页面即将断开；完成后请刷新页面或重启 DSH。')
    }).catch((e) => { setUpdateMessage('更新失败：' + String(e)); setUpdateBusy(false) })
  }
  /**
   * 唤起官方快捷键弹窗（键位统一归官方机制；入口不可用时展示手动打开方式）。
   * @author ddj 2026年09月28号
   */
  const openShortcuts = () => {
    const probe = typeof getShortcuts === 'function' ? getShortcuts : () => null
    setKbMessage(openOfficialShortcuts(probe()))
  }
  const options = [{ id: AUTO_OPEN_TOOL, label: '自动选择', description: '按当前已注册工具自动选择' }, ...availableOpeners(registry).map((item) => ({ id: item.id, label: item.label, description: item.description }))]
  const currentOption = options.some((item) => item.id === tool) ? tool : AUTO_OPEN_TOOL
  const devFormRow = devForm?.enabled ? React.createElement('div', { className: 'vsm-general-row' },
    React.createElement('span', null, '开发形态', React.createElement('small', { className: 'vsm-devform-note' }, '工作区链接安装：' + devForm.path)),
    React.createElement('div', { className: 'vsm-devform-actions' },
      devMessage && React.createElement('small', { className: 'vsm-devform-msg' }, devMessage),
      React.createElement('button', { className: 'vsm-devform-close', disabled: devBusy, onClick: closeDevForm }, devBusy ? '切换中…' : '关闭开发形态'),
    ),
  ) : null
  const updateRow = React.createElement('div', { className: 'vsm-general-row' },
    React.createElement('span', null, '插件更新',
      React.createElement('small', { className: 'vsm-devform-note' },
        '当前版本 v' + (updateState?.current ?? '') + (devForm?.enabled ? '；开发形态下请走工作区同步流程' : ''))),
    React.createElement('div', { className: 'vsm-devform-actions' },
      updateMessage && React.createElement('small', { className: 'vsm-devform-msg' }, updateMessage),
      updateState?.hasUpdate
        ? React.createElement('button', { disabled: updateBusy || devForm?.enabled === true, onClick: runSelfUpdate, title: devForm?.enabled ? '开发形态下请走工作区同步流程' : undefined }, updateBusy ? '更新中…' : '更新到 v' + (updateState.latest ?? ''))
        : React.createElement('button', { disabled: updateBusy || devForm?.enabled === true, onClick: runUpdateCheck, title: devForm?.enabled ? '开发形态下请走工作区同步流程' : undefined }, updateBusy ? '检查中…' : '检查更新'),
    ),
  )
  return React.createElement('section', { className: 'vsm-general-page' },

    unavailable && React.createElement('div', { className: 'vsm-mcp-error vsm-mcp-banner' }, '设置服务暂不可用，当前使用自动选择。'),
    error && React.createElement('div', { className: 'vsm-mcp-error vsm-mcp-banner' }, error),
    show('fileopen') && React.createElement(SettingGroup, {
      title: '文件打开',
      description: '对话里的文件链接点开时用哪个工具打开。',
    }, React.createElement(SettingRow, {
      label: '文件链接使用工具',
      description: '「自动选择」按当前已注册的工具挑一个；也可以固定到某个编辑器。',
    }, React.createElement('select', {
      className: 'vsm-select',
      value: currentOption,
      disabled: fieldDisabled || busyKey === 'fileOpenTool',
      onChange: (event) => save(event.target.value),
    }, options.map((item) => React.createElement('option', { key: item.id, value: item.id, title: item.description ?? item.label }, item.label))))),
    show('editor') && React.createElement(SettingGroup, {
      title: '编辑器布局',
      description: '侧栏宽度与打开的页签上限。',
    },
      React.createElement(SettingRow, { label: '侧边栏最小宽度', kind: 'numeric', description: '180–560 px；拖窄到这个宽度以下时侧栏自动收起。' },
        React.createElement(Input, {
          type: 'number', min: 180, max: 560, step: 10,
          value: minDraft ?? minW,
          disabled: fieldDisabled || busyKey === 'sidebarMinWidth',
          title: '180–560 px；拖拽侧边栏低于该宽度时自动隐藏',
          onChange: (event) => setMinDraft(event.target.value),
          onBlur: commitMinW,
          onKeyDown: (event) => { if (event.key === 'Enter') commitMinW() },
        })),
      React.createElement(SettingRow, { label: '页签数量上限', kind: 'numeric', description: '0 表示不限制；超限时关掉最久没用的页签，固定页签除外。' },
        React.createElement(Input, {
          type: 'number', min: 0, max: EDITOR_LIMIT_CEIL, step: 1,
          value: limitDraft ?? limit,
          disabled: fieldDisabled || busyKey === 'maxOpenEditors',
          title: '0 = 不限制；超出上限时自动关闭最久未使用的页签（固定页签不受影响）',
          onChange: (event) => setLimitDraft(event.target.value),
          onBlur: commitLimit,
          onKeyDown: (event) => { if (event.key === 'Enter') commitLimit() },
        }))),
    show('native') && React.createElement(SettingGroup, {
      title: '原生预览',
      description: '这些后缀在文件树里点开时走 DSH 官方预览，而不是编辑器。',
    }, React.createElement(SettingRow, { label: '原生预览文件类型', kind: 'long', description: '后缀以逗号分隔；留空恢复默认 Office 与二进制类型，CSV、TSV 需显式加入。' },
      React.createElement(Input, {
        type: 'text',
        value: nativeDraft ?? nativeSaved,
        disabled: fieldDisabled || busyKey === 'nativeOpenExts',
        title: '逗号分隔后缀（如 doc,xlsx）：文件树点击命中时用 DSH 官方预览原生打开；留空 = 默认让位清单（Office + 不可预览二进制）',
        placeholder: 'doc,xlsx,…（留空恢复默认）',
        onChange: (event) => setNativeDraft(event.target.value),
        onBlur: commitNative,
        onKeyDown: (event) => { if (event.key === 'Enter') commitNative() },
      }))),
    show('interaction') && React.createElement(SettingGroup, {
      title: '交互',
      description: '拖拽、复制、粘贴与搜索面板的额外能力，关掉即回到 DSH 原生行为。',
    },
      React.createElement(SettingRow, { label: '引用接入', kind: 'switch', description: '拖入的文件、复制的行选区、粘贴的文件会落成对话引用 chip。' },
        React.createElement('input', {
          type: 'checkbox', checked: refIntakeOn,
          disabled: fieldDisabled || busyKey === 'refIntake',
          onChange: (event) => saveToggle('refIntake', event.target.checked, setRefIntakeOn),
        })),
      React.createElement(SettingRow, { label: '搜索替换', kind: 'switch', description: '搜索面板显示替换入口：先预览命中，再确认写盘。' },
        React.createElement('input', {
          type: 'checkbox', checked: searchReplaceOn,
          disabled: fieldDisabled || busyKey === 'searchReplace',
          onChange: (event) => saveToggle('searchReplace', event.target.checked, setSearchReplaceOn),
        }))),
    show('capture') && React.createElement(SettingGroup, {
      title: '改动捕获',
      description: 'AI 改了文件之后，编辑器窗口怎么跟上磁盘。',
    },
      React.createElement(SettingRow, { label: '实时跟随', kind: 'switch', description: '只跟随 AI 文件工具动过的文件；没被 AI 动过的文件不产生记录。' },
        React.createElement('input', {
          type: 'checkbox', checked: extWatchOn,
          disabled: fieldDisabled || busyKey === 'externalWatch',
          onChange: (event) => saveToggle('externalWatch', event.target.checked, setExtWatchOn),
        })),
      React.createElement(SettingRow, { label: '定期校准', kind: 'switch', description: '启动时与每 10 分钟把开窗文件和磁盘对齐一次，补齐漏掉的监听事件。' },
        React.createElement('input', {
          type: 'checkbox', checked: extScanOn,
          disabled: fieldDisabled || busyKey === 'externalScan',
          onChange: (event) => saveToggle('externalScan', event.target.checked, setExtScanOn),
        }))),
    show('shortcuts') && React.createElement(SettingGroup, {
      title: '快捷键',
      description: '键位统一由 DSH 官方快捷键机制管理，这里只通往那个面板。',
    }, React.createElement(SettingRow, { label: '键位配置', description: '录键、冲突检查与恢复默认都在官方面板里。' },
      React.createElement(Button, { variant: 'outline', size: 'sm', onClick: openShortcuts }, '配置快捷键')),
      kbMessage && React.createElement('small', { className: 'vsm-devform-msg' }, kbMessage)),
    show('install') && React.createElement(SettingGroup, {
      title: '安装与更新',
      description: '当前安装形态与版本来源。',
    }, devFormRow, updateRow),
    show('svn') && React.createElement(SvnSettingsSection, null),
    show('integration') && React.createElement(IntegrationSettings, null),
  )
}

/** 检测快照 → 一行状态文案（未检测/未检出/能力可用性）。 */
function svnStatusText(info) {
  if (!info) return '未检测（打开编辑器后自动检测）'
  if (!info.managed) return '当前工作区不受 SVN 管理（SVN 入口隐藏）'
  const parts = [info.svnCli ? 'svn CLI 可用' : 'svn CLI 不可用（更新不可用）']
  parts.push(info.tortoise ? 'TortoiseSVN 可用' : 'TortoiseSVN 不可用（仅 Windows）')
  return '受 SVN 管理 · ' + parts.join(' · ')
}

/**
 * SVN 设置节：路径覆盖 + 检测状态行。
 * 写入经 SettingsContext（namespace dsh-vscode-mode）；状态经 svn.status 直测（force），
 * 并监听 edrv:svn-status 事件跟随编辑器侧重测结果刷新。
 * @author ddj 2026年09月16号
 */
function SvnSettingsSection() {
  const settings = React.useContext(SettingsContext)
  const snapshot = settings?.getSnapshot?.()
  const loading = !snapshot || snapshot.status === 'loading'
  const unavailable = snapshot?.status === 'unavailable' || !settings
  const notReady = snapshot?.status !== 'ready'
  const [svnPath, setSvnPath] = React.useState('')
  const [svnDraft, setSvnDraft] = React.useState(null)
  const [tortoisePath, setTortoisePath] = React.useState('')
  const [tortoiseDraft, setTortoiseDraft] = React.useState(null)
  const [readOnly, setReadOnly] = React.useState(false)
  const [scale, setScale] = React.useState(1)
  const [autoAdd, setAutoAdd] = React.useState(true)
  const [autoDelete, setAutoDelete] = React.useState(true)
  const [commitStyle, setCommitStyle] = React.useState('plain')
  const [svnInfo, setSvnInfo] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  React.useEffect(() => {
    const onChange = () => {
      const snap = settings?.getSnapshot?.()
      setSvnPath(typeof snap?.value?.svnPath === 'string' ? snap.value.svnPath : '')
      setTortoisePath(typeof snap?.value?.tortoisePath === 'string' ? snap.value.tortoisePath : '')
      setReadOnly(snap?.value?.svnReadOnly === true)
      setScale(typeof snap?.value?.svnCommandTimeoutScale === 'number' ? snap.value.svnCommandTimeoutScale : 1)
      setAutoAdd(snap?.value?.svnAutoAddUnversioned !== false)
      setAutoDelete(snap?.value?.svnAutoDeleteMissing !== false)
      setCommitStyle(snap?.value?.aiCommitStyle === 'conventional' ? 'conventional' : 'plain')
    }
    onChange()
    return settings?.subscribe?.(onChange)
  }, [settings])
  const probe = React.useCallback(() => {
    rpc('svn.status', { force: true }).then((res) => {
      if (res.ok) { setSvnInfo(res); setError('') }
      else setSvnInfo(null)
    }).catch(() => setSvnInfo(null))
  }, [])
  React.useEffect(() => { probe() }, [probe])
  React.useEffect(() => {
    const onSvnStatus = () => probe()
    window.addEventListener('edrv:svn-status', onSvnStatus)
    return () => window.removeEventListener('edrv:svn-status', onSvnStatus)
  }, [probe])
  /** 提交路径字段（blur/Enter 共用；成功后强制重测反映新路径）。 */
  const savePath = (key, value, apply) => {
    setBusy(true); setError('')
    if (!settings?.set) { setError('设置服务不可用'); setBusy(false); return }
    settings.set(key, value).then(() => { apply(); probe() }).catch((e) => setError(String(e))).finally(() => setBusy(false))
  }
  const commitSvn = () => {
    if (svnDraft === null) return
    const next = svnDraft.trim()
    setSvnDraft(null)
    savePath('svnPath', next, () => setSvnPath(next))
  }
  const commitTortoise = () => {
    if (tortoiseDraft === null) return
    const next = tortoiseDraft.trim()
    setTortoiseDraft(null)
    savePath('tortoisePath', next, () => setTortoisePath(next))
  }
  /** 通用设置写入（布尔/数字/枚举；失败就地报错，不吞）。 */
  const saveValue = (key, value, apply) => {
    setBusy(true); setError('')
    if (!settings?.set) { setError('设置服务不可用'); setBusy(false); return }
    settings.set(key, value).then(() => { apply() }).catch((e) => setError(String(e))).finally(() => setBusy(false))
  }
  const disabled = loading || unavailable || notReady || busy || snapshot?.writable === false
  return React.createElement('section', { className: 'vsm-panel' },
    React.createElement('h3', { className: 'vsm-panel-title' }, 'SVN'),
    React.createElement('div', { className: 'vsm-panel-body' },
      React.createElement('div', { className: 'vsm-general-row' },
        React.createElement('span', null, '检测状态'),
        React.createElement('small', null, svnStatusText(svnInfo)),
        React.createElement('button', { className: 'vsm-primary vsm-small', disabled: busy, onClick: probe, title: '重新检测' }, '重测')),
      error && React.createElement('small', { className: 'vsm-mcp-error' }, error),
      React.createElement('label', { className: 'vsm-general-row' },
        React.createElement('span', null, 'svn 可执行路径'),
        React.createElement('input', {
          value: svnDraft ?? svnPath, placeholder: '空 = 使用 PATH 中的 svn', disabled,
          onChange: (event) => setSvnDraft(event.target.value),
          onBlur: commitSvn,
          onKeyDown: (event) => { if (event.key === 'Enter') commitSvn() },
        })),
      React.createElement('label', { className: 'vsm-general-row' },
        React.createElement('span', null, 'TortoiseSVN 目录'),
        React.createElement('input', {
          value: tortoiseDraft ?? tortoisePath, placeholder: TORTOISE_DIR_DEFAULT, disabled,
          onChange: (event) => setTortoiseDraft(event.target.value),
          onBlur: commitTortoise,
          onKeyDown: (event) => { if (event.key === 'Enter') commitTortoise() },
        })),
      React.createElement('label', { className: 'vsm-general-row' },
        React.createElement('span', null, '超时倍数'),
        React.createElement('input', {
          value: String(scale), placeholder: '1', disabled, title: 'SVN 命令超时倍数（0.2–20；仓库慢或工作副本大时调到 2–3）',
          onChange: (event) => {
            const next = Number(event.target.value)
            if (Number.isFinite(next)) setScale(next)
          },
          onBlur: () => saveValue('svnCommandTimeoutScale', Math.min(20, Math.max(0.2, scale)), () => {}),
        })),
      React.createElement('label', { className: 'vsm-general-row' },
        React.createElement('span', null, '只读模式'),
        React.createElement('input', {
          type: 'checkbox', checked: readOnly, disabled,
          title: '开启后拒绝全部写操作（提交/还原/更新/属性写入），只保留查看与比对',
          onChange: () => saveValue('svnReadOnly', !readOnly, () => setReadOnly(!readOnly)),
        })),
      React.createElement('label', { className: 'vsm-general-row' },
        React.createElement('span', null, '提交前自动加入'),
        React.createElement('input', {
          type: 'checkbox', checked: autoAdd, disabled,
          title: '提交时对勾选的未版本控制文件自动 svn add（关闭后这些文件会被跳过并在结果里列出）',
          onChange: () => saveValue('svnAutoAddUnversioned', !autoAdd, () => setAutoAdd(!autoAdd)),
        })),
      React.createElement('label', { className: 'vsm-general-row' },
        React.createElement('span', null, '提交前自动删除'),
        React.createElement('input', {
          type: 'checkbox', checked: autoDelete, disabled,
          title: '提交时对勾选的已删除文件自动 svn delete（关闭后这些文件会被跳过并在结果里列出）',
          onChange: () => saveValue('svnAutoDeleteMissing', !autoDelete, () => setAutoDelete(!autoDelete)),
        })),
      React.createElement('label', { className: 'vsm-general-row' },
        React.createElement('span', null, 'AI 提交信息风格'),
        React.createElement('select', {
          value: commitStyle, disabled,
          title: 'plain = 中文「<模块>：<标题>」；conventional = type(scope): subject',
          onChange: (event) => {
            const next = event.target.value === 'conventional' ? 'conventional' : 'plain'
            saveValue('aiCommitStyle', next, () => setCommitStyle(next))
          },
        },
          React.createElement('option', { value: 'plain' }, '中文模板'),
          React.createElement('option', { value: 'conventional' }, 'Conventional Commits'))),
    ),
  )
}

/** @public @author ddj 2026年10月08号 / 2026年11月30号 / 2026年12月18号 / 2026年12月31号 @param props Settings integrations. @returns 设置页六个页签；集成分系统集成、SVN 与安装更新，Agent 配置分 MCP、规则、Skill 与 AI 配置。 */
export function McpSettings(props) {
  const openerRegistry = props?.openerRegistry ?? { list: () => [] }
  const getShortcuts = props?.getShortcuts ?? (() => null)
  // 接管结论由 host 的 mcp.official 给：先按缓存值渲染，闸门解析完再刷新一次。
  const readOfficial = () => props?.getOfficial?.() ?? { official: true, version: '', pending: false }
  const [official, setOfficial] = React.useState(readOfficial)
  React.useEffect(() => {
    setOfficial(readOfficial())
    return props?.onOfficialChange?.(() => setOfficial(readOfficial()))
  }, [])
  const [tab, setTab] = React.useState('general')
  let body
  if (tab === 'general') body = React.createElement(React.Fragment, null,
    React.createElement(SettingGroup, {
      title: '思考强度',
      description: '按新消息定下限、每步工具形态做微调，只使用低/中/高三档；配置即时生效，不用重启。',
    }, React.createElement(ThinkingLevelSettings, null)),
    React.createElement(GeneralSettings, { registry: openerRegistry, getShortcuts, groups: ['fileopen', 'shortcuts'] }))
  else if (tab === 'editor') body = React.createElement(GeneralSettings, { registry: openerRegistry, getShortcuts, groups: ['editor', 'native', 'interaction', 'capture'] })
  else if (tab === 'integrations') body = React.createElement(IntegrationTabs, {
    system: React.createElement(IntegrationSettings, null),
    svn: React.createElement(SvnSettingsSection, null),
    install: React.createElement(GeneralSettings, { registry: openerRegistry, getShortcuts, groups: ['install'] }),
  })
  else if (tab === 'agent') body = React.createElement(AgentSettings, {
    mcp: officialBody(props, official),
    currentWorkspacePath: props?.getCurrentWorkspacePath?.() ?? null,
  })
  else if (tab === 'language') body = React.createElement(LspSettings, null)
  else body = React.createElement(React.Fragment, null,
    React.createElement(PerfSettings, null),
    React.createElement(UniverCacheSettings, { getSession: props?.getMcpSession ?? (() => undefined) }))
  return React.createElement('section', { className: 'vsm-mcp-page' + (tab === 'agent' || tab === 'integrations' ? ' has-subtabs' : '') },
    React.createElement('header', { className: 'vsm-mcp-header' }, React.createElement('div', null, React.createElement('h2', null, 'VSCodeMode'), React.createElement('p', null, '编辑器偏好、Agent 能力与系统集成。'))),
    React.createElement('nav', { className: 'vsm-mcp-tabs', 'aria-label': 'VSCodeMode 设置分类' },
      SETTINGS_TABS.map((item) => React.createElement('button', {
        key: item.id,
        type: 'button',
        className: tab === item.id ? 'active' : '',
        'aria-current': tab === item.id ? 'page' : undefined,
        'aria-controls': 'vsm-settings-content',
        onClick: () => setTab(item.id),
      }, React.createElement(item.icon, { size: 13 }), React.createElement('span', null, item.label)))),
    React.createElement('div', { className: 'vsm-settings-content', id: 'vsm-settings-content' }, body),
  )
}

/**
 * MCP 页签内容：官方连接器映射面板；缺状态通道时退回手动路径说明，不留白屏。
 * @private @author ddj 2026年11月30号
 * @param props 设置页入参（含 openConnectors / officialStore / close）
 * @param official 接管视图
 * @returns 映射面板或降级说明
 */
function officialBody(props, official) {
  if (!props?.officialStore) {
    return React.createElement(SettingNotice, {
      message: 'MCP 已由官方连接器接管：请在左侧栏「插件」→「连接器」中配置（本页状态通道不可用）。',
    })
  }
  return React.createElement(OfficialMcpPanel, {
    version: official.version,
    store: props.officialStore,
    openConnectors: props.openConnectors ?? (() => false),
    closeSettings: props.close,
  })
}
