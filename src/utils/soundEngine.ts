class SoundEngine {
  private ctx: AudioContext | null = null;
  public enabled = true;

  private getCtx(): AudioContext | null {
    if (!this.enabled) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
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

  playDiceRoll() {
    for (let i = 0; i < 5; i += 1) {
      this.tone(240 + Math.random() * 260, 0.045, 'triangle', 0.09, i * 0.055);
    }
  }

  playStepHop(stepIndex = 0) {
    const pitch = 390 + (stepIndex % 6) * 32;
    this.tone(pitch, 0.07, 'sine', 0.13, 0);
    this.tone(pitch * 1.4, 0.04, 'triangle', 0.06, 0.015);
  }

  playCapture() {
    this.tone(240, 0.12, 'sawtooth', 0.16, 0);
    this.tone(150, 0.22, 'square', 0.15, 0.08);
    this.tone(540, 0.18, 'triangle', 0.12, 0.16);
  }

  playHomeReached() {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this.tone(freq, 0.2, 'triangle', 0.14, i * 0.08);
    });
  }

  playGiftPop() {
    this.tone(660, 0.09, 'sine', 0.12, 0);
    this.tone(990, 0.14, 'sine', 0.13, 0.07);
  }

  playTimerTick() {
    this.tone(880, 0.045, 'square', 0.06, 0);
  }

  playTimeout() {
    this.tone(330, 0.12, 'sawtooth', 0.1, 0);
    this.tone(220, 0.22, 'sawtooth', 0.1, 0.11);
  }

  playChatPing() {
    this.tone(740, 0.07, 'sine', 0.08, 0);
    this.tone(920, 0.09, 'sine', 0.07, 0.06);
  }

  playWinFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.tone(f, 0.26, 'triangle', 0.15, i * 0.11);
    });
  }
}

export const soundEngine = new SoundEngine();
