// Audio in: the mic, or demo mode's synthetic singer, analysed once per screen frame (level + YIN pitch), and
// recorded for Your line (kept in the page's memory only, never sent anywhere).

import { detectPitch, freqToMidi } from './yin.js';

const SIZE = 2048; // samples per analysis (~43 ms at 48 kHz): two periods of the lowest sung note

/** Feeds a source into an analyser; a muted gain keeps the graph running without a sound. */
function analyse(ctx, source, stop) {
  const analyser = ctx.createAnalyser();
  analyser.fftSize = SIZE;
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(analyser).connect(mute).connect(ctx.destination);
  return {
    ctx, analyser, source, buf: new Float32Array(SIZE),
    close() {
      stop?.();
      ctx.close().catch(() => {});
    },
  };
}

/**
 * The page's audio session on an iPhone (Safari's navigator.audioSession; nothing elsewhere): 'playback' plays through
 * the silent switch (Web Audio alone is muted by it), 'play-and-record' while the mic is open.
 */
export function audioSession(type) {
  try {
    if (globalThis.navigator?.audioSession) navigator.audioSession.type = type;
  } catch { /* not this type here */ }
}

/** The mic, raw: no echo cancelling, noise suppression or gain riding, which all bend pitch. */
export async function openMic(deviceId) {
  audioSession('play-and-record');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const ctx = new AudioContext();
  await ctx.resume().catch(() => {});
  return analyse(ctx, ctx.createMediaStreamSource(stream), () => stream.getTracks().forEach(t => t.stop()));
}

/** Demo mode's singer: a buzzy voice with vibrato singing [MIDI, beats], its first note `delay` s from now. Silent. */
export function openSynth(melody, bpm = 100, delay = 0.8) {
  const ctx = new AudioContext();
  ctx.resume().catch(() => {});
  const voice = ctx.createOscillator();
  voice.type = 'sawtooth';
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 2000;
  const amp = ctx.createGain();
  amp.gain.value = 0;
  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = 5.5;
  const depth = ctx.createGain();
  depth.gain.value = 22; // cents
  vibrato.connect(depth).connect(voice.detune);
  voice.connect(tone).connect(amp);
  const beat = 60 / bpm;
  let t = ctx.currentTime + delay;
  for (const [midi, beats] of melody) {
    voice.frequency.setValueAtTime(440 * 2 ** ((midi - 69) / 12), t);
    amp.gain.setTargetAtTime(0.25, t, 0.015);
    amp.gain.setTargetAtTime(0, t + beats * beat - 0.06, 0.015);
    t += beats * beat;
  }
  voice.start();
  vibrato.start();
  voice.stop(t + 4);
  vibrato.stop(t + 4);
  return analyse(ctx, amp);
}

const rmsOf = buf => {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
};

/** The input's level right now (RMS, 0..1). */
export function level(input) {
  input.analyser.getFloatTimeDomainData(input.buf);
  return rmsOf(input.buf);
}

/**
 * Analyses the input every screen frame: onFrame({ t, dt, rms, midi }) (midi null when unvoiced or under
 * the gate). Returns stop().
 */
export function listen(input, onFrame, { gate = 0.01 } = {}) {
  const { analyser, buf, ctx } = input;
  let raf = 0;
  let last = null;
  let stopped = false;
  const tick = now => {
    if (stopped) return;
    analyser.getFloatTimeDomainData(buf);
    const rms = rmsOf(buf);
    const pitch = rms >= gate ? detectPitch(buf, ctx.sampleRate) : null;
    const dt = last == null ? 1 / 60 : Math.min(0.1, (now - last) / 1000);
    last = now;
    onFrame({ t: now / 1000, dt, rms, midi: pitch ? freqToMidi(pitch.freq) : null });
    if (!stopped) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
  };
}

/**
 * Records what an input hears, until stopped (yam, 2026-12-16: "lets also record the user's line to compare with the
 * singers line"): the recording stays in the page's memory.
 * @returns {{ started: number | null, window: number, stop: () => Promise<Blob | null> }} started = when it began, on
 *   the page's clock (s, as the Singing's frames; the browser's own word, off by its own amount: tone.js `takeLag`);
 *   window = the analyser's (s); stop → the recording, or null where the browser can't record
 */
export function record(input) {
  if (typeof MediaRecorder === 'undefined' || !input?.source) return { started: null, stop: async () => null };
  const out = input.ctx.createMediaStreamDestination();
  input.source.connect(out);
  const recorder = new MediaRecorder(out.stream);
  const chunks = [];
  const take = { started: null, window: SIZE / input.ctx.sampleRate }; // window: the analyser's, s (the frames' loudness is over it)
  recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
  recorder.onstart = () => { take.started = performance.now() / 1000; };
  recorder.start();
  take.stop = () => new Promise(resolve => {
    const done = () => {
      try { input.source.disconnect(out); } catch { /* the input closed first */ }
      resolve(chunks.length ? new Blob(chunks, { type: recorder.mimeType }) : null);
    };
    if (recorder.state === 'inactive') return done();
    recorder.onstop = done;
    recorder.stop();
  });
  return take;
}

export const micDevices = async () => (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
