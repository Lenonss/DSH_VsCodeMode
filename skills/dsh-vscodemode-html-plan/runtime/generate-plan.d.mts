export interface PlanSpecIssue {
  path: string
  message: string
}

export interface PlanSpecRenderOptions {
  cwd?: string
  refBytes?: { used: number }
}

export function validatePlanSpec(input: unknown): { ok: boolean; errors: PlanSpecIssue[] }

export function renderSpecBody(
  spec: Record<string, unknown>,
  options?: PlanSpecRenderOptions,
): { title: string; header: string; main: string }

export function renderSpecPage(spec: Record<string, unknown>, options?: PlanSpecRenderOptions): string

export function specToMarkdown(spec: Record<string, unknown>): string
