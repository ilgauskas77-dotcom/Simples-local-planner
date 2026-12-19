import { useEffect, useState } from 'react';

interface ViewportSnapshot {
  scale: number;
  offsetLeft: number;
  offsetTop: number;
  width: number;
  height: number;
}

const VIEWPORT_CONTENT =
  'width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-visual';

/**
 * Ensures viewport meta supports safe-area insets and keyboard resizing
 * while allowing accessibility pinch-zoom for small screens.
 */
export function lockPinchZoomGestures(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const meta = document.querySelector('meta[name="viewport"]');
  if (meta && meta.getAttribute('content') !== VIEWPORT_CONTENT) {
    meta.setAttribute('content', VIEWPORT_CONTENT);
  }

  return () => {};
}

/**
 * Resets horizontal/vertical drift after modals or week switches without locking zoom.
 */
export function resetBrowserZoom(resetSheetScroll = false): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  if (resetSheetScroll) {
    window.scrollTo({ left: 0, top: 0, behavior: 'auto' });
  } else if (window.scrollX !== 0) {
    window.scrollTo({ left: 0, top: window.scrollY, behavior: 'auto' });
  }
}

/**
 * Triggers subtle mobile haptic feedback when supported by the device.
 */
export function triggerHaptic(durationMs = 15): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Ignore unsupported or blocked vibrate calls
  }
}

function readVisualViewport(): ViewportSnapshot {
  if (typeof window === 'undefined') {
    return { scale: 1, offsetLeft: 0, offsetTop: 0, width: 400, height: 700 };
  }
  const vv = window.visualViewport;
  return {
    scale: Math.round((vv?.scale || 1) * 1000) / 1000,
    offsetLeft: Math.round(vv?.offsetLeft ?? 0),
    offsetTop: Math.round(vv?.offsetTop ?? 0),
    width: Math.round(vv?.width ?? window.innerWidth),
    height: Math.round(vv?.height ?? window.innerHeight),
  };
}

export function useVisualViewport(enabled = true): ViewportSnapshot {
  const [snapshot, setSnapshot] = useState<ViewportSnapshot>(readVisualViewport);

  useEffect(() => {
    if (!enabled) return;
    let rafId: number | null = null;

    const commit = () => {
      rafId = null;
      const next = readVisualViewport();
      setSnapshot((prev) =>
        prev.scale === next.scale &&
        prev.offsetLeft === next.offsetLeft &&
        prev.offsetTop === next.offsetTop &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next
      );
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(commit);
    };

    commit();

    const vv = window.visualViewport;
    vv?.addEventListener('resize', scheduleUpdate);
    vv?.addEventListener('scroll', scheduleUpdate);
    window.addEventListener('resize', scheduleUpdate);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      vv?.removeEventListener('resize', scheduleUpdate);
      vv?.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, [enabled]);

  return snapshot;
}
