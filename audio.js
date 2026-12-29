import { media } from './resources.js';
const storageKey = 'koukai-biyori-sound-v1';
export const settings = { bgm: true, voice: true, se: true };
export let muted = false;
const levels = { bgm: 100, se: 100 };
const tracks = { instrumental: 'audio/bgm.mp3', song: 'audio/bgm_song.mp3' };
export let bgmTrack = 'instrumental';
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  muted = saved?.muted === true;
  if (Object.hasOwn(tracks, saved?.bgmTrack)) bgmTrack = saved.bgmTrack;
  for (const key of Object.keys(settings)) {
    if (typeof saved?.[key] === 'boolean') settings[key] = saved[key];
  }
  for (const key of Object.keys(levels)) {
    const value = saved?.levels?.[key];
    if (Number.isInteger(value) && value >= 0 && value <= 100) levels[key] = value;
  }
} catch {}

export function level(key) {
  if (key !== 'voice') return levels[key];
  // The shared fader passes through (0, 0), (55, 85) and (100, 100).
  const se = 55, voice = 85;
  return levels.se <= se
    ? (levels.se * voice) / se
    : voice + ((levels.se - se) * (100 - voice)) / (100 - se);
}

export function audible(key) {
  return !muted && settings[key] && level(key) > 0;
}

const music = new Audio(media(tracks[bgmTrack]));
music.loop = true;
let context, musicGain, effectsGain, voiceGain, voiceSource, speech;
let active = false;
let effectsUntil = 0;

function output(value) {
  const node = context.createGain();
  node.gain.value = value;
  node.connect(context.destination);
  return node;
}

function adjust(node, value, fallback) {
  if (node) {
    // An idle effects bus can suspend its fade until the next sound in Chrome.
    // Set its level immediately while silent. Fade only over playing sounds.
    if (node === effectsGain && context.currentTime >= effectsUntil) {
      node.gain.cancelScheduledValues(0);
      node.gain.value = value;
      return;
    }
    node.gain.setTargetAtTime(value, context.currentTime, speech ? 0.01 : 0.05);
  } else if (fallback) {
    fallback.volume = value;
  }
}

function mix() {
  const bgm = level('bgm') / 100;
  const se = audible('se') ? level('se') / 100 : 0;
  adjust(musicGain, speech ? bgm * 0.55 : bgm, music);
  adjust(effectsGain, speech ? se * 0.56 : se);
  if (speech) adjust(voiceSource && voiceGain, level('voice') / 100, speech);
}

function prepareAudio() {
  if (!context) {
    try {
      context = new AudioContext();
      effectsGain = output(audible('se') ? level('se') / 100 : 0);
      voiceGain = output(level('voice') / 100);
      const source = context.createMediaElementSource(music);
      musicGain = output(level('bgm') / 100);
      source.connect(musicGain);
    } catch {}
    mix();
  }
  if (context?.state === 'suspended') context.resume().catch(() => {});
}

export function unlock() {
  active = true;
  prepareAudio();
  if (audible('bgm') && music.paused) music.play().catch(() => {});
}

function applySettings() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ ...settings, levels, bgmTrack, muted }));
  } catch {}
  // Muting mid-line should still allow the listener or next speaker to take over.
  if (!audible('voice')) speech?.onended?.();
  if (!audible('bgm')) music.pause();
  mix();
  if (active) unlock();
}

export function toggleMute() {
  muted = !muted;
  applySettings();
}

export function toggle(key) {
  settings[key] = !settings[key];
  applySettings();
}

export function selectBgm(track) {
  if (!Object.hasOwn(tracks, track) || track === bgmTrack) return;
  // Reuse the same loop and gain so volume and voice ducking carry over.
  music.pause();
  bgmTrack = track;
  music.src = media(tracks[track]);
  applySettings();
}

export function setLevel(key, value) {
  if (!Object.hasOwn(levels, key) || !Number.isFinite(value)) return;
  levels[key] = Math.max(0, Math.min(100, Math.round(value)));
  applySettings();
}

export function stopVoice() {
  if (!speech) return;
  speech.onended = speech.onerror = null;
  speech.pause();
  voiceSource?.disconnect();
  voiceSource = null;
  speech = null;
  mix();
}

export function say(line, done) {
  stopVoice();
  if (!active || !audible('voice') || !line) return false;
  const src = media('audio/' + encodeURIComponent(line.filename));
  const revised = line.id === 'detective_start_01' && !src.startsWith('data:');
  const track = new Audio(revised ? src + '?v=2' : src);
  if (voiceGain) {
    try {
      voiceSource = context.createMediaElementSource(track);
      voiceSource.connect(voiceGain);
      voiceGain.gain.setValueAtTime(level('voice') / 100, context.currentTime);
    } catch {
      voiceSource = null;
    }
  }
  speech = track;
  mix();
  track.onended = track.onerror = () => {
    if (speech !== track) return;
    stopVoice();
    done?.();
  };
  track.play().catch(() => {
    if (speech === track) track.onerror();
  });
  return true;
}

