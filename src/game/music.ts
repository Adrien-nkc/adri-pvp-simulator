import { MUSIC_PLAYLIST } from './musicPlaylist';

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
  muted = true;

  constructor() {
    this.audio.preload = 'auto';
    this.audio.volume = 0.6;
    this.audio.addEventListener('ended', () => this.advance());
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
      this.songOrder = MUSIC_PLAYLIST.map((_, i) => i);
      for (let i = this.songOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.songOrder[i], this.songOrder[j]] = [this.songOrder[j], this.songOrder[i]];
      }
      this.songCursor = 0;
    }
    this.steps = MUSIC_PLAYLIST[this.songOrder[this.songCursor++]];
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
