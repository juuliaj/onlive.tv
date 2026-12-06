import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription, interval, switchMap } from 'rxjs';
import { LiveSession } from '../../models/live-session.model';
import { LiveService } from '../../services/live.service';

const POLL_INTERVAL_MS = 3000;

@Component({
  selector: 'app-live-start',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="min-h-screen bg-slate-900 px-4 py-8 text-slate-100 sm:px-8">
      <div class="mx-auto max-w-2xl">
        <header class="mb-8 border-b border-slate-800 pb-5">
          <h1 class="text-3xl font-bold text-white">Go Live</h1>
          <p class="mt-2 text-sm text-slate-400">
            Start a live session and push a stream into it from OBS Studio or ffmpeg.
          </p>
        </header>

        @if (errorMessage()) {
          <div role="alert" class="mb-5 rounded-lg border border-red-800 bg-red-950/50 p-4 text-sm text-red-200">
            {{ errorMessage() }}
          </div>
        }

        @if (!session()) {
          <form [formGroup]="form" (ngSubmit)="start()" class="space-y-5 rounded-xl border border-slate-800 bg-slate-800/60 p-5 sm:p-6">
            <div>
              <label for="live-title" class="mb-1.5 block text-sm font-medium text-slate-300">Title</label>
              <input
                id="live-title"
                formControlName="title"
                maxlength="255"
                placeholder="Give your stream a title"
                class="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              @if (form.controls.title.touched && form.controls.title.invalid) {
                <p class="mt-1 text-xs text-red-300">Enter a title (up to 255 characters).</p>
              }
            </div>
            <div>
              <label for="live-description" class="mb-1.5 block text-sm font-medium text-slate-300">Description</label>
              <textarea
                id="live-description"
                formControlName="description"
                rows="3"
                maxlength="5000"
                placeholder="Tell viewers what this stream is about"
                class="w-full resize-y rounded-lg border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              ></textarea>
            </div>
            <div>
              <label for="live-genre" class="mb-1.5 block text-sm font-medium text-slate-300">Genre</label>
              <input
                id="live-genre"
                formControlName="genre"
                maxlength="50"
                placeholder="e.g. Music"
                class="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              @if (form.controls.genre.touched && form.controls.genre.invalid) {
                <p class="mt-1 text-xs text-red-300">Enter a genre (up to 50 characters).</p>
              }
            </div>
            <div class="flex justify-end gap-3 border-t border-slate-800 pt-5">
              <a routerLink="/catalog" class="rounded-lg border border-slate-700 px-5 py-2.5 text-center text-sm font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white">
                Cancel
              </a>
              <button
                type="submit"
                [disabled]="starting()"
                class="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {{ starting() ? 'Starting…' : 'Start Session' }}
              </button>
            </div>
          </form>
        } @else {
          <div class="space-y-5 rounded-xl border border-slate-800 bg-slate-800/60 p-5 sm:p-6">
            <div>
              <p class="text-sm font-medium text-slate-300">Server</p>
              <p class="mt-1 break-all rounded-lg bg-slate-900 px-3 py-2.5 font-mono text-sm text-emerald-300">
                {{ session()!.rtmpServer }}
              </p>
            </div>
            <div>
              <p class="text-sm font-medium text-slate-300">Stream Key</p>
              <p class="mt-1 break-all rounded-lg bg-slate-900 px-3 py-2.5 font-mono text-sm text-emerald-300">
                {{ session()!.streamKey }}
              </p>
            </div>
            <p class="text-sm text-slate-400" role="status">{{ statusMessage() }}</p>

            @if (session()!.status === 'live') {
              <a
                [routerLink]="['/live/watch', session()!.sessionId]"
                class="inline-flex rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
              >
                Watch your stream
              </a>
            }
          </div>
        }
      </div>
    </div>
  `,
})
export class LiveStartComponent implements OnDestroy {
  private readonly formBuilder = inject(FormBuilder);
  private readonly liveService = inject(LiveService);

  readonly form = this.formBuilder.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(255)]],
    description: ['', [Validators.maxLength(5000)]],
    genre: ['', [Validators.required, Validators.maxLength(50)]],
  });
  readonly starting = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly session = signal<LiveSession | null>(null);
  readonly statusMessage = signal('Waiting for your stream to start…');

  private pollSubscription?: Subscription;

  start(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.starting()) return;

    this.errorMessage.set(null);
    this.starting.set(true);
    const { title, description, genre } = this.form.getRawValue();

    this.liveService.startSession(title.trim(), description.trim(), genre.trim()).subscribe({
      next: (session) => {
        this.session.set(session);
        this.starting.set(false);
        this.startPolling(session.sessionId);
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(error.error?.detail ?? error.message ?? 'Could not start a live session.');
        this.starting.set(false);
      },
    });
  }

  private startPolling(sessionId: string): void {
    this.pollSubscription = interval(POLL_INTERVAL_MS)
      .pipe(switchMap(() => this.liveService.getSession(sessionId)))
      .subscribe({
        next: (session) => {
          this.session.set(session);
          if (session.status === 'live') {
            this.statusMessage.set('You are live.');
            this.pollSubscription?.unsubscribe();
          } else if (session.status === 'ended' || session.status === 'failed') {
            this.statusMessage.set('This session has ended.');
            this.pollSubscription?.unsubscribe();
          }
        },
        error: () => {
          this.statusMessage.set('Unable to check session status.');
        },
      });
  }

  ngOnDestroy(): void {
    this.pollSubscription?.unsubscribe();
  }
}
