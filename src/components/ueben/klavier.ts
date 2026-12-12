'use client';

import { STIMMUNGEN, tonFrequenz, type Stimmung } from '@/domain/ueben';
import type { Klang } from '@/domain/notensatz';
import { anschlagFilter, anschlagFinden, aufnahmeFuer, DAEMPFER, klavierDatei, tastenFuer, tonZeiten } from '@/domain/klavierklang';
import { wiedergabeSitzung } from './klang';

// Vorspielen (G-04) mit Klavierklang: Aufnahmen eines echten Flügels
// (Salamander Grand Piano, @/domain/klavierklang), beim ersten Gebrauch geholt
// (offline aus dem Vorab-Cache) und dekodiert, dann im Speicher. Fehlt eine
// Aufnahme noch (allererstes Laden, alter Browser), spielt dieser Ton den
// erzeugten Klang von früher — nie Stille.
//
// Alles läuft über einen Bus je Kontext (`klavierBus`): Lautstärke, ein wenig
// Raum und ein Begrenzer. Früher gingen die Töne roh hinaus, je Ton zwei
// Oszillatoren mit voller Welle und tiefe Töne angehoben — ein Akkord mit drei
// oder vier tiefen Tönen übersteuerte und verzerrte (das „Beißen“).

interface Aufnahme { puffer: AudioBuffer; anschlag: number }
const fertig = new Map<number, Aufnahme>();
const laeuft = new Map<number, Promise<void>>();
let fehlerBis = 0;
let dekoder: BaseAudioContext | null = null;

// Offline dekodiert: belegt keine Audio-Hardware und braucht keine Tipp-Geste.
// 22,05 kHz genügen (die Aufnahmen reichen kaum über 8 kHz) und halbieren den
// Speicher gegenüber 44,1 kHz.
function dekoderHolen(): BaseAudioContext {
  if (!dekoder) {
    try { dekoder = new OfflineAudioContext(2, 1, 22050); } catch { dekoder = new OfflineAudioContext(2, 1, 44100); }
  }
  return dekoder;
}

function tasteLaden(taste: number): Promise<void> {
  if (fertig.has(taste)) return Promise.resolve();
  let p = laeuft.get(taste);
  if (!p) {
    if (Date.now() < fehlerBis) return Promise.resolve();
    p = (async () => {
      const antwort = await fetch(klavierDatei(taste));
      if (!antwort.ok) throw new Error(`${antwort.status}`);
      const puffer = await dekoderHolen().decodeAudioData(await antwort.arrayBuffer());
      const kanaele = Array.from({ length: puffer.numberOfChannels }, (_, i) => puffer.getChannelData(i));
      fertig.set(taste, { puffer, anschlag: anschlagFinden(kanaele, puffer.sampleRate) });
    })().catch(() => { fehlerBis = Date.now() + 30_000; }).finally(() => { laeuft.delete(taste); });
    laeuft.set(taste, p);
  }
  return p;
}

/** Die Aufnahmen für diese klingenden Frequenzen holen (schon geladene sofort). */
export function klavierVorbereiten(frequenzen: Iterable<number>): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  return Promise.all(tastenFuer(frequenzen).map(tasteLaden)).then(() => undefined);
}

/** Liegen alle Aufnahmen für diese Frequenzen bereit? */
export const klavierBereit = (frequenzen: Iterable<number>) => tastenFuer(frequenzen).every((t) => fertig.has(t));

/** Auf die Aufnahmen warten — höchstens `ms`; danach spielt, was fehlt, erzeugt. */
export function klavierAbwarten(frequenzen: Iterable<number>, ms: number): Promise<void> {
  const liste = [...frequenzen];
  if (klavierBereit(liste)) return Promise.resolve();
  return Promise.race([klavierVorbereiten(liste), new Promise<void>((ok) => setTimeout(ok, ms))]);
}

