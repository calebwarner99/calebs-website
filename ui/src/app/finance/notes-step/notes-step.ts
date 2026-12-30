import { Component, input, output } from '@angular/core';

@Component({
  selector: 'app-notes-step',
  templateUrl: './notes-step.html',
})
export class NotesStep {
  readonly title = input.required<string>();
  readonly notes = input.required<string>();
  readonly changed = output<string>();
}
