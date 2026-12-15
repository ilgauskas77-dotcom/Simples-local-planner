import { useEffect, useState } from 'react';

interface ViewportSnapshot {
  scale: number;
  offsetLeft: number;
  offsetTop: number;
  width: number;
  height: number;
}

const LOCKED_VIEWPORT_CONTENT =
  'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover, interactive-widget=overlays-content';

/**
 * Blocks Safari WebKit pinch gestures (gesturestart/change/end) and desktop Ctrl+wheel zoom
 * WITHOUT attaching blocking non-passive touchstart/touchmove listeners that can freeze
 * mobile scrolling or swallow pointerup events.
 */
export function lockPinchZoomGestures(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const meta = document.querySelector('meta[name="viewport"]');
  if (meta) {
    meta.setAttribute('content', LOCKED_VIEWPORT_CONTENT);
  }

  const preventGesture = (e: Event) => {
    e.preventDefault();
  };

  const preventCtrlWheel = (e: WheelEvent) => {
    if (e.ctrlKey) {
      const target = e.target;
      if (target instanceof Element && target.closest('.zoom-sheet-viewport')) {
        return;
      }
      e.preventDefault();
    }
  };

  document.addEventListener('gesturestart', preventGesture, { passive: false });
  document.addEventListener('gesturechange', preventGesture, { passive: false });
  document.addEventListener('gestureend', preventGesture, { passive: false });
  document.addEventListener('wheel', preventCtrlWheel, { passive: false });

  return () => {
    document.removeEventListener('gesturestart', preventGesture);
    document.removeEventListener('gesturechange', preventGesture);
    document.removeEventListener('gestureend', preventGesture);
    document.removeEventListener('wheel', preventCtrlWheel);
  };
}

/**
 * Ensures the viewport meta stays locked to 1.0, resets native browser pinch zoom if active,
 * and resets horizontal / vertical sheet scroll positions back to origin.
 */
export function resetBrowserZoom(resetSheetScroll = false): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const meta = document.querySelector('meta[name="viewport"]');
  if (meta) {
    const vvScale = window.visualViewport?.scale ?? 1;
    if (vvScale > 1.02) {
      // Temporarily toggle viewport content so iOS Safari / Chrome immediately snaps native pinch back to 1.0
      meta.setAttribute(
        'content',
        'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.01, user-scalable=no, viewport-fit=cover'
      );
      window.requestAnimationFrame(() => {
        meta.setAttribute('content', LOCKED_VIEWPORT_CONTENT);
      });
    } else if (meta.getAttribute('content') !== LOCKED_VIEWPORT_CONTENT) {
      meta.setAttribute('content', LOCKED_VIEWPORT_CONTENT);
    }
  }

  if (resetSheetScroll) {
    window.scrollTo({ left: 0, top: 0, behavior: 'auto' });

    const zoomViewports = document.querySelectorAll('.zoom-sheet-viewport');
    zoomViewports.forEach((el) => {
      if (el instanceof HTMLElement) {
        el.scrollTo({ left: 0, top: 0, behavior: 'auto' });
      }
    });

    const scrollContainers = document.querySelectorAll('.sheet-scroll');
    scrollContainers.forEach((el) => {
      if (el instanceof HTMLElement) {
        el.scrollLeft = 0;
        el.scrollTop = 0;
      }
    });
  } else if (window.scrollX !== 0) {
    window.scrollTo({ left: 0, top: window.scrollY, behavior: 'auto' });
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

export function useVisualViewport(): ViewportSnapshot {
  const [snapshot, setSnapshot] = useState<ViewportSnapshot>(readVisualViewport);

  useEffect(() => {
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
  }, []);

  return snapshot;
}
