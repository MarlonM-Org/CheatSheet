import { describe, expect, it } from 'vitest';
import {
  akkordAusFolge, BASS, BEZUG, FOLGE_LAENGE, FOLGEN_JE_RUNDE, FOLGEN_STUFEN, folgeKlaenge, folgenErzeugen, griffe, mitBezug, OBEN, SCHRITT,
  STUFEN_C, stufeFinden,
} from '@/domain/akkordfolgen';
import {
  folgenBewerten, HOER_STANDARD, HOER_UEBUNGEN, hoerEinstellungLesen, istHoerEinstellung, optionen, STUFEN_HINWEIS, stufenAnzahl, UEBUNG_NAMEN,
} from '@/domain/hoerquiz';

// Akkordfolgen hören (I-10): vier Akkorde in C, der erste ist die Tonika als
// Bezug, die drei danach tippt man als Stufe.

const klasse = (m: number) => ((m % 12) + 12) % 12;
const art = (toene: readonly number[]) => {
  const t = toene.map((x) => x - toene[0]);
  return t[1] === 4 && t[2] === 7 ? 'dur' : t[1] === 3 && t[2] === 7 ? 'moll' : t[1] === 3 && t[2] === 6 ? 'vermindert' : '?';
};

describe('Stufen in C-Dur', () => {
  it('sieben leitereigene Dreiklänge: Dur auf I, IV, V; Moll auf ii, iii, vi; vermindert auf vii', () => {
    expect(STUFEN_C.map((s) => s.name)).toEqual(['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°']);
    expect(STUFEN_C.map((s) => art(s.toene))).toEqual(['dur', 'moll', 'moll', 'dur', 'dur', 'moll', 'vermindert']);
    expect(STUFEN_C.map((s) => s.kurz)).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'Am', 'B°']);
    // Nur Töne der C-Dur-Leiter.
    const leiter = new Set([0, 2, 4, 5, 7, 9, 11]);
    for (const s of STUFEN_C) for (const t of s.toene) expect(leiter.has(klasse(t)), s.id).toBe(true);
  });
  it('Schwierigkeit: erst I, IV, V; dann + ii, vi; zuletzt alle — jede Stufe enthält die vorige', () => {
    expect(FOLGEN_STUFEN[0]).toEqual(['I', 'IV', 'V']);
    expect([...FOLGEN_STUFEN[1]].sort()).toEqual(['I', 'IV', 'V', 'ii', 'vi'].sort());
    expect(FOLGEN_STUFEN[2]).toHaveLength(7);
    for (let i = 1; i < FOLGEN_STUFEN.length; i++) for (const id of FOLGEN_STUFEN[i - 1]) expect(FOLGEN_STUFEN[i]).toContain(id);
  });
  it('als Hör-Übung eingetragen: Name, drei Schwierigkeiten mit Hinweis, Auswahl in Leiter-Reihenfolge', () => {
    expect(HOER_UEBUNGEN).toContain('akkordfolgen');
    expect(UEBUNG_NAMEN.akkordfolgen).toBe('Akkordfolgen');
    expect(stufenAnzahl('akkordfolgen')).toBe(3);
    expect(STUFEN_HINWEIS.akkordfolgen).toHaveLength(3);
    expect(optionen('akkordfolgen', 1).map((o) => o.name)).toEqual(['I', 'IV', 'V']);
    expect(optionen('akkordfolgen', 2).map((o) => o.name)).toEqual(['I', 'ii', 'IV', 'V', 'vi']);
  });
});

