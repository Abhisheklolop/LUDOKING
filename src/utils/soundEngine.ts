export interface LibraryTrack {
  id: string;
  title: string;
  artist: string;
  category: string;
  coverImage?: string;
  price?: number;
  audioUrl: string;
  durationSec?: number;
  isExternal?: boolean;
  sizeBytes?: number;
  uploadedBy?: string;
}

export interface LibraryPlayerSnapshot {
  tracks: LibraryTrack[];
  currentTrackId: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  repeatMode: 'all' | 'one';
  errorMessage: string | null;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  public enabled = true;
  public musicEnabled = true;
  public themeId: string = 'classic';
  private activeTrack: 'none' | 'home' | 'game' = 'none';
  private musicTimerId: number | null = null;
  private musicStep = 0;
  private unlockBound = false;
  private customUrls: { home: string | null; game: string | null } = { home: null, game: null };
  private audioEls: Partial<Record<'home' | 'game', HTMLAudioElement>> = {};
  private failedCustomUrl: Set<string> = new Set();

  // Persistent Royal Music Library Player (continuous across Lobby & Ludo/Snakes matches)
  private libraryTracks: LibraryTrack[] = [];
  private activeLibraryTrackId: string | null = null;
  private libraryAudioEl: HTMLAudioElement | null = null;
  private libraryLoadedUrl: string | null = null;
  private libraryVolume = 0.45;
  private libraryRepeatMode: 'all' | 'one' = 'all';
  private libraryError: string | null = null;
  private libraryListeners = new Set<(snap: LibraryPlayerSnapshot) => void>();

  setTheme(themeId?: string) {
    this.themeId = String(themeId || 'classic').toLowerCase();
  }

  private ensureRawCtx(tryResume = true): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && tryResume && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getCtx(): AudioContext | null {
    if (!this.enabled) return null;
    return this.ensureRawCtx(true);
  }

