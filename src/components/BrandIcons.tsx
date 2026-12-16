import React from 'react';

interface IconProps {
  className?: string;
}

export const IPhoneIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="6" y="2" width="12" height="20" rx="2.6" stroke="currentColor" strokeWidth="1.8" />
    <path d="M10 4.5H14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="12" cy="18.5" r="0.9" fill="currentColor" />
  </svg>
);

export const AndroidIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M5.5 14C5.5 10.4 8.4 7.5 12 7.5C15.6 7.5 18.5 10.4 18.5 14V15.5H5.5V14Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path d="M8.5 7.8L6.8 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M15.5 7.8L17.2 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="9.6" cy="11.6" r="0.9" fill="currentColor" />
    <circle cx="14.4" cy="11.6" r="0.9" fill="currentColor" />
    <path d="M7 18.5H17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const DesktopIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="2.5" y="4" width="19" height="12.5" rx="2" stroke="currentColor" strokeWidth="1.8" />
    <path d="M8.5 20H15.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M12 16.5V20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const BookmarkIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M6.5 4.2C6.5 3.54 7.04 3 7.7 3H16.3C16.96 3 17.5 3.54 17.5 4.2V20.4L12 16.8L6.5 20.4V4.2Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
  </svg>
);
