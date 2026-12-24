export type TaskStatus =
  | 'queued'
  | 'running'
  | 'downloading'
  | 'tagging'
  | 'needs_selection'
  | 'done'
  | 'error'
  | 'cancelled';

export interface DownloadCandidate {
  id: string;
  title: string;
  uploader: string;
  duration: number;
  thumbnail: string;
  url: string;
  source: 'youtube' | 'soundcloud';
  score: number;
  recommended?: boolean;
}

export interface DownloadTask {
  id: string;
  query: string;
  inputType: 'youtube' | 'spotify' | 'text' | 'upload';
  status: TaskStatus;
  method: 'yt-dlp' | 'ytmdl' | 'upload' | 'server-reuse';
  message: string;
  progress: number;
  speed: string;
  eta: string;
  filename?: string;
  error?: string;
  priority?: boolean;
  queuePosition?: number;
  candidates?: DownloadCandidate[];
  createdAt: number;
  updatedAt: number;
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  coverUrl: string;
  src: string;
  addedAt: number;
  year?: number;
  trackNumber?: number;
  totalTracks?: number;
  genre?: string;
  bitrate?: number;
}

export interface SongDetail extends Song {
  filename: string;
  sizeBytes: number;
  bitrate?: number;
  sampleRate?: number;
  codec?: string;
  hasCover: boolean;
}

export interface LibraryCatalog {
  generatedAt: number;
  songs: Song[];
}

export interface DuplicateMatch {
  filename: string;
  song: SongDetail;
  reason: 'exact' | 'title-artist' | 'title';
}
