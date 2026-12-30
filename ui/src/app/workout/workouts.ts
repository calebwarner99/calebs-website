import { environment } from '../../environments/environment';
import { Exercise } from './workout-run/workout-run';

export interface WorkoutSummary {
  id: number;
  name: string;
  /** Missing, like `builtIn`, from a backend older than this UI. Its Workouts are all built-in. */
  totalSeconds?: number;
  builtIn?: boolean;
}

export interface WorkoutDetail {
  name: string;
  exercises: Exercise[];
}

export const WORKOUTS_URL = `${environment.apiBaseUrl}/workout/workouts`;
/** Where the user's own Workouts are saved. They are read with the built-in ones. */
export const MY_WORKOUTS_URL = `${environment.apiBaseUrl}/workout/my-workouts`;

/** A time as in "1 h 5 min 30 s", without the units that are zero. */
export function formatTime(seconds: number): string {
  const parts = [
    { count: Math.floor(seconds / 3600), unit: 'h' },
    { count: Math.floor(seconds / 60) % 60, unit: 'min' },
    { count: seconds % 60, unit: 's' },
  ];
  const shown = parts.filter(({ count }) => count > 0);
  return shown.map(({ count, unit }) => `${count} ${unit}`).join(' ') || '0 s';
}
