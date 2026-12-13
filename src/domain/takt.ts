// Taktart des Metronoms (D-05): Zähler (Einheiten je Takt, eine je
// Taktpunkt) und Nenner (ihr Notenwert). Das Tempo gilt je **Schlag**, dem
// gefühlten Puls: in 4/4 die Viertel, in 2/2 die Halbe, in 6/8 die
// punktierte Viertel (drei Achtel). Bei 6/8 und 120 kommen also 360 Achtel
// in der Minute, betont auf 1 und 4 (D-07). Rein und getestet.

import type { Akzent } from './einstellungen';

// Eigene Taktarten (Wunsch Marlon 2026-12-12): oben frei von 1 bis 64
// („11/8, 34/16 — absurde Zahlen“), unten jeder Notenwert von der Ganzen bis
// zur Zweiunddreißigstel.
export const NENNER = [1, 2, 4, 8, 16, 32] as const;
export type Nenner = (typeof NENNER)[number];
export const NENNER_STANDARD: Nenner = 4;
export const ZAEHLER_MIN = 1;
export const ZAEHLER_MAX = 64;

export const NENNER_NAME: Record<Nenner, string> = {
  1: 'Ganze', 2: 'Halbe', 4: 'Viertel', 8: 'Achtel', 16: 'Sechzehntel', 32: 'Zweiunddreißigstel',
};
export const NENNER_KURZ: Record<Nenner, string> = { 1: 'Ganze', 2: 'Halbe', 4: '4tel', 8: '8tel', 16: '16tel', 32: '32stel' };

// Häufige Taktarten als Schnellwahl.
export const TAKTARTEN: readonly [number, Nenner][] = [[4, 4], [3, 4], [6, 8], [2, 4]];
// Steht die Taktart nicht in der Schnellwahl, ist es eine eigene (sie bekommt dort einen eigenen Knopf).
export const istUeblich = (zaehler: number, nenner: Nenner) => TAKTARTEN.some(([z, n]) => z === zaehler && n === nenner);

export const istNenner = (v: unknown): v is Nenner => NENNER.includes(v as Nenner);
export const nennerPruefen = (v: unknown): Nenner => (istNenner(v) ? v : NENNER_STANDARD);
export const zaehlerPruefen = (v: unknown): number =>
  Number.isInteger(v) && (v as number) >= ZAEHLER_MIN && (v as number) <= ZAEHLER_MAX ? (v as number) : 4;

export const taktartText = (zaehler: number, nenner: Nenner) => `${zaehler}/${nenner}`;

// Eingetippter Zähler (Freifeld): nur Ziffern zählen, begrenzt auf 1…64;
// leer oder 0 → null (nichts übernehmen).
export function zaehlerAusText(text: string): number | null {
  const n = Number(text.replace(/\D/g, ''));
  if (!n) return null;
  return Math.min(ZAEHLER_MAX, Math.max(ZAEHLER_MIN, n));
}

// Gibt es die Taktart in Noten (Einspielen, Schreiben)? Das Notenblatt
// rechnet in Sechzehnteln: ein Takt muss eine ganze Zahl davon lang sein —
// 32tel-Takte also nur mit geradem Zähler (34/32 ja, 11/32 nein). Das
// Metronom kann alles.
export const taktartInNoten = (zaehler: number, nenner: Nenner): boolean =>
  Number.isInteger(zaehler) && zaehler >= ZAEHLER_MIN && zaehler <= ZAEHLER_MAX && istNenner(nenner) && Number.isInteger((zaehler * 16) / nenner);

// Zusammengesetzte Takte (6/8, 9/8, 12/8 — Achtel oder kürzer in Dreiergruppen)
// betonen jede Gruppe; sonst nur die Eins.
export function istZusammengesetzt(zaehler: number, nenner: Nenner): boolean {
  return nenner >= 8 && zaehler > 3 && zaehler % 3 === 0;
}

// Standard-Akzente einer Taktart. Was `alt` schon hat, bleibt (Schlag für
// Schlag) — wer die Taktart nur verlängert, verliert nichts; beim Wechsel
// des Nenners gibt die Oberfläche kein `alt` mit.
export function akzenteFuer(zaehler: number, nenner: Nenner, alt: readonly Akzent[] = []): Akzent[] {
  const gruppe = istZusammengesetzt(zaehler, nenner) ? 3 : zaehler;
  return Array.from({ length: zaehler }, (_, i) => alt[i] ?? (i % gruppe === 0 ? 'betont' : 'normal'));
}

