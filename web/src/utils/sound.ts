let sharedCtx: AudioContext | null = null;

function playSequence(notes: Array<{ freq: number; start: number; duration: number; gain: number }>): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedCtx) sharedCtx = new AudioCtx();
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => {});
    }
    const now = sharedCtx.currentTime;
    for (const note of notes) {
      const osc = sharedCtx.createOscillator();
      const gain = sharedCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.0001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);
      osc.connect(gain);
      gain.connect(sharedCtx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }
  } catch {
    // Navegadores em teste ou sem saída de áudio ignoram silenciosamente
  }
}

export function playSuccessTone(): void {
  playSequence([
    { freq: 587.33, start: 0, duration: 0.11, gain: 0.08 },
    { freq: 880, start: 0.09, duration: 0.18, gain: 0.09 },
  ]);
}

export function playWarningTone(): void {
  playSequence([
    { freq: 330, start: 0, duration: 0.14, gain: 0.08 },
    { freq: 277.18, start: 0.14, duration: 0.2, gain: 0.08 },
  ]);
}

export function playVipArrivalTone(): void {
  playSequence([
    { freq: 523.25, start: 0, duration: 0.14, gain: 0.09 },
    { freq: 659.25, start: 0.12, duration: 0.14, gain: 0.09 },
    { freq: 783.99, start: 0.24, duration: 0.26, gain: 0.1 },
  ]);
}
