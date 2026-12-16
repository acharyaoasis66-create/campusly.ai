import { memo, useEffect, useState } from 'react';
import { getInitials, isSafeUrl } from '../lib/constants';

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

const TINT_PALETTES = [
  'bg-[#E6ECFF] text-[#1D44D8] dark:bg-[#1C2A54] dark:text-[#A8BFFF]',
  'bg-[#FFEDE4] text-[#C2410C] dark:bg-[#3B2118] dark:text-[#FDBA8C]',
  'bg-[#E6F6EF] text-[#0F766E] dark:bg-[#132E2B] dark:text-[#86E5D4]',
  'bg-[#F3EBF9] text-[#6D28D9] dark:bg-[#291E3F] dark:text-[#D5B8FF]',
  'bg-[#FEF3D9] text-[#A16207] dark:bg-[#332712] dark:text-[#FDE08D]',
];

function getTintClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return TINT_PALETTES[hash % TINT_PALETTES.length];
}

export const Avatar = memo(function Avatar({
  src,
  name,
  size = 'md',
  className = '',
}: AvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const validSrc = isSafeUrl(src) && !failed;

  return (
    <div
      className={`relative shrink-0 rounded-full overflow-hidden font-semibold flex items-center justify-center select-none ring-1 ring-inset ring-slate-900/10 dark:ring-white/12 ${
        validSrc ? 'bg-slate-200 dark:bg-slate-800' : getTintClass(name || 'Student')
      } ${SIZE_CLASSES[size]} ${className}`}
    >
      {validSrc ? (
        <img
          src={src!}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span className="tracking-tight">{getInitials(name)}</span>
      )}
    </div>
  );
});
