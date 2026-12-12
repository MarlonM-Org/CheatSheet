'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { EINSTELLUNGEN_GELADEN, EINSTELLUNGEN_STAND, istAenderung, neuerStand, standLesen, type MetronomKlang } from '@/domain/einstellungen';
import { MISCHEN_SCHLUESSEL, MISCHEN_STANDARD, schalterAnfang, sitzungFuer } from '@/domain/lautsprecher';
import { HINTERGRUND_SCHLUESSEL, HINTERGRUND_STANDARD } from '@/domain/taktgeber';

// Klänge für das Metronom, einmal synthetisiert und als Puffer abgelegt —
// kurz, trocken und mit klarem Anschlag, damit man sie im Ensemble-Lärm hört.
// Seit D-09 auch typische Studio-Klicks (Sinus-Piep, digitaler Tick, Sticks,
// Kuhglocke, Drums), selbst erzeugt — angelehnt an das, was DAWs mitbringen.
export type Klang = MetronomKlang;
export type Art = 'betont' | 'normal' | 'unter';

const DAUER: Record<Klang, number> = { holz: 0.09, klick: 0.03, glocke: 0.35, piep: 0.08, tick: 0.045, stick: 0.09, kuhglocke: 0.3, drums: 0.32 };
// Angleichen (gemessen über die ersten 30 ms): kein Klang springt beim
// Wechseln heraus, keine Spitze über 1. Ein reiner Sinus klingt lauter, als er misst.
const PEGEL: Record<Klang, number> = { holz: 0.95, klick: 1, glocke: 1, piep: 0.62, tick: 1, stick: 0.9, kuhglocke: 1, drums: 1 };

// Biquad (RBJ) für die Synthese: Bandpass, Hochpass, Tiefpass.
function filter(art: 'band' | 'hoch' | 'tief', f: number, q: number, rate: number) {
  const w = (2 * Math.PI * f) / rate, cos = Math.cos(w), alpha = Math.sin(w) / (2 * q);
  let b0: number, b1: number, b2: number;
  if (art === 'band') { b0 = alpha; b1 = 0; b2 = -alpha; }
  else if (art === 'hoch') { b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2; }
  else { b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2; }
  const a0 = 1 + alpha, a1 = -2 * cos, a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x: number) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

export function klangPuffer(ctx: BaseAudioContext, klang: Klang, art: Art): AudioBuffer {
  const rate = ctx.sampleRate;
  const n = Math.floor(rate * DAUER[klang] * (klang === 'drums' && art !== 'betont' ? 0.3 : 1));
  const puffer = ctx.createBuffer(1, n, rate);
  const d = puffer.getChannelData(0);
  const hoehe = art === 'betont' ? 1.45 : art === 'unter' ? 0.8 : 1;
  let zufall = 7;
  const rauschen = () => { zufall = (zufall * 16807) % 2147483647; return zufall / 1073741823 - 1; };
  const band = filter('band', klang === 'stick' ? (art === 'betont' ? 3400 : art === 'unter' ? 2300 : 2800) : 2600, 2.2, rate);
  const hoch = filter('hoch', art === 'unter' ? 9000 : 7000, 0.8, rate);
  const glockeTief = filter('tief', 3200, 0.7, rate);
  let phase1 = 0, phase2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v = 0;
    if (klang === 'holz') {
      // Holzblock: zwei unharmonische Teiltöne, sehr schneller Abfall, kurzer Rauschanschlag
      const f = 1050 * hoehe;
      v = 0.75 * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 55)
        + 0.35 * Math.sin(2 * Math.PI * f * 2.71 * t) * Math.exp(-t * 90)
        + 0.25 * rauschen() * Math.exp(-t * 900);
    } else if (klang === 'klick') {
      v = rauschen() * Math.exp(-t * (art === 'betont' ? 260 : 380)) * (art === 'unter' ? 0.6 : 1)
        + 0.3 * Math.sin(2 * Math.PI * 3200 * hoehe * t) * Math.exp(-t * 300);
    } else if (klang === 'glocke') {
      const f = 880 * hoehe;
      v = 0.6 * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 9)
        + 0.2 * Math.sin(2 * Math.PI * f * 2 * t) * Math.exp(-t * 14)
        + 0.1 * Math.sin(2 * Math.PI * f * 3.01 * t) * Math.exp(-t * 20);
    } else if (klang === 'piep') {
      // Sinus-Piep wie der Studio-Klick vieler DAWs: reiner Ton, die Eins eine Quinte höher.
      const f = art === 'betont' ? 1760 : art === 'unter' ? 990 : 1320;
      const huelle = Math.min(1, t / 0.0015) * (t < 0.025 ? 1 : Math.exp(-(t - 0.025) * 90));
      v = 0.8 * Math.sin(2 * Math.PI * f * t) * huelle;
    } else if (klang === 'tick') {
      // Digitaler Tick: kurzer heller Ton, der in den ersten Millisekunden von oben einrastet.
      const f = art === 'betont' ? 2400 : art === 'unter' ? 1450 : 1800;
      phase1 += (2 * Math.PI * f * (1 + 0.6 * Math.exp(-t * 900))) / rate;
      v = 0.85 * Math.sin(phase1) * Math.exp(-t * 120) + 0.15 * rauschen() * Math.exp(-t * 2500);
    } else if (klang === 'stick') {
      // Sticks/Rimshot: Rauschen im Bandpass plus ein kurzer hölzerner Körper.
      v = 1.6 * band(rauschen()) * Math.exp(-t * 70)
        + 0.45 * Math.sin(2 * Math.PI * 1650 * hoehe * t) * Math.exp(-t * 130)
        + 0.3 * Math.sin(2 * Math.PI * 480 * t) * Math.exp(-t * 90);
    } else if (klang === 'kuhglocke') {
      // Kuhglocke wie aus dem Drumcomputer: zwei Rechtecke, gedämpft; die Eins eine kleine Terz höher.
      const k = art === 'betont' ? 1.19 : 1;
      phase1 += (562 * k) / rate; phase2 += (845 * k) / rate;
      const rechteck = (p: number) => (p % 1 < 0.5 ? 1 : -1);
      const roh = 0.5 * rechteck(phase1) + 0.5 * rechteck(phase2);
      v = 0.75 * glockeTief(roh) * (0.65 * Math.exp(-t * 40) + 0.35 * Math.exp(-t * 9));
    } else {
      // Drums: die Eins eine Kick (mit Hi-Hat obendrauf, damit man sie auch am
      // Handy-Lautsprecher hört), sonst eine geschlossene Hi-Hat.
      const hat = hoch(rauschen()) * Math.exp(-t * (art === 'unter' ? 90 : 55));
      if (art === 'betont') {
        phase1 += (2 * Math.PI * (48 + 110 * Math.exp(-t * 28))) / rate;
        v = 0.5 * Math.sin(phase1) * Math.exp(-t * 9) + 0.15 * rauschen() * Math.exp(-t * 600) + 0.4 * hat;
      } else {
        v = 1.1 * hat;
      }
    }
    // weicher Einsatz gegen Knacksen, weiches Ende
    const ende = Math.min(1, (n - i) / (rate * 0.004));
    d[i] = v * PEGEL[klang] * Math.min(1, i / (rate * 0.0008)) * ende * (art === 'unter' ? 0.45 : art === 'betont' ? 1 : 0.75);
  }
  return puffer;
}

