import { TestBed } from '@angular/core/testing';
import { Tones } from './tones';

/** Stands in for Web Audio, which jsdom has none of: only its state ever changes. */
class FakeAudioContext extends EventTarget {
  static last: FakeAudioContext;
  state = 'suspended';
  currentTime = 0;
  destination = {};

  constructor() {
    super();
    FakeAudioContext.last = this;
  }

  async resume() {}

  become(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }

  createOscillator() {
    const note = { frequency: {}, connect: (to: object) => to };
    return { ...note, start() {}, stop() {}, disconnect() {} };
  }

  createGain() {
    const gain = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
    return { gain, connect: (to: object) => to };
  }
}

describe('Tones', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tells of audio resuming after an interruption, not of it first starting', () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const tones = TestBed.inject(Tones);
    let resumes = 0;
    const stopListening = tones.onResume(() => resumes++);
    tones.schedule([{ tone: 3, inMs: 1000 }]);
    const context = FakeAudioContext.last;

    context.become('running');
    expect(resumes).toBe(0);

    context.become('suspended');
    context.become('running');
    expect(resumes).toBe(1);

    stopListening();
    context.become('interrupted');
    context.become('running');
    expect(resumes).toBe(1);
  });
});
