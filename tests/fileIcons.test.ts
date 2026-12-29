/**
 * 文件图标分类与本地补充图标测试。
 * @author ddj 2026年12月29号
 */
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fileIconEl } from '../src/client/ui/icons.js'

const primitives = vi.hoisted(() => ({ classify: true, icon: true }))

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  IconFolderClose16: () => null,
  IconFolderOpen16: () => null,
  IconFolderOpenOutline16: () => null,
  IconRefreshOutline16: () => null,
  IconSearchOutline16: () => null,
  IconListPenOutline16: () => null,
  IconCodeOutline16: () => null,
  IconBranchOutline16: () => null,
  get classifyFileType() {
    if (!primitives.classify) return undefined
    return (name: string): string => {
      const ext = name.toLowerCase().split('.').pop() ?? ''
      if (ext === 'md' || ext === 'markdown' || ext === 'mdc') return 'markdown'
      if (ext === 'lua') return 'lua'
      if (ext === 'pdf') return 'pdf'
      return 'other'
    }
  },
  get FileTypeIcon() {
    if (!primitives.icon) return undefined
    return (props: { kind: string }) => React.createElement('span', { 'data-kind': props.kind })
  },
}))

function markupOf(el: React.ReactElement | null): string {
  return renderToStaticMarkup(React.createElement('div', null, el))
}

afterEach(() => {
  primitives.classify = true
  primitives.icon = true
})

describe('file icons for supported types', () => {
  it('gives every audio extension the local audio glyph', () => {
    for (const name of ['bgm.mp3', 'voice.WAV', 'sound.ogg', 'clip.m4a', 'hit.aac', 'music.flac', 'sfx.opus', 'C:\\Music\\Theme.MP3']) {
      expect(markupOf(fileIconEl(name))).toContain('edrv-file-icon-audio')
    }
  })

  it('gives model files the local cube glyph', () => {
    for (const name of ['hero.glb', 'WEAPON.FBX', 'scene.obj', 'dir/sub/model.OBJ']) {
      expect(markupOf(fileIconEl(name))).toContain('edrv-file-icon-model')
    }
  })

  it('gives univer containers and plain text files local glyphs', () => {
    expect(markupOf(fileIconEl('report.univer'))).toContain('edrv-file-icon-univer')
    for (const name of ['notes.txt', 'app.log', 'server.conf', 'C:\\tmp\\README.TXT']) {
      expect(markupOf(fileIconEl(name))).toContain('edrv-file-icon-text')
    }
  })

  it('maps ogv video and plugin text formats to official kinds', () => {
    expect(markupOf(fileIconEl('clip.ogv'))).toContain('data-kind="video"')
    expect(markupOf(fileIconEl('clip.MP4'))).toContain('data-kind="video"')
    expect(markupOf(fileIconEl('team-style.mdc'))).toContain('data-kind="markdown"')
    expect(markupOf(fileIconEl('my.code-snippets'))).toContain('data-kind="json"')
    expect(markupOf(fileIconEl('main.lua'))).toContain('data-kind="lua"')
  })

  it('keeps unknown and multi-dot archive names on the official other fallback', () => {
    expect(markupOf(fileIconEl('archive.bin'))).toContain('data-kind="other"')
    expect(markupOf(fileIconEl('archive.mp3.bak'))).toContain('data-kind="other"')
    expect(markupOf(fileIconEl('noext'))).toContain('data-kind="other"')
  })

  it('caches one element per resolved kind', () => {
    expect(fileIconEl('a.mp3')).toBe(fileIconEl('b.ogg'))
    expect(fileIconEl('a.glb')).toBe(fileIconEl('b.obj'))
    expect(fileIconEl('a.md')).toBe(fileIconEl('b.md'))
  })

  it('still renders local glyphs when official primitives are missing', () => {
    primitives.classify = false
    primitives.icon = false
    expect(markupOf(fileIconEl('bgm.mp3'))).toContain('edrv-file-icon-audio')
    expect(markupOf(fileIconEl('hero.glb'))).toContain('edrv-file-icon-model')
    expect(fileIconEl('README.md')).toBeNull()
  })
})
