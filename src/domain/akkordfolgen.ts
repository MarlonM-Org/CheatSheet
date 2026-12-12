// Akkordfolgen hören (I-10, Wunsch Marlon 2026-12-12: „Akkordfunktionen
// raushören — du kriegst vier Akkorde in der Folge, der erste ist C als
// Referenz, die restlichen drei musst du raushören“). Die App spielt vier
// Dreiklänge in C-Dur (notiert, wie im Rest der App); der erste ist immer die
// Tonika, die drei danach tippt man als Stufe (I, ii, IV, V …).
//
// Hier stehen die Stufen, die Auswahl je Schwierigkeit, das Erzeugen einer
// Runde (mit Startwert, damit Tests und „Nochmal“ dieselben Folgen liefern)
// und die Stimmführung fürs Vorspielen: der Bass spielt den Grundton, die drei
// Oberstimmen rücken so wenig wie möglich — so wie ein Pianist begleitet, und
// so, dass man die Funktion am Bass und an der Farbe hört, nicht an Sprüngen.
// Die Bewertung (Verwechslungen) steht in ./hoerquiz. Rein, getestet.

import { zufall } from './gehoer';
import type { Klang } from './notensatz';

// Eine Stufe: `toene` als Abstände über dem Grundton der Tonart (C = 0),
// Grundton des Akkords zuerst; `kurz` ist das Akkordsymbol in C (notiert),
// `funktion` der Name in der Funktionstheorie.
export interface Stufe { id: string; name: string; kurz: string; funktion: string; toene: readonly number[] }

export const STUFEN_C: readonly Stufe[] = [
  { id: 'I', name: 'I', kurz: 'C', funktion: 'Tonika', toene: [0, 4, 7] },
  { id: 'ii', name: 'ii', kurz: 'Dm', funktion: 'Subdominantparallele', toene: [2, 5, 9] },
  { id: 'iii', name: 'iii', kurz: 'Em', funktion: 'Dominantparallele', toene: [4, 7, 11] },
  { id: 'IV', name: 'IV', kurz: 'F', funktion: 'Subdominante', toene: [5, 9, 12] },
  { id: 'V', name: 'V', kurz: 'G', funktion: 'Dominante', toene: [7, 11, 14] },
  { id: 'vi', name: 'vi', kurz: 'Am', funktion: 'Tonikaparallele', toene: [9, 12, 16] },
  { id: 'vii', name: 'vii°', kurz: 'B°', funktion: 'verminderter Akkord auf der 7. Stufe', toene: [11, 14, 17] },
];
export const BEZUG = 'I';

// Je Schwierigkeit: erst die drei Hauptfunktionen, dann die Moll-Parallelen
// ii und vi, zuletzt alle leitereigenen Dreiklänge.
export const FOLGEN_STUFEN: readonly (readonly string[])[] = [
  ['I', 'IV', 'V'],
  ['I', 'ii', 'IV', 'V', 'vi'],
  STUFEN_C.map((s) => s.id),
];
export const FOLGEN_STUFEN_HINWEIS: readonly string[] = [
  'I, IV und V — Tonika, Subdominante, Dominante',
  '+ ii und vi, die Moll-Akkorde',
  '+ iii und vii° — alle Dreiklänge der Tonart',
];

export const stufeFinden = (id: string): Stufe | undefined => STUFEN_C.find((s) => s.id === id);

export const FOLGE_LAENGE = 4;
export const FOLGEN_JE_RUNDE = 6;

export interface Folge { akkorde: readonly string[] }

const waehle = <T,>(liste: readonly T[], z: () => number): T => liste[Math.min(liste.length - 1, Math.floor(z() * liste.length))];

// Eine Runde: Jede Folge beginnt mit der Tonika; kein Akkord folgt auf sich
// selbst (zweimal derselbe klingt wie einer), und keine Folge gleicht der
// vorigen.
export function folgenErzeugen(schwierigkeit: number, startwert: number, anzahl = FOLGEN_JE_RUNDE): Folge[] {
  const z = zufall(startwert);
  const ids = FOLGEN_STUFEN[Math.min(FOLGEN_STUFEN.length, Math.max(1, Math.round(schwierigkeit))) - 1];
  const folgen: Folge[] = [];
  for (let i = 0; i < anzahl; i++) {
    let akkorde: string[] = [];
    for (let versuch = 0; versuch < 20; versuch++) {
      akkorde = [BEZUG];
      while (akkorde.length < FOLGE_LAENGE) akkorde.push(waehle(ids.filter((id) => id !== akkorde[akkorde.length - 1]), z));
      if (akkorde.join() !== folgen[i - 1]?.akkorde.join()) break;
    }
    folgen.push({ akkorde });
  }
  return folgen;
}

