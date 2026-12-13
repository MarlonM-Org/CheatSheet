import { describe, expect, it } from 'vitest';
import { istMetronomKlang, METRONOM_KLAENGE } from '@/domain/einstellungen';
import { klangPuffer, type Art } from '@/components/ueben/klang';

// Klänge des Metronoms (D-09): jeder Klang in jeder Art ist kurz, ohne
// Übersteuern, setzt weich ein und hört weich auf (kein Knacksen) — und die
// Eins ist von den Zwischenklicks zu unterscheiden.
function puffer(rate = 44100) {
  return {
    sampleRate: rate,
    createBuffer: (_k: number, n: number, r: number) => {
      const d = new Float32Array(n);
      return { length: n, sampleRate: r, duration: n / r, getChannelData: () => d };
    },
  } as unknown as BaseAudioContext;
}
const ARTEN: Art[] = ['betont', 'normal', 'unter'];
const spitze = (d: Float32Array) => d.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const energie = (d: Float32Array) => d.reduce((s, x) => s + x * x, 0);

describe('Metronom-Klänge', () => {
  it('acht Klänge, gespeicherter Unsinn zählt nicht', () => {
    expect(METRONOM_KLAENGE).toHaveLength(8);
    expect(istMetronomKlang('piep')).toBe(true);
    expect(istMetronomKlang('trommel')).toBe(false);
    expect(istMetronomKlang(3)).toBe(false);
  });
  for (const k of METRONOM_KLAENGE) {
    it(`${k}: kurz, hörbar, ohne Übersteuern und Knacksen`, () => {
      for (const art of ARTEN) {
        const d = klangPuffer(puffer(), k, art).getChannelData(0);
        expect(d.length / 44100).toBeLessThanOrEqual(0.4);
        expect(d.every(Number.isFinite)).toBe(true);
        expect(spitze(d)).toBeGreaterThan(0.05);
        expect(spitze(d)).toBeLessThanOrEqual(1);
        expect(Math.abs(d[0])).toBeLessThan(0.01);
        expect(Math.abs(d[d.length - 1])).toBeLessThan(0.01);
      }
      const eins = klangPuffer(puffer(), k, 'betont').getChannelData(0), und = klangPuffer(puffer(), k, 'unter').getChannelData(0);
      expect(energie(eins)).toBeGreaterThan(energie(und) * 1.5);
    });
  }
});
