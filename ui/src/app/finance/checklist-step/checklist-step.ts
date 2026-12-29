import { Component, input, output } from '@angular/core';
import { ChecklistItem } from '../reviews';

@Component({
  selector: 'app-checklist-step',
  styleUrl: './checklist-step.scss',
  templateUrl: './checklist-step.html',
})
export class ChecklistStep {
  readonly items = input.required<ChecklistItem[]>();
  readonly changed = output<ChecklistItem[]>();

  protected tick(index: number, ticked: boolean) {
    this.changed.emit(this.items().map((item, i) => (i === index ? { ...item, ticked } : item)));
  }
}
