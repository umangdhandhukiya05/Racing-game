import { useState } from 'react'
import { VEHICLE_BY_ID, type VehicleId } from '../data/vehicles'
import {
  computeRaceWinRatioPct,
  type PlayerProgression,
  type RunOutcomeSummary,
} from '../utils/progressionStore'
import { racingAudio } from '../utils/racingAudio'
import { CurrencyCoinIcon, SoundIcon } from './HudIcons'
import './MainMenu.css'

export type MenuTab = 'modes' | 'settings'
export type GameModeId = 'wrong-side' | 'traffic-rush' | 'race'

const GAME_MODES: Array<{ id: GameModeId; name: string; desc: string }> = [
  { id: 'race', name: 'Race', desc: '3-lap circuit battle against 4 rivals' },
  { id: 'wrong-side', name: 'Wrong Side', desc: 'Dodge high-speed oncoming traffic' },
  {
    id: 'traffic-rush',
    name: 'Highway Traffic Rush',
    desc: 'Weave through dense multi-lane traffic',
  },
]

function formatModeBest(
  mode: GameModeId,
  records: PlayerProgression['bestRecords'],
): string {
  if (mode === 'race') {
    const r = records.race
    if (r.racesPlayed === 0) return 'NO RACES YET'
    const winPct = computeRaceWinRatioPct(r)
    const timePart = r.bestTimeSec !== null ? ` • BEST ${r.bestTimeSec.toFixed(2)}s` : ''
    return `WIN ${winPct}% (${r.wins}W/${r.racesPlayed}R) • ${r.podiums} PODIUMS${timePart}`
  }
  const r = records[mode]
  if (r.bestScore === 0 && r.bestDistanceKm === 0) return 'NO RECORD YET'
  return `BEST ${r.bestScore.toLocaleString()} PTS • ${r.bestDistanceKm.toFixed(2)} KM • x${r.bestCombo}`
}

export interface MainMenuProps {
  selectedMode: GameModeId
  onSelectMode: (mode: GameModeId) => void
  equippedVehicleId: VehicleId
  credits: number
  bestRecords: PlayerProgression['bestRecords']
  lastRunOutcome: RunOutcomeSummary | null
  onDismissRunOutcome: () => void
  showColliders: boolean
  onToggleColliders: () => void
  soundMuted: boolean
  onToggleSound: () => void
  cinematicLabel: string
  onOpenInventory: () => void
  onStart: () => void
}

