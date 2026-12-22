/**
 * dsh-vscode-mode client — 输入框顶部技能选择器。
 * 经会话级 conversation.input.overlay 挂在输入卡片顶部；列表只读取当前会话真实技能目录，
 * 选中后调用宿主桥接写入 `/名称 `，不自动发送。
 * 作者 ddj 2026年12月21号
 */
import React from 'react'
import { createPortal } from 'react-dom'
import '../styles/skillPicker.css'
import { IconAlert, IconClose, IconRuleFile } from '../rules/icons.js'
import type { PickerSkill, SkillPickerHost } from '../skillPickerHost.js'

export interface SkillPickerProps {
  host: SkillPickerHost
  sessionId?: string
  /** 行内形态：新会话首屏放在工作区与模式那一行，不再绝对定位到卡片顶部。 */
  placement?: 'hero-row'
}

interface PopupPosition {
  left: number
  top?: number
  bottom?: number
  width: number
  maxHeight: number
}

const SOURCE_LABEL: Record<string, string> = {
  'project-dsh': '工作区',
  'project-agents': '工作区',
  'user-dsh': '全局',
  'user-agents': '全局',
  custom: '自定义',
  bundled: '内置',
  runtime: '运行时',
  filesystem: '原生',
  'dsh-vscodemode': '内置',
}

/**
 * 把焦点还给可见输入框里的官方富文本编辑区。
 * @author ddj 2026年12月21号
 * @returns 无
 */
function focusComposer(): void {
  const seats = Array.from(document.querySelectorAll('[data-composer-seat]'))
  for (const seat of seats.reverse()) {
    const rect = seat.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    const editable = seat.querySelector<HTMLElement>('[contenteditable="true"], [role="textbox"]')
    if (editable) {
      editable.focus()
      return
    }
  }
}

/**
 * 读取当前会话可用技能；打开时刷新，失败保留错误信息供重试。
 * @author ddj 2026年12月21号
 * @param host 宿主桥接
 * @param sessionId 当前会话
 * @returns 技能列表与错误
 */
async function loadPickerSkills(host: SkillPickerHost, sessionId: string): Promise<{ skills: PickerSkill[]; error: string }> {
  try {
    const res = await host.listSkills(sessionId)
    if (!res.ok || !res.skills) return { skills: [], error: res.error ?? '读取技能列表失败' }
    return { skills: res.skills.filter((item) => item.name.trim() !== ''), error: '' }
  } catch (cause) {
    return { skills: [], error: '读取技能列表异常：' + String(cause) }
  }
}

/**
 * 计算弹层位置：默认在按钮下方，下方空间不足且上方更宽裕时改到上方。
 * @author ddj 2026年12月21号
 * @param anchor 触发按钮
 * @returns 固定定位参数
 */
function popupPositionOf(anchor: HTMLElement): PopupPosition {
  const rect = anchor.getBoundingClientRect()
  const width = Math.min(400, window.innerWidth - 24)
  const left = Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - width - 12))
  const below = window.innerHeight - rect.bottom - 20
  const above = rect.top - 20
  const belowTop = rect.bottom + 8
  const aboveMax = Math.min(420, above)
  if (below >= 240 || below >= above) {
    return { left, top: belowTop, width, maxHeight: Math.max(160, Math.min(420, below)) }
  }
  return { left, bottom: Math.max(12, window.innerHeight - rect.top + 8), width, maxHeight: Math.max(160, aboveMax) }
}

/**
 * 技能选择器：触发按钮 + 搜索/键盘可操作的技能列表。
 * @author ddj 2026年12月21号
 * @param props 宿主桥接与当前会话
 * @returns 触发按钮及可选弹层
 */