function roh(k: string): string | null {
  try { return localStorage.getItem(k); } catch { return null; }
}

// Ein Schalter am Gerät (localStorage, reist nicht mit der Sicherung): beim
// ersten Lesen aus dem Speicher, geschrieben über speichern(), alle Anzeigen
// hören mit (useSchalter). `nachher` läuft nach jedem Umschalten, noch in der
// Tipp-Geste (etwa: Audio-Sitzung neu setzen).
export interface Schalter {
  standard: boolean;
  an: () => boolean;
  setzen: (an: boolean) => void;
  abonnieren: (z: () => void) => () => void;
}
export function geraeteSchalter(
  schluessel: string, standard: boolean,
  anfang: (lesen: (k: string) => string | null) => boolean = (lesen) => schalterAnfang(lesen, schluessel, standard),
  nachher?: () => void,
): Schalter {
  let wert: boolean | null = null;
  const zuhoerer = new Set<() => void>();
  const an = () => {
    if (typeof window === 'undefined') return standard;
    if (wert === null) wert = anfang(roh);
    return wert;
  };
  return {
    standard, an,
    setzen(neu) {
      if (an() === neu) return;
      wert = neu;
      speichern(schluessel, neu);
      nachher?.();
      for (const z of zuhoerer) z();
    },
    abonnieren(z) { zuhoerer.add(z); return () => { zuhoerer.delete(z); }; },
  };
}
export function useSchalter(s: Schalter): [boolean, (an: boolean) => void] {
  const an = useSyncExternalStore(s.abonnieren, s.an, () => s.standard);
  return [an, s.setzen];
}

