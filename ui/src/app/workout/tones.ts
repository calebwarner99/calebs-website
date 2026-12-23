import { Injectable } from '@angular/core';

/** 3, 2 and 1 count down to the end of an Exercise. */
export type Tone = 3 | 2 | 1 | 'exercise-end' | 'workout-end';

export interface Cue {
  tone: Tone;
  inMs: number;
}

/** Each note as its pitch, when it starts and how long it lasts, in hertz and seconds. */
const NOTES: Record<Tone, [hz: number, at: number, seconds: number][]> = {
  3: [[880, 0, 0.15]],
  2: [[660, 0, 0.15]],
  1: [[440, 0, 0.15]],
  'exercise-end': [[1000, 0, 0.5]],
  'workout-end': [
    [880, 0, 0.2],
    [1100, 0.2, 0.2],
    [1320, 0.4, 0.4],
  ],
};

/** Sound output of the Workout Timer, synthesized with Web Audio. */
@Injectable({ providedIn: 'root' })
export class Tones {
  private context?: AudioContext;
  private notes: OscillatorNode[] = [];

  /**
   * Sounds these cues at their times, in place of any still waiting or sounding. The first cues
   * must come from a click or key press, as browsers allow no sound before one.
   */
  schedule(cues: Cue[]) {
    for (const note of this.notes) {
      note.stop();
      note.disconnect();
    }
    this.notes = [];
    if (cues.length === 0) return;

    const context = (this.context ??= new AudioContext());
    // Refused without a click or key press; the Workout runs on regardless.
    void context.resume().catch(() => undefined);
    for (const { tone, inMs } of cues) {
      for (const [hz, at, seconds] of NOTES[tone]) {
        this.play(context, hz, context.currentTime + inMs / 1000 + at, seconds);
      }
    }
  }

  private play(context: AudioContext, hz: number, startsAt: number, seconds: number) {
    const note = context.createOscillator();
    const volume = context.createGain();
    note.frequency.value = hz;
    // Fading out avoids the click of a wave cut off part way.
    volume.gain.setValueAtTime(0.3, startsAt);
    volume.gain.exponentialRampToValueAtTime(0.001, startsAt + seconds);
    note.connect(volume).connect(context.destination);
    note.start(startsAt);
    note.stop(startsAt + seconds);
    this.notes.push(note);
  }
}
