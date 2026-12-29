import { HttpResourceRef } from '@angular/common/http';
import { Component, effect, ElementRef, inject, input, signal } from '@angular/core';

/** Longer than a request takes when the backend is awake. */
const SLOW_AFTER_MS = 3000;

/** Stands in for data from the backend while it loads, and offers Retry when it cannot be loaded. */
@Component({
  // Can take the focus from Retry, which goes away when pressed.
  host: { tabindex: '-1' },
  selector: 'app-load-status',
  styleUrl: './load-status.scss',
  templateUrl: './load-status.html',
})
export class LoadStatus {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly resource =
    input.required<Pick<HttpResourceRef<unknown>, 'error' | 'isLoading' | 'reload'>>();
  readonly failedMessage = input.required<string>();

  protected readonly slow = signal(false);

  constructor() {
    effect((onCleanup) => {
      this.slow.set(false);
      if (!this.resource().isLoading()) return;
      const timer = setTimeout(() => this.slow.set(true), SLOW_AFTER_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected retry() {
    this.element.focus();
    this.resource().reload();
  }
}
