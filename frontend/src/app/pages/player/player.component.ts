import { Component, ElementRef, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ContentItem } from '../../models/content.model';
import { ContentService } from '../../services/content.service';
import { PlaybackService } from '../../services/playback.service';
import { WatchlistService } from '../../services/watchlist.service';

@Component({
  selector: 'app-player',
  standalone: true,
  imports: [RouterLink],
  template: `
    <main class="min-h-screen bg-slate-900 px-4 py-8 text-slate-100 sm:px-8">
      <div class="mx-auto max-w-xl">
        <a
          routerLink="/catalog"
          class="mb-4 inline-flex items-center rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-200 transition-colors hover:border-blue-500 hover:text-white"
        >
          <span aria-hidden="true" class="mr-1">←</span> Back to Browse
        </a>

        @if (errorMessage()) {
          <div role="alert" class="mb-4 rounded-lg border border-red-700 bg-red-900/40 p-3 text-sm text-red-200">
            {{ errorMessage() }}
          </div>
        }

        @if (isLoading()) {
          <p class="rounded-xl border border-slate-700 bg-slate-800 p-6 text-sm text-slate-400">
            Loading video…
          </p>
        } @else if (video()) {
          <article class="overflow-hidden rounded-xl border border-slate-700 bg-slate-800 shadow-xl">
            <div
              #playerShell
              class="group relative aspect-video overflow-hidden bg-black"
              [class.cursor-pointer]="playableUrl()"
              (click)="togglePlayback()"
            >
              @if (playableUrl()) {
                <video
                  #videoElement
                  [src]="playableUrl()"
                  [poster]="posterUrl()"
                  class="absolute inset-0 h-full w-full object-contain"
                  playsinline
                  preload="metadata"
                  (loadedmetadata)="onLoadedMetadata($event)"
                  (timeupdate)="onTimeUpdate($event)"
                  (play)="isPlaying.set(true)"
                  (pause)="isPlaying.set(false)"
                  (ended)="onEnded()"
                  (error)="onVideoError()"
                ></video>
              } @else {
                <div class="absolute inset-x-0 top-0 bottom-24 flex flex-col items-center justify-center px-6 text-center">
                  <p class="text-2xl font-bold text-slate-500 sm:text-3xl">CDN Video Stream</p>
                  <p class="mt-3 hidden max-w-sm text-sm text-slate-500 sm:block">
                    This title has no browser-playable stream URL configured yet.
                  </p>
                </div>
              }

              <div
                class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-3 pb-3 pt-10"
                (click)="$event.stopPropagation()"
              >
                <input
                  aria-label="Seek video"
                  type="range"
                  min="0"
                  [max]="duration() || 0"
                  [value]="currentTime()"
                  [disabled]="!playableUrl() || duration() === 0"
                  (input)="seek($event)"
                  class="mb-2 h-1 w-full cursor-pointer accent-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
                />

                <div class="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-white">
                  <button
                    type="button"
                    [disabled]="!playableUrl()"
                    (click)="togglePlayback()"
                    [attr.aria-label]="isPlaying() ? 'Pause' : 'Play'"
                    class="text-lg leading-none hover:text-blue-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {{ isPlaying() ? '❚❚' : '▶' }}
                  </button>
                  <button
                    type="button"
                    [disabled]="!playableUrl()"
                    (click)="skip(-10)"
                    aria-label="Back 10 seconds"
                    class="hover:text-blue-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    ↶10
                  </button>
                  <button
                    type="button"
                    [disabled]="!playableUrl()"
                    (click)="skip(10)"
                    aria-label="Forward 10 seconds"
                    class="hover:text-blue-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    10↷
                  </button>

                  <span class="min-w-24 tabular-nums text-slate-300">
                    {{ formatTime(currentTime()) }} / {{ formatTime(duration()) }}
                  </span>

                  <span class="ml-auto whitespace-nowrap text-slate-300">
                    ◉ {{ video()?.resolution || 'Auto' }}
                  </span>
                  <button
                    type="button"
                    (click)="toggleFullscreen()"
                    aria-label="Toggle fullscreen"
                    class="whitespace-nowrap hover:text-blue-300"
                  >
                    ⛶ Fullscreen
                  </button>
                </div>
              </div>
            </div>

            <div class="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
              <div class="min-w-0">
                <h1 class="text-lg font-semibold text-white">{{ video()?.title }}</h1>
                <p class="mt-1 text-xs text-blue-400" role="status">
                  Status: {{ statusMessage() }}
                </p>
                @if (video()?.description) {
                  <p class="mt-3 text-sm leading-relaxed text-slate-400">
                    {{ video()?.description }}
                  </p>
                }
              </div>
              <button
                type="button"
                (click)="addToWatchlist()"
                [disabled]="isAddingToList() || isInWatchlist()"
                class="shrink-0 rounded-md bg-slate-700 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {{ isAddingToList() ? 'Adding…' : isInWatchlist() ? 'Added to List' : 'Add to List' }}
              </button>
            </div>
          </article>
        } @else if (!errorMessage()) {
          <p class="rounded-xl border border-slate-700 bg-slate-800 p-6 text-sm text-slate-400">
            This video is unavailable.
          </p>
        }
      </div>
    </main>
  `,
})
export class PlayerComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly contentService = inject(ContentService);
  private readonly playbackService = inject(PlaybackService);
  private readonly watchlistService = inject(WatchlistService);

  @ViewChild('videoElement') private videoElement?: ElementRef<HTMLVideoElement>;
  @ViewChild('playerShell') private playerShell?: ElementRef<HTMLElement>;

  readonly video = signal<ContentItem | null>(null);
  readonly isLoading = signal(true);
  readonly errorMessage = signal<string | null>(null);
  readonly statusMessage = signal('Preparing player…');
  readonly isPlaying = signal(false);
  readonly isAddingToList = signal(false);
  readonly isInWatchlist = signal(false);
  readonly currentTime = signal(0);
  readonly duration = signal(0);
  readonly playableUrl = computed(() => this.contentService.getPlayableUrl(this.video()));
  readonly posterUrl = computed(() => this.contentService.getThumbnailUrl(this.video()));

  private contentId = '';
  private pendingResumePosition = 0;
  private lastSavedPosition = 0;
  private progressSaveInFlight = false;

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const contentId = params.get('contentId');
      if (!contentId) {
        this.errorMessage.set('No video was selected.');
        this.isLoading.set(false);
        return;
      }

      this.contentId = contentId;
      this.pendingResumePosition = 0;
      this.lastSavedPosition = 0;
      this.currentTime.set(0);
      this.duration.set(0);
      this.isPlaying.set(false);
      this.loadVideo();
    });
  }

  ngOnDestroy(): void {
    this.saveProgress(true);
  }

  onLoadedMetadata(event: Event): void {
    const media = event.currentTarget as HTMLVideoElement;
    this.duration.set(Number.isFinite(media.duration) ? media.duration : 0);
    this.applyResumePosition(media);
  }

  private applyResumePosition(media: HTMLVideoElement): void {
    if (this.pendingResumePosition > 0 && media.duration > this.pendingResumePosition) {
      media.currentTime = this.pendingResumePosition;
      this.currentTime.set(this.pendingResumePosition);
      this.lastSavedPosition = this.pendingResumePosition;
      this.statusMessage.set(`Resuming at ${this.formatTime(this.pendingResumePosition)}`);
    } else {
      this.statusMessage.set('Ready to stream');
    }
  }

  onTimeUpdate(event: Event): void {
    const media = event.currentTarget as HTMLVideoElement;
    this.currentTime.set(media.currentTime);
    this.duration.set(Number.isFinite(media.duration) ? media.duration : 0);
    this.saveProgress();
  }

  onEnded(): void {
    this.isPlaying.set(false);
    this.statusMessage.set('Playback complete');
    this.saveProgress(true);
  }

  onVideoError(): void {
    this.statusMessage.set('The video stream could not be loaded.');
  }

  togglePlayback(): void {
    const media = this.videoElement?.nativeElement;
    if (!media) return;

    if (media.paused) {
      void media.play().catch(() => this.statusMessage.set('Unable to start video playback.'));
    } else {
      media.pause();
    }
  }

  skip(seconds: number): void {
    const media = this.videoElement?.nativeElement;
    if (!media || !Number.isFinite(media.duration)) return;
    media.currentTime = Math.min(media.duration, Math.max(0, media.currentTime + seconds));
  }

  seek(event: Event): void {
    const media = this.videoElement?.nativeElement;
    if (!media) return;
    const value = Number((event.target as HTMLInputElement).value);
    media.currentTime = Math.min(media.duration, Math.max(0, value));
    this.currentTime.set(media.currentTime);
  }

  toggleFullscreen(): void {
    const player = this.playerShell?.nativeElement;
    if (!player) return;

    if (document.fullscreenElement === player) {
      void document.exitFullscreen().catch(() => this.statusMessage.set('Unable to exit fullscreen.'));
    } else {
      void player.requestFullscreen().catch(() => this.statusMessage.set('Fullscreen is unavailable.'));
    }
  }

  addToWatchlist(): void {
    if (this.isAddingToList() || this.isInWatchlist() || !this.contentId) return;

    this.isAddingToList.set(true);
    this.watchlistService.addItem(this.contentId).subscribe({
      next: () => {
        this.isInWatchlist.set(true);
        this.isAddingToList.set(false);
      },
      error: (error: Error) => {
        this.statusMessage.set(error.message || 'Unable to add this video to your list.');
        this.isAddingToList.set(false);
      },
    });
  }

  formatTime(totalSeconds: number): string {
    if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '00:00';
    const seconds = Math.floor(totalSeconds);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    return hours > 0
      ? `${this.pad(hours)}:${this.pad(minutes)}:${this.pad(remainder)}`
      : `${this.pad(minutes)}:${this.pad(remainder)}`;
  }

  private loadVideo(): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.video.set(null);

    this.contentService.getCatalog().subscribe({
      next: (items) => {
        const selected = items.find((item) => item.contentId === this.contentId);
        if (!selected) {
          this.errorMessage.set('This video is unavailable or no longer published.');
          this.statusMessage.set('Video unavailable');
          this.isLoading.set(false);
          return;
        }

        this.video.set(selected);
        this.isLoading.set(false);
        const streamUrl = this.playableUrl();
        this.statusMessage.set(
          streamUrl ? 'Loading video stream…' : 'No browser-playable stream URL is configured.'
        );
        if (streamUrl) this.loadResumePosition();
      },
      error: (error: Error) => {
        this.errorMessage.set(error.message || 'Unable to load this video.');
        this.statusMessage.set('Unable to load video');
        this.isLoading.set(false);
      },
    });
  }

  private loadResumePosition(): void {
    this.playbackService.getContinueWatching().subscribe({
      next: (result) => {
        const progress = result.items.find((item) => item.contentId === this.contentId);
        if (!progress || progress.progressSeconds <= 0) return;

        this.pendingResumePosition = progress.progressSeconds;
        const media = this.videoElement?.nativeElement;
        if (media && media.readyState >= HTMLMediaElement.HAVE_METADATA) {
          this.applyResumePosition(media);
        }
      },
      error: () => {
        this.statusMessage.set('Unable to load saved playback progress.');
      },
    });
  }

  private saveProgress(force = false): void {
    const media = this.videoElement?.nativeElement;
    if (!media || !this.contentId || media.currentTime <= 0 || this.progressSaveInFlight) return;

    const position = Math.floor(media.currentTime);
    if (!force && Math.abs(position - this.lastSavedPosition) < 15) return;

    this.progressSaveInFlight = true;
    this.lastSavedPosition = position;
    this.statusMessage.set('Writing playback progress to User Shard…');
    this.playbackService.saveProgress(this.contentId, position).subscribe({
      next: () => {
        this.progressSaveInFlight = false;
        this.statusMessage.set('Playback progress saved.');
      },
      error: (error: Error) => {
        this.progressSaveInFlight = false;
        this.statusMessage.set(error.message || 'Unable to save playback progress.');
      },
    });
  }

  private pad(value: number): string {
    return value.toString().padStart(2, '0');
  }
}
