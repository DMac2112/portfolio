// Limit voices across frames as well as within a single catch-up frame.
export function createPinballSound() {
  let context: AudioContext | undefined;
  let budget = 0;
  const voices = new Set<() => void>();

  function stop() {
    for (const dispose of voices) dispose();
    if (context) void context.close().catch(() => {});
    context = undefined;
  }

  return {
    stop,
    beginFrame() { budget = 6; },
    unlock() {
      try {
        context ??= new AudioContext();
        if (context.state === 'suspended') void context.resume().catch(() => {});
      } catch { /* Audio may be disabled. */ }
    },
    tone(delay: number, hz: number, duration: number, volume: number, type: OscillatorType = 'sine') {
      const ctx = context;
      if (!ctx || budget <= 0 || voices.size >= 12) return;
      budget--;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const dispose = () => {
        oscillator.onended = null;
        oscillator.disconnect();
        gain.disconnect();
        voices.delete(dispose);
      };
      try {
        const start = ctx.currentTime + delay;
        oscillator.type = type;
        oscillator.frequency.value = hz;
        gain.gain.setValueAtTime(volume, start);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        oscillator.connect(gain).connect(ctx.destination);
        voices.add(dispose);
        oscillator.onended = dispose;
        oscillator.start(start);
        oscillator.stop(start + duration);
      } catch { dispose(); }
    },
  };
}
