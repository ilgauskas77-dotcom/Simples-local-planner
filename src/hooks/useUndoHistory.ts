import { useCallback, useState } from 'react';
import type { WeekSchedule } from '../types/schedule';

const MAX_HISTORY = 25;

export function useUndoHistory() {
  const [undoStack, setUndoStack] = useState<WeekSchedule[]>([]);
  const [redoStack, setRedoStack] = useState<WeekSchedule[]>([]);

  const recordSnapshot = useCallback((snapshot: WeekSchedule) => {
    setUndoStack((prev) => {
      const next = [...prev, snapshot];
      return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
    });
    setRedoStack([]);
  }, []);

  const stepUndo = useCallback(
    (current: WeekSchedule): WeekSchedule | null => {
      if (undoStack.length === 0) return null;
      const previous = undoStack[undoStack.length - 1];
      setUndoStack((prev) => prev.slice(0, -1));
      setRedoStack((prev) => [...prev, current]);
      return previous;
    },
    [undoStack]
  );

  const stepRedo = useCallback(
    (current: WeekSchedule): WeekSchedule | null => {
      if (redoStack.length === 0) return null;
      const next = redoStack[redoStack.length - 1];
      setRedoStack((prev) => prev.slice(0, -1));
      setUndoStack((prev) => [...prev, current]);
      return next;
    },
    [redoStack]
  );

  const clearHistory = useCallback(() => {
    setUndoStack([]);
    setRedoStack([]);
  }, []);

  return {
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undoCount: undoStack.length,
    recordSnapshot,
    stepUndo,
    stepRedo,
    clearHistory,
  };
}
