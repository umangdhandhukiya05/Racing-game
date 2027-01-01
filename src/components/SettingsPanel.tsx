import { racingAudio } from '../utils/racingAudio'
import type { GameSettings } from '../utils/settings'
import './SettingsPanel.css'

interface ChoiceProps<T extends string> {
  label: string
  value: T
  options: Array<{ id: T; name: string; hint?: string }>
  onPick: (id: T) => void
}

/** A row of buttons of which one is on. */
function Choice<T extends string>({ label, value, options, onPick }: ChoiceProps<T>) {
  return (
    <div className="settings__row">
      <span className="settings__label">{label}</span>
      <div className="settings__choices" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            className="settings__choice"
            aria-pressed={value === option.id}
            onClick={() => {
              racingAudio.playUiClick()
              onPick(option.id)
            }}
          >
            {option.name}
            {option.hint && <small>{option.hint}</small>}
          </button>
        ))}
      </div>
    </div>
  )
}

interface SliderProps {
  label: string
  value: number
  disabled: boolean
  onChange: (value: number) => void
}

function VolumeSlider({ label, value, disabled, onChange }: SliderProps) {
  return (
    <label className="settings__row">
      <span className="settings__label">{label}</span>
      <input
        type="range"
        className="settings__slider"
        min={0}
        max={100}
        step={5}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output className="settings__value">{value}%</output>
    </label>
  )
}

export interface SettingsPanelProps {
  settings: GameSettings
  onChange: (patch: Partial<GameSettings>) => void
  soundMuted: boolean
  onToggleSound: () => void
  /** Button layout only means something where there are on-screen buttons */
  isTouch: boolean
  autoGas: boolean
  onToggleAutoGas: () => void
  tutorialDone: boolean
  onReplayTutorial: () => void
  onClose: () => void
}

export function SettingsPanel({
  settings,
  onChange,
  soundMuted,
  onToggleSound,
  isTouch,
  autoGas,
  onToggleAutoGas,
  tutorialDone,
  onReplayTutorial,
  onClose,
}: SettingsPanelProps) {
  return (
    <div className="settings" role="dialog" aria-modal="true" aria-label="Settings">
      <div className="settings__card">
        <header className="settings__head">
          <h2>SETTINGS</h2>
          <button
            type="button"
            className="settings__done"
            onClick={() => {
              racingAudio.playUiClick()
              onClose()
            }}
          >
            DONE
          </button>
        </header>

        <h3>Graphics</h3>
        <Choice
          label="Quality"
          value={settings.graphics}
          options={[
            { id: 'low', name: 'Low', hint: 'No shadows' },
            { id: 'medium', name: 'Medium' },
            { id: 'high', name: 'High', hint: 'Sharpest' },
          ]}
          onPick={(graphics) => onChange({ graphics })}
        />
        {isTouch && (
          <Choice
            label="Frame rate"
            value={settings.frameRate}
            options={[
              { id: '30', name: '30', hint: 'Cooler phone' },
              { id: '60', name: '60', hint: 'Smoother' },
            ]}
            onPick={(frameRate) => onChange({ frameRate })}
          />
        )}

        <h3>Sound</h3>
        <Choice
          label="Sound"
          value={soundMuted ? 'off' : 'on'}
          options={[
            { id: 'on', name: 'On' },
            { id: 'off', name: 'Off' },
          ]}
          onPick={(next) => {
            if ((next === 'off') !== soundMuted) onToggleSound()
          }}
        />
        <VolumeSlider
          label="Master"
          value={settings.masterVolume}
          disabled={soundMuted}
          onChange={(masterVolume) => onChange({ masterVolume })}
        />
        <VolumeSlider
          label="Music"
          value={settings.musicVolume}
          disabled={soundMuted}
          onChange={(musicVolume) => onChange({ musicVolume })}
        />
        <VolumeSlider
          label="Effects"
          value={settings.effectsVolume}
          disabled={soundMuted}
          onChange={(effectsVolume) => onChange({ effectsVolume })}
        />

        <h3>Controls</h3>
        <Choice
          label="Driving help"
          value={settings.driveHelp}
          options={[
            { id: 'easy', name: 'Easy', hint: 'Follows the road' },
            { id: 'medium', name: 'Medium', hint: 'Helps in bends' },
            { id: 'off', name: 'Off', hint: 'All up to you' },
          ]}
          onPick={(driveHelp) => onChange({ driveHelp })}
        />
        {isTouch ? (
          <>
            <Choice
              label="Layout"
              value={settings.pedalSide}
              options={[
                { id: 'right', name: 'Righty', hint: 'Gas on the right' },
                { id: 'left', name: 'Lefty', hint: 'Gas on the left' },
              ]}
              onPick={(pedalSide) => onChange({ pedalSide })}
            />
            <Choice
              label="Button size"
              value={settings.buttonSize}
              options={[
                { id: 'small', name: 'Small' },
                { id: 'medium', name: 'Medium' },
                { id: 'large', name: 'Large' },
              ]}
              onPick={(buttonSize) => onChange({ buttonSize })}
            />
            <Choice
              label="Auto gas"
              value={autoGas ? 'on' : 'off'}
              options={[
                { id: 'off', name: 'Off' },
                { id: 'on', name: 'On', hint: 'No gas button' },
              ]}
              onPick={(next) => {
                if ((next === 'on') !== autoGas) onToggleAutoGas()
              }}
            />
          </>
        ) : (
          <p className="settings__note">
            Button layout and size appear here on phones and tablets.
          </p>
        )}

        <h3>Help</h3>
        <div className="settings__row">
          <span className="settings__label">Tutorial</span>
          <div className="settings__choices">
            <button
              type="button"
              className="settings__choice"
              disabled={!tutorialDone}
              onClick={onReplayTutorial}
            >
              {tutorialDone ? 'Show again' : 'Shows in your next run'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
