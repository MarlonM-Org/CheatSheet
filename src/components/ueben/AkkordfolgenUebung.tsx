'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  akkordAusFolge, BEZUG, FOLGE_LAENGE, FOLGEN_JE_RUNDE, folgeKlaenge, folgenErzeugen, mitBezug, SCHRITT, stufeFinden, UMFANG, type Folge,
} from '@/domain/akkordfolgen';
import {
  folgenBewerten, HOER_STANDARD, hoerEinstellungLesen, optionen, STUFEN_HINWEIS, stufenAnzahl, type HoerEinstellung, type HoerUebungId,
} from '@/domain/hoerquiz';
import type { Klang } from '@/domain/notensatz';
import { gespeichert, speichern } from './klang';
import { klavierVorladen, vorspielen, type Vorspiel } from './klavier';
import { LautsprecherSchalter } from './lautsprecher';
import { useMetronom } from './MetronomKontext';
import { useSeite } from './seite';
import { useStimmgeraetApi } from './StimmgeraetKontext';
import { useDialogFokus, useEscape } from './tasten';

// Akkordfolgen hören (I-10, Wunsch Marlon 2026-12-12): vier Akkorde, der
// erste ist C (die Tonika) als Bezug, die drei danach tippt man als Stufe.
// Der jeweils nächste freie Platz ist dran; ein Tipp auf einen Platz wählt ihn
// zum Ändern. Sind alle drei gesetzt, zeigt das Blatt, was es war. Danach
// spielt ein Tipp auf eine Stufe „C, dann diese Stufe“, ein Tipp auf einen
// Platz den Akkord, so wie er in der Folge klang. Regeln in @/domain/akkordfolgen.

