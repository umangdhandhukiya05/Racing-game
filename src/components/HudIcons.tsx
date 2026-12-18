import { useId } from 'react'

interface CurrencyCoinIconProps {
  size?: number
  className?: string
}

/**
 * Crisp metallic gold Rupee coin icon rendered via inline SVG so it stays
 * consistent across platforms regardless of system glyph availability.
 */
export function CurrencyCoinIcon({ size = 18, className }: CurrencyCoinIconProps) {
  const uid = useId().replace(/:/g, '')
  const rimId = `coin-rim-${uid}`
  const faceId = `coin-face-${uid}`

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={rimId} x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="45%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
        <linearGradient id={faceId} x1="5" y1="4" x2="19" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fbbf24" />
          <stop offset="60%" stopColor="#d97706" />
          <stop offset="100%" stopColor="#92400e" />
        </linearGradient>
      </defs>

      <circle cx="12" cy="12" r="10.5" fill={`url(#${rimId})`} />
      <circle cx="12" cy="12" r="8.2" fill={`url(#${faceId})`} stroke="#fef3c7" strokeOpacity="0.45" strokeWidth="0.75" />
      <path
        d="M8.5 7.25H16.2M8.5 10.1H16.2M11.1 7.25C13.3 7.25 14.35 8.35 14.35 10.1C14.35 11.95 13.05 13.15 10.45 13.15H8.85L14.55 17.5"
        stroke="#fffbeb"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

interface SoundIconProps {
  muted: boolean
  size?: number
  className?: string
}

/**
 * Speaker icon showing active acoustic arcs when unmuted or a muted cross when muted.
 */
export function SoundIcon({ muted, size = 18, className }: SoundIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M11 5.2L6.4 8.9H3.5C2.95 8.9 2.5 9.35 2.5 9.9V14.1C2.5 14.65 2.95 15.1 3.5 15.1H6.4L11 18.8C11.45 19.16 12 18.84 12 18.25V5.75C12 5.16 11.45 4.84 11 5.2Z"
        fill="currentColor"
      />
      {muted ? (
        <path
          d="M16 9L21.4 14.4M21.4 9L16 14.4"
          stroke="#f87171"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : (
        <>
          <path
            d="M15.4 8.7C16.65 9.8 17.35 10.85 17.35 12C17.35 13.15 16.65 14.2 15.4 15.3"
            stroke="#4ade80"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M18.3 6.2C20.2 7.85 21.25 9.8 21.25 12C21.25 14.2 20.2 16.15 18.3 17.8"
            stroke="#4ade80"
            strokeWidth="2"
            strokeLinecap="round"
            strokeOpacity="0.72"
          />
        </>
      )}
    </svg>
  )
}
