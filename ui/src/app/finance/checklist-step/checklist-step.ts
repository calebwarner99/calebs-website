import { Component, input, output } from '@angular/core';
import { OpenStep } from '../entries';

@Component({
  selector: 'app-checklist-step',
  styleUrl: './checklist-step.scss',
  templateUrl: './checklist-step.html',
})
export class ChecklistStep {
  readonly items = input.required<OpenStep['items']>();
  /** Not the whole list: until the next rendering the one here lacks what was just typed elsewhere. */
  readonly changed = output<{ key: number; ticked: boolean }>();
}
