import { NgTemplateOutlet } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, computed, linkedSignal } from '@angular/core';
import { environment } from '../../environments/environment';
import { Exercise, WorkoutRun } from './workout-run';

interface WorkoutSummary {
  id: number;
  name: string;
}

interface WorkoutDetail extends WorkoutSummary {
  exercises: Exercise[];
}

const WORKOUTS_URL = `${environment.apiBaseUrl}/workout/workouts`;

@Component({
  imports: [NgTemplateOutlet, WorkoutRun],
  selector: 'app-workout',
  styleUrl: './workout.scss',
  templateUrl: './workout.html',
})
export class Workout {
  protected readonly list = httpResource<WorkoutSummary[]>(() => WORKOUTS_URL);

  private readonly workouts = computed(() => (this.list.hasValue() ? this.list.value() : []));

  protected readonly several = computed(() => this.workouts().length > 1);

  /** The only Workout is chosen for the visitor; otherwise nothing is until they pick. */
  protected readonly selectedId = linkedSignal<number | undefined>(() => {
    const workouts = this.workouts();
    return workouts.length === 1 ? workouts[0].id : undefined;
  });

  protected readonly workout = httpResource<WorkoutDetail>(() => {
    const id = this.selectedId();
    return id === undefined ? undefined : `${WORKOUTS_URL}/${id}`;
  });
}
