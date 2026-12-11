/**
 * Media Session integration.
 *
 * Without this, a phone treats the web app as a silent page: the lock screen
 * shows nothing, Bluetooth headset buttons do nothing, and the audio is killed
 * when the screen locks on some Android builds. Registering metadata plus the
 * action handlers is what makes playback behave like a native music app.
 *
 * Everything here is defensive — Safari has supported Media Session since 15,
 * but the API is still absent in some embedded webviews, and a missing action
 * must never break playback.
 */

export interface MediaMetadataInput {
  title: string;
  artist: string;
  album?: string;
  /** Absolute or root-relative cover URL. */
  artworkUrl?: string;
}

export interface MediaHandlers {
  play: () => void;
  pause: () => void;
  previoustrack?: () => void;
  nexttrack?: () => void;
  /** Called with an absolute position in seconds. */
  seekto?: (seconds: number) => void;
  seekbackward?: (offset: number) => void;
  seekforward?: (offset: number) => void;
  stop?: () => void;
}

type MediaSessionLike = {
  metadata: unknown;
  playbackState: 'none' | 'paused' | 'playing';
  setActionHandler: (action: string, handler: ((details?: unknown) => void) | null) => void;
  setPositionState?: (state?: { duration: number; playbackRate: number; position: number }) => void;
};

function session(): MediaSessionLike | null {
  if (typeof navigator === 'undefined') return null;
  const ms = (navigator as Navigator & { mediaSession?: MediaSessionLike }).mediaSession;
  return ms ?? null;
}

export function isMediaSessionSupported(): boolean {
  return session() !== null;
}

/**
 * Build the artwork list. Media Session wants square images and picks by size,
 * so offer the largest first. Root-relative URLs are resolved against the
 * origin because the lock screen cannot resolve them itself.
 */