export function SkillPicker(props: SkillPickerProps): React.ReactElement | null {
  const { host, sessionId, placement } = props
  const [open, setOpen] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const [skills, setSkills] = React.useState<PickerSkill[]>([])
  const [query, setQuery] = React.useState('')
  const [active, setActive] = React.useState(0)
  const [error, setError] = React.useState('')
  const [inserting, setInserting] = React.useState(false)
  const [position, setPosition] = React.useState<PopupPosition>({ left: 12, top: 12, width: 400, maxHeight: 420 })
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)
  const panelRef = React.useRef<HTMLDivElement | null>(null)
  const searchRef = React.useRef<HTMLInputElement | null>(null)
  const requestRef = React.useRef(0)
  const mountedRef = React.useRef(true)

  React.useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const visible = React.useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (needle === '') return skills
    return skills.filter((item) => (item.name + ' ' + item.description).toLowerCase().includes(needle))
  }, [skills, query])

  const refresh = React.useCallback(async (): Promise<void> => {
    if (!sessionId) return
    const token = ++requestRef.current
    setLoading(true)
    setError('')
    const loaded = await loadPickerSkills(host, sessionId)
    if (!mountedRef.current || token !== requestRef.current) return
    setSkills(loaded.skills)
    setError(loaded.error)
    setActive(0)
    setLoading(false)
  }, [host, sessionId])

  const close = React.useCallback((focusTrigger = false): void => {
    setOpen(false)
    setQuery('')
    setError('')
    if (focusTrigger) window.requestAnimationFrame(() => triggerRef.current?.focus())
  }, [])

  React.useEffect(() => {
    if (!open) return
    const place = (): void => {
      if (triggerRef.current) setPosition(popupPositionOf(triggerRef.current))
    }
    place()
    const frame = window.requestAnimationFrame(() => searchRef.current?.focus())
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null
      if (target && (panelRef.current?.contains(target) || triggerRef.current?.contains(target))) return
      close(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(true)
      }
    }
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKey)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close])

  React.useEffect(() => {
    if (!open || active < 0) return
    const node = panelRef.current?.querySelector<HTMLElement>('[data-skill-index="' + active + '"]')
    node?.scrollIntoView({ block: 'nearest' })
  }, [active, open, visible.length])

  if (!sessionId) return null
  const toggle = (): void => {
    if (open) { close(false); return }
    setOpen(true)
    setQuery('')
    setActive(0)
    void refresh()
  }
  const choose = async (skill: PickerSkill | undefined): Promise<void> => {
    if (!skill || inserting) return
    setInserting(true)
    setError('')
    const res = await host.insertSkill(sessionId, skill.name)
    if (!mountedRef.current) return
    setInserting(false)
    if (!res.ok) {
      setError(res.message ?? '写入输入框失败，请手动输入 /' + skill.name)
      return
    }
    setOpen(false)
    setQuery('')
    host.notify('已写入技能 /' + skill.name + '，继续输入后发送')
    window.requestAnimationFrame(focusComposer)
  }
  const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (visible.length > 0) setActive((index) => (index + 1) % visible.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (visible.length > 0) setActive((index) => (index - 1 + visible.length) % visible.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      void choose(visible[active])
    }
  }

  const popup = open ? createPortal(
    <div {...{ 'data-edrv-view': '1' }} ref={panelRef} className="edrv-skill-pop" role="dialog" aria-label="选择技能" style={{ left: position.left, top: position.top, bottom: position.bottom, width: position.width, maxHeight: position.maxHeight }}>
      <div className="edrv-skill-pop-head">
        <div className="edrv-skill-search">
          <IconRuleFile size={14} />
          <input
            ref={searchRef} value={query} placeholder="搜索技能名称或描述" aria-label="搜索技能"
            aria-controls="edrv-skill-listbox" aria-activedescendant={visible[active] ? 'edrv-skill-opt-' + visible[active].name : undefined}
            onChange={(event) => { setQuery(event.target.value); setActive(0) }} onKeyDown={onSearchKey}
          />
          {query !== '' && <button type="button" className="edrv-skill-iconbtn" aria-label="清空搜索" onClick={() => { setQuery(''); setActive(0); searchRef.current?.focus() }}><IconClose size={12} /></button>}
        </div>
        <button type="button" className="edrv-skill-iconbtn" title="关闭" aria-label="关闭技能列表" onClick={() => close(true)}><IconClose size={14} /></button>
      </div>
      <div className="edrv-skill-pop-body" id="edrv-skill-listbox" role="listbox" aria-label="当前会话可用技能">
        {loading && <div className="edrv-skill-pop-state">正在读取当前会话的技能…</div>}
        {!loading && error !== '' && (
          <div className="edrv-skill-pop-state error" role="alert">
            <IconAlert size={16} />
            <span>{error}</span>
            <button type="button" className="edrv-skill-retry" onClick={() => { void refresh() }}>重试</button>
          </div>
        )}
        {!loading && error === '' && skills.length === 0 && <div className="edrv-skill-pop-state">当前会话没有可用的技能。可到「设置 → Agent 配置 → Skill」新建或启用。</div>}
        {!loading && error === '' && skills.length > 0 && visible.length === 0 && <div className="edrv-skill-pop-state">没有匹配「{query.trim()}」的技能</div>}
        {!loading && error === '' && visible.map((skill, index) => (
          <button
            key={skill.name} id={'edrv-skill-opt-' + skill.name} data-skill-index={index} type="button" role="option"
            aria-selected={index === active} className={'edrv-skill-option' + (index === active ? ' active' : '')}
            disabled={inserting} onMouseEnter={() => setActive(index)} onClick={() => { void choose(skill) }}
          >
            <span className="edrv-skill-option-icon"><IconRuleFile size={15} /></span>
            <span className="edrv-skill-option-copy">
              <span className="edrv-skill-option-name">/{skill.name}<em>{SOURCE_LABEL[skill.source ?? ''] ?? '技能'}</em>{!skill.modelInvocable && <small>仅手动调用</small>}</span>
              <span className="edrv-skill-option-desc">{skill.description || '暂无描述'}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="edrv-skill-pop-foot"><span>↑↓ 选择 · Enter 写入 · Esc 关闭</span><span>不会自动发送</span></div>
    </div>, document.body) : null

  return (
    <>
      <div className={'edrv-skill-top' + (placement === 'hero-row' ? ' edrv-skill-row' : '')} onMouseDown={(event) => event.stopPropagation()}>
        <button
          ref={triggerRef} type="button" className={'edrv-skill-trigger' + (open ? ' open' : '')}
          title="选择技能并写入输入框（/名称）" aria-haspopup="listbox" aria-expanded={open}
          onClick={(event) => { event.stopPropagation(); toggle() }}
        >
          <IconRuleFile size={13} />
          <span>技能</span>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.7l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
      {popup}
    </>
  )
}