// Nächster Nenner in der Reihe (nach oben oder unten), am Rand bleibt er.
export function nennerSchritt(nenner: Nenner, richtung: 1 | -1): Nenner {
  const i = NENNER.indexOf(nenner) + richtung;
  return NENNER[Math.max(0, Math.min(NENNER.length - 1, i))];
}

// ── Schlag und Einheit (D-07) ──
// Einheiten je Schlag: zusammengesetzt 3 (die Achtel einer punktierten
// Viertel), sonst 1 — der Schlag ist die Einheit selbst.
export const einheitenJeSchlag = (zaehler: number, nenner: Nenner) => (istZusammengesetzt(zaehler, nenner) ? 3 : 1);
export const schlaegeJeTakt = (zaehler: number, nenner: Nenner) => zaehler / einheitenJeSchlag(zaehler, nenner);

// Der Notenwert eines Schlags, für „♩. = 120“ in Worten.
export function schlagName(zaehler: number, nenner: Nenner): string {
  if (!istZusammengesetzt(zaehler, nenner)) return NENNER_NAME[nenner];
  return nenner === 8 ? 'punktierte Viertel' : nenner === 16 ? 'punktierte Achtel' : 'punktierte Sechzehntel';
}

// Unterteilung: Klicks je Einheit, benannt nach dem Notenwert, der dabei
// herauskommt. Hängt von der Taktart ab (in 4/4 teilt sie die Viertel, in
// 6/8 die Achtel) — eine gespeicherte Unterteilung, die es hier nicht gibt,
// fällt auf die erste zurück (unterPruefen).
export interface Unterteilung { n: number; zeichen: string; name: string; kurz: string }
const VIERTEL: Unterteilung[] = [
  { n: 1, zeichen: '♩', name: 'Viertel', kurz: '4tel' }, { n: 2, zeichen: '♫', name: 'Achtel', kurz: '8tel' },
  { n: 3, zeichen: '♪³', name: 'Triolen', kurz: 'Triole' }, { n: 4, zeichen: '♬', name: 'Sechzehntel', kurz: '16tel' },
];
const HALBE: Unterteilung[] = [
  { n: 1, zeichen: '𝅗𝅥', name: 'Halbe', kurz: 'Halbe' }, { n: 2, zeichen: '♩', name: 'Viertel', kurz: '4tel' },
  { n: 3, zeichen: '♩³', name: 'Triolen', kurz: 'Triole' }, { n: 4, zeichen: '♫', name: 'Achtel', kurz: '8tel' },
];
const ACHTEL: Unterteilung[] = [
  { n: 1, zeichen: '♪', name: 'Achtel', kurz: '8tel' }, { n: 2, zeichen: '♬', name: 'Sechzehntel', kurz: '16tel' },
];
const SECHZEHNTEL: Unterteilung[] = [
  { n: 1, zeichen: '♬', name: 'Sechzehntel', kurz: '16tel' }, { n: 2, zeichen: '♬♬', name: 'Zweiunddreißigstel', kurz: '32stel' },
];
const GANZE: Unterteilung[] = [
  { n: 1, zeichen: '𝅝', name: 'Ganze', kurz: 'Ganze' }, { n: 2, zeichen: '𝅗𝅥', name: 'Halbe', kurz: 'Halbe' },
  { n: 3, zeichen: '𝅗𝅥³', name: 'Triolen', kurz: 'Triole' }, { n: 4, zeichen: '♩', name: 'Viertel', kurz: '4tel' },
];
const ZWEIUNDDREISSIGSTEL: Unterteilung[] = [
  { n: 1, zeichen: '♬', name: 'Zweiunddreißigstel', kurz: '32stel' }, { n: 2, zeichen: '♬♬', name: 'Vierundsechzigstel', kurz: '64stel' },
];
export function unterteilungen(zaehler: number, nenner: Nenner): Unterteilung[] {
  void zaehler;
  return nenner === 1 ? GANZE : nenner === 2 ? HALBE : nenner === 4 ? VIERTEL : nenner === 8 ? ACHTEL : nenner === 16 ? SECHZEHNTEL : ZWEIUNDDREISSIGSTEL;
}
export function unterPruefen(zaehler: number, nenner: Nenner, unter: number): number {
  const liste = unterteilungen(zaehler, nenner);
  return liste.some((u) => u.n === unter) ? unter : liste[0].n;
}

// Dauer eines Klicks in Sekunden: der Schlag (60 / bpm) geteilt in seine
// Einheiten und deren Unterteilung.
export function klickDauer(bpm: number, zaehler: number, nenner: Nenner, unter: number): number {
  return 60 / bpm / einheitenJeSchlag(zaehler, nenner) / unter;
}
