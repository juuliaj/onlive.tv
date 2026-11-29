import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const uploaderGuard: CanActivateFn = () => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const role = authService.currentUser()?.role;

  if (!authService.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }
  return role === 'uploader' || role === 'admin'
    ? true
    : router.createUrlTree(['/catalog']);
};
