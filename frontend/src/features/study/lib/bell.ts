/** A soft bell of two notes, made in the browser. */
import { useSoundStore } from '../state/timerStore';

let context: AudioContext | null = null;

/** Browsers allow sound only after the user did something. Call it from the click that starts a timer. */
export function prepareBell(): void {
  try {
    context ??= new AudioContext();
    void context.resume().catch(() => {});
  } catch {
    // No sound here. The app also says it in writing.
  }
}

/** Rises when work begins, falls when a break does. */
export function ringBell(begins: 'focus' | 'break'): void {
  if (!context || !useSoundStore.getState().isSoundOn) return;
  const notes = begins === 'focus' ? [523.25, 783.99] : [783.99, 523.25];
  notes.forEach((frequency, index) => playNote(context!, frequency, index * 0.22));
}

function playNote(audio: AudioContext, frequency: number, delay: number): void {
  const start = audio.currentTime + delay;
  const oscillator = audio.createOscillator();
  const volume = audio.createGain();
  oscillator.frequency.value = frequency;
  volume.gain.setValueAtTime(0, start);
  volume.gain.linearRampToValueAtTime(0.12, start + 0.02);
  volume.gain.exponentialRampToValueAtTime(0.0001, start + 1.1);
  oscillator.connect(volume).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + 1.2);
}
