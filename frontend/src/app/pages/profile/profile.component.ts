import { Component, OnInit, inject, signal } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Profile } from '../../models/profile.model';
import { AuthService } from '../../services/auth.service';
import { ProfileService } from '../../services/profile.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [ReactiveFormsModule],
  template: `
    <section class="min-h-screen bg-slate-900 p-6 text-slate-100 sm:p-8">
      <div class="mx-auto max-w-3xl">
        <header class="mb-8">
          <h2 class="text-3xl font-bold text-white">Your profile</h2>
          <p class="mt-2 text-slate-400">View your account details and update your display name.</p>
        </header>

        @if (errorMessage()) {
          <div role="alert" class="mb-5 rounded-lg border border-red-700 bg-red-900/40 p-3 text-sm text-red-200">
            {{ errorMessage() }}
          </div>
        }
        @if (successMessage()) {
          <div role="status" class="mb-5 rounded-lg border border-emerald-700 bg-emerald-900/40 p-3 text-sm text-emerald-200">
            {{ successMessage() }}
          </div>
        }

        @if (isLoading()) {
          <p class="text-slate-400">Loading profile…</p>
        } @else if (profile()) {
          <form
            [formGroup]="profileForm"
            (ngSubmit)="saveProfile()"
            class="space-y-6 rounded-xl border border-slate-700 bg-slate-800 p-6"
          >
            <div>
              <label for="profile-name" class="mb-2 block text-sm font-medium text-slate-300">
                Display name
              </label>
              <input
                id="profile-name"
                formControlName="name"
                autocomplete="name"
                class="w-full rounded-lg border border-slate-600 bg-slate-900 px-4 py-3 text-white focus:border-blue-500 focus:outline-none"
              />
              @if (profileForm.controls.name.touched && profileForm.controls.name.invalid) {
                <p class="mt-1 text-sm text-red-300">Enter a name between 2 and 120 characters.</p>
              }
            </div>

            <div>
              <p class="mb-1 text-sm font-medium text-slate-300">Email</p>
              <p class="text-slate-400">{{ profile()?.email }}</p>
            </div>

            <div>
              <p class="mb-1 text-sm font-medium text-slate-300">Account role</p>
              <p class="capitalize text-slate-400">{{ profile()?.role }}</p>
            </div>

            <button
              type="submit"
              [disabled]="isSaving() || profileForm.invalid"
              class="rounded-lg bg-blue-600 px-5 py-3 font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {{ isSaving() ? 'Saving…' : 'Save changes' }}
            </button>
          </form>
        }
      </div>
    </section>
  `,
})
export class ProfileComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly profileService = inject(ProfileService);
  private readonly authService = inject(AuthService);

  readonly profile = signal<Profile | null>(null);
  readonly isLoading = signal(true);
  readonly isSaving = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  readonly profileForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
  });

  ngOnInit(): void {
    this.profileService.getProfile().subscribe({
      next: (profile) => {
        this.profile.set(profile);
        this.profileForm.controls.name.setValue(profile.name);
        this.isLoading.set(false);
      },
      error: (error: Error) => {
        this.errorMessage.set(error.message || 'Unable to load your profile.');
        this.isLoading.set(false);
      },
    });
  }

  saveProfile(): void {
    if (this.profileForm.invalid || this.isSaving()) return;

    const name = this.profileForm.controls.name.value.trim();
    if (!name) {
      this.profileForm.controls.name.setErrors({ required: true });
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    this.profileService.updateName(name).subscribe({
      next: (updatedProfile) => {
        this.authService.updateSession(updatedProfile, updatedProfile.accessToken);
        this.profile.set(updatedProfile);
        this.profileForm.controls.name.setValue(updatedProfile.name);
        this.successMessage.set('Your profile has been updated.');
        this.isSaving.set(false);
      },
      error: (error: Error) => {
        this.errorMessage.set(error.message || 'Unable to save your profile.');
        this.isSaving.set(false);
      },
    });
  }
}
