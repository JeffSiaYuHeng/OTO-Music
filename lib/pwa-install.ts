"use client";

import { useEffect, useState } from "react";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

export type PwaPlatform = "ios" | "macos-safari" | "desktop";

interface PwaState {
  isStandalone: boolean;
  installed: boolean;
  canPromptNatively: boolean;
  platform: PwaPlatform;
  guideOpen: boolean;
}

type Listener = (state: PwaState) => void;

function detectPlatform(): PwaPlatform {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  const isIPhoneOrIPad =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIPhoneOrIPad) return "ios";

  const isMacSafari =
    /Macintosh/i.test(ua) &&
    /Safari/i.test(ua) &&
    !/Chrome|Chromium|CriOS|Edg|OPR|Firefox/i.test(ua);
  if (isMacSafari) return "macos-safari";

  return "desktop";
}

function checkStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    Boolean((window.navigator as { standalone?: boolean }).standalone)
  );
}

class PwaInstallController {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private initialized = false;
  private listeners = new Set<Listener>();
  private state: PwaState = {
    isStandalone: false,
    installed: false,
    canPromptNatively: false,
    platform: "desktop",
    guideOpen: false,
  };

  public init(): void {
    if (this.initialized || typeof window === "undefined") return;
    this.initialized = true;

    const standalone = checkStandalone();
    this.state = {
      ...this.state,
      isStandalone: standalone,
      installed: standalone,
      platform: detectPlatform(),
    };

    window.addEventListener("beforeinstallprompt", (e: Event) => {
      e.preventDefault();
      this.deferredPrompt = e as BeforeInstallPromptEvent;
      this.update({ canPromptNatively: true });
    });

    window.addEventListener("appinstalled", () => {
      this.deferredPrompt = null;
      this.update({
        installed: true,
        canPromptNatively: false,
        guideOpen: false,
      });
    });

    const mql = window.matchMedia("(display-mode: standalone)");
    const onDisplayChange = (ev: MediaQueryListEvent) => {
      this.update({
        isStandalone: ev.matches,
        installed: ev.matches || this.state.installed,
      });
    };
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onDisplayChange);
    }
  }

  private update(patch: Partial<PwaState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  public getSnapshot(): PwaState {
    return this.state;
  }

  public subscribe(listener: Listener): () => void {
    this.init();
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public openGuide(): void {
    this.update({ guideOpen: true });
  }

  public closeGuide(): void {
    this.update({ guideOpen: false });
  }

  public async triggerInstall(): Promise<"accepted" | "dismissed" | "guide"> {
    this.init();
    if (this.deferredPrompt) {
      const promptEvent = this.deferredPrompt;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        this.deferredPrompt = null;
        if (choice.outcome === "accepted") {
          this.update({ installed: true, canPromptNatively: false, guideOpen: false });
          return "accepted";
        }
        this.update({ canPromptNatively: false });
        return "dismissed";
      } catch {
        this.deferredPrompt = null;
        this.update({ canPromptNatively: false, guideOpen: true });
        return "guide";
      }
    }

    this.update({ guideOpen: true });
    return "guide";
  }
}

export const pwaInstallController = new PwaInstallController();

export function usePwaInstall() {
  const [state, setState] = useState<PwaState>(() => pwaInstallController.getSnapshot());

  useEffect(() => {
    return pwaInstallController.subscribe(setState);
  }, []);

  return {
    ...state,
    triggerInstall: () => pwaInstallController.triggerInstall(),
    openGuide: () => pwaInstallController.openGuide(),
    closeGuide: () => pwaInstallController.closeGuide(),
  };
}
