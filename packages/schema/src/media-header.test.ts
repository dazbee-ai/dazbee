import { describe, expect, it } from 'vitest'

import { readMediaHeader } from './media-header.ts'

function wavBytes(sampleRate: number, numSamples: number): Uint8Array {
  const channels = 2
  const bits = 16
  const byteRate = (sampleRate * channels * bits) / 8
  const dataSize = numSamples * channels * (bits / 8)
  const buf = new Uint8Array(44 + dataSize)
  const view = new DataView(buf.buffer)
  const writeAscii = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[at + i] = s.charCodeAt(i)
  }
  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, (channels * bits) / 8, true)
  view.setUint16(34, bits, true)
  writeAscii(36, 'data')
  view.setUint32(40, dataSize, true)
  return buf
}

describe('readMediaHeader', () => {
  it('sniffs MP4, QuickTime MOV, M4A, WebM, WAV (with duration), OGG, MP3, and AAC', () => {
    const mp4 = new Uint8Array([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0])
    expect(readMediaHeader(mp4)).toMatchObject({ contentType: 'video/mp4', mediaKind: 'video' })

    const mov = new Uint8Array([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20, 0, 0, 0, 0])
    expect(readMediaHeader(mov)).toMatchObject({ contentType: 'video/quicktime', mediaKind: 'video' })

    const m4a = new Uint8Array([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 0, 0, 0, 0])
    expect(readMediaHeader(m4a)).toMatchObject({ contentType: 'audio/mp4', mediaKind: 'audio' })

    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])
    expect(readMediaHeader(webm)).toMatchObject({ contentType: 'video/webm', mediaKind: 'video' })

    const wav = wavBytes(44100, 44100)
    expect(readMediaHeader(wav)).toEqual({
      contentType: 'audio/wav',
      mediaKind: 'audio',
      width: 0,
      height: 0,
      durationMs: 1000,
    })

    const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0])
    expect(readMediaHeader(ogg)).toMatchObject({ contentType: 'audio/ogg', mediaKind: 'audio' })

    const mp3 = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0])
    expect(readMediaHeader(mp3)).toMatchObject({ contentType: 'audio/mpeg', mediaKind: 'audio' })

    const aac = new Uint8Array([0xff, 0xf1, 0x50, 0x80])
    expect(readMediaHeader(aac)).toMatchObject({ contentType: 'audio/aac', mediaKind: 'audio' })

    expect(readMediaHeader(new Uint8Array([0x00, 0x01, 0x02, 0x03]))).toBeNull()
    // Reject 0xFF 0xFF filler bytes (must not falsely sniff as raw MP3)
    expect(readMediaHeader(new Uint8Array([0xff, 0xff, 0xff, 0xff]))).toBeNull()
    expect(readMediaHeader(new Uint8Array([0xff, 0xfb, 0x90, 0x00]))).toMatchObject({
      contentType: 'audio/mpeg',
      mediaKind: 'audio',
    })
    // ISO BMFF with major brand `isom` and compatible brand `M4A ` sniffs as audio/mp4 without a hint
    const isomM4a = new Uint8Array([
      0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0, 0x69, 0x73, 0x6f, 0x6d, 0x4d, 0x34, 0x41,
      0x20,
    ])
    expect(readMediaHeader(isomM4a)).toMatchObject({ contentType: 'audio/mp4', mediaKind: 'audio' })
  })
})
