export interface ResultSpecIssue {
  path: string
  message: string
}

export interface ResultSpecRenderOptions {
  cwd?: string
  refBytes?: { used: number }
  nonce?: string
  pagePath?: string
}

export function checkResultSpec(input: unknown): { ok: boolean; errors: ResultSpecIssue[] }

export function resultErrorText(errors: readonly ResultSpecIssue[]): string

export function renderResultPage(spec: Record<string, unknown>, options?: ResultSpecRenderOptions): string
