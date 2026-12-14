/**
 * Installing the CRM as an app on a phone.
 * Chrome on Android offers its own install window; it says so once, early, so main.tsx starts listening first.
 * iPhones have no such window: people add it from the Share menu, so we show the steps.
 */
import { useSyncExternalStore } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let saved: InstallPromptEvent | null = null;
let justInstalled = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

/** true when the CRM is open as an installed app, not in a browser tab */
export const isInstalledApp = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);

// iPads say they are a Mac, but a Mac has no touch screen
export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export function listenForInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own button instead of the browser's bar
    saved = e as InstallPromptEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    saved = null;
    justInstalled = true;
    changed();
  });
}

/** Opens the phone's install window. false = there is none, so show the steps. */
export async function askToInstall(): Promise<boolean> {
  if (!saved) return false;
  const event = saved;
  saved = null; // the browser allows each one only once
  await event.prompt();
  await event.userChoice.catch(() => undefined);
  changed();
  return true;
}

/** Should the Install button be offered? Not inside the app itself, nor right after installing. */
export function useCanInstall(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => !isInstalledApp() && !justInstalled,
  );
}
