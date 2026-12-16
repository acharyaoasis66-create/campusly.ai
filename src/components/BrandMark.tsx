interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  iconOnly?: boolean;
}

export function BrandMark({ size = 'md', iconOnly = false }: BrandMarkProps) {
  const boxClass =
    size === 'sm'
      ? 'w-7 h-7 rounded-[9px]'
      : size === 'lg'
        ? 'w-10 h-10 rounded-[13px]'
        : 'w-8 h-8 rounded-[10px]';
  const textClass =
    size === 'sm'
      ? 'text-[19px]'
      : size === 'lg'
        ? 'text-[26px]'
        : 'text-[22px]';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <span
        className={`${boxClass} campus-brand-gradient relative flex items-center justify-center shadow-sm shadow-indigo-500/25 shrink-0`}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className={size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-5.5 h-5.5' : 'w-[18px] h-[18px]'}
        >
          <path
            d="M15.8 7.8a5.4 5.4 0 1 0 0 8.4"
            stroke="#FFFFFF"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle cx="16.8" cy="12" r="2.2" fill="#FFF2EC" />
        </svg>
      </span>
      {!iconOnly && (
        <span
          className={`font-display font-bold tracking-[-0.035em] text-[#0F172A] dark:text-white leading-none ${textClass}`}
        >
          campusly
        </span>
      )}
    </span>
  );
}
