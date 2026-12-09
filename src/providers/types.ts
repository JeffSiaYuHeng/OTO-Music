export interface ProviderResult {
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  year?: number;
  duration?: number;
  trackNumber?: number;
  totalTracks?: number;
  genre?: string;
}

export interface MetadataProvider {
  readonly name: string;
  enabled(): boolean;
  lookup(title: string, artist?: string): Promise<ProviderResult | null>;
}

export interface MetadataCandidate {
  provider: 'itunes' | 'deezer' | 'musicbrainz' | 'netease' | 'ytmusic';
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  score: number;
  /** Score without the artwork bonus, used to explain why a match was rejected. */
  confidence: number;
  year?: number;
  duration?: number;
  trackNumber?: number;
  totalTracks?: number;
  genre?: string;
}
