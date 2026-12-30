import { formatTime } from './workouts';

describe('formatTime', () => {
  it.each([
    [0, '0 s'],
    [45, '45 s'],
    [60, '1 min'],
    [115, '1 min 55 s'],
    [3600, '1 h'],
    [3930, '1 h 5 min 30 s'],
    [90_000, '25 h'],
  ])('shows %i seconds as %s', (seconds, shown) => {
    expect(formatTime(seconds)).toBe(shown);
  });
});
