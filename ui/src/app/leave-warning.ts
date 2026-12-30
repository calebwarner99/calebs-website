import { DestroyRef, inject, Injectable } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';

interface Check {
  hasEntries: () => boolean;
  consequence: () => string;
}

/** What would be lost by leaving the page, by those who asked for a warning. */
@Injectable({ providedIn: 'root' })
class LeaveWarning {
  readonly checks = new Set<Check>();
}

/**
 * Warns before a refresh or close while `hasEntries` says there is something to lose, until the
 * calling component is gone. Also warns when going elsewhere on the Site, if the route has
 * `confirmLeaving`, which then tells the `consequence` of leaving.
 */
export function warnBeforeLeaving(
  hasEntries: () => boolean,
  consequence = () => 'What you entered will be lost.',
) {
  const check = { hasEntries, consequence };
  const { checks } = inject(LeaveWarning);
  const onUnload = (event: BeforeUnloadEvent) => {
    if (hasEntries()) event.preventDefault();
  };
  checks.add(check);
  window.addEventListener('beforeunload', onUnload);
  inject(DestroyRef).onDestroy(() => {
    checks.delete(check);
    window.removeEventListener('beforeunload', onUnload);
  });
}

/** For the `canDeactivate` of a route whose Applet calls `warnBeforeLeaving`. */
export const confirmLeaving: CanDeactivateFn<unknown> = () => {
  const check = [...inject(LeaveWarning).checks].find(({ hasEntries }) => hasEntries());
  return !check || confirm(`Leave this page? ${check.consequence()}`);
};
