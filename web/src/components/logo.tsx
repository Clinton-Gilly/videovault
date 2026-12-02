export function Logo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="vv-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="0.45" stopColor="#8b5cf6" />
          <stop offset="0.8" stopColor="#fb7185" />
          <stop offset="1" stopColor="#fbbf24" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="12" fill="url(#vv-logo)" />
      <path d="M17.5 12.5v19l16-9.5z" fill="#fff" />
      <rect x="14.5" y="35.5" width="19" height="3.4" rx="1.7" fill="#fff" />
    </svg>
  );
}
