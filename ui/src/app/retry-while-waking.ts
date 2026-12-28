import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { retry, throwError, timer } from 'rxjs';

/** About a minute in all, as the message in LoadStatus promises. */
const RETRY_DELAYS_MS = [2000, 4000, 8000, 16_000, 16_000, 16_000];

/** 0 is no readable response, which includes a gateway error sent without CORS headers. */
const UNAVAILABLE = [0, 502, 503, 504];

/** Retries reads while the sleeping backend starts. Writes are left alone: they may have gone through. */
export const retryWhileWaking: HttpInterceptorFn = (request, next) => {
  if (request.method !== 'GET') return next(request);
  return next(request).pipe(
    retry({
      count: RETRY_DELAYS_MS.length,
      delay: (error: HttpErrorResponse, attempt) =>
        UNAVAILABLE.includes(error.status)
          ? timer(RETRY_DELAYS_MS[attempt - 1])
          : throwError(() => error),
    }),
  );
};
