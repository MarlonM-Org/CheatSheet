import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  anschlagFilter, anschlagFinden, aufnahmeFuer, AUFNAHME_KAMMERTON, DAEMPFER, KLAVIER_TASTEN, klavierDatei, tastenFuer, tonZeiten,
} from '@/domain/klavierklang';
import { tonFrequenz } from '@/domain/ueben';

const halbtoene = (rate: number) => 12 * Math.log2(rate);

describe('Aufnahme je Ton', () => {
  it('30 Tasten von A0 bis C8, je kleine Terz', () => {
    expect(KLAVIER_TASTEN).toHaveLength(30);
    expect(KLAVIER_TASTEN[0]).toBe(21);
    expect(KLAVIER_TASTEN.at(-1)).toBe(108);
    KLAVIER_TASTEN.slice(1).forEach((t, i) => expect(t - KLAVIER_TASTEN[i]).toBe(3));
  });

  it('eine aufgenommene Taste klingt unverändert (A4 bei 440 Hz)', () => {
    expect(aufnahmeFuer(440)).toEqual({ taste: 69, rate: 1 });
    expect(aufnahmeFuer(tonFrequenz(60, 440)).taste).toBe(60);
    expect(aufnahmeFuer(tonFrequenz(60, 440)).rate).toBeCloseTo(1, 10);
  });

  it('jede Taste des Klaviers höchstens anderthalb Halbtöne umgestimmt, bei 440 und 442 Hz', () => {
    for (const kammerton of [440, 442, 415]) {
      for (let midi = 21; midi <= 108; midi++) {
        const f = tonFrequenz(midi, kammerton);
        const { taste, rate } = aufnahmeFuer(f);
        expect(KLAVIER_TASTEN).toContain(taste);
        // klingt genau mit der gewünschten Frequenz
        expect(AUFNAHME_KAMMERTON * 2 ** ((taste - 69) / 12) * rate).toBeCloseTo(f, 6);
        expect(Math.abs(halbtoene(rate))).toBeLessThanOrEqual(1.5 + 1e-9);
      }
    }
  });

  it('Kammerton 442: A4 spielt die A4-Aufnahme etwas schneller', () => {
    const { taste, rate } = aufnahmeFuer(442);
    expect(taste).toBe(69);
    expect(rate).toBeCloseTo(442 / 440, 10);
  });

  it('außerhalb des Klaviers die Randtaste', () => {
    expect(aufnahmeFuer(20).taste).toBe(21);
    expect(aufnahmeFuer(9000).taste).toBe(108);
  });

  it('Tasten für einen Akkord: jede einmal, aufsteigend, Unsinn fällt weg', () => {
    const f = [64, 60, 67, 60].map((m) => tonFrequenz(m, 440));
    expect(tastenFuer(f)).toEqual([60, 63, 66]);
    expect(tastenFuer([0, NaN, -5, Infinity])).toEqual([]);
  });
});

describe('Anschlag in der Aufnahme', () => {
  it('überspringt Stille vor dem Anschlag, 2 ms Luft', () => {
    const rate = 1000;
    const l = new Float32Array(100), r = new Float32Array(100);
    r[40] = 0.5; l[41] = -0.8; l[60] = 0.2;
    expect(anschlagFinden([l, r], rate)).toBeCloseTo(0.038, 10);
  });
  it('leiser Vorlauf (Decoder-Rauschen) zählt nicht', () => {
    const k = new Float32Array(200).fill(0.001);
    k[100] = 1;
    expect(anschlagFinden([k], 1000)).toBeCloseTo(0.098, 10);
  });
  it('am Anfang oder still: 0', () => {
    const k = new Float32Array(10); k[0] = 1;
    expect(anschlagFinden([k], 1000)).toBe(0);
    expect(anschlagFinden([new Float32Array(10)], 1000)).toBe(0);
  });
});

describe('Dauer eines Tons', () => {
  it('gedämpft am Notenende, Quelle hält kurz danach', () => {
    const { daempfen, stopp } = tonZeiten(10, 2, 7, 1);
    expect(daempfen).toBe(12);
    expect(stopp).toBeCloseTo(12 + 8 * DAEMPFER, 10);
  });
  it('länger als die Aufnahme: endet mit ihr (schneller abgespielt früher)', () => {
    expect(tonZeiten(0, 20, 7, 1)).toEqual({ daempfen: 7, stopp: 7 });
    expect(tonZeiten(0, 20, 7, 2).stopp).toBe(3.5);
  });
  it('kurz vor dem Ende der Aufnahme: hält, wenn sie aus ist', () => {
    expect(tonZeiten(0, 6.9, 7, 1).stopp).toBe(7);
  });
  it('negative Dauer: sofort gedämpft', () => {
    expect(tonZeiten(3, -1, 7, 1).daempfen).toBe(3);
  });
});

describe('Anschlagstärke', () => {
  it('volle Stärke ohne Filter, leiser dunkler', () => {
    expect(anschlagFilter(1)).toBeNull();
    expect(anschlagFilter(0.95)).toBeNull();
    const halb = anschlagFilter(0.5)!, melodie = anschlagFilter(0.9)!;
    expect(halb).toBeLessThan(melodie);
    expect(anschlagFilter(0)).toBe(2500);
    expect(anschlagFilter(-3)).toBe(2500);
  });
});

describe('Dateien in public/klavier', () => {
  const ordner = path.resolve(import.meta.dirname, '..', 'public', 'klavier');
  it('jede Taste hat ihre Aufnahme, MP3, schmal', () => {
    let summe = 0;
    for (const t of KLAVIER_TASTEN) {
      const datei = path.join(ordner, path.basename(klavierDatei(t)));
      const kopf = readFileSync(datei).subarray(0, 3);
      // ID3-Kopf oder MPEG-Rahmen
      expect(kopf.toString('latin1') === 'ID3' || (kopf[0] === 0xff && (kopf[1] & 0xe0) === 0xe0)).toBe(true);
      const groesse = statSync(datei).size;
      expect(groesse).toBeLessThan(80 * 1024);
      summe += groesse;
    }
    expect(summe).toBeLessThan(2 * 1024 * 1024);
  });
  it('keine fremden Dateien, Lizenzhinweis liegt dabei', () => {
    const erwartet = new Set([...KLAVIER_TASTEN.map((t) => `${t}.mp3`), 'LIZENZ.txt']);
    expect(new Set(readdirSync(ordner))).toEqual(erwartet);
    const lizenz = readFileSync(path.join(ordner, 'LIZENZ.txt'), 'utf8');
    expect(lizenz).toContain('Salamander Grand Piano');
    expect(lizenz).toContain('CC BY 3.0');
  });
});
