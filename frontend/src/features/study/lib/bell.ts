import { useSoundStore } from '../state/timerStore';

let context: AudioContext | null = null;

export function prepareBell(): void {
  try {
    context ??= new AudioContext();
    void context.resume().catch(() => {});
  } catch {}
}

export function ringBell(begins: 'focus' | 'break'): void {
  if (!context || !useSoundStore.getState().isSoundOn) return;
  void context.resume().catch(() => {});
  const notes = begins === 'focus' ? [523.25, 783.99] : [783.99, 523.25];
  notes.forEach((frequency, index) => playNote(context!, frequency, index * 0.22));
}

export function ringBreakBeep(kind: 'half' | 'target'): void {
  if (!context || !useSoundStore.getState().isSoundOn) return;
  void context.resume().catch(() => {});
  if (kind === 'half') {
    playNote(context, 659.25, 0, 0.28, 0.14);
    playNote(context, 659.25, 0.16, 0.28, 0.14);
  } else {
    playNote(context, 523.25, 0, 0.9, 0.14);
    playNote(context, 783.99, 0.2, 1.0, 0.14);
  }
}

function playNote(
  audio: AudioContext,
  frequency: number,
  delay: number,
  duration = 1.1,
  peak = 0.12,
): void {
  const start = audio.currentTime + delay;
  const oscillator = audio.createOscillator();
  const volume = audio.createGain();
  oscillator.frequency.value = frequency;
  volume.gain.setValueAtTime(0, start);
  volume.gain.linearRampToValueAtTime(peak, start + 0.02);
  volume.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(volume).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.1);
}
