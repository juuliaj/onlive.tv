import { Routes } from '@angular/router';
import { authGuard } from './guards/auth.guard';
import { adminGuard } from './guards/admin.guard';
import { uploaderGuard } from './guards/uploader.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'catalog',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/catalog/catalog.component').then((m) => m.CatalogComponent),
  },
  {
    path: 'player/:contentId',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/player/player.component').then((m) => m.PlayerComponent),
  },
  {
    path: 'upload',
    canActivate: [uploaderGuard],
    loadComponent: () =>
      import('./pages/upload/upload.component').then((m) => m.UploadComponent),
  },
  {
    path: 'live/start',
    canActivate: [uploaderGuard],
    loadComponent: () =>
      import('./pages/live-start/live-start.component').then((m) => m.LiveStartComponent),
  },
  {
    path: 'live/watch/:sessionId',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/live-watch/live-watch.component').then((m) => m.LiveWatchComponent),
  },
  {
    path: 'profile',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/profile/profile.component').then((m) => m.ProfileComponent),
  },
  {
    path: 'watchlist',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/watchlist/watchlist.component').then((m) => m.WatchlistComponent),
  },
  {
    path: 'admin',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./pages/admin/admin-dashboard.component').then((m) => m.AdminDashboardComponent),
  },
  { path: '', redirectTo: 'login', pathMatch: 'full' },
  { path: '**', redirectTo: 'login' },
];