import React from 'react';

interface BrandMarkProps {
  compact?: boolean;
  theme?: 'light' | 'dark';
}

export const BrandMark: React.FC<BrandMarkProps> = ({ compact = false, theme = 'light' }) => {
  const isLight = theme === 'light';
  const size = compact ? 28 : 34;

  return (
    <div className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      {/* Original FINECAST MEDIA Logo Mark matching /public/icon.svg */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="0" y="0" width="28" height="28" rx="6" fill="#0B0C0E" />
        <rect
          x="2"
          y="2"
          width="24"
          height="24"
          rx="5"
          fill="#14171D"
          stroke="#2D333F"
          strokeWidth="1.2"
        />
        <path d="M8 9.5H15.5L13.5 13H8V9.5Z" fill="#3B82F6" />
        <path d="M8 14.5H13L11.5 18.5H8V14.5Z" fill="#F1F5F9" />
        <circle cx="19" cy="14" r="3" fill="#EF4444" />
        <path
          d="M16.5 8.5C18.8 9.7 20.5 11.7 21 14"
          stroke="#22C55E"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      <div className="flex flex-col leading-none">
        <span
          className={`font-display font-black tracking-tight ${
            compact ? 'text-xs' : 'text-sm'
          } ${isLight ? 'text-[#0F172A]' : 'text-white'}`}
        >
          FINECAST
        </span>
        <span
          className={`font-display font-bold tracking-wider ${
            compact ? 'text-[10px]' : 'text-[11px]'
          } ${isLight ? 'text-[#1D63DC]' : 'text-[#60A5FA]'}`}
        >
          MEDIA
        </span>
      </div>
    </div>
  );
};
