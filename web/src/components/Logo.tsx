export function Logo({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#1b1f1d" className="dark:fill-[#262626]" />
      <path d="M16 6.5 24.2 11.25v9.5L16 25.5l-8.2-4.75v-9.5Z" fill="#fff0a8" />
      <circle cx="16" cy="16" r="4.1" fill="#1b1f1d" className="dark:fill-[#262626]" />
    </svg>
  );
}
