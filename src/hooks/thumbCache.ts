export const thumbUrlCache = new Map<string, string>();

/**
 * Сбрасывает и освобождает ObjectURL в кэше миниатюр при удалении или очистке хранилища.
 */
export function invalidateThumbCache(mediaIds?: string[]): void {
  if (!mediaIds) {
    for (const url of thumbUrlCache.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore
      }
    }
    thumbUrlCache.clear();
    return;
  }

  for (const id of mediaIds) {
    const existing = thumbUrlCache.get(id);
    if (existing) {
      try {
        URL.revokeObjectURL(existing);
      } catch {
        // Ignore
      }
      thumbUrlCache.delete(id);
    }
  }
}
