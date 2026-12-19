import React from 'react';
import { useVisualViewport } from '../utils/viewportZoom';

interface ViewportModalProps {
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Tracks visualViewport ONLY while mounted so scrolling or browser bar resizing
 * never triggers re-renders on the underlying schedule grid.
 */
export const ViewportModal: React.FC<ViewportModalProps> = ({ onClose, children }) => {
  const viewport = useVisualViewport(true);

  return (
    <div
      style={{ top: `${viewport.offsetTop}px`, height: `${viewport.height}px` }}
      className="fixed left-0 right-0 z-50 bg-slate-900/30 flex items-center justify-center px-3"
      onClick={onClose}
    >
      {children}
    </div>
  );
};