export function MainMenu({
  selectedMode,
  onSelectMode,
  equippedVehicleId,
  credits,
  bestRecords,
  lastRunOutcome,
  onDismissRunOutcome,
  showColliders,
  onToggleColliders,
  soundMuted,
  onToggleSound,
  cinematicLabel,
  onOpenInventory,
  onStart,
}: MainMenuProps) {
  const [activeTab, setActiveTab] = useState<MenuTab | null>(null)

  const toggleTab = (tab: MenuTab) => {
    racingAudio.playUiClick()
    setActiveTab((prev) => (prev === tab ? null : tab))
  }

  const activeModeLabel = GAME_MODES.find((m) => m.id === selectedMode)?.name ?? 'Race'
  const activeVehicleLabel = VEHICLE_BY_ID[equippedVehicleId]?.name ?? 'Stock Pickup Racer'

  return (
    <div className="main-menu">
      <div className="main-menu__backdrop" aria-hidden="true" />

      <div className="main-menu__top-bar">
        <button
          type="button"
          className={`main-menu__sound-icon-btn${
            soundMuted ? ' main-menu__sound-icon-btn--muted' : ''
          }`}
          onClick={onToggleSound}
          title={soundMuted ? 'Unmute Audio [M]' : 'Mute Audio [M]'}
          aria-label={soundMuted ? 'Unmute audio' : 'Mute audio'}
          aria-pressed={soundMuted}
        >
          <SoundIcon muted={soundMuted} size={20} />
          <span className="main-menu__sound-key">M</span>
        </button>

        <div className="main-menu__credits-pill" aria-label="Player Credits">
          <CurrencyCoinIcon size={20} className="main-menu__coin-icon" />
          <span className="main-menu__credits-val">
            {credits.toLocaleString()}
            <span className="main-menu__credits-unit">CR</span>
          </span>
        </div>
      </div>

      <div className="main-menu__left">
        <div className="main-menu__column">
          <header className="main-menu__brand">
            <p className="main-menu__eyebrow">Street &amp; Track Series</p>
            <h1 className="main-menu__title">ZIG RACE</h1>
          </header>

          <nav className="main-menu__nav" aria-label="Main menu">
            <button
              type="button"
              className={`main-menu__item${activeTab === 'modes' ? ' main-menu__item--active' : ''}`}
              onClick={() => toggleTab('modes')}
            >
              <span>Modes</span>
              <span className="main-menu__item-tag">{activeModeLabel}</span>
            </button>

            <button
              type="button"
              className={`main-menu__item${activeTab === 'settings' ? ' main-menu__item--active' : ''}`}
              onClick={() => toggleTab('settings')}
            >
              <span>Setting</span>
              <span className="main-menu__item-tag">
                {showColliders ? 'Colliders On' : 'Default'}
              </span>
            </button>

            <button
              type="button"
              className="main-menu__item"
              onClick={onOpenInventory}
            >
              <span>Inventory</span>
              <span className="main-menu__item-tag">{activeVehicleLabel}</span>
            </button>
          </nav>

          <button type="button" className="main-menu__start" onClick={onStart}>
            Start
          </button>
        </div>

        {activeTab === 'modes' && (
          <section className="main-menu__panel" aria-label="Game modes">
            <div className="main-menu__panel-title">Select Mode &amp; Best Records</div>
            {GAME_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                className={`main-menu__option${
                  selectedMode === mode.id ? ' main-menu__option--selected' : ''
                }`}
                onClick={() => {
                  racingAudio.playUiConfirm()
                  onSelectMode(mode.id)
                }}
              >
                <span className="main-menu__option-name">{mode.name}</span>
                <span className="main-menu__option-desc">{mode.desc}</span>
                <span className="main-menu__option-best">
                  {formatModeBest(mode.id, bestRecords)}
                </span>
              </button>
            ))}
          </section>
        )}

        {activeTab === 'settings' && (
          <section className="main-menu__panel" aria-label="Settings">
            <div className="main-menu__panel-title">Settings</div>
            <div className="main-menu__toggle-row">
              <span>Engine &amp; SFX Audio</span>
              <button
                type="button"
                className={`main-menu__pill-btn${
                  !soundMuted ? ' main-menu__pill-btn--on' : ''
                }`}
                onClick={onToggleSound}
              >
                {soundMuted ? 'OFF' : 'ON'}
              </button>
            </div>
            <div className="main-menu__toggle-row">
              <span>Rapier Colliders Debug</span>
              <button
                type="button"
                className={`main-menu__pill-btn${
                  showColliders ? ' main-menu__pill-btn--on' : ''
                }`}
                onClick={() => {
                  racingAudio.playUiClick()
                  onToggleColliders()
                }}
              >
                {showColliders ? 'ON' : 'OFF'}
              </button>
            </div>
          </section>
        )}
      </div>

      <div className="main-menu__right-stack">
        {lastRunOutcome && lastRunOutcome.creditsEarned > 0 && (
          <div className="main-menu__payout-card" role="status">
            <div className="main-menu__payout-head">
              <span>
                {lastRunOutcome.mode === 'race' && lastRunOutcome.position !== undefined
                  ? `RACE COMPLETE • P${lastRunOutcome.position}`
                  : 'RUN COMPLETE'}
              </span>
              <button
                type="button"
                className="main-menu__payout-close"
                onClick={() => {
                  racingAudio.playUiClick()
                  onDismissRunOutcome()
                }}
                aria-label="Dismiss run summary"
              >
                ✕
              </button>
            </div>
            <div className="main-menu__payout-cr">
              <CurrencyCoinIcon size={18} />
              <span>+{lastRunOutcome.creditsEarned.toLocaleString()} CR</span>
            </div>
            <div className="main-menu__payout-meta">
              <span>{lastRunOutcome.score.toLocaleString()} PTS</span>
              <span>MAX x{lastRunOutcome.bestCombo}</span>
              {lastRunOutcome.mode === 'race' && bestRecords.race.racesPlayed > 0 && (
                <span>
                  WIN {computeRaceWinRatioPct(bestRecords.race)}% ({bestRecords.race.wins}/
                  {bestRecords.race.racesPlayed})
                </span>
              )}
              {(lastRunOutcome.newBestScore || lastRunOutcome.newBestTime) && (
                <span className="main-menu__payout-record">NEW BEST!</span>
              )}
            </div>
          </div>
        )}

        <div className="main-menu__bottom-right">
          <div className="main-menu__cam-tag" aria-hidden="true">
            {cinematicLabel}
          </div>
        </div>
      </div>
    </div>
  )
}
