import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Profile, ProfileUpdateResponse } from '../models/profile.model';

const API_URL = 'http://localhost:8000';

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly http = inject(HttpClient);

  getProfile(): Observable<Profile> {
    return this.http.get<Profile>(`${API_URL}/users/me`);
  }

  updateName(name: string): Observable<ProfileUpdateResponse> {
    return this.http.patch<ProfileUpdateResponse>(`${API_URL}/users/me`, { name });
  }
}
