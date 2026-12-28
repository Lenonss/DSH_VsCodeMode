export interface PlanSpecIssue {
  path: string
  message: string
}

export interface PlanSpecRenderOptions {
  cwd?: string
  refBytes?: { used: number }
}

export { validatePlanSpec, specToMarkdown, submissionMarkdown } from './spec-markdown.mjs'

export function renderSpecBody(
  spec: Record<string, unknown>,
  options?: PlanSpecRenderOptions,
): { title: string; header: string; main: string }

export function renderSpecPage(spec: Record<string, unknown>, options?: PlanSpecRenderOptions): string
