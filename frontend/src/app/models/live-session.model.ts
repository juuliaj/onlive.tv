export type LiveSessionStatus = 'pending' | 'live' | 'ended' | 'failed';

export interface LiveSession {
  sessionId: string;
  title: string;
  genre: string;
  status: LiveSessionStatus;
  streamKey: string;
  rtmpServer: string;
  hlsUrl: string | null; // relative path, resolve against CDN_URL like storageUrl
  thumbnailUrl: string | null; // relative path, resolve against CDN_URL
  contentId: string | null; // set once the broadcast ends and becomes a VOD entry
  startedAt: string | null;
  endedAt: string | null;
}
