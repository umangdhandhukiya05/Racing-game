import type { ReactNode } from 'react'
import './PauseButton.css'

/** A pause menu button: the symbol on top, its name underneath. */
export function PauseButton({
  icon,
  children,
  primary = false,
  onClick,
}: {
  icon: ReactNode
  children: ReactNode
  primary?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={`drive-hud__results-btn pause-btn${
        primary ? ' drive-hud__results-btn--primary' : ''
      }`}
      onClick={onClick}
    >
      {icon}
      <span>{children}</span>
    </button>
  )
}

/** 22px line symbols, drawn in the button's text colour */
function Symbol({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

export const ResumeIcon = () => (
  <Symbol>
    <path d="M7 4.5v15L19.5 12Z" fill="currentColor" />
  </Symbol>
)

export const RestartIcon = () => (
  <Symbol>
    <path d="M12 5a7.5 7.5 0 1 1-7.5 7.5" />
    <path d="M7 5 12.5 1.5v7Z" fill="currentColor" stroke="none" />
  </Symbol>
)

export const SettingsIcon = () => (
  <Symbol>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
  </Symbol>
)

export const QuitIcon = () => (
  <Symbol>
    <path d="M10 4H5v16h5M14 8l5 4-5 4M19 12H9" />
  </Symbol>
)

export const CameraIcon = () => (
  <Symbol>
    <path d="M3 8h4l2-3h6l2 3h4v11H3Z" />
    <circle cx="12" cy="13" r="3.5" />
  </Symbol>
)

export const FullscreenIcon = () => (
  <Symbol>
    <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
  </Symbol>
)
