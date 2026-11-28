import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Watchlist } from '../../models/watchlist.model';
import { WatchlistService } from '../../services/watchlist.service';

@Component({
  selector: 'app-watchlist',
  standalone: true,
  imports: [DatePipe, RouterLink],
  template: `
    <section class="min-h-screen bg-slate-900 p-6 text-slate-100 sm:p-8">
      <div class="mx-auto max-w-6xl">
        <header class="mb-8">
          <h2 class="text-3xl font-bold text-white">{{ watchlist()?.name || 'My Watchlist' }}</h2>
          <p class="mt-2 text-slate-400">Keep track of videos you want to watch.</p>
        </header>

        @if (errorMessage()) {
          <div role="alert" class="mb-5 rounded-lg border border-red-700 bg-red-900/40 p-3 text-sm text-red-200">
            {{ errorMessage() }}
          </div>
        }

        @if (isLoading()) {
          <p class="text-slate-400">Loading your watchlist…</p>
        } @else if (!watchlist()) {
          <p class="text-slate-400">Your watchlist could not be loaded.</p>
        } @else if (watchlist()?.items?.length === 0) {
          <div class="rounded-xl border border-slate-700 bg-slate-800 p-10 text-center">
            <h3 class="text-lg font-semibold text-white">Your watchlist is empty</h3>
            <p class="mt-2 text-slate-400">Browse the catalog and save videos to watch later.</p>
            <a
              routerLink="/catalog"
              class="mt-5 inline-block rounded-lg bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-700"
            >
              Browse catalog
            </a>
          </div>
        } @else {
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            @for (item of watchlist()?.items ?? []; track item.contentId) {
              <article class="flex flex-col justify-between rounded-xl border border-slate-700 bg-slate-800 p-5">
                <div>
                  <h3 class="text-lg font-semibold text-white">{{ item.title }}</h3>
                  <p class="mt-2 text-sm capitalize text-slate-400">
                    {{ item.type || 'Video' }}
                    @if (item.resolution) { <span> · {{ item.resolution }}</span> }
                    @if (item.format) { <span> · {{ item.format }}</span> }
                  </p>
                  @if (item.addedAt) {
                    <p class="mt-3 text-xs text-slate-500">Added {{ item.addedAt | date: 'mediumDate' }}</p>
                  }
                </div>
                <button
                  type="button"
                  (click)="removeItem(item.contentId)"
                  [disabled]="removingIds().includes(item.contentId)"
                  class="mt-5 self-start rounded-lg border border-slate-600 px-4 py-2 text-sm text-slate-300 hover:border-red-500 hover:text-red-300 disabled:opacity-50"
                >
                  {{ removingIds().includes(item.contentId) ? 'Removing…' : 'Remove' }}
                </button>
              </article>
            }
          </div>
        }
      </div>
    </section>
  `,
})
export class WatchlistComponent implements OnInit {
  private readonly watchlistService = inject(WatchlistService);

  readonly watchlist = signal<Watchlist | null>(null);
  readonly isLoading = signal(true);
  readonly removingIds = signal<string[]>([]);
  readonly errorMessage = signal<string | null>(null);

  ngOnInit(): void {
    this.loadWatchlist();
  }

  removeItem(contentId: string): void {
    if (this.removingIds().includes(contentId)) return;

    this.removingIds.update((ids) => [...ids, contentId]);
    this.errorMessage.set(null);
    this.watchlistService.removeItem(contentId).subscribe({
      next: () => {
        this.watchlist.update((list) =>
          list ? { ...list, items: list.items.filter((item) => item.contentId !== contentId) } : list
        );
        this.finishRemoval(contentId);
      },
      error: (error: Error) => {
        this.errorMessage.set(error.message || 'Unable to remove this video.');
        this.finishRemoval(contentId);
      },
    });
  }

  private loadWatchlist(): void {
    this.watchlistService.getWatchlist().subscribe({
      next: (watchlist) => {
        this.watchlist.set(watchlist);
        this.isLoading.set(false);
      },
      error: (error: Error) => {
        this.errorMessage.set(error.message || 'Unable to load your watchlist.');
        this.isLoading.set(false);
      },
    });
  }

  private finishRemoval(contentId: string): void {
    this.removingIds.update((ids) => ids.filter((id) => id !== contentId));
  }
}
