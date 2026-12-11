"use client";

type PreviewListener = (activeId: string | null) => void;

class PreviewController {
  private audio: HTMLAudioElement | null = null;
  private currentId: string | null = null;
  private listeners = new Set<PreviewListener>();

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

  public subscribe(listener: PreviewListener): () => void {
    this.listeners.add(listener);
    listener(this.currentId);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    for (const listener of this.listeners) {
      listener(this.currentId);
    }
  }

  public stop(): void {
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.currentTime = 0;
        this.audio.removeAttribute("src");
        this.audio.load();
      } catch {
        // ignore
      }
    }
    if (this.currentId !== null) {
      this.currentId = null;
      this.notify();
    }
  }

  public toggle(item: { id: string; previewUrl: string }): void {
    if (!item.previewUrl) return;

    if (this.currentId === item.id) {
      this.stop();
      return;
    }

    // Always stop and clear any existing audio first
    this.stop();

    // Pause the main music player if it's currently playing
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("oto:pause"));
    }

    if (!this.audio) {
      this.audio = new Audio();
      this.audio.preload = "auto";
      this.audio.onended = () => {
        this.currentId = null;
        this.notify();
      };
      this.audio.onerror = () => {
        this.currentId = null;
        this.notify();
      };
    }

    const targetId = item.id;
    this.currentId = targetId;
    this.audio.src = item.previewUrl;
    this.notify();

    void this.audio
      .play()
      .catch((err) => {
        // Only reset if this is still the active track
        if (this.currentId === targetId) {
          this.currentId = null;
          this.notify();
        }
      });
  }
}

export const previewController = new PreviewController();
