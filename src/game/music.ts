import { CONFIG } from './config';
import { MUSIC_PLAYLIST } from './musicPlaylist';

// TEST: only Madame-related tracks (Madame Tusk's shop + Palace of Pleasure).
const PLAYLIST = MUSIC_PLAYLIST.filter(song =>
  song.some(step => step.some(url => url.includes('Vendor_Tusk') || url.includes('Pleasure_Palace'))));

const MUSIC_VOLUME = 0.6;

// Picks the shop track for this game: the shop type's vibe pool when known,
// otherwise any OST track. One pick per MusicPlayer instance (= per game).
export function pickShopTrack(shopType?: string) {
  const audio = CONFIG.shop.audio;
  const byType = audio.typeTracks as Record<string, readonly string[]>;
  const urls = (shopType && byType[shopType]) || audio.tracks.map(t => t.url);
  const url = urls[Math.floor(Math.random() * urls.length)];
  return audio.tracks.find(t => t.url === url) ?? audio.tracks[0];
}

type ShopMusicState = 'idle' | 'fadeIn' | 'playing' | 'fadeOut';

// Plays the extracted OST like the S2 director: songs are shuffled and each
// song is an ordered list of steps (sections played in sequence). A step with
// several URLs is a mix-variant cluster — one variant is picked each time the
// step starts, mirroring the engine's intensity crossfades. Starts muted;
// toggle() must be called from a user gesture before audio can start.
//
// Shop ambience: enterShop()/exitShop() drive a dedicated looping track with
// linear fades (CONFIG.shop.audio.fadeSeconds). The shop track plays through
// WebAudio so its loop is sample-accurate (HTMLAudioElement.loop gaps); the
// playlist element is paused while the shop track plays and resumed with a
// fade-in on exit. tick(dt) advances all fades once per rendered frame.
export class MusicPlayer {
  private readonly audio = new Audio();
  private songOrder: number[] = [];
  private songCursor = 0;
  private steps: string[][] = [];
  private stepIndex = 0;
  private shopState: ShopMusicState = 'idle';
  private shopGain = 0; // 0..1 fade position, applied to the shop bus gain
  private bgmGain = 1; // 0..1; reset to 0 when the playlist resumes from a shop pause
  private bgmPausedForShop = false; // BGM was playing when the shop track started
  muted = true;

  private shopCtx: AudioContext | null = null;
  private shopBuffer: AudioBuffer | null = null;
  private shopSource: AudioBufferSourceNode | null = null;
  private shopBus: GainNode | null = null;
  private shopLoading = false;
  // One shop-vibe OST track per game (per MusicPlayer instance / page load).
  private readonly shopTrack: (typeof CONFIG.shop.audio.tracks)[number];

  constructor(shopType?: string) {
    this.shopTrack = pickShopTrack(shopType);
    this.audio.preload = 'auto';
    this.audio.volume = MUSIC_VOLUME;
    this.audio.muted = true;
    this.audio.addEventListener('ended', () => this.advance());
    void this.loadShopTrack();
  }

  private async loadShopTrack() {
    if (this.shopLoading) return;
    this.shopLoading = true;
    try {
      const res = await fetch(this.shopTrack.url);
      const data = await res.arrayBuffer();
      this.shopCtx ??= new AudioContext();
      this.shopBuffer = await this.shopCtx.decodeAudioData(data);
      this.shopBus = this.shopCtx.createGain();
      this.shopBus.connect(this.shopCtx.destination);
      // Entering before the decode finished still starts the track on time.
      if (this.shopState === 'fadeIn' || this.shopState === 'playing') this.startShopSource();
    } catch {
      // Missing or undecodable file: the shop just stays silent.
    } finally {
      this.shopLoading = false;
    }
  }

  private startShopSource() {
    const ctx = this.shopCtx;
    const buffer = this.shopBuffer;
    const bus = this.shopBus;
    if (!ctx || !buffer || !bus || this.shopSource) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const { loopStart, loopEnd } = this.shopTrack;
    src.loop = true; // sample-accurate loop, no audible gap
    if (loopStart > 0) src.loopStart = Math.min(loopStart, buffer.duration);
    if (loopEnd > loopStart) src.loopEnd = Math.min(loopEnd, buffer.duration);
    src.connect(bus);
    src.start();
    this.shopSource = src;
  }

