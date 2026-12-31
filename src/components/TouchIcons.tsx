/** Symbols for the on-screen driving buttons. */

export function SteerIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 60 70" aria-hidden="true">
      <path
        fill="#f8fafc"
        transform={direction === 'right' ? 'matrix(-1 0 0 1 60 0)' : undefined}
        d="M46 3 10 35l36 32-12-32Z"
      />
    </svg>
  )
}

/** Ribbed brake pad */
export function BrakeIcon() {
  return (
    <svg viewBox="0 0 100 70" aria-hidden="true">
      <path fill="#71717a" d="M4 6h92L84 58c-1 5-5 8-10 8H26c-5 0-9-3-10-8Z" />
      <path stroke="#e4e4e7" strokeWidth="9" d="M25 15v43M42 15v43M58 15v43M75 15v43" />
    </svg>
  )
}

/** Three chevrons pointing forward */
export function AccelerateIcon() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <path
        fill="#f8fafc"
        d="M50 2 88 30v14L50 16 12 44V30ZM50 30l38 28v14L50 44 12 72V58ZM50 58l38 28v12L50 72 12 98V86Z"
      />
    </svg>
  )
}

/** Lightning bolt */
export function NitroIcon() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <path fill="#f8fafc" d="M58 2 16 56h28L36 98l48-58H54L66 2Z" />
    </svg>
  )
}

export function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path fill="currentColor" d="M6 4h4v16H6zM14 4h4v16h-4z" />
    </svg>
  )
}

/** Restart arrow: three quarters of a circle, with the gap left open so it reads as an arrow */
export function ResetIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        d="M12 5a7.5 7.5 0 1 1-7.5 7.5"
      />
      <path fill="currentColor" d="M6.6 5 13 .8v8.4Z" />
    </svg>
  )
}
