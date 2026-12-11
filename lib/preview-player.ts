"use client";

import { getAccessKey } from "./client";

export type PreviewStatus = "idle" | "loading" | "playing";

export interface PreviewSnapshot {
  id: string | null;
  status: PreviewStatus;
  progress: number;
}

type PreviewIdListener = (activeId: string | null) => void;
type PreviewStateListener = (snapshot: PreviewSnapshot) => void;
export type PreviewErrorReason = "no_preview" | "failed";

function toProxiedPreviewUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === "https:" &&
      (host === "audio-ssl.itunes.apple.com" ||
        host.endsWith(".itunes.apple.com") ||
        host.endsWith(".mzstatic.com"))
    ) {
      const key = getAccessKey();
      const qs = new URLSearchParams({ url: rawUrl });
      if (key) qs.set("key", key);
      return `/api/preview?${qs.toString()}`;
    }
  } catch {
    // non-URL or relative path
  }
  return null;
}

class PreviewController {
  private audio: HTMLAudioElement | null = null;
  private currentId: string | null = null;
  private status: PreviewStatus = "idle";
  private progress = 0;
  private token = 0;
  private idListeners = new Set<PreviewIdListener>();
  private stateListeners = new Set<PreviewStateListener>();

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("oto:play", () => this.stop());
      window.addEventListener("oto:main-play", () => this.stop());
      window.addEventListener("oto:stop-preview", () => this.stop());
    }
  }

  public get activeId(): string | null {
    return this.currentId;
  }

  public getSnapshot(): PreviewSnapshot {
    return {
      id: this.currentId,
      status: this.status,
      progress: this.progress,
    };
  }

  public subscribe(listener: PreviewIdListener): () => void {
    this.idListeners.add(listener);
    listener(this.currentId);
    return () => {
      this.idListeners.delete(listener);
    };
  }

  public subscribeState(listener: PreviewStateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private notify() {
    for (const listener of this.idListeners) {
      listener(this.currentId);
    }
    const snap = this.getSnapshot();
    for (const listener of this.stateListeners) {
      listener(snap);
    }
  }

  private disposeAudio() {
    const el = this.audio;
    this.audio = null;
    if (!el) return;
    // Detach all handlers BEFORE pausing/clearing so empty-src teardown
    // can never fire an async `onerror` that clobbers the next track.
    el.onended = null;
    el.onerror = null;
    el.onplaying = null;
    el.ontimeupdate = null;
    try {
      el.pause();
      el.src = "";
    } catch {
      // ignore
    }
  }

  public stop(): void {
    this.token += 1;
    this.disposeAudio();
    if (this.currentId !== null || this.status !== "idle" || this.progress !== 0) {
      this.currentId = null;
      this.status = "idle";
      this.progress = 0;
      this.notify();
    }
  }

  public toggle(
    item: { id: string; previewUrl: string },
    onError?: (reason: PreviewErrorReason) => void,
  ): void {
    const rawUrl = (item.previewUrl || "").trim();
    if (!rawUrl) {
      onError?.("no_preview");
      return;
    }

    if (this.currentId === item.id) {
      this.stop();
      return;
    }

    // Stop any previous preview cleanly without triggering stale error callbacks
    this.stop();

    // Pause the main music player if it is currently playing
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("oto:pause"));
    }

    const myToken = ++this.token;
    const targetId = item.id;
    const proxiedUrl = toProxiedPreviewUrl(rawUrl);
    const primaryUrl = proxiedUrl ?? rawUrl;
    let triedFallback = proxiedUrl === null;

    const startWithUrl = (srcUrl: string) => {
      if (this.token !== myToken) return;
      this.disposeAudio();

      const audio = new Audio();
      audio.preload = "auto";
      (audio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;

      audio.onplaying = () => {
        if (this.token !== myToken) return;
        this.status = "playing";
        this.notify();
      };

      audio.ontimeupdate = () => {
        if (this.token !== myToken) return;
        const dur = audio.duration;
        if (Number.isFinite(dur) && dur > 0) {
          this.progress = Math.min(1, Math.max(0, audio.currentTime / dur));
          this.notify();
        }
      };

      audio.onended = () => {
        if (this.token !== myToken) return;
        this.stop();
      };

      audio.onerror = () => {
        if (this.token !== myToken) return;
        if (!triedFallback) {
          triedFallback = true;
          startWithUrl(rawUrl);
          return;
        }
        this.stop();
        onError?.("failed");
      };

      this.audio = audio;
      audio.src = srcUrl;

      void audio.play().catch(() => {
        if (this.token !== myToken) return;
        if (!triedFallback) {
          triedFallback = true;
          startWithUrl(rawUrl);
          return;
        }
        this.stop();
        onError?.("failed");
      });
    };

    this.currentId = targetId;
    this.status = "loading";
    this.progress = 0;
    this.notify();

    startWithUrl(primaryUrl);
  }
}

export const previewController = new PreviewController();
