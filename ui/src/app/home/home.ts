import { Component } from '@angular/core';
import { SITE_NAME } from '../site-name';

@Component({
  imports: [],
  selector: 'app-home',
  styleUrl: './home.scss',
  templateUrl: './home.html',
})
export class Home {
  protected readonly siteName = SITE_NAME;
}
