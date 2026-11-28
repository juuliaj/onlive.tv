export interface WatchlistItem {
  contentId: string;
  title: string;
  type: string | null;
  resolution: string | null;
  format: string | null;
  addedAt: string | null;
}

export interface Watchlist {
  watchlistId: string;
  name: string;
  items: WatchlistItem[];
}

export interface AddWatchlistItemResponse {
  watchlistId: string;
  contentId: string;
  added: boolean;
}