  private stopShopSource() {
    this.shopSource?.stop();
    this.shopSource = null;
  }

  // Browsers require a user gesture before audio; call on the first input.
  ensureStarted() {
    // The BGM is intentionally paused while shop music plays; do not restart it.
    if (!this.muted && this.audio.paused && this.shopState === 'idle') this.startSong();
  }

  toggle(): boolean {
    this.muted = !this.muted;
    this.audio.muted = this.muted;
    if (!this.muted) {
      if (this.audio.paused && this.shopState === 'idle') this.startSong();
    }
    return this.muted;
  }

  // Real shop enter: fade the track in from the start (or back up from a
  // fade-out in progress — the same source keeps playing, never two copies).
  // The playlist is muted completely while inside: pause() preserves its
  // position so it resumes from the same spot on exit.
  enterShop() {
    if (this.shopState === 'fadeIn' || this.shopState === 'playing') return;
    // dispose() drops the decoded buffer; reload on the next enter.
    if (!this.shopBuffer) void this.loadShopTrack();
    this.shopState = 'fadeIn';
    this.startShopSource();
    if (!this.audio.paused) {
      this.audio.pause();
      this.bgmPausedForShop = true;
    }
  }

  // Real shop exit: fade out, then stop. A fully stopped track restarts from
  // the beginning on the next enterShop(). The playlist resumes with a fade-in.
  exitShop() {
    if (this.shopState === 'idle') return;
    this.shopState = 'fadeOut';
    if (this.bgmPausedForShop) {
      this.bgmPausedForShop = false;
      this.bgmGain = 0;
      this.audio.volume = 0;
      void this.audio.play().catch(() => {});
    }
  }

  // Advances the shop/BGM fades. Call once per rendered frame with real
  // elapsed seconds (already clamped by the caller).
  tick(dtSeconds: number) {
    const fade = Math.max(CONFIG.shop.audio.fadeSeconds, 1e-3);
    const step = dtSeconds / fade;
    const shopTarget = this.shopState === 'idle' || this.shopState === 'fadeOut' ? 0 : 1;
    this.shopGain = approach(this.shopGain, shopTarget, step);
    if (this.shopBus) {
      this.shopBus.gain.value = MUSIC_VOLUME * this.shopGain * (this.muted ? 0 : 1);
    }
    if (this.shopState === 'fadeIn' && this.shopGain >= 1) this.shopState = 'playing';
    if (this.shopState === 'fadeOut' && this.shopGain <= 0) {
      this.shopState = 'idle';
      this.stopShopSource();
    }
    this.bgmGain = approach(this.bgmGain, 1, step);
    this.audio.volume = MUSIC_VOLUME * this.bgmGain;
  }

  // Engine reset/unmount: silence both tracks immediately.
  dispose() {
    this.shopState = 'idle';
    this.shopGain = 0;
    this.bgmGain = 1;
    this.bgmPausedForShop = false;
    this.stopShopSource();
    this.audio.volume = MUSIC_VOLUME;
    this.audio.pause();
    const ctx = this.shopCtx;
    this.shopCtx = null;
    this.shopBuffer = null;
    this.shopBus = null;
    if (ctx) void ctx.close().catch(() => {});
  }

  private startSong() {
    if (this.songOrder.length === 0 || this.songCursor >= this.songOrder.length) {
      // Fisher-Yates shuffle of all songs.
      this.songOrder = PLAYLIST.map((_, i) => i);
      for (let i = this.songOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.songOrder[i], this.songOrder[j]] = [this.songOrder[j], this.songOrder[i]];
      }
      this.songCursor = 0;
    }
    this.steps = PLAYLIST[this.songOrder[this.songCursor++]];
    this.stepIndex = 0;
    this.playStep();
  }

  private playStep() {
    const step = this.steps[this.stepIndex];
    const url = step[Math.floor(Math.random() * step.length)];
    this.audio.src = url;
    if (!this.muted) void this.audio.play().catch(() => {});
  }

  private advance() {
    this.stepIndex++;
    if (this.stepIndex >= this.steps.length) {
      this.startSong();
      return;
    }
    this.playStep();
  }
}

function approach(value: number, target: number, step: number): number {
  return value + Math.max(-step, Math.min(step, target - value));
}
