'use client';

import { useRef, useState } from 'react';
import {
  istUeblich, NENNER, NENNER_NAME, nennerSchritt, schlaegeJeTakt, schlagName, TAKTARTEN, taktartText, unterteilungen, ZAEHLER_MAX, ZAEHLER_MIN,
  zaehlerAusText,
} from '@/domain/takt';
import { ANTEIL_MAX, ANTEIL_MIN, ANTEILE, swingMoeglich, teileJeSchlag, zwischenAkzent, zweiVierMoeglich } from '@/domain/swing';
import { tempoBezeichnung } from '@/domain/ueben';
import type { Klang } from './klang';
import { HintergrundSchalter, LautsprecherSchalter, MischenSchalter } from './lautsprecher';
import { useMetronom } from './MetronomKontext';

// Klänge (D-09): die drei ersten von Anfang an, dazu typische Studio-Klicks —
// selbst erzeugt und nur angelehnt an das, was die DAWs mitbringen.
const KLAENGE: { k: Klang; name: string; text: string }[] = [
  { k: 'holz', name: 'Holzblock', text: 'warm, hölzern' },
  { k: 'klick', name: 'Klick', text: 'trocken, knackig' },
  { k: 'glocke', name: 'Glocke', text: 'hell, klingt nach' },
  { k: 'piep', name: 'Piep', text: 'Sinus-Piep, à la Pro Tools' },
  { k: 'tick', name: 'Tick', text: 'kurz, digital, à la Ableton' },
  { k: 'stick', name: 'Sticks', text: 'Rimshot, à la Logic' },
  { k: 'kuhglocke', name: 'Kuhglocke', text: 'wie vom Drumcomputer' },
  { k: 'drums', name: 'Drums', text: 'Kick auf der Eins, sonst Hi-Hat' },
];
const AKZENT_NAME = { betont: 'betont', normal: 'normal', leise: 'leise', stumm: 'stumm' } as const;

