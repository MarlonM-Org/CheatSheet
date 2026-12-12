// Klavier-Samples für das Vorspielen (G-04) aufbereiten — einmalig, nicht Teil
// des Builds. Holt die Aufnahmen des Salamander Grand Piano V3 (Alexander Holm,
// CC BY 3.0, https://archive.org/details/SalamanderGrandPianoV3) in der
// Fassung von @tonejs/piano (github.com/tambien/Piano), je kleine Terz eine
// Taste von A0 bis C8, mittlere Anschlagstärke (v9), und schreibt sie nach
// public/klavier/<midi>.mp3:
//
// • Stille vor dem Anschlag weg (2 ms Luft),
// • Lautstärke über die Tastatur angeglichen (Effektivwert der ersten 0,4 s
//   folgt einer glatten Kurve: bis C5 gleich, darüber sanft leiser — so wie
//   das Klavier selbst, nur ohne die Sprünge von Aufnahme zu Aufnahme),
// • gekürzt auf höchstens LAENGE Sekunden (hohe Töne klingen früher aus), die
//   letzten AUSBLENDEN Sekunden ausgeblendet,
// • Stereo, MP3 mit BITRATE.
//
// Aufruf: node scripts/klavier-samples.mjs   (braucht ffmpeg mit libmp3lame)

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const QUELLE = 'https://raw.githubusercontent.com/tambien/Piano/master/audio';
const ZIEL = 'public/klavier';
const RATE = 44100;
const LAENGE = 7;
const AUSBLENDEN = 1.5;
const BITRATE = '64k';
const ANSCHLAG = 'v9';

const NAMEN = ['C', 'Ds', 'Fs', 'A'];
// MIDI 21 (A0) … 108 (C8), je drei Halbtöne.
const tasten = Array.from({ length: 30 }, (_, i) => 21 + 3 * i);
const name = (midi) => `${NAMEN[(midi % 12) / 3]}${Math.floor(midi / 12) - 1}`;

// Ziel-Effektivwert der ersten 0,4 s nach dem Anschlag (Stereo-Mittel).
export function zielPegel(midi) {
  const abfall = Math.max(0, midi - 72) * (15 / 36); // dB: bis C5 gleich, bis C8 15 dB leiser
  return 0.1 * 10 ** (-abfall / 20);
}

const zwischen = mkdtempSync(join(tmpdir(), 'klavier-'));
mkdirSync(ZIEL, { recursive: true });

async function holen(datei) {
  const pfad = join(zwischen, datei);
  if (existsSync(pfad)) return pfad;
  const antwort = await fetch(`${QUELLE}/${datei}`);
  if (!antwort.ok) throw new Error(`${datei}: ${antwort.status}`);
  writeFileSync(pfad, Buffer.from(await antwort.arrayBuffer()));
  return pfad;
}

function dekodieren(pfad) {
  const roh = execFileSync('ffmpeg', ['-v', 'error', '-i', pfad, '-f', 'f32le', '-ac', '2', '-ar', String(RATE), '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(roh.buffer, roh.byteOffset, roh.byteLength / 4);
}

let summe = 0;
for (const midi of tasten) {
  const x = dekodieren(await holen(`${name(midi)}${ANSCHLAG}.mp3`));
  const n = x.length / 2;
  let spitze = 0;
  for (const v of x) spitze = Math.max(spitze, Math.abs(v));
  let einsatz = 0;
  while (einsatz < n && Math.max(Math.abs(x[2 * einsatz]), Math.abs(x[2 * einsatz + 1])) < spitze * 0.05) einsatz++;
  const von = Math.max(0, einsatz - Math.round(0.002 * RATE));
  const fenster = Math.round(0.4 * RATE);
  let q = 0;
  for (let i = einsatz; i < Math.min(n, einsatz + fenster); i++) q += x[2 * i] ** 2 + x[2 * i + 1] ** 2;
  const pegel = Math.sqrt(q / (2 * fenster));
  const verstaerkung = zielPegel(midi) / pegel;
  // Ende: wo es 50 dB unter dem Anfang liegt, höchstens LAENGE.
  const block = Math.round(0.1 * RATE);
  let bis = Math.min(n, von + LAENGE * RATE);
  for (let i = einsatz + fenster; i + block < bis; i += block) {
    let b = 0;
    for (let k = i; k < i + block; k++) b += x[2 * k] ** 2 + x[2 * k + 1] ** 2;
    if (Math.sqrt(b / (2 * block)) < pegel * 10 ** (-50 / 20)) { bis = i + block; break; }
  }
  const laenge = bis - von;
  const aus = Math.min(AUSBLENDEN * RATE, Math.floor(laenge * 0.3));
  const y = new Float32Array(laenge * 2);
  for (let i = 0; i < laenge; i++) {
    const rest = laenge - i;
    const huelle = rest < aus ? 0.5 - 0.5 * Math.cos((Math.PI * rest) / aus) : 1;
    y[2 * i] = x[2 * (von + i)] * verstaerkung * huelle;
    y[2 * i + 1] = x[2 * (von + i) + 1] * verstaerkung * huelle;
  }
  const roh = join(zwischen, `${midi}.f32`);
  writeFileSync(roh, Buffer.from(y.buffer));
  const ausgabe = join(ZIEL, `${midi}.mp3`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', roh,
    '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', BITRATE, ausgabe]);
  const groesse = statSync(ausgabe).size;
  summe += groesse;
  console.log(`${String(midi).padStart(3)} ${name(midi).padEnd(3)} ${(laenge / RATE).toFixed(1)} s  ×${verstaerkung.toFixed(2)}  ${(groesse / 1024).toFixed(0)} kB`);
}
console.log(`zusammen ${(summe / 1024).toFixed(0)} kB`);
// Lizenzhinweis neben den Dateien.
const lizenz = join(ZIEL, 'LIZENZ.txt');
if (!existsSync(lizenz) || !readFileSync(lizenz, 'utf8').includes('Salamander')) {
  writeFileSync(lizenz, `Klavier: Salamander Grand Piano V3 von Alexander Holm
https://archive.org/details/SalamanderGrandPianoV3
Lizenz: Creative Commons Namensnennung 3.0 (CC BY 3.0), https://creativecommons.org/licenses/by/3.0/
Fassung von @tonejs/piano (https://github.com/tambien/Piano), Anschlag v9.
Geändert für CheatSheet (scripts/klavier-samples.mjs): Stille vor dem Anschlag entfernt,
Lautstärke angeglichen, gekürzt und ausgeblendet, als MP3 ${BITRATE} neu kodiert.
Dateiname = MIDI-Nummer der Taste (60 = C4, A4 = 440 Hz).
`);
}
