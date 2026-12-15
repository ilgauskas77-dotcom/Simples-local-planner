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

export const WhatsAppIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 3.2C7.14 3.2 3.2 7.04 3.2 11.77C3.2 13.48 3.71 15.08 4.6 16.43L3.5 20.5L7.7 19.42C9 20.13 10.45 20.53 12 20.53C16.86 20.53 20.8 16.69 20.8 11.96C20.8 7.04 16.86 3.2 12 3.2Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path
      d="M9.3 8.8C9.05 8.8 8.65 8.95 8.45 9.35C8.2 9.85 8.1 10.95 9.05 12.25C10 13.55 11.45 14.75 13.15 15.25C14.15 15.55 14.85 15.35 15.25 14.95C15.55 14.65 15.7 14.2 15.6 13.9C15.5 13.65 14.45 13.15 14.2 13.05C13.95 12.95 13.75 13.05 13.55 13.3C13.35 13.55 13.05 13.85 12.8 13.9C12.5 13.95 11.95 13.7 11.35 13.15C10.8 12.65 10.45 12.05 10.4 11.8C10.35 11.55 10.65 11.3 10.85 11.1C11.05 10.9 11.1 10.65 11 10.45C10.9 10.25 10.35 9.15 10.15 8.95C9.95 8.8 9.55 8.8 9.3 8.8Z"
      fill="currentColor"
    />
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
