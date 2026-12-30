import { Routes } from '@angular/router';
import { confirmLeaving } from './leave-warning';
import { SITE_NAME } from './site-name';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: SITE_NAME,
    loadComponent: () => import('./home/home').then((m) => m.Home),
  },
  {
    path: 'punsite',
    title: 'Punsite',
    loadComponent: () => import('./punsite/punsite').then((m) => m.Punsite),
  },
  {
    path: 'workout',
    title: 'Workout Timer',
    canDeactivate: [confirmLeaving],
    loadComponent: () => import('./workout/workout').then((m) => m.Workout),
  },
  {
    path: 'vehicle',
    title: 'Vehicle Report',
    canDeactivate: [confirmLeaving],
    loadComponent: () => import('./vehicle/vehicle').then((m) => m.Vehicle),
  },
  {
    path: 'finance',
    title: 'Finance Review',
    canDeactivate: [confirmLeaving],
    loadComponent: () => import('./finance/finance').then((m) => m.Finance),
  },
  { path: '**', redirectTo: '' },
];
