import { useId } from 'react';
import { cn } from '@/lib/utils';

/** Logo Best HCM: orang (human capital) dengan lencana centang (cuti disetujui). */
export function Logo({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 40 40" className={cn('w-10 h-10 shrink-0', className)} role="img" aria-label="Best HCM">
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop stopColor="#6366F1" />
          <stop offset="1" stopColor="#4338CA" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${id}-bg)`} />
      <rect x="0.5" y="0.5" width="39" height="39" rx="10.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.18" />
      <circle cx="17" cy="13.5" r="4.75" fill="#FFFFFF" />
      <path d="M7.5 30.5a9.5 9.5 0 0 1 19 0" fill="none" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="28.5" cy="27.5" r="6.5" fill="#34D399" stroke="#4338CA" strokeWidth="2" />
      <path d="M25.6 27.6l2 2 3.6-3.9" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
