import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { retryWhileWaking } from './retry-while-waking';

describe('retryWhileWaking', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  const succeeded = vi.fn();
  const failed = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    succeeded.mockClear();
    failed.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([retryWhileWaking])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    backend.verify();
    vi.useRealTimers();
  });

  const get = () => http.get('/puns').subscribe({ next: succeeded, error: failed });
  const fail = (status: number) =>
    backend.expectOne('/puns').flush(null, { status, statusText: 'Failed' });

  for (const status of [502, 503, 504]) {
    it(`tries again after a ${status}`, () => {
      get();
      fail(status);
      backend.expectNone('/puns');

      vi.advanceTimersByTime(2000);
      backend.expectOne('/puns').flush(['pun']);

      expect(succeeded).toHaveBeenCalledWith(['pun']);
      expect(failed).not.toHaveBeenCalled();
    });
  }

  it('gives up after about a minute without a response', () => {
    get();
    for (const delay of [2000, 4000, 8000, 16_000, 16_000, 16_000]) {
      backend.expectOne('/puns').error(new ProgressEvent('error'));
      expect(failed).not.toHaveBeenCalled();
      vi.advanceTimersByTime(delay);
    }
    backend.expectOne('/puns').error(new ProgressEvent('error'));

    expect(failed).toHaveBeenCalledOnce();
  });

  it('does not retry other errors', () => {
    get();
    fail(500);

    expect(failed).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not retry writes', () => {
    http.post('/puns', {}).subscribe({ error: failed });
    fail(503);

    expect(failed).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