export function Metronom() {
  const {
    bpm, setBpm, laeuft, start, stopp, aktiv, takt, nenner, taktartSetzen, akzente, akzentWechseln, zwischen, zwischenWechseln,
    unter, setUnter, klang, setKlang, klangProbe, laut, setLaut, trainer, setTrainer, swing, setSwing,
  } = useMetronom();
  const teile = teileJeSchlag(takt, nenner, unter, swing);
  const zweiVier = zweiVierMoeglich(takt, nenner), swingGeht = swingMoeglich(takt, nenner);
  const taps = useRef<number[]>([]);
  function tippen() {
    const jetzt = performance.now();
    taps.current = [...taps.current.filter((t) => jetzt - t < 2500), jetzt].slice(-8);
    if (taps.current.length >= 3) {
      const abst = taps.current.slice(1).map((t, i) => t - taps.current[i]);
      setBpm(Math.min(300, Math.max(20, Math.round(60000 / (abst.reduce((x, y) => x + y, 0) / abst.length)))));
    }
  }

  const setzen = setBpm;
  const [eingabe, setEingabe] = useState<string | null>(null);
  function eingabeUebernehmen() {
    const n = Number(eingabe);
    if (n) setzen(n);
    setEingabe(null);
  }
  // Zähler frei eintippen (D-09), wie das Tempo: übernommen beim Verlassen oder mit Enter.
  const [zaehlerText, setZaehlerText] = useState<string | null>(null);
  function zaehlerUebernehmen() {
    const z = zaehlerAusText(zaehlerText ?? '');
    if (z) taktartSetzen(z, nenner);
    setZaehlerText(null);
  }
  const eigene = !istUeblich(takt, nenner);

  return (
    <div className="metronom space-y-5">
      <div className="text-center">
        {eingabe !== null ? (
          <input className="tempo-zahl tempo-eingabe" autoFocus inputMode="numeric" value={eingabe} aria-label="Tempo eingeben"
            onChange={(e) => setEingabe(e.target.value.replace(/\D/g, '').slice(0, 3))}
            onBlur={eingabeUebernehmen} onKeyDown={(e) => { if (e.key === 'Enter') eingabeUebernehmen(); if (e.key === 'Escape') setEingabe(null); }} />
        ) : (
          <button type="button" className="tempo-zahl" onClick={() => setEingabe(String(bpm))} aria-label={`Tempo ${bpm}, antippen zum Eingeben`}>{bpm}</button>
        )}
        <div className="tempo-name">
          {tempoBezeichnung(bpm)}{schlagName(takt, nenner) !== 'Viertel' ? ` · je ${schlagName(takt, nenner)}` : ''}{trainer.an && laeuft ? ' · Trainer läuft' : ''}
        </div>
      </div>

      {/* Je Schlag der große Punkt, darunter seine Zwischenklicks (D-09) —
          jeder Klick einzeln: betont, normal, leise, stumm. Die Zeile der
          kleinen Punkte ist immer da, damit nichts springt. */}
      <div className="schlaege" role="group" aria-label="Klicks im Takt — antippen: betont, normal, leise, stumm">
        {akzente.map((a, i) => (
          <div key={i} className="schlag-spalte">
            <button type="button" onClick={() => akzentWechseln(i)} className={`schlag schlag-${a} ${aktiv?.schlag === i ? (aktiv.sub === 0 ? 'an' : 'halb') : ''}`}
              aria-label={`Schlag ${i + 1}: ${AKZENT_NAME[a]}`}>
              <span>{i + 1}</span>
            </button>
            <div className="schlag-teile">
              {Array.from({ length: teile - 1 }, (_, j) => {
                const sub = j + 1, za = zwischenAkzent(zwischen, i, sub, a);
                return (
                  <button key={sub} type="button" onClick={() => zwischenWechseln(i, sub)}
                    className={`teil teil-${za} ${aktiv?.schlag === i && aktiv.sub === sub ? 'an' : ''}`}
                    aria-label={`Schlag ${i + 1}, Zwischenklick ${sub}: ${AKZENT_NAME[za]}`} />
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <input className="regler" type="range" min={20} max={300} value={bpm} onChange={(e) => setzen(Number(e.target.value))} aria-label="Tempo" />

      <div className="flex items-center justify-center gap-4">
        <div className="flex flex-col gap-2">
          <button className="rund-knopf breit" type="button" onClick={() => setzen(bpm / 1.1)} aria-label="10 Prozent langsamer">−10 %</button>
          <button className="rund-knopf breit" type="button" onClick={() => setzen(bpm - 1)} aria-label="Ein Schlag langsamer">−1</button>
        </div>
        <button className={`start-knopf ${laeuft ? 'laeuft' : ''}`} type="button" onClick={laeuft ? stopp : start} aria-label={laeuft ? 'Stopp' : 'Start'}>
          {laeuft ? <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
            : <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></svg>}
        </button>
        <div className="flex flex-col gap-2">
          <button className="rund-knopf breit" type="button" onClick={() => setzen(bpm * 1.1)} aria-label="10 Prozent schneller">+10 %</button>
          <button className="rund-knopf breit" type="button" onClick={() => setzen(bpm + 1)} aria-label="Ein Schlag schneller">+1</button>
        </div>
      </div>

      <div className="flex justify-center">
        <button className="knopf knopf-leise knopf-klein" type="button" onClick={tippen}>Tempo tippen</button>
      </div>

      {/* Taktart (D-05): Zähler über Nenner wie in den Noten, daneben die
          üblichen Taktarten zum Antippen. Kein System-Auswahlfeld. */}
      <div className="taktart" role="group" aria-label="Taktart">
        <div className="taktart-bruch" role="group" aria-label={`Taktart ${taktartText(takt, nenner)}`}>
          <div className="taktart-zeile">
            <button className="rund-knopf klein" type="button" onClick={() => taktartSetzen(takt - 1, nenner)} disabled={takt <= ZAEHLER_MIN} aria-label="Ein Schlag weniger je Takt">−</button>
            {zaehlerText !== null ? (
              <input className="taktart-zahl tempo-eingabe" autoFocus inputMode="numeric" value={zaehlerText} aria-label={`Schläge je Takt eingeben, ${ZAEHLER_MIN} bis ${ZAEHLER_MAX}`}
                onChange={(e) => setZaehlerText(e.target.value.replace(/\D/g, '').slice(0, 2))} onFocus={(e) => e.target.select()}
                onBlur={zaehlerUebernehmen} onKeyDown={(e) => { if (e.key === 'Enter') zaehlerUebernehmen(); if (e.key === 'Escape') setZaehlerText(null); }} />
            ) : (
              <button type="button" className="taktart-zahl" onClick={() => setZaehlerText(String(takt))} aria-label={`${takt} Schläge je Takt, antippen zum Eingeben`}>{takt}</button>
            )}
            <button className="rund-knopf klein" type="button" onClick={() => taktartSetzen(takt + 1, nenner)} disabled={takt >= ZAEHLER_MAX} aria-label="Ein Schlag mehr je Takt">+</button>
          </div>
          <span className="taktart-strich" aria-hidden="true" />
          <div className="taktart-zeile">
            <button className="rund-knopf klein" type="button" onClick={() => taktartSetzen(takt, nennerSchritt(nenner, -1))} disabled={nenner === NENNER[0]} aria-label="Längerer Notenwert je Schlag">−</button>
            <span className="taktart-zahl" aria-live="polite" title={NENNER_NAME[nenner]}>{nenner}</span>
            <button className="rund-knopf klein" type="button" onClick={() => taktartSetzen(takt, nennerSchritt(nenner, 1))} disabled={nenner === NENNER[NENNER.length - 1]} aria-label="Kürzerer Notenwert je Schlag">+</button>
          </div>
        </div>
        <div className="taktart-wahl" role="group" aria-label="Übliche Taktarten">
          {TAKTARTEN.map(([z, n]) => (
            <button key={`${z}/${n}`} type="button" className="taktart-chip" aria-pressed={z === takt && n === nenner} onClick={() => taktartSetzen(z, n)}>
              {taktartText(z, n)}
            </button>
          ))}
          {/* Eigene Taktart (D-09): steht die aktuelle nicht in der Schnellwahl, zeigt der Knopf sie; antippen = Zähler eintippen. */}
          <button type="button" className="taktart-chip eigen" aria-pressed={eigene} onClick={() => setZaehlerText(String(takt))}
            aria-label={eigene ? `Eigene Taktart ${taktartText(takt, nenner)}, antippen zum Ändern` : 'Eigene Taktart eintippen'}>
            {eigene ? `Eigene: ${taktartText(takt, nenner)}` : 'Eigene…'}
          </button>
        </div>
      </div>
      <p className="gedaempft -mt-3 text-center text-xs">
        Das Tempo gilt je {schlagName(takt, nenner)}: {schlaegeJeTakt(takt, nenner)} {schlaegeJeTakt(takt, nenner) === 1 ? 'Schlag' : 'Schläge'} je Takt
        {schlaegeJeTakt(takt, nenner) !== takt ? `, je ${takt / schlaegeJeTakt(takt, nenner)} ${NENNER_NAME[nenner]}` : ''}.
      </p>

      <div className="segment" role="group" aria-label="Unterteilung">
        {unterteilungen(takt, nenner).map((u) => (
          <button key={u.n} type="button" aria-pressed={unter === u.n} onClick={() => setUnter(u.n)} title={u.name}>
            <span className="block text-lg leading-none">{u.zeichen}</span><span className="block text-[0.7rem]">{u.kurz}</span>
          </button>
        ))}
      </div>

      {/* Swing (I-17): feste Höhe, nichts verschiebt sich — nicht Mögliches ist abgeblendet. */}
      <div className="swing-block" role="group" aria-label="Swing">
        <button type="button" className="swing-chip" aria-pressed={swing.zweiVier && zweiVier} disabled={!zweiVier}
          onClick={() => setSwing({ ...swing, zweiVier: !swing.zweiVier })}>
          Klick nur auf 2 und 4
        </button>
        <div className="segment" role="group" aria-label="Achtel hörbar, Swing-Anteil">
          <button type="button" aria-pressed={!swing.achtel || !swingGeht} disabled={!swingGeht} onClick={() => setSwing({ ...swing, achtel: false })}>Achtel aus</button>
          {ANTEILE.map((a) => (
            <button key={a.anteil} type="button" disabled={!swingGeht} aria-pressed={swingGeht && swing.achtel && swing.anteil === a.anteil}
              onClick={() => setSwing({ ...swing, achtel: true, anteil: a.anteil })}>
              <span className="block">{a.name}</span><span className="block text-[0.7rem]">{a.anteil} %</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-3 text-sm">Swing {swing.anteil} %
          <input className="regler flex-1" type="range" min={ANTEIL_MIN} max={ANTEIL_MAX} step={1} value={swing.anteil} disabled={!swing.achtel || !swingGeht}
            onChange={(e) => setSwing({ ...swing, anteil: Number(e.target.value) })} aria-label="Swing-Anteil in Prozent" />
        </label>
        <p className="gedaempft text-xs">
          {!zweiVier && !swingGeht ? 'In dieser Taktart gibt es weder „2 und 4“ noch Swing-Achtel.'
            : !zweiVier ? '„Nur 2 und 4“ gibt es bei einfachen Taktarten mit gerader Schlagzahl ab vier (4/4, 6/4 …).'
              : !swingGeht ? 'Swing-Achtel gibt es nicht in zusammengesetzten Takten.'
                : 'Hörbare Achtel ersetzen die Unterteilung; jedes „und“ lässt sich oben eigens einstellen.'}
        </p>
      </div>

      <details className="space-y-3">
        <summary className="cursor-pointer text-sm font-semibold">Klang, Lautstärke, Lautsprecher, Hintergrund, Tempo-Trainer</summary>
        {/* Klang (D-09): antippen wählt und spielt ihn kurz an (eins und zwei und), solange das Metronom steht. */}
        <div className="klang-wahl mt-3" role="group" aria-label="Klang">
          {KLAENGE.map((k) => (
            <button key={k.k} type="button" className="klang-chip" aria-pressed={klang === k.k} onClick={() => { setKlang(k.k); klangProbe(k.k); }}>
              <span className="block font-semibold">{k.name}</span><span className="block text-[0.7rem]">{k.text}</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-3 text-sm">Lautstärke
          <input className="regler flex-1" type="range" min={0} max={1} step={0.05} value={laut} onChange={(e) => setLaut(Number(e.target.value))} />
        </label>
        <LautsprecherSchalter hinweis="An: Klick aus dem Lautsprecher, auch wenn Stimmgerät oder Aufnahme mithören. Aus: für Kopfhörer — rohes Mikrofon." />
        {/* D-08: Hintergrund und Mischen — dieselben Schalter wie in den Einstellungen. */}
        <HintergrundSchalter />
        <MischenSchalter />
        <div className="karte space-y-2">
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={trainer.an} onChange={(e) => setTrainer({ ...trainer, an: e.target.checked })} /> Tempo-Trainer
          </label>
          <p className="text-sm">
            Ab dem Start-Tempo alle
            <input className="feld feld-zahl mx-1 text-center" inputMode="numeric" value={trainer.takte} onChange={(e) => setTrainer({ ...trainer, takte: Number(e.target.value.replace(/\D/g, '')) || 1 })} aria-label="Takte" />
            Takte um
            <input className="feld feld-zahl mx-1 text-center" inputMode="numeric" value={trainer.schritt} onChange={(e) => setTrainer({ ...trainer, schritt: Number(e.target.value.replace(/\D/g, '')) || 1 })} aria-label="Schritt" />
            schneller, bis
            <input className="feld feld-zahl mx-1 text-center" inputMode="numeric" value={trainer.ziel} onChange={(e) => setTrainer({ ...trainer, ziel: Number(e.target.value.replace(/\D/g, '')) || 120 })} aria-label="Zieltempo" />
          </p>
        </div>
        <p className="gedaempft text-xs">
          Punkte antippen: betont → normal → leise → stumm — die großen sind die Schläge, die kleinen darunter die Zwischenklicks
          (Unterteilung oder hörbare Achtel). Der Bildschirm bleibt an, solange das Metronom läuft.
        </p>
      </details>
    </div>
  );
}
