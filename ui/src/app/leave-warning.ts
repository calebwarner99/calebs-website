import { DestroyRef, inject, Injectable } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';

/** What would be lost by leaving the page, by those who asked for a warning. */
@Injectable({ providedIn: 'root' })
class LeaveWarning {
  readonly checks = new Set<() => boolean>();
}

/**
 * Warns before a refresh or close while `hasEntries` says there is something to lose, until the
 * calling component is gone. Also warns when going elsewhere on the Site, if the route has
 * `confirmLeaving`.
 */
export function warnBeforeLeaving(hasEntries: () => boolean) {
  const { checks } = inject(LeaveWarning);
  const onUnload = (event: BeforeUnloadEvent) => {
    if (hasEntries()) event.preventDefault();
  };
  checks.add(hasEntries);
  window.addEventListener('beforeunload', onUnload);
  inject(DestroyRef).onDestroy(() => {
    checks.delete(hasEntries);
    window.removeEventListener('beforeunload', onUnload);
  });
}

/** For the `canDeactivate` of a route whose Applet calls `warnBeforeLeaving`. */
export const confirmLeaving: CanDeactivateFn<unknown> = () =>
  ![...inject(LeaveWarning).checks].some((hasEntries) => hasEntries()) ||
  confirm('Leave this page? What you entered will be lost.');