export function chime(correct) {
  if (!effectsGain || !audible('se')) return;
  const start = context.currentTime;
  (correct ? [784, 1175, 1568] : [392, 523]).forEach((hz, i) => {
    const t = start + i * 0.085;
    const oscillator = context.createOscillator(),
      envelope = context.createGain();
    oscillator.frequency.value = hz;
    envelope.gain.setValueAtTime(0, t);
    envelope.gain.linearRampToValueAtTime(correct ? 0.12 : 0.078, t + 0.014);
    envelope.gain.exponentialRampToValueAtTime(0.0001, t + 0.64);
    oscillator.connect(envelope).connect(effectsGain);
    oscillator.start(t);
    oscillator.stop(t + 0.65);
    effectsUntil = Math.max(effectsUntil, t + 0.65);
  });
}

// Small, non-looping sounds share the same gain and voice ducking as the quiz chimes.
const cues = new Map();
function makeCue(kind) {
  const rate = context.sampleRate;
  const duration = {wood: .085, stamp: .115, paper: .19, glass: .34}[kind];
  const buffer = context.createBuffer(1, Math.ceil(duration * rate), rate);
  const samples = buffer.getChannelData(0);
  // Give the quieter page rustle a little more headroom against the BGM.
  const gain = {wood: 14, stamp: 14, paper: 20, glass: 12}[kind];
  let soft = 0, bass = 0, noise = 17;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const phase = 2 * Math.PI * t;
    const attack = Math.min(1, t / .002, (duration - t) / .01);
    // Keep the timbre consistent without consuming the quiz's random sequence.
    noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
    const air = noise / 2147483648 - 1;
    soft += .28 * (air - soft);
    bass += .06 * (soft - bass);
    let v;
    if (kind === 'paper') {
      // Two soft brushes with different lengths, like a sheet leaving the stack.
      const brush = Math.exp(-(((t - .047) / .029) ** 2)) +
        .62 * Math.exp(-(((t - .119) / .038) ** 2));
      v = .018 * (soft - bass) * brush;
    } else if (kind === 'glass') {
      v = .012 * Math.exp(-13 * t) * Math.sin(phase * 1320) +
        .003 * Math.exp(-25 * t) * Math.sin(phase * 3194);
    } else {
      const stamp = kind === 'stamp';
      const body = Math.sin(phase * (stamp ? 245 : 509));
      const edge = Math.sin(phase * (stamp ? 610 : 996));
      v = .015 * body * Math.exp(-(stamp ? 37 : 54) * t) +
        (.006 * edge + .016 * soft) * Math.exp(-100 * t);
    }
    samples[i] = gain * attack * v;
  }
  return buffer;
}

let lastCue = -1;
// A short sweep of glass chimes for the episode title. The individual
// strikes overlap and decay into one shimmer, independent of BGM playback.
function titleChimes() {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.ceil(rate * 1.48), rate);
  const samples = buffer.getChannelData(0);
  for (const [delay, hz, level] of [[0, 907, .062], [.073, 1481, .032],
    [.144, 1228, .043], [.229, 1910, .025], [.337, 1818, .04]]) {
    const start = Math.round(rate * delay);
    for (let i = start; i < samples.length; i++) {
      const t = (i - start) / rate;
      const phase = 2 * Math.PI * hz * t;
      const envelope = level * Math.min(1, t / .006, (samples.length - i) / (rate * .06));
      samples[i] += envelope * (Math.sin(phase) * Math.exp(-5.4 * t) +
        .26 * Math.sin(2.64 * phase) * Math.exp(-13 * t));
    }
  }
  return buffer;
}

export function cue(kind = 'wood', speed = 1) {
  if (!audible('se')) return;
  // A memory can be read before starting a quiz. Only play its title sound.
  if (kind === 'story') prepareAudio();
  else if (!active || !effectsGain || context.currentTime - lastCue < .06) return;
  if (!effectsGain) return;
  lastCue = context.currentTime;
  if (!cues.has(kind)) cues.set(kind, kind === 'story' ? titleChimes() : makeCue(kind));
  const source = context.createBufferSource();
  source.buffer = cues.get(kind);
  source.playbackRate.value = speed;
  source.connect(effectsGain);
  source.start();
  effectsUntil = Math.max(effectsUntil, context.currentTime + source.buffer.duration / speed);
}
