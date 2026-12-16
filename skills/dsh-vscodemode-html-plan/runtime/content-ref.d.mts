export const CONTENT_REF_MAX_LINES: number
export const CONTENT_REF_MAX_BYTES: number
export const CONTENT_REF_PAGE_BYTES: number

export interface ContentRefRequest {
  roots: readonly string[]
  src: string
  lines?: string
  section?: string
  as?: string
  maxLines?: number
  maxBytes?: number
}

export interface ContentRefSuccess {
  ok: true
  kind: 'code' | 'text'
  src: string
  content: string
  start: number
  end: number
  totalLines: number
  lineCount: number
  lang: string
  markdown: boolean
  section?: string
  sectionLevel?: number
  bytes: number
}

export interface ContentRefFailure {
  ok: false
  error: string
}

export type ContentRefResult = ContentRefSuccess | ContentRefFailure

export function resolveContentRef(options: ContentRefRequest): ContentRefResult
