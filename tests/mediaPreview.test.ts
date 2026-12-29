/**
 * 音视频格式判定、媒体地址与 Range 区间计算测试。
 * @author ddj 2026年12月29号
 */
import { describe, expect, it } from 'vitest'
import {
  isMediaPath,
  MEDIA_RANGE_CHUNK,
  MEDIA_STREAM_PATH,
  mediaInfoOf,
  mediaLabelOf,
  mediaMimeOf,
  mediaUrlOf,
} from '../src/shared/mediaPreview.js'
import { binaryMimeOf } from '../src/shared/rpc.js'
import { byteRangeOf } from '../src/mediaStream.js'

describe('media format rules', () => {
  it('recognizes common audio and video extensions case-insensitively', () => {
    expect(mediaInfoOf('audio/theme.MP3')).toEqual({ kind: 'audio', label: '音频', mime: 'audio/mpeg' })
    expect(mediaInfoOf('voice.wav')?.mime).toBe('audio/wav')
    expect(mediaInfoOf('sound.ogg')?.kind).toBe('audio')
    expect(mediaInfoOf('clip.M4A')?.mime).toBe('audio/mp4')
    expect(mediaInfoOf('clip.flac')?.kind).toBe('audio')
    expect(mediaInfoOf('clip.opus')?.kind).toBe('audio')
    expect(mediaInfoOf('demo.MP4')).toEqual({ kind: 'video', label: '视频', mime: 'video/mp4' })
    expect(mediaInfoOf('screen.webm')?.mime).toBe('video/webm')
    expect(mediaInfoOf('camera.mov')?.kind).toBe('video')
    expect(mediaInfoOf('trailer.m4v')?.mime).toBe('video/mp4')
    expect(mediaInfoOf('clip.ogv')?.mime).toBe('video/ogg')
  })

  it('does not treat containers outside the allowlist as media', () => {
    expect(isMediaPath('clip.mp4')).toBe(true)
    expect(isMediaPath('notes.txt')).toBe(false)
    expect(isMediaPath('video.mkv')).toBe(false)
    expect(isMediaPath('archive.mp3.bak')).toBe(false)
    expect(isMediaPath('mp3')).toBe(false)
    expect(isMediaPath('.mp3')).toBe(false)
    expect(mediaMimeOf('notes.txt')).toBe('application/octet-stream')
    expect(mediaLabelOf('clip.mp4')).toBe('视频')
    expect(mediaLabelOf('notes.txt')).toBe('')
    expect(binaryMimeOf('clip.mp4')).toBe('video/mp4')
    expect(binaryMimeOf('theme.mp3')).toBe('audio/mpeg')
  })

  it('builds a session-scoped media stream URL', () => {
    const url = mediaUrlOf('s1', 'media/我的 视频.mp4')
    const parsed = new URL(url, 'https://app.local')
    expect(parsed.pathname).toBe(MEDIA_STREAM_PATH)
    expect(parsed.searchParams.get('sessionId')).toBe('s1')
    expect(parsed.searchParams.get('path')).toBe('media/我的 视频.mp4')
  })
})

describe('byte range parsing', () => {
  it('returns full content without a usable single range', () => {
    expect(byteRangeOf(undefined, 100)).toEqual({ kind: 'full' })
    expect(byteRangeOf('items=0-10', 100)).toEqual({ kind: 'full' })
    expect(byteRangeOf('bytes=0-1,4-5', 100)).toEqual({ kind: 'full' })
    expect(byteRangeOf('bytes=10-5', 100)).toEqual({ kind: 'full' })
  })

  it('parses explicit, open-ended and suffix ranges', () => {
    expect(byteRangeOf('bytes=0-99', 100)).toEqual({ kind: 'partial', start: 0, end: 99 })
    expect(byteRangeOf('bytes=20-', 100)).toEqual({ kind: 'partial', start: 20, end: 99 })
    expect(byteRangeOf('bytes=-10', 100)).toEqual({ kind: 'partial', start: 90, end: 99 })
    expect(byteRangeOf('bytes=10-999', 100)).toEqual({ kind: 'partial', start: 10, end: 99 })
  })

  it('caps large open responses at the chunk budget', () => {
    const size = MEDIA_RANGE_CHUNK * 3
    expect(byteRangeOf('bytes=0-', size)).toEqual({ kind: 'partial', start: 0, end: MEDIA_RANGE_CHUNK - 1 })
    expect(byteRangeOf('bytes=5-999999999', size)).toEqual({ kind: 'partial', start: 5, end: 5 + MEDIA_RANGE_CHUNK - 1 })
  })

  it('marks unsatisfiable ranges for 416 responses', () => {
    expect(byteRangeOf('bytes=100-', 100)).toEqual({ kind: 'unsatisfiable' })
    expect(byteRangeOf('bytes=200-210', 100)).toEqual({ kind: 'unsatisfiable' })
    expect(byteRangeOf('bytes=-0', 100)).toEqual({ kind: 'unsatisfiable' })
    expect(byteRangeOf('bytes=0-', 0)).toEqual({ kind: 'unsatisfiable' })
  })
})
