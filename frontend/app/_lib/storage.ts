export const STORAGE_KEYS = {
  profile: "unidict:profile:v2",
  history: "unidict:history:v1",
  saved: "unidict:saved:v1",
} as const;

export function readJson(key: string): unknown {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage may be full or disabled (private mode); persistence is best-effort.
  }
}
