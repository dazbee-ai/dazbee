import { describe, expect, it } from 'vitest'

import { computeWaveformPeaks } from './audio-mixer.ts'
import { videoMediaTimeOf } from './video-sync.ts'

describe('media sync helpers', () => {
  it('maps timeline playhead timestamps into source video time with trimStart, sourceStart, playbackRate, and looping', () => {
    const paint = { sourceStart: 2, sourceEnd: 6, playbackRate: 1, loop: true }
    // Before layer trimStart -> clamped to sourceStart.
    expect(videoMediaTimeOf(paint, 0.5, 1, 10)).toBe(2)
    // Inside active span: 2 + (3 - 1) * 1 = 4.
    expect(videoMediaTimeOf(paint, 3, 1, 10)).toBe(4)
    // Looping past 4s source span: 2 + (5 % 4) = 3.
    expect(videoMediaTimeOf(paint, 6, 1, 10)).toBe(3)
    // Non-looping clamps at sourceEnd.
    expect(videoMediaTimeOf({ ...paint, loop: false }, 9, 1, 10)).toBe(6)
    // 2x playbackRate doubles source progression.
    expect(videoMediaTimeOf({ ...paint, playbackRate: 2, loop: false }, 2.5, 1, 10)).toBe(5)
  })

  it('normalizes waveform peaks cleanly across bins', () => {
    const samples = new Float32Array(256)
    for (let i = 0; i < 128; i++) samples[i] = 0.25
    for (let i = 128; i < 256; i++) samples[i] = -0.5
    const fakeBuffer = {
      numberOfChannels: 1,
      length: samples.length,
      getChannelData: () => samples,
    } as unknown as AudioBuffer
    const peaks = computeWaveformPeaks(fakeBuffer, 4)
    expect(peaks.length).toBe(4)
    expect(peaks[0]).toBeCloseTo(0.5, 4)
    expect(peaks[1]).toBeCloseTo(0.5, 4)
    expect(peaks[2]).toBeCloseTo(1, 4)
    expect(peaks[3]).toBeCloseTo(1, 4)
  })
})
