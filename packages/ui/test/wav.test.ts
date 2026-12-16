import { describe, expect, it } from 'vitest';
import { concat, downsample, encodeWav, toBase64 } from '../src/voice/wav.ts';

describe('downsample', () => {
  it('averages each slice of the input', () => {
    expect([...downsample(new Float32Array([0, 1, 1, 1, 0.5, 0.5]), 48_000, 16_000)]).toEqual([
      expect.closeTo(2 / 3, 5),
      expect.closeTo(2 / 3, 5),
    ]);
    expect([...downsample(new Float32Array([1, 0, 0.5]), 32_000, 16_000)]).toEqual([0.5]);
    expect([...downsample(new Float32Array([0, 0, 0, 1, 1, 1, 0.5, 0.5, 0.5]), 48_000, 16_000)]).toEqual([0, 1, 0.5]);
  });

  it('leaves audio already at the target rate alone', () => {
    const samples = new Float32Array([0.1, 0.2]);
    expect(downsample(samples, 16_000)).toBe(samples);
  });

  it('handles a rate that is not a whole multiple', () => {
    const out = downsample(new Float32Array(441).fill(0.25), 44_100, 16_000);
    expect(out.length).toBe(160);
    expect(out.every((s) => Math.abs(s - 0.25) < 1e-6)).toBe(true);
  });
});

describe('encodeWav', () => {
  const text = (bytes: Uint8Array, at: number, n: number) => String.fromCharCode(...bytes.subarray(at, at + n));

  it('writes a 16-bit PCM mono WAV header and clipped samples', () => {
    const bytes = encodeWav(new Float32Array([0, 1, -1, 2, -2, 0.5]), 16_000);
    const view = new DataView(bytes.buffer);
    expect(bytes.length).toBe(44 + 12);
    expect([text(bytes, 0, 4), text(bytes, 8, 4), text(bytes, 12, 4), text(bytes, 36, 4)]).toEqual([
      'RIFF',
      'WAVE',
      'fmt ',
      'data',
    ]);
    expect(view.getUint32(4, true)).toBe(36 + 12);
    expect([view.getUint32(16, true), view.getUint16(20, true), view.getUint16(22, true)]).toEqual([16, 1, 1]);
    expect([view.getUint32(24, true), view.getUint32(28, true)]).toEqual([16_000, 32_000]);
    expect([view.getUint16(32, true), view.getUint16(34, true), view.getUint32(40, true)]).toEqual([2, 16, 12]);
    const samples = [0, 1, 2, 3, 4, 5].map((i) => view.getInt16(44 + i * 2, true));
    expect(samples).toEqual([0, 32767, -32768, 32767, -32768, 16383]);
  });

  it('defaults to whisper’s 16 kHz', () => {
    expect(new DataView(encodeWav(new Float32Array(0)).buffer).getUint32(24, true)).toBe(16_000);
  });
});

describe('toBase64 and concat', () => {
  it('encodes bytes, even many of them', () => {
    expect(toBase64(new Uint8Array([82, 73, 70, 70]))).toBe('UklGRg==');
    const big = new Uint8Array(100_000).fill(65);
    expect(atob(toBase64(big)).length).toBe(100_000);
  });

  it('joins chunks in order', () => {
    expect([...concat([new Float32Array([1, 2]), new Float32Array([]), new Float32Array([3])])]).toEqual([1, 2, 3]);
  });
});
