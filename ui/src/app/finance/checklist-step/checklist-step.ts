import { Component, input, output } from '@angular/core';
import { ChecklistItem } from '../reviews';

@Component({
  selector: 'app-checklist-step',
  styleUrl: './checklist-step.scss',
  templateUrl: './checklist-step.html',
})
export class ChecklistStep {
  readonly items = input.required<ChecklistItem[]>();
  /** Not the whole list: until the next rendering the one here lacks what was just typed elsewhere. */
  readonly changed = output<{ index: number; ticked: boolean }>();
}
