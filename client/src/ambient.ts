// Pure Web Audio API procedural ambient sound engine — zero external network dependencies, instant start!

export type AmbientId = 'rain' | 'brown' | 'cafe' | 'fire' | 'binaural';

export interface AmbientTrack {
  id: AmbientId;
  name: string;
  emoji: string;
}

export const AMBIENT_TRACKS: AmbientTrack[] = [
  { id: 'rain', name: 'Дождь', emoji: '🌧️' },
  { id: 'brown', name: 'Тёплый шум', emoji: '🌊' },
  { id: 'cafe', name: 'Библиотека', emoji: '☕' },
  { id: 'fire', name: 'Камин', emoji: '🔥' },
  { id: 'binaural', name: 'Альфа-фокус', emoji: '🎧' },
];

interface ActiveNodes {
  gain: GainNode;
  stop: () => void;
}

class AmbientEngine {
  private ctx: AudioContext | null = null;
  private active = new Map<AmbientId, ActiveNodes>();

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'white' | 'pink' | 'brown'): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const out = buffer.getChannelData(ch);
      if (type === 'white') {
        for (let i = 0; i < length; i++) out[i] = Math.random() * 2 - 1;
      } else if (type === 'brown') {
        let last = 0;
        for (let i = 0; i < length; i++) {
          const w = Math.random() * 2 - 1;
          last = (last + 0.02 * w) / 1.02;
          out[i] = last * 3.2;
        }
      } else {
        // Pink noise
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520;
          b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.0168980;
          out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.05;
          b6 = w * 0.115926;
        }
      }
    }
    return buffer;
  }

  setVolume(id: AmbientId, volume: number) {
    const v = Math.max(0, Math.min(1, volume));
    if (v <= 0.005) {
      this.stop(id);
      return;
    }

    const existing = this.active.get(id);
    if (existing && this.ctx) {
      existing.gain.gain.setTargetAtTime(v * 0.35, this.ctx.currentTime, 0.08);
      return;
    }

    const ctx = this.ensureContext();
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.linearRampToValueAtTime(v * 0.35, ctx.currentTime + 0.25);
    masterGain.connect(ctx.destination);

    if (id === 'binaural') {
      // Soft 200Hz left / 210Hz right (10Hz Alpha wave focus drone)
      const oscL = ctx.createOscillator();
      const oscR = ctx.createOscillator();
      const panL = ctx.createStereoPanner();
      const panR = ctx.createStereoPanner();
      oscL.type = 'sine';
      oscR.type = 'sine';
      oscL.frequency.value = 180;
      oscR.frequency.value = 190;
      panL.pan.value = -0.85;
      panR.pan.value = 0.85;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.3;
      oscL.connect(panL).connect(subGain);
      oscR.connect(panR).connect(subGain);
      subGain.connect(masterGain);
      oscL.start();
      oscR.start();
      this.active.set(id, {
        gain: masterGain,
        stop: () => {
          try { oscL.stop(); oscR.stop(); } catch {}
          masterGain.disconnect();
        },
      });
      return;
    }

    const noiseType = id === 'brown' ? 'brown' : id === 'rain' ? 'pink' : 'brown';
    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, noiseType);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    if (id === 'rain') {
      filter.type = 'bandpass';
      filter.frequency.value = 1100;
      filter.Q.value = 0.55;
    } else if (id === 'brown') {
      filter.type = 'lowpass';
      filter.frequency.value = 420;
    } else if (id === 'cafe') {
      filter.type = 'bandpass';
      filter.frequency.value = 520;
      filter.Q.value = 0.9;
    } else {
      // Fireplace low rumble
      filter.type = 'lowpass';
      filter.frequency.value = 260;
    }

    src.connect(filter).connect(masterGain);
    src.start();

    this.active.set(id, {
      gain: masterGain,
      stop: () => {
        try { src.stop(); } catch {}
        masterGain.disconnect();
      },
    });
  }

  stop(id: AmbientId) {
    const node = this.active.get(id);
    if (!node) return;
    node.stop();
    this.active.delete(id);
  }

  stopAll() {
    for (const id of Array.from(this.active.keys())) {
      this.stop(id);
    }
  }
}

export const ambientEngine = new AmbientEngine();

export function playCompletionChime() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + i * 0.12 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.12 + 0.6);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.12);
      osc.stop(ctx.currentTime + i * 0.12 + 0.65);
    });
  } catch {
    // ignore audio errors
  }
}
