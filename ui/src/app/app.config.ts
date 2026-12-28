import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withRouterConfig } from '@angular/router';
import { routes } from './app.routes';
import { retryWhileWaking } from './retry-while-waking';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([retryWhileWaking])),
    provideRouter(
      routes,
      // Staying on a page after pressing Back keeps the browser's history as it was.
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
  ],
};