/** Notierte Töne von `von` bis `bis` vorab laden (Ohr-Trainer, Hör-Übungen: beim Öffnen). */
export function klavierVorladen(von: number, bis: number, stimmung: Stimmung, kammerton: number) {
  const f: number[] = [];
  for (let m = von; m <= bis; m++) f.push(klingend(m, stimmung, kammerton));
  void klavierVorbereiten(f);
}

// Pegel je Ton: die Aufnahmen sind auf einen Effektivwert von 0,1 angeglichen
// (Spitzen um 0,4); so klingt ein einzelner Ton etwa so laut wie früher.
const KLAVIER_PEGEL = 1.6;

// Einen Ton planen: `frequenz` klingend, `beginn`/`dauer` in Kontextzeit, `staerke` 0…1.
export function klavierTon(ctx: BaseAudioContext, ziel: AudioNode, frequenz: number, beginn: number, dauer: number, staerke = 1) {
  const { taste, rate } = aufnahmeFuer(frequenz);
  const a = fertig.get(taste);
  if (!a) {
    void tasteLaden(taste);
    erzeugterTon(ctx, ziel, frequenz, beginn, dauer, staerke);
    return;
  }
  const quelle = ctx.createBufferSource();
  quelle.buffer = a.puffer;
  quelle.playbackRate.value = rate;
  const { daempfen, stopp } = tonZeiten(beginn, dauer, a.puffer.duration - a.anschlag, rate);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(KLAVIER_PEGEL * staerke, beginn);
  gain.gain.setTargetAtTime(0, daempfen, DAEMPFER);
  const grenze = anschlagFilter(staerke);
  if (grenze === null) quelle.connect(gain);
  else {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = grenze;
    filter.Q.value = 0.5;
    quelle.connect(filter); filter.connect(gain);
  }
  gain.connect(ziel);
  quelle.start(beginn, a.anschlag);
  quelle.stop(stopp);
}

// Ersatz, solange eine Aufnahme fehlt: ein Klavier-ähnlicher Ton aus Web Audio
// (Obertonwelle, Tiefpass, der nach dem Anschlag zugeht, Hüllkurve). Anders
// als früher klingt er ganz aus statt auf einem Drittel stehen zu bleiben, und
// die beiden Oszillatoren teilen sich den Pegel, statt ihn zu verdoppeln.
const welle = new WeakMap<BaseAudioContext, PeriodicWave>();
function klavierWelle(ctx: BaseAudioContext): PeriodicWave {
  let w = welle.get(ctx);
  if (!w) {
    // Obertöne eines angeschlagenen Saite: fallend, der zweite etwas stärker.
    const amp = [0, 1, 0.55, 0.3, 0.2, 0.12, 0.07, 0.04, 0.025, 0.015];
    const real = new Float32Array(amp.length), imag = Float32Array.from(amp);
    w = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    welle.set(ctx, w);
  }
  return w;
}

function erzeugterTon(ctx: BaseAudioContext, ziel: AudioNode, frequenz: number, beginn: number, dauer: number, staerke = 1) {
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(klavierWelle(ctx));
  osc.frequency.value = frequenz;
  // Zweiter, leicht verstimmter Oszillator für Wärme (zwei Saiten).
  const osc2 = ctx.createOscillator();
  osc2.setPeriodicWave(klavierWelle(ctx));
  osc2.frequency.value = frequenz;
  osc2.detune.value = 2;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.4;
  const hell = Math.min(9000, Math.max(frequenz * 6, 1200)), dunkel = Math.max(frequenz * 1.5, 300);
  filter.frequency.setValueAtTime(hell, beginn);
  filter.frequency.setTargetAtTime(dunkel, beginn + 0.01, 0.35);
  const gain = ctx.createGain();
  const pegel = staerke * 0.16;
  // Tiefe Töne klingen länger nach, hohe kürzer — wie am Klavier.
  const nachklang = Math.min(2.5, Math.max(0.6, 2.5 * Math.pow(110 / frequenz, 0.5)));
  const ende = beginn + dauer;
  gain.gain.setValueAtTime(0, beginn);
  gain.gain.linearRampToValueAtTime(pegel, beginn + 0.004);
  gain.gain.setTargetAtTime(pegel * 0.4, beginn + 0.004, 0.25);
  gain.gain.setTargetAtTime(0, beginn + 0.4, nachklang);
  gain.gain.setTargetAtTime(0, ende, 0.035);
  osc.connect(filter); osc2.connect(filter);
  filter.connect(gain); gain.connect(ziel);
  osc.start(beginn); osc2.start(beginn);
  osc.stop(ende + 0.3); osc2.stop(ende + 0.3);
}

