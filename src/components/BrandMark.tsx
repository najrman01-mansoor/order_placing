import React from 'react';

interface BrandMarkProps {
  compact?: boolean;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ compact = false }) => {
  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 select-none">
      <svg
        width={compact ? 28 : 34}
        height={compact ? 28 : 34}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="36" height="36" rx="8" fill="#E31E24" />
        <path
          d="M18 7V15M18 21V29M7 18H15M21 18H29"
          stroke="#FFFFFF"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <circle cx="18" cy="18" r="3" fill="#FFFFFF" />
      </svg>
      <span className="font-display font-extrabold tracking-tight text-[#222222] text-lg sm:text-xl whitespace-nowrap">
        SHREEJI
      </span>
    </div>
  );
};