// Mit anderen Apps mischen (D-08): gilt für jeden Klang, solange kein
// Mikrofon offen ist. Umschalten setzt die Sitzung sofort.
export const mischenSchalter = geraeteSchalter(MISCHEN_SCHLUESSEL, MISCHEN_STANDARD, undefined, () => sitzungSetzen());
// Metronom im Hintergrund (D-08): nur ohne Mischen (@/domain/taktgeber).
export const hintergrundSchalter = geraeteSchalter(HINTERGRUND_SCHLUESSEL, HINTERGRUND_STANDARD);

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };
// Audio-Sitzung (iPhone/iPad ab iOS 16.4, wo der Browser sie kennt) nach der
// Regel in @/domain/lautsprecher: Solange ein Mikrofon offen ist,
// „play-and-record“, sonst „playback“ (Ton auch bei Stummschalter, im
// Hintergrund weiter) oder — mit „Mit anderen Apps mischen“ — „ambient“.
// Früher blieb nach Stimmgerät, Einsingen oder Ohr-Trainer „play-and-record“
// stehen, bis zufällig das Metronom startete — Hör-Übungen, Spickzettel,
// Griffe spielten dann womöglich in Telefon-Lautstärke (so berichten es
// WebKit-Fehlermeldungen; auf dem Gerät nicht beobachtet).
let mikrofone = 0;
function sitzungSetzen() {
  const nav = navigator as AudioSessionNavigator;
  try { if (nav.audioSession) nav.audioSession.type = sitzungFuer(mikrofone, mischenSchalter.an()); } catch { /* egal */ }
}
// Vor jedem Ton aufrufen, in der Tipp-Geste (Metronom, Vorspielen, Drone,
// Referenzton, Aufnahmen abspielen).
export function wiedergabeSitzung() {
  sitzungSetzen();
}
// Ein Mikrofon anmelden — vor getUserMedia, damit iOS die Sitzung schon
// umgestellt hat, wenn es aufgeht (sonst klingt der Ton danach leiser). Die
// Rückgabe meldet es wieder ab, auch wenn getUserMedia scheitert.
export function mikrofonOffen(): () => void {
  mikrofone++;
  sitzungSetzen();
  let offen = true;
  return () => { if (!offen) return; offen = false; mikrofone--; sitzungSetzen(); };
}

// iPhone/iPad, vor allem als Home-Bildschirm-App: Geht die App in den
// Hintergrund, unterbricht iOS jeden AudioContext. Zurück im Vordergrund
// bleibt er stumm, und resume() hilft nicht mehr (kehrt teils nie zurück).
// Darum wird ein unterbrochener Kontext nie weiterverwendet, sondern
// geschlossen — der nächste Tipp legt in seiner Geste einen frischen an.
export function verwerfen(ctx: AudioContext | undefined) {
  if (ctx && ctx.state !== 'closed') ctx.close().catch(() => { /* egal */ });
}

// Ruft `tun` auf, sobald die App verlassen wird: andere App, Home-Bildschirm,
// Sperre, anderer Tab. `tun` sollte stabil sein (useCallback).
export function useBeimVerlassen(tun: () => void) {
  useEffect(() => {
    const wechsel = () => { if (document.visibilityState === 'hidden') tun(); };
    document.addEventListener('visibilitychange', wechsel);
    return () => document.removeEventListener('visibilitychange', wechsel);
  }, [tun]);
}

// Gegenstück: Ruft `tun` auf, wenn die App wieder vorn ist. `tun` sollte stabil sein.
export function useBeimZurueckkommen(tun: () => void) {
  useEffect(() => {
    const wechsel = () => { if (document.visibilityState === 'visible') tun(); };
    document.addEventListener('visibilitychange', wechsel);
    return () => document.removeEventListener('visibilitychange', wechsel);
  }, [tun]);
}

type WakeLockNavigator = Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
// Bildschirm nicht ausgehen lassen, solange Metronom oder Stimmgerät laufen.
export async function wachHalten(): Promise<(() => void) | null> {
  try {
    const sperre = await (navigator as WakeLockNavigator).wakeLock?.request('screen');
    return sperre ? () => { void sperre.release(); } : null;
  } catch { return null; }
}

export function gespeichert<T>(k: string, standard: T): T {
  if (typeof window === 'undefined') return standard;
  try { const v = localStorage.getItem(k); return v === null ? standard : (JSON.parse(v) as T); } catch { return standard; }
}
// Ändert sich dabei ein Wert, der mit der Sicherung reist, wirklich, rückt
// der Zeitstempel der Einstellungen vor (@/domain/einstellungen). Dieselben
// Werte noch einmal — so schreiben die Anbieter beim Start — bewegen ihn nicht.
export function speichern(k: string, v: unknown) {
  try {
    const geaendert = istAenderung(k, localStorage.getItem(k), v);
    localStorage.setItem(k, JSON.stringify(v));
    if (geaendert) localStorage.setItem(EINSTELLUNGEN_STAND, String(neuerStand(standLesen(localStorage.getItem(EINSTELLUNGEN_STAND)), Date.now())));
  } catch { /* egal */ }
}

// Ruft `tun` auf, nachdem eine Sicherung Einstellungen übernommen hat — wer
// Werte im Speicher hält, liest sie dann neu. `tun` sollte stabil sein.
export function useEinstellungenGeladen(tun: () => void) {
  useEffect(() => {
    window.addEventListener(EINSTELLUNGEN_GELADEN, tun);
    return () => window.removeEventListener(EINSTELLUNGEN_GELADEN, tun);
  }, [tun]);
}
