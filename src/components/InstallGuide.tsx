import './InstallGuide.css'

export interface InstallGuideProps {
  /** Label of the button that carries on inside the browser; left out when there is nothing to start */
  continueLabel?: string
  onContinue?: () => void
  onClose: () => void
}

/** iPhone browsers have no full screen for web pages, so this shows the way that does work. */
export function InstallGuide({ continueLabel, onContinue, onClose }: InstallGuideProps) {
  return (
    <div className="install-guide" role="dialog" aria-modal="true" aria-label="Play in full screen">
      <div className="install-guide__card">
        <h2 className="install-guide__title">Play in full screen</h2>
        <p className="install-guide__why">
          iPhone does not let a website hide the browser bars. Adding the game to your Home Screen
          does.
        </p>
        <ol className="install-guide__steps">
          <li>
            Tap <strong>Share</strong> in Safari (it may be inside the <strong>•••</strong> menu).
          </li>
          <li>
            Choose <strong>Add to Home Screen</strong> and keep <strong>Open as Web App</strong> on.
          </li>
          <li>
            Open <strong>ZIG RACE</strong> from the Home Screen and turn your phone sideways.
          </li>
        </ol>
        <p className="install-guide__note">
          The Home Screen game keeps its own progress: credits and cars from Safari do not move over.
        </p>
        <div className="install-guide__actions">
          <button type="button" className="install-guide__btn" onClick={onClose}>
            Close
          </button>
          {onContinue && (
            <button
              type="button"
              className="install-guide__btn install-guide__btn--primary"
              onClick={onContinue}
            >
              {continueLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
