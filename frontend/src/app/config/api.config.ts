// Centralized base URLs for the Angular app.
// API_URL is the FastAPI origin (catalog, auth, uploads, activity).
// CDN_URL is the simulated CDN edge that serves video bytes and live HLS
// directly from the same files the backend writes to backend/uploads/ (or,
// for live streams, proxies from the media-server container).
export const API_URL = 'http://localhost:8000';
export const CDN_URL = 'http://localhost:8090';

/**
 * Resolves a relative storage/thumbnail/HLS path (e.g. "/uploads/x.mp4")
 * against CDN_URL. Absolute URLs are returned as-is (validated as http/https).
 */
export function resolveCdnUrl(source: string | null | undefined): string | null {
  if (!source) return null;

  try {
    const url = new URL(source.startsWith('/') ? `${CDN_URL}${source}` : source);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}