describe('Folgen erzeugen', () => {
  it('gleicher Startwert, gleiche Runde; sechs Folgen zu vier Akkorden, die erste ist immer I', () => {
    expect(folgenErzeugen(2, 42)).toEqual(folgenErzeugen(2, 42));
    expect(folgenErzeugen(2, 42)).not.toEqual(folgenErzeugen(2, 43));
    const r = folgenErzeugen(3, 7);
    expect(r).toHaveLength(FOLGEN_JE_RUNDE);
    for (const f of r) { expect(f.akkorde).toHaveLength(FOLGE_LAENGE); expect(f.akkorde[0]).toBe(BEZUG); }
  });
  it('nur Stufen der Schwierigkeit, nie zweimal derselbe hintereinander, keine Folge wie die vorige', () => {
    for (let schwer = 1; schwer <= 3; schwer++) {
      for (let s = 0; s < 200; s++) {
        const r = folgenErzeugen(schwer, s);
        r.forEach((f, i) => {
          for (const id of f.akkorde) expect(FOLGEN_STUFEN[schwer - 1]).toContain(id);
          for (let k = 1; k < f.akkorde.length; k++) expect(f.akkorde[k]).not.toBe(f.akkorde[k - 1]);
          if (i > 0) expect(f.akkorde.join()).not.toBe(r[i - 1].akkorde.join());
        });
      }
    }
  });
  it('jede Stufe kommt auf jedem Platz vor (kein Muster zum Auswendiglernen)', () => {
    for (let schwer = 1; schwer <= 3; schwer++) {
      const gesehen = [new Set<string>(), new Set<string>(), new Set<string>()];
      for (let s = 0; s < 300; s++) for (const f of folgenErzeugen(schwer, s)) f.akkorde.slice(1).forEach((id, k) => gesehen[k].add(id));
      // Platz 2 kann nicht I sein (der Bezug davor ist I), die anderen alles.
      expect([...gesehen[0]].sort()).toEqual(FOLGEN_STUFEN[schwer - 1].filter((id) => id !== BEZUG).sort());
      expect([...gesehen[1]].sort()).toEqual([...FOLGEN_STUFEN[schwer - 1]].sort());
      expect([...gesehen[2]].sort()).toEqual([...FOLGEN_STUFEN[schwer - 1]].sort());
    }
  });
  it('unsinnige Schwierigkeit wird geklemmt', () => {
    expect(folgenErzeugen(0, 5)).toEqual(folgenErzeugen(1, 5));
    expect(folgenErzeugen(9, 5)).toEqual(folgenErzeugen(3, 5));
  });
});

// Alle Folgen, die vorkommen können: I, dann drei Stufen ohne Wiederholung hintereinander.
function alleFolgen(): string[][] {
  const ids = STUFEN_C.map((s) => s.id), liste: string[][] = [];
  for (const a of ids) for (const b of ids) for (const c of ids) {
    const f = [BEZUG, a, b, c];
    if (f.every((x, i) => i === 0 || x !== f[i - 1])) liste.push(f);
  }
  return liste;
}

describe('Stimmführung', () => {
  it('der Anfang: Bass C3, darüber C4 E4 G4', () => {
    expect(griffe([BEZUG])[0]).toEqual({ bass: 48, oben: [60, 64, 67] });
  });
  it('Bass = Grundton, Oberstimmen = genau die Akkordtöne in enger Lage, alles im Umfang und der Bass unten', () => {
    for (const f of alleFolgen()) {
      griffe(f).forEach((g, i) => {
        const s = stufeFinden(f[i])!;
        expect(klasse(g.bass)).toBe(klasse(s.toene[0]));
        expect(g.bass).toBeGreaterThanOrEqual(BASS.von);
        expect(g.bass).toBeLessThanOrEqual(BASS.bis);
        expect(g.oben.map(klasse).sort((a, b) => a - b)).toEqual(s.toene.map(klasse).sort((a, b) => a - b));
        expect(g.oben[2] - g.oben[0]).toBeLessThan(12);
        expect(g.oben[0]).toBeGreaterThanOrEqual(OBEN.von);
        expect(g.oben[2]).toBeLessThanOrEqual(OBEN.bis);
        expect(g.oben[0] - g.bass).toBeGreaterThanOrEqual(3);
      });
    }
  });
  it('die Oberstimmen rücken wenig (höchstens sechs Halbtöne zusammen), der Bass springt höchstens eine große Sexte', () => {
    for (const f of alleFolgen()) {
      const g = griffe(f);
      for (let i = 1; i < g.length; i++) {
        expect(g[i].oben.reduce((s, x, k) => s + Math.abs(x - g[i - 1].oben[k]), 0), f.join()).toBeLessThanOrEqual(6);
        expect(Math.abs(g[i].bass - g[i - 1].bass), f.join()).toBeLessThanOrEqual(9);
      }
    }
  });
  it('typische Wege: I–IV–V–I wie am Klavier', () => {
    expect(griffe(['I', 'IV', 'V', 'I']).map((g) => [g.bass, ...g.oben])).toEqual([
      [48, 60, 64, 67], [41, 60, 65, 69], [43, 59, 62, 67], [48, 60, 64, 67],
    ]);
  });
});