// ── Stimmführung ──
// Bass: der Grundton zwischen E2 und F3 (notiert). E und F gibt es zweimal;
// welche Lage, entscheidet die ganze Folge: die Basslinie mit den kleinsten
// Sprüngen (Summe der Quadrate), so wird nie ein Sprung größer als eine Sexte.
// Oberstimmen: eine Lage des Dreiklangs eng zwischen G3 und A5, die sich am
// wenigsten bewegt; der Anfang ist C4 E4 G4.
export const BASS = { von: 40, bis: 53 } as const;
export const OBEN = { von: 55, bis: 81 } as const;
const START_OBEN = [60, 64, 67] as const;
const GRUNDTON = 48; // C3 — der Bass der Tonika

export interface Griff { bass: number; oben: readonly number[] }

function lagen(toene: readonly number[]): number[][] {
  const klassen = toene.map((t) => ((t % 12) + 12) % 12);
  const liste: number[][] = [];
  for (let unten: number = OBEN.von; unten <= OBEN.bis; unten++) {
    if (!klassen.includes(unten % 12)) continue;
    // Enge Lage ab diesem Ton: die anderen zwei Töne darüber, innerhalb einer Oktave.
    const lage = [unten];
    for (let t = unten + 1; lage.length < klassen.length && t < unten + 12; t++) if (klassen.includes(t % 12) && !lage.some((x) => x % 12 === t % 12)) lage.push(t);
    if (lage.length === klassen.length && lage[lage.length - 1] <= OBEN.bis) liste.push(lage);
  }
  return liste;
}

const bewegung = (a: readonly number[], b: readonly number[]) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0);

function baesseFuer(s: Stufe): number[] {
  const klasse = s.toene[0] % 12;
  const baesse: number[] = [];
  for (let b: number = BASS.von; b <= BASS.bis; b++) if (b % 12 === klasse) baesse.push(b);
  return baesse;
}

// Alle Basslinien durchprobieren (je Akkord ein, höchstens zwei Töne — bei
// vier Akkorden also wenige), vom C3 aus; bei Gleichstand die zuerst gefundene.
function basslinie(stufen: readonly Stufe[]): number[] {
  let beste: number[] = [];
  let besteKosten = Infinity;
  const suchen = (i: number, linie: number[], kosten: number) => {
    if (kosten >= besteKosten) return;
    if (i === stufen.length) { beste = linie; besteKosten = kosten; return; }
    const vorher = i === 0 ? GRUNDTON : linie[i - 1];
    for (const b of baesseFuer(stufen[i])) suchen(i + 1, [...linie, b], kosten + (b - vorher) ** 2);
  };
  suchen(0, [], 0);
  return beste;
}

export function griffe(akkorde: readonly string[]): Griff[] {
  const stufen = akkorde.map((id) => stufeFinden(id) ?? STUFEN_C[0]);
  const baesse = basslinie(stufen);
  const liste: Griff[] = [];
  let obenVorher: readonly number[] = START_OBEN;
  stufen.forEach((s, i) => {
    const oben = i === 0 && s.id === BEZUG
      ? START_OBEN
      : lagen(s.toene).reduce((x, y) => (bewegung(y, obenVorher) < bewegung(x, obenVorher) ? y : x));
    liste.push({ bass: baesse[i], oben });
    obenVorher = oben;
  });
  return liste;
}

// ── Klänge ──
export const SCHRITT = 1.5;   // Sekunden von Akkord zu Akkord
const DAUER = 1.4;            // so lange klingt ein Akkord
const SCHLUSS = 2.2;          // der letzte darf ausklingen

export function folgeKlaenge(akkorde: readonly string[]): Klang[] {
  return griffe(akkorde).flatMap((g, i) => {
    const dauer = i === akkorde.length - 1 ? SCHLUSS : DAUER;
    return [g.bass, ...g.oben].map((midi) => ({ beginn: i * SCHRITT, dauer, midi }));
  });
}

// Ein Akkord der Folge allein, in seiner Lage aus der Folge (ab 0).
export function akkordAusFolge(akkorde: readonly string[], i: number): Klang[] {
  const g = griffe(akkorde)[i];
  return g ? [g.bass, ...g.oben].map((midi) => ({ beginn: 0, dauer: SCHLUSS, midi })) : [];
}

// Zum Vergleich: die Tonika, dann die Stufe — so hört man ihre Funktion.
export const mitBezug = (id: string): Klang[] => folgeKlaenge([BEZUG, id]);

// Tiefster und höchster Ton, die vorkommen können (zum Vorladen der Klavier-Aufnahmen).
export const UMFANG = { von: BASS.von, bis: OBEN.bis } as const;