// Ein kleiner Raum für den Bus: Rauschen, das in gut einer Sekunde ausklingt
// und dabei dunkler wird, links und rechts verschieden. Je Kontext einmal.
const raeume = new WeakMap<BaseAudioContext, AudioBuffer>();
function raumImpuls(ctx: BaseAudioContext): AudioBuffer {
  let b = raeume.get(ctx);
  if (b) return b;
  const rate = ctx.sampleRate, n = Math.floor(rate * 1.3);
  b = ctx.createBuffer(2, n, rate);
  for (let k = 0; k < 2; k++) {
    const d = b.getChannelData(k);
    let zufall = 1234567 + k * 7654321, tief = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      zufall = (zufall * 16807) % 2147483647;
      const r = zufall / 1073741823 - 1;
      tief += (r - tief) * (0.9 - 0.82 * Math.min(1, t / 1.1));
      d[i] = t < 0.012 ? 0 : tief * Math.exp(-t / 0.22);
    }
  }
  raeume.set(ctx, b);
  return b;
}

// Raum-Anteil am Bus.
const RAUM = 0.22;

/**
 * Ziel für Klavier und Bass eines Kontexts: Lautstärke (`gain` des Rückgabewerts),
 * ein wenig Raum und ein Begrenzer, der Akkorde und dichte Stellen auffängt,
 * bevor sie übersteuern.
 */
export function klavierBus(ctx: BaseAudioContext, laut: number): GainNode {
  const eingang = ctx.createGain();
  eingang.gain.value = Math.max(0.05, laut);
  // Der Begrenzer hebt leise Stellen etwas an (Aufholverstärkung des Browsers,
  // gut 4 dB); `ausgang` lässt danach Luft bis zur Vollaussteuerung.
  const begrenzer = ctx.createDynamicsCompressor();
  begrenzer.threshold.value = -16;
  begrenzer.knee.value = 10;
  begrenzer.ratio.value = 8;
  begrenzer.attack.value = 0.003;
  begrenzer.release.value = 0.25;
  const raum = ctx.createConvolver();
  raum.buffer = raumImpuls(ctx);
  const nass = ctx.createGain();
  nass.gain.value = RAUM;
  const ausgang = ctx.createGain();
  ausgang.gain.value = 0.9;
  eingang.connect(begrenzer);
  eingang.connect(raum); raum.connect(nass); nass.connect(begrenzer);
  begrenzer.connect(ausgang); ausgang.connect(ctx.destination);
  return eingang;
}

