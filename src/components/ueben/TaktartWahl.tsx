'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  NENNER, NENNER_KURZ, NENNER_NAME, taktartInNoten, taktartText, ZAEHLER_MAX, ZAEHLER_MIN, zaehlerAusText, type Nenner,
} from '@/domain/takt';
import { useEscape } from './tasten';

// Eigene Taktart (D-09, Wunsch Marlon 2026-12-12: „11/8, 34/16 — absurde
// Zahlen“): oben ein freies Feld (1–64), unten der Notenwert von der Ganzen
// bis zur Zweiunddreißigstel. Erst „Übernehmen“ setzt sie — beim Eintippen
// von „11“ soll nicht kurz ein 1/8 klicken. `nurNoten`: nur, was das
// Notenblatt setzen kann (32stel nur mit gerader Schlagzahl).
export function EigeneTaktart({ zaehler, nenner, nurNoten = false, uebernehmen }: {
  zaehler: number; nenner: Nenner; nurNoten?: boolean; uebernehmen: (zaehler: number, nenner: Nenner) => void;
}) {
  const [text, setText] = useState(String(zaehler));
  const [wert, setWert] = useState<Nenner>(nenner);
  const z = zaehlerAusText(text);
  const geht = z !== null && (!nurNoten || taktartInNoten(z, wert));
  const schritt = (d: number) => setText(String(Math.min(ZAEHLER_MAX, Math.max(ZAEHLER_MIN, (z ?? 0) + d))));
  const fertig = () => { if (geht && z !== null) uebernehmen(z, wert); };
  return (
    <div className="taktart-eigen" role="group" aria-label="Eigene Taktart">
      <div className="taktart-eigen-zeile">
        <span className="taktart-eigen-name">Schläge</span>
        <button className="rund-knopf klein" type="button" onClick={() => schritt(-1)} disabled={z !== null && z <= ZAEHLER_MIN} aria-label="Ein Schlag weniger">−</button>
        <input className="feld taktart-eigen-zahl" inputMode="numeric" value={text} aria-label={`Schläge je Takt, ${ZAEHLER_MIN} bis ${ZAEHLER_MAX}`}
          onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 2))} onFocus={(e) => e.target.select()}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); fertig(); } }} />
        <button className="rund-knopf klein" type="button" onClick={() => schritt(1)} disabled={z !== null && z >= ZAEHLER_MAX} aria-label="Ein Schlag mehr">+</button>
      </div>
      <div className="taktart-eigen-nenner" role="group" aria-label="Notenwert je Schlag">
        {NENNER.map((n) => (
          <button key={n} type="button" className="taktart-chip" aria-pressed={wert === n} title={NENNER_NAME[n]} aria-label={NENNER_NAME[n]}
            disabled={nurNoten && z !== null && !taktartInNoten(z, n)} onClick={() => setWert(n)}>
            {NENNER_KURZ[n]}
          </button>
        ))}
      </div>
      <div className="taktart-eigen-fuss">
        <span className="taktart-eigen-vorschau" aria-live="polite">{z !== null ? taktartText(z, wert) : '–'}</span>
        <button type="button" className="knopf knopf-klein" disabled={!geht} onClick={fertig}>Übernehmen</button>
      </div>
      {nurNoten && <p className="gedaempft text-xs">Im Notenblatt gehen 32stel nur mit gerader Schlagzahl.</p>}
    </div>
  );
}

// Ein Aufklapper (Popover) an einer Hülle: schließt bei jedem Tipp außerhalb
// (der Tipp selbst geht durch, wie beim Taktart-Kästchen des Widgets) und
// mit Escape. Wer selbst auf Escape hört, gatet das mit `offen`.
export function useAufklapper() {
  const [offen, setOffen] = useState(false);
  const huelle = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!offen) return;
    const zu = (e: PointerEvent) => { if (!huelle.current?.contains(e.target as Node)) setOffen(false); };
    document.addEventListener('pointerdown', zu, true);
    return () => document.removeEventListener('pointerdown', zu, true);
  }, [offen]);
  const schliessen = useCallback(() => setOffen(false), []);
  useEscape(schliessen, offen);
  return { offen, setOffen, huelle, schliessen };
}
