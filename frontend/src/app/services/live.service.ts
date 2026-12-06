import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { LiveSession } from '../models/live-session.model';
import { API_URL, resolveCdnUrl } from '../config/api.config';

@Injectable({ providedIn: 'root' })
export class LiveService {
  private readonly http = inject(HttpClient);

  startSession(title: string, description: string, genre: string): Observable<LiveSession> {
    return this.http.post<LiveSession>(`${API_URL}/live/sessions`, { title, description, genre });
  }

  getSession(sessionId: string): Observable<LiveSession> {
    return this.http.get<LiveSession>(`${API_URL}/live/sessions/${sessionId}`);
  }

  getActiveSessions(): Observable<{ items: LiveSession[] }> {
    return this.http.get<{ items: LiveSession[] }>(`${API_URL}/live/active`);
  }

  getHlsPlaybackUrl(session: LiveSession | null): string | null {
    return resolveCdnUrl(session?.hlsUrl);
  }

  getThumbnailUrl(session: LiveSession | null): string | null {
    return resolveCdnUrl(session?.thumbnailUrl);
  }
}
