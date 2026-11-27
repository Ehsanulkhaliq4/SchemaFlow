import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { TokenStorage } from './token.storage';

export const authGuard: CanActivateFn = (_route, state) => {
  const tokens = inject(TokenStorage);
  const router = inject(Router);

  if (tokens.hasAccessToken) {
    return true;
  }
  return router.createUrlTree(['/login'], {
    queryParams: { returnUrl: state.url },
  });
};
