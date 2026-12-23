import { Component, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SITE_NAME } from './site-name';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  protected readonly siteName = SITE_NAME;
  protected readonly applets = [
    { path: '/finance', name: 'Finance Review' },
    { path: '/vehicle', name: 'Vehicle Report' },
    { path: '/punsite', name: 'Punsite' },
    { path: '/workout', name: 'Workout Timer' },
  ];
  protected readonly menuOpen = signal(false);

  protected followLink(link: EventTarget | null) {
    this.menuOpen.set(false);
    // A link left focused would take Enter from the Applet it leads to.
    (link as HTMLElement).blur();
  }
}
