import { MUSIC_PLAYLIST } from './musicPlaylist';

// TEST: only Madame-related tracks (Madame Tusk's shop + Palace of Pleasure).
const PLAYLIST = MUSIC_PLAYLIST.filter(song =>
  song.some(step => step.some(url => url.includes('Vendor_Tusk') || url.includes('Pleasure_Palace'))));

// Plays the extracted OST like the S2 director: songs are shuffled and each
// song is an ordered list of steps (sections played in sequence). A step with
// several URLs is a mix-variant cluster — one variant is picked each time the
// step starts, mirroring the engine's intensity crossfades. Starts muted;
// toggle() must be called from a user gesture before audio can start.
export class MusicPlayer {
  private readonly audio = new Audio();
  private songOrder: number[] = [];
  private songCursor = 0;
  private steps: string[][] = [];
  private stepIndex = 0;
  muted = false;

  constructor() {
    this.audio.preload = 'auto';
    this.audio.volume = 0.6;
    this.audio.addEventListener('ended', () => this.advance());
  }

  // Browsers require a user gesture before audio; call on the first input.
  ensureStarted() {
    if (!this.muted && this.audio.paused) this.startSong();
  }

  toggle(): boolean {
    this.muted = !this.muted;
    this.audio.muted = this.muted;
    if (!this.muted && this.audio.paused) this.startSong();
    return this.muted;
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
