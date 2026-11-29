import { HttpErrorResponse, HttpEventType, HttpResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { UploadResponse, UploadService } from '../../services/upload.service';

const MAX_UPLOAD_BYTES = 50 * 1024 ** 3;
const ALLOWED_EXTENSIONS = /\.(mp4|mkv|webm)$/i;

@Component({
  selector: 'app-upload',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="min-h-screen bg-slate-900 px-4 py-8 text-slate-100 sm:px-8">
      <div class="mx-auto max-w-6xl">
        <header class="mb-8 border-b border-slate-800 pb-5">
          <h1 class="text-3xl font-bold text-white">Upload Portal</h1>
          <p class="mt-2 text-sm text-slate-400">
            Add a video to the Onlive.tv content library.
          </p>
        </header>

        @if (errorMessage()) {
          <div role="alert" class="mb-5 rounded-lg border border-red-800 bg-red-950/50 p-4 text-sm text-red-200">
            {{ errorMessage() }}
          </div>
        }

        @if (uploadedVideo(); as video) {
          <div role="status" class="mb-5 rounded-lg border border-emerald-800 bg-emerald-950/40 p-4 text-sm text-emerald-200">
            “{{ video.title }}” was published to the catalog.
            <a [routerLink]="['/player', video.contentId]" class="ml-1 underline hover:text-white">View video</a>
          </div>
        }

        <form
          [formGroup]="form"
          (ngSubmit)="upload()"
          class="grid grid-cols-1 gap-6 md:grid-cols-2 md:items-stretch"
        >
          <section class="rounded-xl border border-slate-800 bg-slate-800/60 p-5 sm:p-6">
            <h2 class="text-lg font-semibold text-white">Video upload</h2>
            <p class="mt-1 text-sm text-slate-400">Choose a video to add to your library.</p>
            <div
              (dragover)="onDragOver($event)"
              (dragleave)="isDragging.set(false)"
              (drop)="onDrop($event)"
              [class.border-blue-500]="isDragging()"
              class="mt-5 flex min-h-80 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-700 bg-slate-900/70 p-6 text-center transition-colors sm:p-8"
            >
              <input
                #fileInput
                type="file"
                accept=".mp4,.mkv,.webm,video/mp4,video/x-matroska,video/webm"
                class="sr-only"
                (change)="onFileInput($event)"
              />
              <div aria-hidden="true" class="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-slate-800 text-3xl text-blue-300">
                ↑
              </div>
              @if (selectedFile(); as file) {
                <p class="font-medium text-white">{{ file.name }}</p>
                <p class="mt-1 text-sm text-slate-400">{{ formatBytes(file.size) }}</p>
                <button
                  type="button"
                  (click)="clearFile(fileInput)"
                  class="mt-3 text-sm text-slate-400 underline hover:text-white"
                >
                  Choose a different file
                </button>
              } @else {
                <p class="font-medium text-white">Drag and drop your video here</p>
                <p class="mt-1 text-sm text-slate-400">MP4, MKV, or WebM · Maximum file size 50 GB</p>
                <button
                  type="button"
                  (click)="fileInput.click()"
                  class="mt-5 rounded-lg border border-slate-600 bg-slate-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:border-blue-500 hover:bg-slate-600"
                >
                  Browse files
                </button>
              }
            </div>
            @if (uploading()) {
              <div class="mt-5" aria-live="polite">
                <div class="mb-2 flex justify-between text-xs text-slate-400">
                  <span>Uploading video…</span>
                  <span>{{ uploadProgress() }}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Video upload progress"
                  [attr.aria-valuenow]="uploadProgress()"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  class="h-2 overflow-hidden rounded-full bg-slate-700"
                >
                  <div class="h-full rounded-full bg-blue-500 transition-[width]" [style.width.%]="uploadProgress()"></div>
                </div>
              </div>
            }
          </section>

          <section class="flex flex-col rounded-xl border border-slate-800 bg-slate-800/60 p-5 sm:p-6">
            <h2 class="text-lg font-semibold text-white">Video details</h2>
            <p class="mt-1 text-sm text-slate-400">Add information viewers will see in the catalog.</p>
            <div class="mt-5 flex-1 space-y-5">
              <div>
                <label for="upload-title" class="mb-1.5 block text-sm font-medium text-slate-300">Title</label>
                <input
                  id="upload-title"
                  formControlName="title"
                  maxlength="255"
                  placeholder="Give your video a title"
                  class="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
                @if (form.controls.title.touched && form.controls.title.invalid) {
                  <p class="mt-1 text-xs text-red-300">Enter a title (up to 255 characters).</p>
                }
              </div>
              <div>
                <label for="upload-description" class="mb-1.5 block text-sm font-medium text-slate-300">Description</label>
                <textarea
                  id="upload-description"
                  formControlName="description"
                  rows="4"
                  maxlength="5000"
                  placeholder="Tell viewers what this video is about"
                  class="w-full resize-y rounded-lg border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                ></textarea>
              </div>
              <div>
                <label for="upload-genre" class="mb-1.5 block text-sm font-medium text-slate-300">Genre</label>
                <input
                  id="upload-genre"
                  formControlName="genre"
                  maxlength="50"
                  placeholder="e.g. Education"
                  class="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
                @if (form.controls.genre.touched && form.controls.genre.invalid) {
                  <p class="mt-1 text-xs text-red-300">Enter a genre (up to 50 characters).</p>
                }
              </div>
            </div>

            <div class="mt-6 flex flex-col-reverse gap-3 border-t border-slate-800 pt-5 sm:flex-row sm:justify-end">
              <a
                routerLink="/catalog"
                class="rounded-lg border border-slate-700 px-5 py-2.5 text-center text-sm font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
              >
                Cancel
              </a>
              <button
                type="submit"
                [disabled]="uploading() || !selectedFile()"
                class="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {{ uploading() ? 'Uploading…' : 'Publish to Database' }}
              </button>
            </div>
          </section>
        </form>
      </div>
    </div>
  `,
})
export class UploadComponent {
  private readonly formBuilder = inject(FormBuilder);
  private readonly uploadService = inject(UploadService);

  readonly form = this.formBuilder.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(255)]],
    description: ['', [Validators.maxLength(5000)]],
    genre: ['', [Validators.required, Validators.maxLength(50)]],
  });
  readonly selectedFile = signal<File | null>(null);
  readonly isDragging = signal(false);
  readonly uploading = signal(false);
  readonly uploadProgress = signal(0);
  readonly errorMessage = signal<string | null>(null);
  readonly uploadedVideo = signal<UploadResponse | null>(null);

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(true);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
    const file = event.dataTransfer?.files.item(0);
    if (file) this.setFile(file);
  }

  onFileInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.item(0);
    if (file) this.setFile(file);
  }

  clearFile(input: HTMLInputElement): void {
    input.value = '';
    this.selectedFile.set(null);
    this.errorMessage.set(null);
    this.uploadedVideo.set(null);
  }

  upload(): void {
    this.form.markAllAsTouched();
    const file = this.selectedFile();
    if (!file || this.form.invalid || this.uploading()) return;

    this.errorMessage.set(null);
    this.uploadedVideo.set(null);
    this.uploadProgress.set(0);
    this.uploading.set(true);
    const { title, description, genre } = this.form.getRawValue();

    this.uploadService.uploadVideo(file, title.trim(), description.trim(), genre.trim()).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress) {
          if (event.total) {
            this.uploadProgress.set(Math.round((event.loaded / event.total) * 100));
          }
        } else if (event instanceof HttpResponse) {
          this.uploadProgress.set(100);
          this.uploadedVideo.set(event.body);
          this.uploading.set(false);
        }
      },
      error: (error: HttpErrorResponse) => {
        this.errorMessage.set(
          error.error?.detail ?? error.message ?? 'The video could not be uploaded.'
        );
        this.uploading.set(false);
      },
    });
  }

  formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = bytes / 1024;
    let unitIndex = 0;
    while (value >= 1024 && unitIndex < units.length - 1) {
      value /= 1024;
      unitIndex++;
    }
    return `${value.toFixed(1)} ${units[unitIndex]}`;
  }

  private setFile(file: File): void {
    this.errorMessage.set(null);
    this.uploadedVideo.set(null);
    if (!ALLOWED_EXTENSIONS.test(file.name)) {
      this.selectedFile.set(null);
      this.errorMessage.set('Choose a video file in MP4, MKV, or WebM format.');
      return;
    }
    if (file.size === 0) {
      this.selectedFile.set(null);
      this.errorMessage.set('The selected video file is empty.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      this.selectedFile.set(null);
      this.errorMessage.set('Video files must be 50 GB or smaller.');
      return;
    }
    this.selectedFile.set(file);
  }
}
