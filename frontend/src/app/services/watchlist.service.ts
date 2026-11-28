import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { AddWatchlistItemResponse, Watchlist } from '../models/watchlist.model';

const API_URL = 'http://localhost:8000';

@Injectable({ providedIn: 'root' })
export class WatchlistService {
  private readonly http = inject(HttpClient);

  getWatchlist(): Observable<Watchlist> {
    return this.http.get<Watchlist>(`${API_URL}/activity/watchlist`);
  }

  addItem(contentId: string): Observable<AddWatchlistItemResponse> {
    return this.http.post<AddWatchlistItemResponse>(`${API_URL}/activity/watchlist/items`, {
      content_id: contentId,
    });
  }

  removeItem(contentId: string): Observable<void> {
    return this.http.delete<void>(`${API_URL}/activity/watchlist/items/${contentId}`);
  }
}
