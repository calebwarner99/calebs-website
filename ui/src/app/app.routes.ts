import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Home',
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
    loadComponent: () => import('./workout/workout').then((m) => m.Workout),
  },
  {
    path: 'vehicle',
    title: 'Vehicle Report',
    loadComponent: () => import('./vehicle/vehicle').then((m) => m.Vehicle),
  },
  {
    path: 'finance',
    title: 'Finance Review',
    loadComponent: () => import('./finance/finance').then((m) => m.Finance),
  },
  { path: '**', redirectTo: '' },
];
