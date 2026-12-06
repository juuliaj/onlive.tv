import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_URL } from '../config/api.config';

export interface ContinueWatchingItem {
  contentId: string;
  progressSeconds: number;
}

export interface ContinueWatchingResponse {
  items: ContinueWatchingItem[];
}

export interface SaveProgressResponse {
  contentId: string;
  progressSeconds: number;
  progressFormatted: string;
}

@Injectable({ providedIn: 'root' })
export class PlaybackService {
  private readonly http = inject(HttpClient);

  getContinueWatching(): Observable<ContinueWatchingResponse> {
    return this.http.get<ContinueWatchingResponse>(`${API_URL}/activity/continue-watching`);
  }

  saveProgress(contentId: string, progressSeconds: number): Observable<SaveProgressResponse> {
    return this.http.post<SaveProgressResponse>(`${API_URL}/activity/progress`, {
      content_id: contentId,
      progress_seconds: progressSeconds,
    });
  }
}
