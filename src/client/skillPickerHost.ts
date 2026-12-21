/**
 * dsh-vscode-mode client — 输入框技能选择器与宿主能力的桥接契约。
 * 选择器只消费当前会话的真实技能目录，并通过官方输入通道写入草稿。
 * 作者 ddj 2026年12月21号
 */

/** 当前会话可见的一条可调用技能。 */
export interface PickerSkill {
  name: string
  description: string
  modelInvocable: boolean
  /** DSH 技能来源标签（如 user-dsh / project-dsh / bundled）；未知时为空。 */
  source?: string
}

/** 选择器可用的宿主能力。 */
export interface SkillPickerHost {
  /** 读取当前会话的真实技能目录（由 DSH remote.skills.list 提供）。 */
  listSkills(sessionId: string): Promise<{ ok: boolean; skills?: PickerSkill[]; error?: string }>
  /** 通过官方输入框通道插入 `/名称 `，不自动发送。 */
  insertSkill(sessionId: string, name: string): Promise<{ ok: boolean; message?: string }>
  /** 轻提示。 */
  notify(text: string, error?: boolean): void
}
