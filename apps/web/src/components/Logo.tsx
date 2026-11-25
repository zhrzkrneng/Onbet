/** Final brand logo: option 3 "speed ball" (see docs/ui-ux/README.md §2.4). */
export function BallMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <g stroke="var(--accent)" strokeWidth="4" strokeLinecap="round">
        <path d="M3 22h12M7 32h10M3 42h12" />
      </g>
      <circle cx="40" cy="32" r="18" fill="var(--primary)" />
      <polygon points="40,25 46.7,29.8 44.1,37.7 35.9,37.7 33.3,29.8" fill="var(--surface)" />
      <g stroke="var(--surface)" strokeWidth="2.5" strokeLinecap="round">
        <path d="M40 25V15M46.7 29.8l9-3M44.1 37.7l5.5 8M35.9 37.7l-5.5 8M33.3 29.8l-9-3" />
      </g>
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo" aria-label="Onbet">
      <BallMark />
      On<span>bet</span>
    </span>
  );
}
