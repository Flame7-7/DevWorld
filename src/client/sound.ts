import { useEffect, useRef, useState } from 'react';

const melody = [261.63, 329.63, 392, 523.25, 440, 392, 329.63, 293.66];

function beep(audio: AudioContext, frequency: number, volume: number, length: number, type: OscillatorType) {
  const note = audio.createOscillator();
  const gain = audio.createGain();
  const start = audio.currentTime;
  note.frequency.value = frequency;
  note.type = type;
  gain.gain.setValueAtTime(.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + .014);
  gain.gain.exponentialRampToValueAtTime(.0001, start + length);
  note.connect(gain).connect(audio.destination);
  note.start(start); note.stop(start + length + .01);
}

export function useRoomSound() {
  const context = useRef<AudioContext | null>(null);
  const [enabled, setEnabled] = useState(false);
  useEffect(() => () => { void context.current?.close().catch(() => {}); }, []);
  useEffect(() => {
    if (!enabled || !context.current) return;
    const audio = context.current;
    let index = 0;
    function play() {
      if (audio.state !== 'running') return;
      beep(audio, melody[index % melody.length], .019, .35, 'triangle');
      if (index % 4 === 0) beep(audio, melody[index % melody.length] / 2, .011, .52, 'sine');
      index++;
    }
    play();
    const timer = window.setInterval(play, 510);
    return () => window.clearInterval(timer);
  }, [enabled]);
  async function toggle() {
    if (enabled) { setEnabled(false); await context.current?.suspend(); return; }
    if (!window.AudioContext) throw new Error('Sound is unavailable in this browser.');
    context.current ??= new AudioContext();
    await context.current.resume();
    setEnabled(true);
  }
  function step() {
    if (enabled && context.current?.state === 'running') beep(context.current, 96, .008, .042, 'triangle');
  }
  return { enabled, toggle, step };
}
