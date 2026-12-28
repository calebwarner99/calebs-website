import { Component, OnInit, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { environment } from '../environments/environment';
import { SITE_NAME } from './site-name';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App implements OnInit {
  protected readonly siteName = SITE_NAME;
  protected readonly applets = [
    { path: '/finance', name: 'Finance Review' },
    { path: '/vehicle', name: 'Vehicle Report' },
    { path: '/punsite', name: 'Punsite' },
    { path: '/workout', name: 'Workout Timer' },
  ];
  protected readonly menuOpen = signal(false);

  ngOnInit() {
    // Wakes the sleeping backend and database before an Applet needs them. The outcome does not matter,
    // and `no-cors` is because the health endpoint does not allow reading it.
    fetch(`${environment.apiBaseUrl}/actuator/health`, { mode: 'no-cors' }).catch(() => {});
  }

  protected followLink(link: EventTarget | null) {
    this.menuOpen.set(false);
    // A link left focused would take Enter from the Applet it leads to.
    (link as HTMLElement).blur();
  }
}