describe('Klänge', () => {
  it('vier Akkorde zu je vier Tönen im festen Abstand, der letzte klingt länger aus', () => {
    const k = folgeKlaenge(['I', 'vi', 'IV', 'V']);
    expect(k).toHaveLength(16);
    expect([...new Set(k.map((x) => x.beginn))]).toEqual([0, SCHRITT, 2 * SCHRITT, 3 * SCHRITT]);
    const dauer = (b: number) => k.find((x) => x.beginn === b)!.dauer;
    expect(dauer(3 * SCHRITT)).toBeGreaterThan(dauer(0));
    expect(dauer(0)).toBeLessThanOrEqual(SCHRITT);
  });
  it('ein Akkord allein klingt wie in der Folge; zum Vergleich erst C, dann die Stufe', () => {
    const f = ['I', 'ii', 'V', 'I'];
    const g = griffe(f)[2];
    expect(akkordAusFolge(f, 2).map((x) => x.midi)).toEqual([g.bass, ...g.oben]);
    expect(akkordAusFolge(f, 2).every((x) => x.beginn === 0)).toBe(true);
    expect(akkordAusFolge(f, 9)).toEqual([]);
    const v = mitBezug('V');
    expect(v.filter((x) => x.beginn === 0).map((x) => x.midi)).toEqual([48, 60, 64, 67]);
    expect(v.filter((x) => x.beginn === SCHRITT).map((x) => klasse(x.midi)).sort((a, b) => a - b)).toEqual([2, 7, 7, 11]);
  });
});

describe('Bewertung', () => {
  const folgen = [{ akkorde: ['I', 'IV', 'V', 'I'] }, { akkorde: ['I', 'vi', 'ii', 'V'] }];
  it('zählt jeden getippten Akkord (nicht den Bezug) und ganze Folgen', () => {
    const a = folgenBewerten(folgen, [['IV', 'V', 'I'], ['vi', 'IV', 'V']]);
    expect(a.gesamt).toBe(6);
    expect(a.richtig).toBe(5);
    expect(a.folgenRichtig).toBe(1);
    expect(a.je).toEqual([true, true, true, true, false, true]);
    expect(a.texte).toEqual(['ii mit IV verwechselt: 1×']);
  });
  it('offene Plätze zählen als falsch, aber nicht als Verwechslung', () => {
    const a = folgenBewerten(folgen, [['IV', null, 'I']]);
    expect(a.richtig).toBe(2);
    expect(a.folgenRichtig).toBe(0);
    expect(a.verwechslungen).toEqual([]);
  });
});

describe('Einstellung', () => {
  it('Standard gültig; ältere Einstellungen ohne Akkordfolgen beginnen bei Stufe 1', () => {
    expect(istHoerEinstellung(HOER_STANDARD)).toBe(true);
    const alt = { intervalle: { stufe: 2, richtung: 'ab' }, dreiklaenge: { stufe: 2 }, septakkorde: { stufe: 1 } };
    expect(istHoerEinstellung(alt)).toBe(false);
    expect(hoerEinstellungLesen(alt)).toEqual({ ...alt, akkordfolgen: { stufe: 1 } });
    expect(hoerEinstellungLesen({ ...alt, akkordfolgen: { stufe: 3 } }).akkordfolgen.stufe).toBe(3);
    expect(hoerEinstellungLesen({ ...alt, akkordfolgen: { stufe: 4 } }).akkordfolgen.stufe).toBe(1);
  });
});
