"use client";

const STORAGE_KEY = "landrace-trivia-session";

export type AnonSession = {
  code: string;
  playerId: string;
  sessionToken: string;
  displayName: string;
};

export function saveSession(s: AnonSession): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
}

export function loadSession(code: string): AnonSession | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AnonSession;
    if (parsed.code !== code) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  localStorage.removeItem(STORAGE_KEY);
}
