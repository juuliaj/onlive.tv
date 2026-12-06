import { Component, ElementRef, OnDestroy, OnInit, ViewChild, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import Hls from 'hls.js';
import { LiveSession } from '../../models/live-session.model';
import { LiveService } from '../../services/live.service';

const POLL_INTERVAL_MS = 5000;

@Component({
  selector: 'app-live-watch',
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

        @if (session(); as live) {
          <article class="overflow-hidden rounded-xl border border-slate-700 bg-slate-800 shadow-xl">
            <div class="relative aspect-video overflow-hidden bg-black">
              <!-- Always rendered (not behind an @if) so #videoElement is available
                   before the stream transitions into 'live' -- hls.js needs the
                   element attached ahead of time, not created in the same tick. -->
              <video
                #videoElement
                [poster]="thumbnailUrl()"
                [class.opacity-0]="live.status !== 'live'"
                [class.pointer-events-none]="live.status !== 'live'"
                class="absolute inset-0 h-full w-full object-contain"
                playsinline
                autoplay
                muted
                controls
              ></video>

              @if (live.status === 'live') {
                <span class="absolute left-3 top-3 rounded bg-red-600 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white">
                  Live
                </span>
              } @else {
                <div class="absolute inset-0 flex flex-col items-center justify-center bg-black px-6 text-center">
                  <p class="text-2xl font-bold text-slate-500">
                    {{ live.status === 'pending' ? 'Stream has not started yet' : 'Stream has ended' }}
                  </p>
                  <p class="mt-3 max-w-sm text-sm text-slate-500">{{ statusMessage() }}</p>
                  @if (live.contentId) {
                    <a
                      [routerLink]="['/player', live.contentId]"
                      class="mt-5 inline-flex rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
                    >
                      Watch the recording
                    </a>
                  }
                </div>
              }
            </div>

            <div class="p-4">
              <h1 class="text-lg font-semibold text-white">{{ live.title }}</h1>
              <p class="mt-1 text-xs text-blue-400" role="status">{{ statusMessage() }}</p>
            </div>
          </article>
        } @else if (!errorMessage()) {
          <p class="rounded-xl border border-slate-700 bg-slate-800 p-6 text-sm text-slate-400">
            Loading live session…
          </p>
        }
      </div>
    </main>
  `,
})
export class LiveWatchComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly liveService = inject(LiveService);

  @ViewChild('videoElement') private videoElement?: ElementRef<HTMLVideoElement>;

  readonly session = signal<LiveSession | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly statusMessage = signal('Loading…');
  readonly thumbnailUrl = signal<string | null>(null);

  private sessionId = '';
  private pollHandle?: ReturnType<typeof setInterval>;
  private hls?: Hls;

  ngOnInit(): void {
    const sessionId = this.route.snapshot.paramMap.get('sessionId');
    if (!sessionId) {
      this.errorMessage.set('No live session was selected.');
      return;
    }
    this.sessionId = sessionId;
    this.loadSession();
    this.pollHandle = setInterval(() => this.loadSession(), POLL_INTERVAL_MS);
  }

  ngOnDestroy(): void {
    if (this.pollHandle) clearInterval(this.pollHandle);
    this.hls?.destroy();
  }

  private loadSession(): void {
    this.liveService.getSession(this.sessionId).subscribe({
      next: (session) => {
        const wasLive = this.session()?.status === 'live';
        this.session.set(session);
        this.thumbnailUrl.set(this.liveService.getThumbnailUrl(session));

        if (session.status === 'pending') {
          this.statusMessage.set('Waiting for the broadcaster to start streaming…');
        } else if (session.status === 'live' && !wasLive) {
          this.statusMessage.set('Live now.');
          // Defer to let Angular render the <article>/<video> for the very
          // first 'live' transition (including a session that is already
          // live on first load) before #videoElement is queried.
          setTimeout(() => this.attachPlayer(session));
        } else if (session.status === 'ended') {
          this.statusMessage.set('This broadcast has ended.');
          if (this.pollHandle) clearInterval(this.pollHandle);
        } else if (session.status === 'failed') {
          this.statusMessage.set('This broadcast could not be recorded.');
          if (this.pollHandle) clearInterval(this.pollHandle);
        }
      },
      error: (error) => {
        this.errorMessage.set(error.error?.detail ?? error.message ?? 'Unable to load this live session.');
      },
    });
  }

  private attachPlayer(session: LiveSession): void {
    const media = this.videoElement?.nativeElement;
    const hlsUrl = this.liveService.getHlsPlaybackUrl(session);
    if (!media || !hlsUrl) return;

    if (Hls.isSupported()) {
      this.hls = new Hls();
      this.hls.loadSource(hlsUrl);
      this.hls.attachMedia(media);
    } else if (media.canPlayType('application/vnd.apple.mpegurl')) {
      media.src = hlsUrl;
    } else {
      this.statusMessage.set('This browser cannot play live HLS streams.');
    }
  }
}
