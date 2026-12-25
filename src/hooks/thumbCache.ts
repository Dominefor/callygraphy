import { invalidateMediaUrlCache } from '../services/mediaUrlCache';

/**
 * Сбрасывает и освобождает ObjectURL в кэше при изменении или удалении медиа.
 * По умолчанию используется отложенный revoke, а при удалении — немедленный.
 */
export function invalidateThumbCache(
  mediaIds?: string[],
  options?: { immediate?: boolean }
): void {
  invalidateMediaUrlCache(mediaIds, { immediate: options?.immediate ?? true });
}
