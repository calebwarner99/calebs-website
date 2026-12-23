import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
    }).compileComponents();
  });

  it('should render navbar links for Home and each applet', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const links = (fixture.nativeElement as HTMLElement).querySelectorAll('nav a');
    expect([...links].map((a) => a.getAttribute('href'))).toEqual([
      '/',
      '/finance',
      '/vehicle',
      '/punsite',
      '/workout',
    ]);
  });

  async function renderAt(url: string) {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl(url);
    await fixture.whenStable();
    return { fixture, page: fixture.nativeElement as HTMLElement };
  }

  it('should show the Site name, as shown on Home, linking to Home', async () => {
    const { page } = await renderAt('/');
    const brand = page.querySelector('nav .navbar-brand a')!;
    const siteName = brand.textContent!.trim();
    expect(brand.getAttribute('href')).toBe('/');
    expect(siteName).not.toBe('');
    expect(page.querySelector('main h1')!.textContent).toContain(siteName);
  });

  it('should highlight only the current Applet', async () => {
    const { page } = await renderAt('/vehicle');
    const active = page.querySelectorAll('nav a.is-active');
    expect([...active].map((a) => a.textContent!.trim())).toEqual(['Vehicle Report']);
    expect(active[0].getAttribute('aria-current')).toBe('page');
  });

  it('should open and close the menu with the menu button', async () => {
    const { fixture, page } = await renderAt('/');
    const burger = page.querySelector<HTMLButtonElement>('nav button.navbar-burger')!;
    const menu = page.querySelector('nav .navbar-menu')!;
    expect(menu.classList).not.toContain('is-active');

    burger.click();
    await fixture.whenStable();
    expect(menu.classList).toContain('is-active');
    expect(burger.getAttribute('aria-expanded')).toBe('true');

    burger.click();
    await fixture.whenStable();
    expect(menu.classList).not.toContain('is-active');
    expect(burger.getAttribute('aria-expanded')).toBe('false');
  });

  it('should close the menu once a link is chosen', async () => {
    const { fixture, page } = await renderAt('/');
    page.querySelector<HTMLButtonElement>('nav button.navbar-burger')!.click();
    await fixture.whenStable();

    page.querySelector<HTMLAnchorElement>('nav a[href="/punsite"]')!.click();
    await fixture.whenStable();

    expect(page.querySelector('nav .navbar-menu')!.classList).not.toContain('is-active');
  });

  it('should not leave focus on a chosen link, so that keys reach the Applet', async () => {
    const { fixture, page } = await renderAt('/');
    // Focusing needs the page to be in the document.
    document.body.append(page);
    for (const link of page.querySelectorAll<HTMLAnchorElement>('nav a')) {
      link.focus();
      link.click();
      await fixture.whenStable();
      expect(document.activeElement).toBe(document.body);
    }
    page.remove();
  });
});