  private bindUnlockOnce() {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const onGesture = () => {
      const ctx = this.ensureRawCtx(true);
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      if (this.musicEnabled && this.activeTrack !== 'none') {
        if (this.activeLibraryTrackId && this.libraryAudioEl) {
          if (this.libraryAudioEl.paused) {
            this.libraryAudioEl.play().catch(() => {});
          }
        } else {
          const curEl = this.audioEls[this.activeTrack];
          if (curEl && curEl.paused) {
            curEl.play().catch(() => {});
          }
        }
      }
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
        Object.values(this.audioEls).forEach((el) => el?.pause());
        this.libraryAudioEl?.pause();
      } else {
        if (this.ctx && this.ctx.state === 'suspended' && (this.musicEnabled || this.enabled)) {
          this.ctx.resume().catch(() => {});
        }
        if (this.musicEnabled && this.activeTrack !== 'none') {
          if (this.activeLibraryTrackId && this.libraryAudioEl) {
            if (this.libraryAudioEl.paused) {
              this.libraryAudioEl.play().catch(() => {});
            }
          } else {
            const curEl = this.audioEls[this.activeTrack];
            if (curEl && curEl.paused) {
              curEl.play().catch(() => {});
            }
          }
        }
      }
    });
  }

  private emitLibrarySnapshot() {
    if (this.libraryListeners.size === 0) return;
    const snap = this.getLibrarySnapshot();
    this.libraryListeners.forEach((fn) => fn(snap));
  }

  getLibrarySnapshot(): LibraryPlayerSnapshot {
    const el = this.libraryAudioEl;
    return {
      tracks: this.libraryTracks,
      currentTrackId: this.activeLibraryTrackId,
      isPlaying: Boolean(this.musicEnabled && this.activeLibraryTrackId && el && !el.paused),
      currentTime: el && Number.isFinite(el.currentTime) ? el.currentTime : 0,
      duration: el && Number.isFinite(el.duration) ? el.duration : 0,
      volume: this.libraryVolume,
      repeatMode: this.libraryRepeatMode,
      errorMessage: this.libraryError,
    };
  }

  subscribeLibrary(listener: (snap: LibraryPlayerSnapshot) => void): () => void {
    this.libraryListeners.add(listener);
    listener(this.getLibrarySnapshot());
    return () => {
      this.libraryListeners.delete(listener);
    };
  }

  private ensureLibraryAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (this.libraryAudioEl) return this.libraryAudioEl;
    const el = new Audio();
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.volume = this.libraryVolume;
    el.addEventListener('timeupdate', () => this.emitLibrarySnapshot());
    el.addEventListener('loadedmetadata', () => this.emitLibrarySnapshot());
    el.addEventListener('play', () => this.emitLibrarySnapshot());
    el.addEventListener('pause', () => this.emitLibrarySnapshot());
    el.addEventListener('ended', () => {
      if (this.libraryRepeatMode === 'one') {
        el.currentTime = 0;
        el.play().catch(() => {});
        return;
      }
      this.nextLibraryTrack();
    });
    el.addEventListener('error', () => {
      this.libraryError = 'Could not play this audio track (file unavailable or blocked).';
      this.emitLibrarySnapshot();
    });
    this.libraryAudioEl = el;
    return el;
  }

  setLibraryTracks(tracks: LibraryTrack[], preferredTrackId?: string | null) {
    this.libraryTracks = Array.isArray(tracks) ? tracks : [];
    const targetId = preferredTrackId !== undefined ? preferredTrackId : this.activeLibraryTrackId;
    if (targetId && this.libraryTracks.some((t) => t.id === targetId)) {
      this.activeLibraryTrackId = targetId;
      const track = this.libraryTracks.find((t) => t.id === targetId)!;
      if (this.musicEnabled && this.activeTrack !== 'none' && this.libraryLoadedUrl !== track.audioUrl) {
        this.playLibraryTrack(track.id, false);
      }
    } else if (this.activeLibraryTrackId && !this.libraryTracks.some((t) => t.id === this.activeLibraryTrackId)) {
      this.clearLibraryTrack();
    }
    this.emitLibrarySnapshot();
  }

  playLibraryTrack(trackId: string, autoplay = true) {
    const track = this.libraryTracks.find((t) => t.id === trackId);
    if (!track || typeof window === 'undefined') return;
    this.bindUnlockOnce();
    this.libraryError = null;
    this.activeLibraryTrackId = track.id;

    // Stop built-in synth or legacy slot audio so library music takes over cleanly
    if (this.musicTimerId !== null) {
      window.clearInterval(this.musicTimerId);
      this.musicTimerId = null;
    }
    this.pauseAllCustomAudio(false);

    const el = this.ensureLibraryAudio();
    if (!el) return;
    if (this.libraryLoadedUrl !== track.audioUrl) {
      this.libraryLoadedUrl = track.audioUrl;
      el.src = track.audioUrl;
      el.load();
    }
    el.volume = this.libraryVolume;
    if (autoplay && this.musicEnabled) {
      if (this.activeTrack === 'none') this.activeTrack = 'home';
      el.play().catch(() => {
        // Browser will resume on next user tap
      });
    }
    this.emitLibrarySnapshot();
  }

  clearLibraryTrack() {
    this.activeLibraryTrackId = null;
    this.libraryLoadedUrl = null;
    this.libraryError = null;
    if (this.libraryAudioEl) {
      this.libraryAudioEl.pause();
      try {
        this.libraryAudioEl.currentTime = 0;
      } catch {
        // ignore
      }
    }
    this.emitLibrarySnapshot();
    if (this.musicEnabled && this.activeTrack !== 'none') {
      const slot = this.activeTrack;
      this.activeTrack = 'none';
      this.startMusic(slot);
    }
  }

  toggleLibraryPlayPause() {
    const el = this.libraryAudioEl;
    if (!this.activeLibraryTrackId) {
      if (this.libraryTracks.length > 0) {
        this.playLibraryTrack(this.libraryTracks[0].id, true);
      }
      return;
    }
    if (!el) return;
    if (el.paused) {
      this.musicEnabled = true;
      if (this.activeTrack === 'none') this.activeTrack = 'home';
      el.play().catch(() => {});
    } else {
      el.pause();
    }
    this.emitLibrarySnapshot();
  }

  nextLibraryTrack() {
    if (this.libraryTracks.length === 0) return;
    const idx = this.libraryTracks.findIndex((t) => t.id === this.activeLibraryTrackId);
    const nextIdx = idx === -1 ? 0 : (idx + 1) % this.libraryTracks.length;
    this.playLibraryTrack(this.libraryTracks[nextIdx].id, true);
  }

  prevLibraryTrack() {
    if (this.libraryTracks.length === 0) return;
    const idx = this.libraryTracks.findIndex((t) => t.id === this.activeLibraryTrackId);
    const prevIdx = idx <= 0 ? this.libraryTracks.length - 1 : idx - 1;
    this.playLibraryTrack(this.libraryTracks[prevIdx].id, true);
  }

  seekLibrary(seconds: number) {
    const el = this.libraryAudioEl;
    if (!el || !Number.isFinite(seconds)) return;
    try {
      el.currentTime = Math.max(0, Math.min(el.duration || seconds, seconds));
      this.emitLibrarySnapshot();
    } catch {
      // ignore
    }
  }

  setMusicVolume(vol: number) {
    const clamped = Math.max(0, Math.min(1, Number(vol) || 0));
    this.libraryVolume = clamped;
    if (this.libraryAudioEl) {
      this.libraryAudioEl.volume = clamped;
    }
    Object.values(this.audioEls).forEach((el) => {
      if (el) el.volume = clamped;
    });
    this.emitLibrarySnapshot();
  }

  toggleRepeatMode() {
    this.libraryRepeatMode = this.libraryRepeatMode === 'all' ? 'one' : 'all';
    this.emitLibrarySnapshot();
  }

  private playMusicNote(freq: number, duration: number, type: OscillatorType, volume: number) {
    if (!this.musicEnabled || typeof document !== 'undefined' && document.hidden) return;
    const ctx = this.ensureRawCtx(false);
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  setCustomMusicUrls(urls: { home?: string | null; game?: string | null }) {
    const nextHome = urls.home ? String(urls.home) : null;
    const nextGame = urls.game ? String(urls.game) : null;
    const homeChanged = nextHome !== this.customUrls.home;
    const gameChanged = nextGame !== this.customUrls.game;
    this.customUrls = { home: nextHome, game: nextGame };

    if (homeChanged && this.audioEls.home) {
      this.audioEls.home.pause();
      delete this.audioEls.home;
    }
    if (gameChanged && this.audioEls.game) {
      this.audioEls.game.pause();
      delete this.audioEls.game;
    }

    if (
      (this.activeTrack === 'home' && homeChanged) ||
      (this.activeTrack === 'game' && gameChanged)
    ) {
      const track = this.activeTrack;
      this.activeTrack = 'none';
      this.startMusic(track);
    }
  }

  private pauseAllCustomAudio(resetTime = false) {
    Object.values(this.audioEls).forEach((el) => {
      if (!el) return;
      el.pause();
      if (resetTime) {
        try {
          el.currentTime = 0;
        } catch {
          // ignore
        }
      }
    });
  }

  setMusicEnabled(val: boolean) {
    this.musicEnabled = Boolean(val);
    if (!this.musicEnabled) {
      if (this.musicTimerId !== null && typeof window !== 'undefined') {
        window.clearInterval(this.musicTimerId);
        this.musicTimerId = null;
      }
      this.pauseAllCustomAudio(false);
      this.libraryAudioEl?.pause();
      this.emitLibrarySnapshot();
    } else if (this.activeLibraryTrackId && this.libraryTracks.some((t) => t.id === this.activeLibraryTrackId)) {
      if (this.activeTrack === 'none') this.activeTrack = 'home';
      this.playLibraryTrack(this.activeLibraryTrackId, true);
    } else if (this.activeTrack !== 'none') {
      const track = this.activeTrack;
      this.activeTrack = 'none';
      this.startMusic(track);
    }
  }

  stopMusic() {
    this.activeTrack = 'none';
    if (this.musicTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.musicTimerId);
      this.musicTimerId = null;
    }
    this.pauseAllCustomAudio(true);
    this.libraryAudioEl?.pause();
    this.emitLibrarySnapshot();
  }

  startMusic(track: 'home' | 'game') {
    if (typeof window === 'undefined') return;
    this.bindUnlockOnce();

    // If user chose a Royal Music Library song, keep it playing continuously across Home <-> Match!
    if (this.activeLibraryTrackId) {
      const chosen = this.libraryTracks.find((t) => t.id === this.activeLibraryTrackId);
      if (chosen) {
        this.activeTrack = track;
        if (this.musicTimerId !== null) {
          window.clearInterval(this.musicTimerId);
          this.musicTimerId = null;
        }
        this.pauseAllCustomAudio(false);
        if (!this.musicEnabled) return;
        const el = this.ensureLibraryAudio();
        if (el) {
          if (this.libraryLoadedUrl !== chosen.audioUrl) {
            this.libraryLoadedUrl = chosen.audioUrl;
            el.src = chosen.audioUrl;
            el.load();
          }
          el.volume = this.libraryVolume;
          if (el.paused) {
            el.play().catch(() => {});
          }
        }
        return;
      }
    }

    const customUrl = this.customUrls[track];
    const hasPlayableCustom = Boolean(customUrl && !this.failedCustomUrl.has(customUrl));
    if (
      this.activeTrack === track &&
      (hasPlayableCustom ? this.audioEls[track] && !this.audioEls[track]!.paused : this.musicTimerId !== null)
    ) {
      return;
    }
    this.activeTrack = track;
    if (this.musicTimerId !== null) {
      window.clearInterval(this.musicTimerId);
      this.musicTimerId = null;
    }
    this.pauseAllCustomAudio(false);
    if (!this.musicEnabled) return;

    if (customUrl && hasPlayableCustom) {
      let el = this.audioEls[track];
      if (!el || el.src !== customUrl) {
        el = new Audio(customUrl);
        el.crossOrigin = 'anonymous';
        el.loop = true;
        el.volume = 0.42;
        el.preload = 'auto';
        el.onerror = () => {
          this.failedCustomUrl.add(customUrl);
          if (this.activeTrack === track && this.musicEnabled) {
            this.activeTrack = 'none';
            this.startMusic(track);
          }
        };
        this.audioEls[track] = el;
      }
      el.play().catch(() => {
        // Browser autoplay waits until first pointer/key gesture (handled in onGesture)
      });
      return;
    }

    this.musicStep = 0;

    // Home / Lobby Song: Cheerful welcoming royal adventure loop (310ms/step)
    const homeLead = [523.25, 0, 659.25, 783.99, 659.25, 0, 880, 783.99, 698.46, 0, 659.25, 587.33, 523.25, 587.33, 659.25, 0];
    const homeBass = [130.81, 0, 196.0, 0, 174.61, 0, 164.81, 0, 146.83, 0, 196.0, 0, 130.81, 0, 196.0, 0];

    // Match / Game Song: Energetic strategy groove (255ms/step, shifts voice subtly per theme!)
    const gameLeadClassic = [392.0, 493.88, 587.33, 0, 659.25, 587.33, 493.88, 0, 440.0, 523.25, 659.25, 0, 587.33, 493.88, 392.0, 0];
    const gameBassClassic = [196.0, 0, 146.83, 0, 164.81, 0, 146.83, 0, 110.0, 0, 164.81, 0, 146.83, 0, 196.0, 0];

    const stepMs = track === 'home' ? 310 : 255;
    this.musicTimerId = window.setInterval(() => {
      if (!this.musicEnabled || this.activeTrack !== track) return;
      const idx = this.musicStep % 16;
      this.musicStep += 1;

      if (track === 'home') {
        const l = homeLead[idx];
        const b = homeBass[idx];
        if (l > 0) this.playMusicNote(l, 0.24, 'triangle', 0.026);
        if (b > 0) this.playMusicNote(b, 0.34, 'sine', 0.024);
        return;
      }

      // Game track: pick pitch/timbre tailored to active theme
      let ratio = 1;
      let leadType: OscillatorType = 'sine';
      let bassType: OscillatorType = 'triangle';
      if (this.themeId === 'jungle') {
        ratio = 0.88;
        leadType = 'triangle';
      } else if (this.themeId === 'frost') {
        ratio = 1.18;
        leadType = 'sine';
      } else if (this.themeId === 'crypt') {
        ratio = 0.72;
        leadType = 'sawtooth';
      } else if (this.themeId === 'space') {
        ratio = 1.12;
        leadType = 'sine';
      } else if (this.themeId === 'alpine') {
        ratio = 0.95;
        leadType = 'triangle';
      }
      const l = gameLeadClassic[idx] * ratio;
      const b = gameBassClassic[idx] * ratio;
      if (l > 0) this.playMusicNote(l, 0.2, leadType, leadType === 'sawtooth' ? 0.015 : 0.025);
      if (b > 0) this.playMusicNote(b, 0.28, bassType, 0.02);
    }, stepMs);
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'sine', volume = 0.14, delay = 0) {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private sweepTone(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.14,
    delay = 0
  ) {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playThemeEquip() {
    switch (this.themeId) {
      case 'jungle':
        [330, 440, 554.37, 659.25].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.11, i * 0.06));
        break;
      case 'frost':
        [659.25, 880, 1174.66, 1318.5].forEach((f, i) => this.tone(f, 0.2, 'sine', 0.1, i * 0.06));
        break;
      case 'crypt':
        [146.83, 220, 293.66, 440].forEach((f, i) => this.tone(f, 0.24, 'sawtooth', 0.08, i * 0.08));
        break;
      case 'space':
        this.sweepTone(320, 960, 0.22, 'sine', 0.12, 0);
        this.tone(1046.5, 0.18, 'triangle', 0.1, 0.16);
        break;
      case 'alpine':
        [293.66, 392, 493.88, 587.33].forEach((f, i) => this.tone(f, 0.2, 'triangle', 0.12, i * 0.07));
        break;
      default:
        [523.25, 659.25, 783.99].forEach((f, i) => this.tone(f, 0.15, 'triangle', 0.11, i * 0.055));
        break;
    }
  }

  playDiceRoll() {
    switch (this.themeId) {
      case 'jungle':
        // Warm hollow bamboo/woodblock dice clacks
        for (let i = 0; i < 5; i += 1) {
          this.sweepTone(360 + Math.random() * 200, 220, 0.05, 'triangle', 0.11, i * 0.055);
        }
        break;
      case 'frost':
        // Sparkling crystalline ice chimes
        for (let i = 0; i < 5; i += 1) {
          const base = 760 + Math.random() * 520;
          this.tone(base, 0.06, 'sine', 0.09, i * 0.052);
          this.tone(base * 1.5, 0.04, 'sine', 0.04, i * 0.052 + 0.01);
        }
        break;
      case 'crypt':
        // Heavy dungeon bone & stone dice rattle
        for (let i = 0; i < 5; i += 1) {
          this.sweepTone(180 + Math.random() * 110, 95, 0.06, 'sawtooth', 0.08, i * 0.058);
        }
        break;
      case 'space':
        // Cyber holographic scanner dice burst
        for (let i = 0; i < 5; i += 1) {
          this.sweepTone(460 + i * 70, 720 + Math.random() * 220, 0.045, 'sine', 0.08, i * 0.05);
        }
        break;
      case 'alpine':
        // Timber & steel summit dice tumble
        for (let i = 0; i < 5; i += 1) {
          this.tone(240 + Math.random() * 190, 0.048, 'triangle', 0.1, i * 0.055);
          this.tone(680 + Math.random() * 120, 0.025, 'sine', 0.04, i * 0.055);
        }
        break;
      default:
        for (let i = 0; i < 5; i += 1) {
          this.tone(240 + Math.random() * 260, 0.045, 'triangle', 0.09, i * 0.055);
        }
        break;
    }
  }

  playStepHop(stepIndex = 0) {
    switch (this.themeId) {
      case 'jungle': {
        const pitch = 290 + (stepIndex % 6) * 28;
        this.sweepTone(pitch * 1.2, pitch, 0.075, 'triangle', 0.13, 0);
        this.tone(pitch * 1.5, 0.035, 'sine', 0.05, 0.012);
        break;
      }
      case 'frost': {
        const pitch = 660 + (stepIndex % 6) * 44;
        this.tone(pitch, 0.08, 'sine', 0.1, 0);
        this.tone(pitch * 2, 0.05, 'sine', 0.04, 0.015);
        break;
      }
      case 'crypt': {
        const pitch = 185 + (stepIndex % 6) * 20;
        this.sweepTone(pitch * 1.35, pitch * 0.85, 0.065, 'triangle', 0.12, 0);
        break;
      }
      case 'space': {
        const pitch = 480 + (stepIndex % 6) * 42;
        this.sweepTone(pitch, pitch * 1.25, 0.065, 'sine', 0.1, 0);
        break;
      }
      case 'alpine': {
        const pitch = 330 + (stepIndex % 6) * 26;
        this.tone(pitch, 0.06, 'triangle', 0.11, 0);
        this.tone(pitch * 1.8, 0.03, 'sine', 0.045, 0.01);
        break;
      }
      default: {
        const pitch = 390 + (stepIndex % 6) * 32;
        this.tone(pitch, 0.07, 'sine', 0.13, 0);
        this.tone(pitch * 1.4, 0.04, 'triangle', 0.06, 0.015);
        break;
      }
    }
  }

  playCapture() {
    switch (this.themeId) {
      case 'jungle':
        this.sweepTone(190, 78, 0.2, 'triangle', 0.18, 0);
        this.tone(587.33, 0.12, 'triangle', 0.13, 0.05);
        this.tone(783.99, 0.16, 'sine', 0.11, 0.14);
        break;
      case 'frost':
        this.sweepTone(1550, 740, 0.12, 'sine', 0.13, 0);
        this.tone(1860, 0.11, 'triangle', 0.09, 0.05);
        this.sweepTone(160, 70, 0.22, 'sine', 0.14, 0.06);
        break;
      case 'crypt':
        this.tone(110, 0.34, 'sawtooth', 0.14, 0);
        this.tone(164.81, 0.28, 'square', 0.09, 0.04);
        this.sweepTone(390, 130, 0.24, 'triangle', 0.12, 0.09);
        break;
      case 'space':
        this.sweepTone(880, 160, 0.18, 'sawtooth', 0.14, 0);
        this.sweepTone(540, 120, 0.2, 'square', 0.11, 0.06);
        this.tone(1046.5, 0.14, 'sine', 0.1, 0.16);
        break;
      case 'alpine':
        this.sweepTone(220, 92, 0.22, 'triangle', 0.17, 0);
        this.tone(440, 0.18, 'sawtooth', 0.09, 0.07);
        this.tone(587.33, 0.2, 'triangle', 0.12, 0.14);
        break;
      default:
        this.tone(240, 0.12, 'sawtooth', 0.16, 0);
        this.tone(150, 0.22, 'square', 0.15, 0.08);
        this.tone(540, 0.18, 'triangle', 0.12, 0.16);
        break;
    }
  }

  playHomeReached() {
    switch (this.themeId) {
      case 'jungle':
        [440, 554.37, 659.25, 880].forEach((freq, i) => {
          this.tone(freq, 0.22, 'triangle', 0.14, i * 0.075);
        });
        break;
      case 'frost':
        [659.25, 783.99, 987.77, 1318.5].forEach((freq, i) => {
          this.tone(freq, 0.24, 'sine', 0.11, i * 0.08);
        });
        break;
      case 'crypt':
        [293.66, 349.23, 440, 587.33].forEach((freq, i) => {
          this.tone(freq, 0.25, 'sawtooth', 0.085, i * 0.09);
        });
        break;
      case 'space':
        [587.33, 739.99, 880, 1174.66].forEach((freq, i) => {
          this.tone(freq, 0.2, 'sine', 0.12, i * 0.07);
          this.tone(freq * 0.5, 0.2, 'triangle', 0.06, i * 0.07);
        });
        break;
      case 'alpine':
        [392, 493.88, 587.33, 783.99].forEach((freq, i) => {
          this.tone(freq, 0.22, 'triangle', 0.14, i * 0.08);
        });
        break;
      default:
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          this.tone(freq, 0.2, 'triangle', 0.14, i * 0.08);
        });
        break;
    }
  }

  playGiftPop() {
    if (this.themeId === 'space') {
      this.sweepTone(620, 1180, 0.1, 'sine', 0.11, 0);
      this.tone(1320, 0.12, 'sine', 0.09, 0.08);
      return;
    }
    if (this.themeId === 'crypt') {
      this.tone(392, 0.12, 'triangle', 0.11, 0);
      this.tone(587.33, 0.16, 'sine', 0.1, 0.07);
      return;
    }
    if (this.themeId === 'frost') {
      this.tone(880, 0.1, 'sine', 0.1, 0);
      this.tone(1318.5, 0.16, 'sine', 0.11, 0.06);
      return;
    }
    this.tone(660, 0.09, 'sine', 0.12, 0);
    this.tone(990, 0.14, 'sine', 0.13, 0.07);
  }

  playTimerTick() {
    if (this.themeId === 'frost') {
      this.tone(1120, 0.04, 'sine', 0.06, 0);
      return;
    }
    if (this.themeId === 'crypt') {
      this.tone(340, 0.05, 'triangle', 0.07, 0);
      return;
    }
    if (this.themeId === 'space') {
      this.tone(980, 0.045, 'sine', 0.06, 0);
      return;
    }
    this.tone(880, 0.045, 'square', 0.06, 0);
  }

  playTimeout() {
    if (this.themeId === 'space') {
      this.sweepTone(520, 210, 0.24, 'sawtooth', 0.1, 0);
      return;
    }
    this.tone(330, 0.12, 'sawtooth', 0.1, 0);
    this.tone(220, 0.22, 'sawtooth', 0.1, 0.11);
  }

  playChatPing() {
    if (this.themeId === 'jungle') {
      this.sweepTone(540, 760, 0.08, 'triangle', 0.08, 0);
      this.tone(880, 0.08, 'sine', 0.07, 0.06);
      return;
    }
    if (this.themeId === 'frost') {
      this.tone(987.77, 0.08, 'sine', 0.07, 0);
      this.tone(1318.5, 0.11, 'sine', 0.07, 0.055);
      return;
    }
    if (this.themeId === 'space') {
      this.sweepTone(780, 1080, 0.08, 'sine', 0.07, 0);
      return;
    }
    this.tone(740, 0.07, 'sine', 0.08, 0);
    this.tone(920, 0.09, 'sine', 0.07, 0.06);
  }

  playWinFanfare() {
    switch (this.themeId) {
      case 'jungle':
        [440, 554.37, 659.25, 880, 659.25, 880].forEach((f, i) => {
          this.tone(f, 0.26, 'triangle', 0.15, i * 0.1);
        });
        break;
      case 'frost':
        [659.25, 783.99, 987.77, 1318.5, 987.77, 1567.98].forEach((f, i) => {
          this.tone(f, 0.28, 'sine', 0.12, i * 0.1);
        });
        break;
      case 'crypt':
        [293.66, 349.23, 440, 587.33, 440, 587.33].forEach((f, i) => {
          this.tone(f, 0.3, 'sawtooth', 0.095, i * 0.12);
        });
        break;
      case 'space':
        [587.33, 739.99, 880, 1174.66, 880, 1479.98].forEach((f, i) => {
          this.tone(f, 0.24, 'sine', 0.13, i * 0.1);
          this.tone(f * 0.5, 0.24, 'triangle', 0.07, i * 0.1);
        });
        break;
      case 'alpine':
        [392, 493.88, 587.33, 783.99, 587.33, 783.99].forEach((f, i) => {
          this.tone(f, 0.28, 'triangle', 0.15, i * 0.11);
        });
        break;
      default: {
        const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
        notes.forEach((f, i) => {
          this.tone(f, 0.26, 'triangle', 0.15, i * 0.11);
        });
        break;
      }
    }
  }

  playLadderClimb() {
    [392, 493.88, 587.33, 783.99, 987.77].forEach((f, i) => {
      this.tone(f, 0.14, 'triangle', 0.11, i * 0.06);
    });
  }

  playSnakeSlide() {
    this.sweepTone(620, 170, 0.34, 'sawtooth', 0.075, 0);
    this.sweepTone(460, 140, 0.28, 'sine', 0.07, 0.06);
  }
}

export const soundEngine = new SoundEngine();
