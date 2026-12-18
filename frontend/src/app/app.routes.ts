import { inject } from '@angular/core';
import { Routes, Router } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'workspace' },
  {
    path: 'workspace',
    canActivate: [authGuard],
    loadComponent: () => import('./features/workspace/workspace').then((m) => m.Workspace),
  },
  {
    path: 'login',
    loadComponent: () => import('./features/auth/auth-page').then((m) => m.AuthPage),
  },
  {
    path: 'register',
    redirectTo: () =>
      inject(Router).createUrlTree(['/login'], { queryParams: { mode: 'register' } }),
  },
  { path: '**', redirectTo: 'workspace' },
];
