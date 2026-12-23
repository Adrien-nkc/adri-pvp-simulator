import { CONFIG } from './config';
import type { SoundEvent } from './types';

export class SoundPlayer {
  private readonly templates = new Map<SoundEvent, HTMLAudioElement>();

  constructor() {
    for (const [key, url] of Object.entries(CONFIG.sounds) as Array<[SoundEvent, string]>) {
      const audio = new Audio(url);
      audio.preload = 'auto';
      this.templates.set(key, audio);
    }
  }

  play(event: SoundEvent) {
    const base = this.templates.get(event);
    if (!base) return;
    const node = base.cloneNode(true) as HTMLAudioElement;
    node.volume = base.volume;
    void node.play().catch(() => {
      // Ignore autoplay blocks before first user gesture.
    });
  }
}
