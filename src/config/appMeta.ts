export function normalizeAppVersion(raw?: string, fallback = '1.2.0'): string {
  const trimmed = (raw ?? '').trim().replace(/^v+/i, '');
  return trimmed.length > 0 ? trimmed : fallback;
}

const envAppVersion =
  typeof import.meta !== 'undefined'
    ? (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_APP_VERSION
    : undefined;

export const APP_VERSION = normalizeAppVersion(envAppVersion, '1.2.0');
export const GITHUB_REPO = 'Dominefor/callygraphy';
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO}`;
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases`;
export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
