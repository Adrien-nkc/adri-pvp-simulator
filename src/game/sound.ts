import { CONFIG } from './config';
import type { SoundEvent } from './types';

export class SoundPlayer {
  private readonly templates = new Map<SoundEvent, HTMLAudioElement[]>();

  constructor() {
    for (const [key, url] of Object.entries(CONFIG.sounds) as Array<[SoundEvent, string | string[]]>) {
      const urls = Array.isArray(url) ? url : [url];
      const nodes = urls.map(src => {
        const audio = new Audio(src);
        audio.preload = 'auto';
        return audio;
      });
      this.templates.set(key, nodes);
    }
  }

  play(event: SoundEvent) {
    const bases = this.templates.get(event);
    if (!bases || bases.length === 0) return;
    const base = bases[Math.floor(Math.random() * bases.length)];
    const node = base.cloneNode(true) as HTMLAudioElement;
    node.volume = base.volume;
    void node.play().catch(() => {
      // Ignore autoplay blocks before first user gesture.
    });
  }
}
