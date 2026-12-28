import { CONFIG } from './config';
import { SOUND_GAINS } from './soundGains';
import type { SoundEvent } from './types';

// WebAudio playback with per-file loudness normalization: each WAV's gain is
// TARGET_RMS / measured RMS (soundGains.ts), then scaled by the master volume,
// so every effect sits at roughly the same perceived level.
export class SoundPlayer {
  private ctx: AudioContext | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly variants = new Map<SoundEvent, string[]>();

  constructor() {
    for (const [key, url] of Object.entries(CONFIG.sounds) as Array<[SoundEvent, string | string[]]>) {
      const urls = Array.isArray(url) ? url : [url];
      this.variants.set(key, urls);
      for (const src of urls) void this.load(src);
    }
  }

  private async load(src: string) {
    try {
      const res = await fetch(src);
      const data = await res.arrayBuffer();
      this.ctx ??= new AudioContext();
      this.buffers.set(src, await this.ctx.decodeAudioData(data));
    } catch {
      // Missing or undecodable file: the event just stays silent.
    }
  }

  play(event: SoundEvent) {
    const urls = this.variants.get(event);
    if (!urls || urls.length === 0) return;
    const src = urls[Math.floor(Math.random() * urls.length)];
    const buffer = this.buffers.get(src);
    const ctx = this.ctx;
    if (!buffer || !ctx) return; // still decoding; skip rather than play raw
    if (ctx.state === 'suspended') void ctx.resume();
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = (SOUND_GAINS[src] ?? 1) * CONFIG.soundMasterVolume;
    node.connect(gain);
    gain.connect(ctx.destination);
    node.start();
  }
}