function withQuery(url: string, extra: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}${extra}`;
}

function artworkFor(url: string | undefined, origin?: string): Array<{ src: string; sizes: string; type: string }> {
  if (!url) return [];
  const base = origin ?? (typeof location !== 'undefined' ? location.origin : '');
  const absolute = url.startsWith('http') ? url : `${base}${url.startsWith('/') ? '' : '/'}${url}`;
  // Local /api/media covers may be 16:9 YouTube frames (1280x720). Request
  // center-cropped 1:1 square JPEGs so iOS Lock Screen & Dynamic Island render
  // crisp album art instead of a squished landscape video thumbnail.
  const isLocalMedia = /\/api\/media\//.test(absolute) && !/[?&]w=/.test(absolute);
  if (isLocalMedia) {
    return [
      { src: withQuery(absolute, 'w=512&fmt=jpg'), sizes: '512x512', type: 'image/jpeg' },
      { src: withQuery(absolute, 'w=320&fmt=jpg'), sizes: '320x320', type: 'image/jpeg' },
    ];
  }
  return [
    { src: absolute, sizes: '512x512', type: 'image/jpeg' },
    { src: absolute, sizes: '256x256', type: 'image/jpeg' },
  ];
}

export function setMetadata(input: MediaMetadataInput): void {
  const ms = session();
  if (!ms) return;

  const MediaMetadataCtor = (globalThis as { MediaMetadata?: new (init: unknown) => unknown }).MediaMetadata;
  if (!MediaMetadataCtor) return;

  try {
    ms.metadata = new MediaMetadataCtor({
      title: input.title,
      artist: input.artist,
      album: input.album ?? '',
      artwork: artworkFor(input.artworkUrl),
    });
  } catch {
    /* a malformed artwork URL must not break playback */
  }
}

export function setPlaybackState(state: 'none' | 'paused' | 'playing'): void {
  const ms = session();
  if (!ms) return;
  /**
   * iOS only keeps the Now Playing card (and therefore the Dynamic Island /
   * lock-screen entry) visible while playbackState is "playing". Reporting
   * "paused" the moment audio ends removes the card entirely, so a pause is
   * left as "paused" deliberately — that is what Apple Music shows too.
   */
  ms.playbackState = state;
}

/**
 * Report the position so the lock-screen scrubber reflects reality and can be
 * dragged. Ignored when the duration is not yet known — setPositionState throws
 * on a non-positive duration.
 */
export function setPositionState(position: number, duration: number, playbackRate = 1): void {
  const ms = session();
  if (!ms?.setPositionState) return;
  if (!Number.isFinite(duration) || duration <= 0) return;
  const safePosition = Math.min(Math.max(0, position), duration);
  try {
    ms.setPositionState({ duration, playbackRate, position: safePosition });
  } catch {
    /* some browsers reject intermediate states; a skipped update is harmless */
  }
}

const ACTIONS = [
  'play',
  'pause',
  'previoustrack',
  'nexttrack',
  'seekto',
  'seekbackward',
  'seekforward',
  'stop',
] as const;

/**
 * Register the transport handlers. Returns a cleanup that removes them, so
 * React strict mode's double-mount does not leave duplicates behind.
 */
export function registerHandlers(handlers: MediaHandlers): () => void {
  const ms = session();
  if (!ms) return () => {};

  const bound: Array<[string, ((details?: unknown) => void) | undefined]> = [
    ['play', handlers.play],
    ['pause', handlers.pause],
    ['previoustrack', handlers.previoustrack],
    ['nexttrack', handlers.nexttrack],
    [
      'seekto',
      handlers.seekto
        ? (details?: unknown) => {
            const seconds = (details as { seekTime?: number } | undefined)?.seekTime;
            if (typeof seconds === 'number' && Number.isFinite(seconds)) handlers.seekto!(seconds);
          }
        : undefined,
    ],
    [
      'seekbackward',
      handlers.seekbackward
        ? (details?: unknown) => {
            const offset = (details as { seekOffset?: number } | undefined)?.seekOffset;
            handlers.seekbackward!(typeof offset === 'number' ? offset : 10);
          }
        : undefined,
    ],
    [
      'seekforward',
      handlers.seekforward
        ? (details?: unknown) => {
            const offset = (details as { seekOffset?: number } | undefined)?.seekOffset;
            handlers.seekforward!(typeof offset === 'number' ? offset : 10);
          }
        : undefined,
    ],
    ['stop', handlers.stop],
  ];

  // Explicitly clear omitted actions (notably seekbackward/seekforward) so iOS
  // Lock Screen shows Previous/Next track buttons instead of 10-second skips.
  for (const [action, handler] of bound) {
    try {
      ms.setActionHandler(action, handler ?? null);
    } catch {
      /* unsupported action on this browser */
    }
  }

  return () => {
    for (const action of ACTIONS) {
      try {
        ms.setActionHandler(action, null);
      } catch {
        /* ignore */
      }
    }
  };
}

/** Clear everything when playback stops entirely. */
export function clearMediaSession(): void {
  const ms = session();
  if (!ms) return;
  ms.metadata = null;
  ms.playbackState = 'none';
  for (const action of ACTIONS) {
    try {
      ms.setActionHandler(action, null);
    } catch {
      /* ignore */
    }
  }
}


/**
 * Prepare the media session before the first play.
 *
 * iOS decides whether a page may show a Now Playing entry at the moment audio
 * starts. Registering handlers only *after* play() resolves is too late on some
 * versions — the entry never appears, and next/previous on the lock screen do
 * nothing. Calling this on mount, with handlers already in place and dummy
 * metadata set, makes the session eligible from the first tap.
 */
export function primeMediaSession(input?: MediaMetadataInput): void {
  const ms = session();
  if (!ms) return;

  // A placeholder keeps the entry alive between tracks instead of blinking out
  // while the next source loads.
  if (input) {
    setMetadata(input);
  } else if (!ms.metadata) {
    const Ctor = (globalThis as { MediaMetadata?: new (init: unknown) => unknown }).MediaMetadata;
    if (Ctor) {
      try {
        ms.metadata = new Ctor({ title: 'OTO Music', artist: '', album: '', artwork: [] });
      } catch {
        /* ignore */
      }
    }
  }
  // "paused" rather than "none": iOS hides the card on "none".
  ms.playbackState = 'paused';
}
