export interface PlanSpecIssue {
  path: string
  message: string
}

export function validatePlanSpec(input: unknown): { ok: boolean; errors: PlanSpecIssue[] }

export function specToMarkdown(spec: Record<string, unknown>): string

export function submissionMarkdown(spec: Record<string, unknown>, slug: unknown): string

export function flowDsl(block: Record<string, unknown>): string

export function machineDsl(block: Record<string, unknown>): string

export function callsDsl(block: Record<string, unknown>): string

export function textOf(value: unknown, fallback?: string): string