const SCHLUESSEL = 'ueben:hoerquiz';
const startwert = () => (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
const prozent = (q: number) => `${Math.round(q * 100)} %`;
const name = (id: string | null | undefined) => (id ? stufeFinden(id)?.name ?? id : '?');
const folgeText = (akkorde: readonly (string | null)[]) => akkorde.map(name).join(' – ');
const ZU_TIPPEN = FOLGE_LAENGE - 1;

type Ansicht = 'start' | 'frage' | 'ergebnis';

export function AkkordfolgenBlatt({ schliessen, beiErgebnis }: {
  schliessen: () => void;
  beiErgebnis?: (r: { uebung: HoerUebungId; stufe: number; quote: number }) => void;
}) {
  const seite = useSeite();
  const fokus = useDialogFokus<HTMLDivElement>();
  const stimm = useStimmgeraetApi();
  const metro = useMetronom();
  const [einst, setEinstRoh] = useState<HoerEinstellung>(() => hoerEinstellungLesen(gespeichert<unknown>(SCHLUESSEL, HOER_STANDARD)));
  const [ansicht, setAnsicht] = useState<Ansicht>('start');
  const [folgen, setFolgen] = useState<Folge[]>([]);
  // Je Folge die drei getippten Stufen (null = noch frei).
  const [antworten, setAntworten] = useState<(string | null)[][]>([]);
  const [nr, setNr] = useState(0);
  const [platz, setPlatz] = useState(0);
  const [rundeStufe, setRundeStufe] = useState(1);
  // Welcher Akkord gerade klingt (Platz 0…3) — zum Mitlesen beim Hören.
  const [klingt, setKlingt] = useState<number | null>(null);
  const [hoert, setHoert] = useState<string | null>(null);
  const vorspiel = useRef<Vorspiel & { zeit: () => number } | null>(null);
  const uhr = useRef(0);
  const gemeldet = useRef(false);
  const klang = useRef({ st: stimm.stimmung, a: stimm.kammerton, laut: metro.laut });
  useEffect(() => { klang.current = { st: stimm.stimmung, a: stimm.kammerton, laut: metro.laut }; }, [stimm.stimmung, stimm.kammerton, metro.laut]);

  const stufe = einst.akkordfolgen.stufe;
  const setStufe = (s: number) => { const neu = { ...einst, akkordfolgen: { stufe: s } }; setEinstRoh(neu); speichern(SCHLUESSEL, neu); };

  const stopp = useCallback(() => {
    vorspiel.current?.stopp(); vorspiel.current = null;
    window.clearInterval(uhr.current); setKlingt(null);
  }, []);
  useEffect(() => () => stopp(), [stopp]);
  useEffect(() => { klavierVorladen(UMFANG.von, UMFANG.bis, stimm.stimmung, stimm.kammerton); }, [stimm.stimmung, stimm.kammerton]);

  // Spielen; bei einer ganzen Folge leuchtet der Platz, der gerade klingt.
  const spielen = useCallback((k: readonly Klang[], plaetze: number | null) => {
    stopp();
    const v = vorspielen(k, klang.current.st, klang.current.a, klang.current.laut);
    vorspiel.current = v;
    if (plaetze === null) return;
    uhr.current = window.setInterval(() => {
      const t = v.zeit();
      if (t >= plaetze * SCHRITT) { window.clearInterval(uhr.current); setKlingt(null); return; }
      setKlingt(t < 0 ? null : Math.floor(t / SCHRITT));
    }, 60);
  }, [stopp]);
  const folgeSpielen = useCallback((akkorde: readonly string[]) => spielen(folgeKlaenge(akkorde), akkorde.length), [spielen]);

  const zu = () => { stopp(); schliessen(); };
  useEscape(zu);

  const folge = folgen[nr];
  const meine = antworten[nr] ?? [];
  const fertig = meine.length === ZU_TIPPEN && meine.every((a) => a !== null);

  const starten = () => {
    const r = folgenErzeugen(stufe, startwert());
    gemeldet.current = false;
    setFolgen(r);
    setAntworten(r.map(() => Array<string | null>(ZU_TIPPEN).fill(null)));
    setNr(0); setPlatz(0); setHoert(null);
    setRundeStufe(stufe);
    setAnsicht('frage');
    // Jede neue Folge spielt sich selbst — direkt im Tipp (iOS gibt Ton nur aus einer Geste frei).
    folgeSpielen(r[0].akkorde);
  };

  const tippen = (id: string) => {
    if (fertig) { setHoert(id); spielen(mitBezug(id), null); return; }
    const neu = meine.map((x, k) => (k === platz ? id : x));
    setAntworten((a) => a.map((x, i) => (i === nr ? neu : x)));
    // Weiter zum nächsten freien Platz (hinter diesem, sonst von vorn).
    const frei = [...neu.keys()].filter((k) => neu[k] === null);
    setPlatz(frei.find((k) => k > platz) ?? frei[0] ?? platz);
  };
  const platzTippen = (k: number) => {
    if (!folge) return;
    if (fertig) { setHoert(null); spielen(akkordAusFolge(folge.akkorde, k + 1), null); return; }
    setPlatz(k);
  };

  const weiter = () => {
    stopp(); setHoert(null);
    if (nr + 1 < folgen.length) { setNr(nr + 1); setPlatz(0); folgeSpielen(folgen[nr + 1].akkorde); return; }
    setAnsicht('ergebnis');
    if (!gemeldet.current) {
      gemeldet.current = true;
      beiErgebnis?.({ uebung: 'akkordfolgen', stufe: rundeStufe, quote: folgenBewerten(folgen, antworten).quote });
    }
  };

  const ops = optionen('akkordfolgen', ansicht === 'start' ? stufe : rundeStufe);
  const soll = folge?.akkorde.slice(1) ?? [];
  const richtigZahl = fertig ? soll.filter((s, k) => meine[k] === s).length : 0;
  const auswertung = ansicht === 'ergebnis' ? folgenBewerten(folgen, antworten) : null;
  const folgeOk = (i: number) => folgen[i].akkorde.slice(1).every((s, k) => antworten[i]?.[k] === s);
  const folgeFertig = (i: number) => (antworten[i] ?? []).every((a) => a !== null);

  return createPortal(
    <div className={`blatt-hintergrund${seite.klasse}`} onClick={zu}>
      <div ref={fokus} tabIndex={-1} className="blatt space-y-4" role="dialog" aria-modal="true" aria-label="Akkordfolgen" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-extrabold">Akkordfolgen</h2>
            <p className="gedaempft text-sm">Vier Akkorde, der erste ist C — welche Stufen folgen?</p>
          </div>
          <button type="button" className="knopf knopf-leise knopf-klein" onClick={zu}>Fertig</button>
        </div>

        {ansicht === 'start' && (
          <div className="space-y-4">
            <p className="text-sm">
              Die App spielt vier Akkorde in C-Dur. Der erste ist immer C, die Tonika (I) — dein Bezug. Die drei danach tippst du als Stufe.
              Tipp: Summ den Bass mit — wohin geht er vom C aus? Und klingt der Akkord hell (Dur) oder dunkel (Moll)?
            </p>
            <div className="space-y-2">
              <span className="kennzahl-label">Stufe</span>
              <div className="ohr-stufen" role="group" aria-label="Stufe">
                {Array.from({ length: stufenAnzahl('akkordfolgen') }, (_, i) => i + 1).map((s) => (
                  <button key={s} type="button" aria-pressed={s === stufe} onClick={() => setStufe(s)}>
                    <strong>Stufe {s}</strong>
                    <span>{STUFEN_HINWEIS.akkordfolgen[s - 1]}</span>
                  </button>
                ))}
              </div>
            </div>
            <p className="gedaempft text-sm">Zur Wahl: {optionen('akkordfolgen', stufe).map((a) => `${a.name} (${a.kurz})`).join(', ')}. {FOLGEN_JE_RUNDE} Folgen je Runde.</p>
            <button type="button" className="knopf w-full" onClick={starten}>▶ Los</button>
          </div>
        )}

        {ansicht === 'frage' && folge && (
          <div className="space-y-3">
            <strong className="block">Folge {nr + 1} von {folgen.length}</strong>
            <div className="hoer-fortschritt" aria-hidden="true">
              {folgen.map((_, i) => <i key={i} className={!folgeFertig(i) ? (i === nr ? 'jetzt' : '') : folgeOk(i) ? 'richtig' : 'falsch'} />)}
            </div>

            {/* Die vier Plätze: der Bezug (fest), dann die drei zu tippenden. */}
            <div className="folge-plaetze" role="group" aria-label="Deine Folge">
              <div className={`folge-platz bezug ${klingt === 0 ? 'klingt' : ''}`} title="Bezug: immer C">
                <strong>{name(BEZUG)}</strong><small>C</small>
              </div>
              {meine.map((a, k) => {
                const zustand = !fertig ? (k === platz ? 'dran' : '') : a === soll[k] ? 'richtig' : 'falsch';
                return (
                  <button key={k} type="button" className={`folge-platz ${zustand} ${klingt === k + 1 ? 'klingt' : ''}`} onClick={() => platzTippen(k)}
                    aria-label={fertig ? `Akkord ${k + 2}: ${name(soll[k])}${a === soll[k] ? ', richtig' : `, du hast ${name(a)} getippt`} — antippen zum Anhören`
                      : `Akkord ${k + 2}: ${a ? name(a) : 'noch offen'}${k === platz ? ', ist dran' : ''}`}>
                    <strong>{fertig && a !== soll[k] ? name(soll[k]) : name(a)}</strong>
                    <small>{fertig ? (a === soll[k] ? stufeFinden(soll[k])?.kurz : `nicht ${name(a)}`) : a ? stufeFinden(a)?.kurz : `${k + 2}.`}</small>
                  </button>
                );
              })}
            </div>

            {/* Drei oder fünf Stufen in einer Reihe, sieben in zwei (4 + 3). */}
            <div className="hoer-antworten folge-antworten" role="group" aria-label="Stufe"
              style={{ '--spalten': ops.length <= 5 ? ops.length : 4 } as React.CSSProperties}>
              {ops.map((o) => (
                <button key={o.id} type="button" className={hoert === o.id ? 'hoert' : ''} onClick={() => tippen(o.id)}
                  aria-label={fertig ? `${o.name} anhören: erst C, dann ${o.kurz}` : `${o.name}, ${o.kurz}`}>
                  {o.name}<small>{o.kurz}</small>
                </button>
              ))}
            </div>

            <div className={`hoer-rueckmeldung ${!fertig ? '' : richtigZahl === ZU_TIPPEN ? 'richtig' : 'falsch'}`} aria-live="polite">
              {!fertig ? (
                <span className="gedaempft text-sm">Hör zu und tippe den {platz + 2}. Akkord.</span>
              ) : richtigZahl === ZU_TIPPEN ? (
                <strong>Richtig: {folgeText(folge.akkorde)}</strong>
              ) : (
                <>
                  <strong>Es war: {folgeText(folge.akkorde)}</strong>
                  <span className="text-sm">{richtigZahl} von {ZU_TIPPEN} richtig · du: {folgeText([BEZUG, ...meine])}</span>
                </>
              )}
            </div>
            <div className="hoer-aktionen">
              <button type="button" className="knopf knopf-leise" onClick={() => { setHoert(null); folgeSpielen(folge.akkorde); }}>↻ Nochmal anhören</button>
              <button type="button" className="knopf knopf-leise" disabled={!fertig || richtigZahl === ZU_TIPPEN}
                onClick={() => { setHoert(null); folgeSpielen([BEZUG, ...meine.map((a) => a ?? BEZUG)]); }}>So klingt deine Folge</button>
              <button type="button" className="knopf breit" disabled={!fertig} onClick={weiter}>
                {nr + 1 < folgen.length ? 'Weiter' : 'Ergebnis'}
              </button>
            </div>
            {fertig && <p className="gedaempft text-xs">Zum Vergleich: Eine Stufe antippen spielt erst C, dann sie; ein Platz oben spielt den Akkord aus der Folge.</p>}
          </div>
        )}

        {ansicht === 'ergebnis' && auswertung && (
          <div className="space-y-4">
            <div>
              <strong className="ohr-gross">{auswertung.richtig} von {auswertung.gesamt}</strong>
              <p className="gedaempft text-sm">Akkorden richtig · {prozent(auswertung.quote)} · {auswertung.folgenRichtig} von {folgen.length} Folgen ganz · Stufe {rundeStufe}</p>
            </div>
            <div className="hoer-fortschritt" aria-hidden="true">
              {folgen.map((_, i) => <i key={i} className={folgeOk(i) ? 'richtig' : 'falsch'} />)}
            </div>
            {auswertung.texte.length > 0 ? (
              <div className="space-y-1">
                <span className="kennzahl-label">Verwechslungen</span>
                <ul className="text-sm space-y-1">
                  {auswertung.texte.map((t) => <li key={t}>{t}</li>)}
                </ul>
              </div>
            ) : (
              <p className="text-sm">Alles richtig — nichts verwechselt.</p>
            )}
            <div className="hoer-aktionen">
              <button type="button" className="knopf knopf-leise" onClick={() => setAnsicht('start')}>Stufe ändern</button>
              <button type="button" className="knopf" onClick={starten}>Neue Runde</button>
            </div>
          </div>
        )}
        <LautsprecherSchalter />
      </div>
    </div>,
    seite.ziel,
  );
}
