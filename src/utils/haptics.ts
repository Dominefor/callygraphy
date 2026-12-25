export function triggerHaptic(durationMs = 8): void {
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Ignore unsupported or blocked haptic calls
  }
}
