import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LoadStatus } from './load-status';

describe('LoadStatus', () => {
  const isLoading = signal(true);
  const error = signal<Error | undefined>(undefined);
  const reload = vi.fn(() => true);
  let fixture: ComponentFixture<LoadStatus>;
  let page: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    isLoading.set(true);
    error.set(undefined);
    reload.mockClear();
    fixture = TestBed.createComponent(LoadStatus);
    fixture.componentRef.setInput('resource', { isLoading, error, reload });
    fixture.componentRef.setInput('failedMessage', 'Could not load the Puns.');
    page = fixture.nativeElement as HTMLElement;
    TestBed.tick();
  });

  afterEach(() => vi.useRealTimers());

  function wait(ms: number) {
    vi.advanceTimersByTime(ms);
    TestBed.tick();
  }

  const status = () => page.querySelector('[role="status"]')?.textContent!.trim();

  it('says that the server is waking up only once loading is slow', () => {
    wait(2999);
    expect(status()).toBe('Loading…');
    wait(1);
    expect(status()).toContain('Waking the server up');
  });

  it('starts over with the plain message on a later load', () => {
    wait(3000);
    isLoading.set(false);
    TestBed.tick();
    expect(status()).toBeUndefined();

    isLoading.set(true);
    TestBed.tick();
    expect(status()).toBe('Loading…');
  });

  it('shows the message and offers Retry on a failure', () => {
    isLoading.set(false);
    error.set(new Error());
    TestBed.tick();

    expect(page.querySelector('[role="alert"]')!.textContent).toContain('Could not load the Puns.');
    // Focusing needs the page to be in the document.
    document.body.append(page);
    page.querySelector('button')!.focus();
    page.querySelector('button')!.click();
    expect(reload).toHaveBeenCalledOnce();

    isLoading.set(true);
    TestBed.tick();
    expect(document.activeElement).toBe(page);
    page.remove();
  });

  it('leaves no timer behind', () => {
    fixture.destroy();
    // Angular may have a redraw of its own waiting; the timer here is due much later.
    vi.advanceTimersByTime(100);
    expect(vi.getTimerCount()).toBe(0);
  });
});