// Bass der Begleitung (I-04): gezupft — Obertöne, die auch ein
// Handy-Lautsprecher wiedergibt (der Grundton allein wäre dort kaum zu
// hören), ein Tiefpass, der schnell zugeht, kurzer Anschlag, ausklingend.
const bassWellen = new WeakMap<BaseAudioContext, PeriodicWave>();
function bassWelle(ctx: BaseAudioContext): PeriodicWave {
  let w = bassWellen.get(ctx);
  if (!w) {
    const amp = [0, 1, 0.7, 0.45, 0.28, 0.16, 0.08, 0.04];
    w = ctx.createPeriodicWave(new Float32Array(amp.length), Float32Array.from(amp), { disableNormalization: false });
    bassWellen.set(ctx, w);
  }
  return w;
}
export function bassTon(ctx: BaseAudioContext, ziel: AudioNode, frequenz: number, beginn: number, dauer: number, staerke = 1) {
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(bassWelle(ctx));
  osc.frequency.value = frequenz;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.7;
  filter.frequency.setValueAtTime(Math.max(frequenz * 8, 700), beginn);
  filter.frequency.setTargetAtTime(Math.max(frequenz * 3, 260), beginn + 0.01, 0.12);
  const gain = ctx.createGain();
  // Über den Bus (Begrenzer mit Aufholverstärkung) etwas leiser als früher roh,
  // damit er wie vorher unter den Akkorden bleibt.
  const pegel = staerke * 0.3;
  const ende = beginn + dauer;
  gain.gain.setValueAtTime(0, beginn);
  gain.gain.linearRampToValueAtTime(pegel, beginn + 0.006);
  gain.gain.setTargetAtTime(pegel * 0.55, beginn + 0.006, 0.25);
  gain.gain.setTargetAtTime(0, ende, 0.04);
  osc.connect(filter); filter.connect(gain); gain.connect(ziel);
  osc.start(beginn); osc.stop(ende + 0.3);
}

// Ein Klang mit seiner Stimme: Bass gezupft, alles andere Klavier.
export function klangSpielen(ctx: BaseAudioContext, ziel: AudioNode, k: Klang, frequenz: number, beginn: number) {
  if (k.stimme === 'bass') bassTon(ctx, ziel, frequenz, beginn, k.dauer, k.staerke ?? 1);
  else klavierTon(ctx, ziel, frequenz, beginn, k.dauer, k.staerke ?? 1);
}

// Notierte Tonhöhe → klingende Frequenz (Instrument und Kammerton wie im Stimmgerät).
export const klingend = (midi: number, stimmung: Stimmung, kammerton: number) => tonFrequenz(midi - STIMMUNGEN[stimmung], kammerton);

export interface Vorspiel { ctx: AudioContext; beginn: number; stopp: () => void }

// Fehlen beim Vorspielen noch Aufnahmen (das allererste Mal), beginnt es so viel
// später und lädt bis dahin; was dann noch fehlt, klingt erzeugt.
const VORLADEN = 0.6;

// Alle Klänge vorspielen: ein frischer Kontext, Töne in einem rollenden
// Fenster von zwei Sekunden geplant (ein langes Stück legt nicht tausend
// Knoten auf einmal an). `zeit()` liefert die Stelle in Sekunden ab Schlag 1.
export function vorspielen(liste: readonly Klang[], stimmung: Stimmung, kammerton: number, laut: number): Vorspiel & { zeit: () => number } {
  // Audio-Sitzung für alle, die vorspielen (Notenblatt, Etüden, Licks,
  // Spickzettel, Hör-Übungen, Ohr-Trainer, Griffe): nach dem Mikrofon zurück
  // auf Wiedergabe (B-20).
  wiedergabeSitzung();
  const ctx = new AudioContext();
  const bus = klavierBus(ctx, laut);
  const frequenzen = liste.map((k) => klingend(k.midi, stimmung, kammerton));
  const klavier = liste.flatMap((k, i) => (k.stimme === 'bass' ? [] : [frequenzen[i]]));
  const bereit = klavierBereit(klavier);
  const beginn = ctx.currentTime + (bereit ? 0.08 : VORLADEN);
  let naechster = 0, timer = 0, aus = false;
  const planen = () => {
    if (aus) return;
    const bis = ctx.currentTime - beginn + 2;
    while (naechster < liste.length && liste[naechster].beginn < bis) {
      const i = naechster++;
      klangSpielen(ctx, bus, liste[i], frequenzen[i], beginn + liste[i].beginn);
    }
    if (naechster < liste.length) timer = window.setTimeout(planen, 500);
  };
  if (bereit) planen();
  else void klavierAbwarten(klavier, (VORLADEN - 0.15) * 1000).then(planen);
  return {
    ctx, beginn,
    zeit: () => ctx.currentTime - beginn,
    stopp: () => { aus = true; window.clearTimeout(timer); naechster = liste.length; void ctx.close(); },
  };
}
