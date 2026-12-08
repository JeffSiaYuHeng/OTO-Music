export interface ProviderResult {
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  year?: number;
  duration?: number;
}

export interface MetadataProvider {
  readonly name: string;
  enabled(): boolean;
  lookup(title: string, artist?: string): Promise<ProviderResult | null>;
}

export interface MetadataCandidate {
  provider: 'itunes' | 'deezer' | 'musicbrainz' | 'ytmusic';
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  score: number;
}
