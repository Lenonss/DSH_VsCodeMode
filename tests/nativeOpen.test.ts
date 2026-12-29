/**
 * dsh-vscode-mode 共享「原生打开范围」纯函数测试：
 * 后缀解析 / 命中判定 / 默认集决策（csv/tsv 刻意不含，同 avif 例外先例）。
 * 作者 ddj 2026年09月22号
 */
import { describe, expect, it } from 'vitest'
import {
  BLIND_EXT,
  DEFAULT_NATIVE_CSV,
  DEFAULT_NATIVE_EXT,
  OFFICE_EXT,
  cleanNativeCsv,
  inNativeOpen,
  parseExtCsv,
  suffixOf,
} from '../src/shared/nativeOpen.js'

describe('suffixOf', () => {
  it('双分隔符/大小写/无后缀/隐藏文件', () => {
    expect(suffixOf('a/b/c.DOCX')).toBe('docx')
    expect(suffixOf('a\\b\\c.tar.gz')).toBe('gz')
    expect(suffixOf('README')).toBe('')
    expect(suffixOf('.gitignore')).toBe('')
    expect(suffixOf(undefined)).toBe('')
  })
})

describe('parseExtCsv', () => {
  it('逗号分隔、去空白去点小写、空段丢弃', () => {
    expect([...parseExtCsv(' doc, .XLSX ,,md')].sort()).toEqual(['doc', 'md', 'xlsx'])
  })

  it('非法输入（非字符串/空串）→ 空集合不抛错', () => {
    expect(parseExtCsv(undefined).size).toBe(0)
    expect(parseExtCsv(null).size).toBe(0)
    expect(parseExtCsv('  ').size).toBe(0)
    expect(parseExtCsv(123 as unknown).size).toBe(0)
  })
})

describe('inNativeOpen', () => {
  it('命中/未命中/无后缀', () => {
    const set = parseExtCsv('doc,md')
    expect(inNativeOpen('report.doc', set)).toBe(true)
    expect(inNativeOpen('C:\\x\\NOTES.MD', set)).toBe(true)
    expect(inNativeOpen('report.docx', set)).toBe(false)
    expect(inNativeOpen('Makefile', set)).toBe(false)
  })
})

describe('默认范围（决策固化）', () => {
  it('默认集 = 让位清单并集，且 csv/tsv 刻意不含（可编辑性优先，需显式配置才让位）', () => {
    expect(DEFAULT_NATIVE_EXT).toEqual([...OFFICE_EXT, ...BLIND_EXT])
    expect(DEFAULT_NATIVE_EXT).not.toContain('csv')
    expect(DEFAULT_NATIVE_EXT).not.toContain('tsv')
    expect(DEFAULT_NATIVE_EXT).not.toContain('avif')
    expect(DEFAULT_NATIVE_EXT).toContain('doc')
    expect(DEFAULT_NATIVE_EXT).toContain('xlsx')
    expect(DEFAULT_NATIVE_CSV).toBe(DEFAULT_NATIVE_EXT.join(','))
  })

  it('设置串往返：DEFAULT → parse 后逐项命中', () => {
    const set = parseExtCsv(DEFAULT_NATIVE_CSV)
    for (const ext of ['docx', 'zip', 'avi', 'sqlite']) {
      expect(inNativeOpen('x.' + ext, set), ext).toBe(true)
    }
  })

  it('已支持的音视频不在默认让位清单，仍保留未支持容器', () => {
    for (const ext of ['mp4', 'mov', 'webm', 'm4v', 'mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus']) {
      expect(BLIND_EXT, ext).not.toContain(ext)
      expect(DEFAULT_NATIVE_EXT, ext).not.toContain(ext)
    }
    for (const ext of ['avi', 'mkv', 'flv', 'wmv', 'wma']) expect(BLIND_EXT).toContain(ext)
  })

  it('旧原生预览设置会清理已支持音视频并保留其它后缀', () => {
    expect(cleanNativeCsv('docx,mp4,wav,mp3,zip,avi,csv,docx')).toBe('docx,zip,avi,csv')
    expect(cleanNativeCsv('.MP3, .MP4 ,docx')).toBe('docx')
    expect(cleanNativeCsv('wav,mp4')).toBe('')
    expect(cleanNativeCsv('')).toBe(DEFAULT_NATIVE_CSV)
    expect(cleanNativeCsv(undefined)).toBe(DEFAULT_NATIVE_CSV)
  })

  it('插件支持的音视频即使出现在原生集合里也不命中', () => {
    const set = parseExtCsv('wav,mp4,avi,doc')
    expect(inNativeOpen('x.wav', set)).toBe(false)
    expect(inNativeOpen('x.mp4', set)).toBe(false)
    expect(inNativeOpen('x.avi', set)).toBe(true)
    expect(inNativeOpen('x.doc', set)).toBe(true)
  })
})
