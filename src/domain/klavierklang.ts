// Klavier aus Aufnahmen (G-04, Klang): ein echter Flügel — Salamander Grand
// Piano V3 von Alexander Holm (CC BY 3.0) —, je kleine Terz eine Taste von A0
// bis C8, in public/klavier/<midi>.mp3 (aufbereitet von
// scripts/klavier-samples.mjs: Lautstärke über die Tastatur angeglichen,
// gekürzt, ausgeblendet). Ein Ton dazwischen spielt die nächste Aufnahme
// umgestimmt, höchstens anderthalb Halbtöne — das hört man nicht.

/** MIDI-Nummern der aufgenommenen Tasten: A0 (21), C1, D#1, F#1, A1 … C8 (108). */
export const KLAVIER_TASTEN: readonly number[] = Array.from({ length: 30 }, (_, i) => 21 + 3 * i);
const TIEFSTE = KLAVIER_TASTEN[0], HOECHSTE = KLAVIER_TASTEN[KLAVIER_TASTEN.length - 1];

/** Stimmung der Aufnahmen (A4 in Hz); der Kammerton des Stimmgeräts kommt über die Abspielrate. */
export const AUFNAHME_KAMMERTON = 440;

export const klavierDatei = (taste: number) => `/klavier/${taste}.mp3`;

/** Klingende Frequenz → nächste aufgenommene Taste und Abspielrate. Außerhalb des Klaviers die Randtaste. */
export function aufnahmeFuer(frequenz: number): { taste: number; rate: number } {
  const midi = 69 + 12 * Math.log2(frequenz / AUFNAHME_KAMMERTON);
  const taste = Math.min(HOECHSTE, Math.max(TIEFSTE, TIEFSTE + 3 * Math.round((midi - TIEFSTE) / 3)));
  return { taste, rate: frequenz / (AUFNAHME_KAMMERTON * 2 ** ((taste - 69) / 12)) };
}

/** Die Tasten, die diese Frequenzen brauchen — aufsteigend, jede einmal. */
export function tastenFuer(frequenzen: Iterable<number>): number[] {
  const tasten = new Set<number>();
  for (const f of frequenzen) if (f > 0 && Number.isFinite(f)) tasten.add(aufnahmeFuer(f).taste);
  return [...tasten].sort((a, b) => a - b);
}

/**
 * Sekunden bis zum Anschlag in einer dekodierten Aufnahme: der erste Wert über
 * 5 % der Spitze, 2 ms davor. Die Dateien beginnen schon am Anschlag, aber
 * MP3-Decoder legen je nach Browser etwas Stille davor — so setzt jeder Ton
 * pünktlich ein.
 */
export function anschlagFinden(kanaele: readonly ArrayLike<number>[], abtastrate: number): number {
  let spitze = 0;
  for (const k of kanaele) for (let i = 0; i < k.length; i++) spitze = Math.max(spitze, Math.abs(k[i]));
  if (spitze === 0) return 0;
  const n = Math.min(...kanaele.map((k) => k.length));
  for (let i = 0; i < n; i++) {
    if (kanaele.some((k) => Math.abs(k[i]) > spitze * 0.05)) return Math.max(0, i / abtastrate - 0.002);
  }
  return 0;
}

/** Zeitkonstante (s), mit der ein losgelassener Ton verklingt — der Dämpfer. */
export const DAEMPFER = 0.06;

/**
 * Wann ein Ton gedämpft wird und wann seine Quelle anhält: am Notenende,
 * spätestens wenn die Aufnahme zu Ende ist (`aufnahme` Sekunden ab dem
 * Anschlag, abgespielt mit `rate` — schneller abgespielt ist sie kürzer).
 */
export function tonZeiten(beginn: number, dauer: number, aufnahme: number, rate: number): { daempfen: number; stopp: number } {
  const traegt = aufnahme / rate;
  const daempfen = beginn + Math.min(Math.max(0, dauer), traegt);
  return { daempfen, stopp: Math.min(beginn + traegt, daempfen + 8 * DAEMPFER) };
}

/**
 * Leise gespielt klingt ein Klavier auch dunkler: Grenzfrequenz eines Tiefpasses
 * für die Stärke 0…1 (Begleitung: Akkorde 0,5, Melodie 0,9) — null bei voller
 * Stärke, dann ohne Filter.
 */
export function anschlagFilter(staerke: number): number | null {
  if (staerke >= 0.95) return null;
  const s = Math.min(1, Math.max(0, staerke));
  return Math.round(2500 + 9000 * s * s);
}
