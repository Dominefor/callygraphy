import {
  GITHUB_RELEASES_URL,
  GITHUB_REPO,
} from '../config/appMeta';

export interface ApkReleaseInfo {
  tagName: string;
  assetName: string;
  downloadUrl: string;
  sizeBytes: number;
  sizeLabel: string;
  releasesUrl: string;
}

export type ApkReleaseLookupResult =
  | { status: 'available'; release: ApkReleaseInfo }
  | { status: 'not_published'; releasesUrl: string }
  | { status: 'offline' };

export function isAndroidBrowser(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  isNativePlatform = false
): boolean {
  if (isNativePlatform) return false;
  return /android/i.test(userAgent);
}

export function formatApkSizeMb(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} МБ`;
}

export function parseGitHubApkRelease(
  payload: unknown,
  fallbackReleasesUrl = GITHUB_RELEASES_URL
): ApkReleaseInfo | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as {
    tag_name?: unknown;
    html_url?: unknown;
    assets?: unknown;
  };
  if (!Array.isArray(obj.assets)) return null;

  const apkAsset = obj.assets.find((item) => {
    if (!item || typeof item !== 'object') return false;
    const asset = item as { name?: unknown; browser_download_url?: unknown };
    return (
      typeof asset.name === 'string' &&
      /\.apk$/i.test(asset.name.trim()) &&
      typeof asset.browser_download_url === 'string' &&
      asset.browser_download_url.startsWith('https://')
    );
  }) as { name: string; browser_download_url: string; size?: unknown } | undefined;

  if (!apkAsset) return null;

  const sizeBytes =
    typeof apkAsset.size === 'number' && Number.isFinite(apkAsset.size) && apkAsset.size > 0
      ? apkAsset.size
      : 0;
  const tagName =
    typeof obj.tag_name === 'string' && obj.tag_name.trim().length > 0
      ? obj.tag_name.trim()
      : 'latest';
  const releasesUrl =
    typeof obj.html_url === 'string' && obj.html_url.startsWith('https://')
      ? obj.html_url
      : fallbackReleasesUrl;

  return {
    tagName,
    assetName: apkAsset.name.trim(),
    downloadUrl: apkAsset.browser_download_url,
    sizeBytes,
    sizeLabel: formatApkSizeMb(sizeBytes),
    releasesUrl,
  };
}

export async function fetchLatestApkRelease(options?: {
  repo?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  isOnline?: boolean;
}): Promise<ApkReleaseLookupResult> {
  const repo = options?.repo ?? GITHUB_REPO;
  const timeoutMs = options?.timeoutMs ?? 6000;
  const fetchFn = options?.fetchImpl ?? fetch;
  const releasesUrl = `https://github.com/${repo}/releases`;

  const online =
    options?.isOnline ??
    (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
      ? navigator.onLine
      : true);
  if (!online) {
    return { status: 'offline' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(`https://api.github.com/repos/${repo}/releases/latest`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/vnd.github+json',
      },
    });

    if (res.status === 404) {
      return { status: 'not_published', releasesUrl };
    }
    if (!res.ok) {
      return { status: 'not_published', releasesUrl };
    }

    const json: unknown = await res.json();
    const parsed = parseGitHubApkRelease(json, releasesUrl);
    if (!parsed) {
      return { status: 'not_published', releasesUrl };
    }
    return { status: 'available', release: parsed };
  } catch {
    return { status: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}
