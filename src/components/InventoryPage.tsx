import { useCallback, useEffect, useRef, useState } from 'react'
import {
  PAINT_COLOR_PRICE,
  PLAYER_PAINT_OPTIONS,
  VEHICLE_BY_ID,
  VEHICLES,
  type VehicleId,
} from '../data/vehicles'
import { racingAudio } from '../utils/racingAudio'
import { showroomStage } from '../utils/showroomStage'
import { computeVehicleDynamics } from '../utils/vehiclePhysics'
import { CurrencyCoinIcon, SoundIcon } from './HudIcons'
import './InventoryPage.css'

export interface InventoryPageProps {
  credits: number
  unlockedVehicles: VehicleId[]
  equippedVehicleId: VehicleId
  previewVehicleId: VehicleId
  savedColorHex: string | null
  unlockedColorsForPreview: string[]
  soundMuted: boolean
  onToggleSound: () => void
  onPreviewVehicle: (id: VehicleId) => void
  onPreviewColorChange: (hex: string | null) => void
  onSelectColor: (id: VehicleId, hex: string | null) => boolean | void
  onUnlockVehicle: (id: VehicleId) => void
  onEquipVehicle: (id: VehicleId) => void
  onBack: () => void
}

/** Angular motorsport security padlock icon aligned with the ZIG RACE HUD aesthetic. */
function RacingLockIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M7.5 10V7.2L10 4.5H14L16.5 7.2V10"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="square"
      />
      <polygon
        points="5,10 19,10 20.5,12 20.5,19.5 18.5,21.5 5.5,21.5 3.5,19.5 3.5,12"
        fill="rgba(239, 68, 68, 0.22)"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="miter"
      />
      <polygon points="12,13 13.7,15 12.8,18.2 11.2,18.2 10.3,15" fill="currentColor" />
    </svg>
  )
}

export function InventoryPage({
  credits,
  unlockedVehicles,
  equippedVehicleId,
  previewVehicleId,
  savedColorHex,
  unlockedColorsForPreview,
  soundMuted,
  onToggleSound,
  onPreviewVehicle,
  onPreviewColorChange,
  onSelectColor,
  onUnlockVehicle,
  onEquipVehicle,
  onBack,
}: InventoryPageProps) {
  const [pendingBuyHex, setPendingBuyHex] = useState<string | null>(null)
  const carouselRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setPendingBuyHex(null)
    onPreviewColorChange(savedColorHex)
  }, [previewVehicleId, savedColorHex, onPreviewColorChange])

  const stepVehicle = useCallback(
    (delta: -1 | 1) => {
      const currentIdx = VEHICLES.findIndex((v) => v.id === previewVehicleId)
      const safeIdx = currentIdx >= 0 ? currentIdx : 0
      const nextIdx = (safeIdx + delta + VEHICLES.length) % VEHICLES.length
      const nextVehicle = VEHICLES[nextIdx]
      const nextLocked = !unlockedVehicles.includes(nextVehicle.id)
      if (nextLocked) racingAudio.playUiLocked()
      else racingAudio.playUiClick()
      onPreviewVehicle(nextVehicle.id)
    },
    [previewVehicleId, unlockedVehicles, onPreviewVehicle],
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        stepVehicle(-1)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        stepVehicle(1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stepVehicle])

  useEffect(() => {
    const activeCard = carouselRef.current?.querySelector<HTMLElement>(
      `[data-vehicle-id="${previewVehicleId}"]`,
    )
    activeCard?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
  }, [previewVehicleId])

  const stageRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const report = () => {
      const r = stage.getBoundingClientRect()
      showroomStage.centerY = r.top + r.height / 2
      showroomStage.width = r.width
      showroomStage.height = r.height
    }
    const observer = new ResizeObserver(report)
    observer.observe(stage)
    window.addEventListener('resize', report)
    report()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', report)
      showroomStage.height = 0
    }
  }, [])

  const preview = VEHICLE_BY_ID[previewVehicleId]
  const previewDynamics = computeVehicleDynamics(preview)
  const isAlreadyEquipped = previewVehicleId === equippedVehicleId
  const isLocked = !unlockedVehicles.includes(previewVehicleId)
  const canAfford = credits >= preview.price
  const shortfall = Math.max(0, preview.price - credits)
  const displayedHex = pendingBuyHex ?? savedColorHex
  const activePaintOption =
    PLAYER_PAINT_OPTIONS.find((p) => p.hex === displayedHex) ?? PLAYER_PAINT_OPTIONS[0]
  const pendingPaintOption = pendingBuyHex
    ? PLAYER_PAINT_OPTIONS.find((p) => p.hex === pendingBuyHex) ?? null
    : null

  return (
    <div className="inventory-page">
      <header className="inventory-page__top">
        <div className="inventory-page__top-left">
          <button
            type="button"
            className={`inventory-page__sound-btn${
              soundMuted ? ' inventory-page__sound-btn--muted' : ''
            }`}
            onClick={onToggleSound}
            title={soundMuted ? 'Unmute Audio [M]' : 'Mute Audio [M]'}
            aria-label={soundMuted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={soundMuted}
          >
            <SoundIcon muted={soundMuted} size={19} />
            <span className="inventory-page__sound-key">M</span>
          </button>
          <button type="button" className="inventory-page__back" onClick={onBack}>
            ← Back
          </button>
          <h1 className="inventory-page__heading">Garage // Car Inventory</h1>
        </div>

        <div className="inventory-page__top-right">
          <div className="inventory-page__credits-pill" aria-label="Available Credits">
            <CurrencyCoinIcon size={19} className="inventory-page__coin-icon" />
            <span className="inventory-page__credits-val">
              {credits.toLocaleString()}
              <span className="inventory-page__credits-unit">CR</span>
            </span>
          </div>

          <div className="inventory-page__filters">
            <span className="inventory-page__filter-btn inventory-page__filter-btn--active">
              Unlocked ({unlockedVehicles.length}/{VEHICLES.length})
            </span>
          </div>
        </div>
      </header>

      <div className="inventory-page__middle">
        <aside className="inventory-page__info-card">
          <p className="inventory-page__cat">{preview.category}</p>
          <h2 className="inventory-page__name">{preview.name}</h2>

          <div className="inventory-page__stats">
            <div className="inventory-page__stat-row">
              <div className="inventory-page__stat-meta">
                <span>Top Speed</span>
                <span>
                  {previewDynamics.topSpeedKmh} km/h ({preview.stats.speed})
                </span>
              </div>
              <div className="inventory-page__stat-track">
                <div
                  className="inventory-page__stat-fill"
                  style={{ width: `${preview.stats.speed}%` }}
                />
              </div>
            </div>

            <div className="inventory-page__stat-row">
              <div className="inventory-page__stat-meta">
                <span>Handling</span>
                <span>
                  GRIP {previewDynamics.normalLateralGrip.toFixed(1)} ({preview.stats.handling})
                </span>
              </div>
              <div className="inventory-page__stat-track">
                <div
                  className="inventory-page__stat-fill"
                  style={{ width: `${preview.stats.handling}%` }}
                />
              </div>
            </div>

            <div className="inventory-page__stat-row">
              <div className="inventory-page__stat-meta">
                <span>Drift Control</span>
                <span>
                  {Math.round((1 - previewDynamics.driftThrottleLoss) * 100)}% PWR ({preview.stats.drift})
                </span>
              </div>
              <div className="inventory-page__stat-track">
                <div
                  className="inventory-page__stat-fill"
                  style={{ width: `${preview.stats.drift}%` }}
                />
              </div>
            </div>

            <div className="inventory-page__spec-strip">
              <span>N2O MAX {previewDynamics.nitroTopSpeedKmh} KM/H</span>
              <span>YAW {previewDynamics.baseMaxYawRate.toFixed(2)} RAD/S</span>
            </div>
          </div>
        </aside>

        <div ref={stageRef} className="inventory-page__stage" aria-hidden="true" />

        {isLocked && (
          <div className="inventory-page__showroom-lock" aria-label="Vehicle locked">
            <div className="inventory-page__lock-shield">
              <svg
                className="inventory-page__lock-ring"
                viewBox="0 0 100 100"
                aria-hidden="true"
              >
                <circle
                  cx="50"
                  cy="50"
                  r="45"
                  fill="none"
                  stroke="rgba(239, 68, 68, 0.35)"
                  strokeWidth="1.5"
                  strokeDasharray="16 8 4 8"
                />
                <circle
                  cx="50"
                  cy="50"
                  r="38"
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.14)"
                  strokeWidth="1"
                  strokeDasharray="6 6"
                />
              </svg>
              <div className="inventory-page__lock-core">
                <RacingLockIcon className="inventory-page__showroom-lock-icon" />
              </div>
            </div>

            <div className="inventory-page__lock-banner">
              <span className="inventory-page__lock-hazard" />
              <span className="inventory-page__showroom-lock-text">
                {canAfford
                  ? `Ready to Unlock • ${preview.price.toLocaleString()} CR`
                  : `Locked • ${preview.price.toLocaleString()} CR`}
              </span>
              <span className="inventory-page__lock-hazard" />
            </div>
          </div>
        )}

        <aside className="inventory-page__paint-card" aria-label="Body Paint Color">
          <p className="inventory-page__cat">Customization</p>
          <h2 className="inventory-page__paint-title">Body Paint</h2>
          <p className="inventory-page__paint-active">{activePaintOption.name}</p>
          <p className="inventory-page__paint-cost">
            {PAINT_COLOR_PRICE} CR per color
          </p>

          <div className="inventory-page__swatches" role="radiogroup" aria-label="Car Paint Color">
            {PLAYER_PAINT_OPTIONS.map((opt) => {
              const isSelected = (displayedHex ?? null) === opt.hex
              const isOwned = opt.hex === null || unlockedColorsForPreview.includes(opt.hex)
              const canBuy = credits >= opt.price
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  title={
                    isOwned
                      ? `${opt.name} (Owned)`
                      : `${opt.name} — ${opt.price} CR`
                  }
                  aria-label={opt.name}
                  className={`inventory-page__swatch${
                    opt.hex === null ? ' inventory-page__swatch--factory' : ''
                  }${isSelected ? ' inventory-page__swatch--selected' : ''}${
                    !isOwned && !canBuy ? ' inventory-page__swatch--locked' : ''
                  }`}
                  style={opt.hex ? { backgroundColor: opt.hex } : undefined}
                  onClick={() => {
                    if (isOwned) {
                      setPendingBuyHex(null)
                      onPreviewColorChange(opt.hex)
                      onSelectColor(previewVehicleId, opt.hex)
                      return
                    }
                    if (!canBuy) {
                      racingAudio.playUiLocked()
                      return
                    }
                    racingAudio.playUiClick()
                    setPendingBuyHex(opt.hex)
                    onPreviewColorChange(opt.hex)
                  }}
                >
                  {opt.hex === null ? (
                    <span className="inventory-page__swatch-stock">FREE</span>
                  ) : !isOwned ? (
                    <span className="inventory-page__swatch-price">{opt.price} CR</span>
                  ) : null}
                </button>
              )
            })}
          </div>

          {pendingPaintOption && (
            <div className="inventory-page__paint-confirm" role="dialog" aria-label="Confirm Paint Purchase">
              <p className="inventory-page__paint-confirm-text">
                Buy <strong>{pendingPaintOption.name}</strong> for{' '}
                <span>{pendingPaintOption.price} CR</span>?
              </p>
              <div className="inventory-page__paint-confirm-actions">
                <button
                  type="button"
                  className="inventory-page__paint-confirm-btn inventory-page__paint-confirm-btn--buy"
                  onClick={() => {
                    const bought = onSelectColor(previewVehicleId, pendingPaintOption.hex)
                    if (bought !== false) {
                      setPendingBuyHex(null)
                    }
                  }}
                >
                  Buy
                </button>
                <button
                  type="button"
                  className="inventory-page__paint-confirm-btn"
                  onClick={() => {
                    racingAudio.playUiClick()
                    setPendingBuyHex(null)
                    onPreviewColorChange(savedColorHex)
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>

      <footer className="inventory-page__bottom">
        <div className="inventory-page__carousel-wrap">
          <button
            type="button"
            className="inventory-page__nav-arrow"
            onClick={() => stepVehicle(-1)}
            aria-label="Previous car"
            title="Previous car [←]"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M15 5L8 12L15 19"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          <div
            ref={carouselRef}
            className="inventory-page__carousel"
            role="listbox"
            aria-label="Cars"
          >
            {VEHICLES.map((item) => {
              const isSelected = item.id === previewVehicleId
              const isEquipped = item.id === equippedVehicleId
              const itemLocked = !unlockedVehicles.includes(item.id)
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  data-vehicle-id={item.id}
                  aria-selected={isSelected}
                  className={`inventory-page__card${
                    isSelected ? ' inventory-page__card--selected' : ''
                  }${itemLocked ? ' inventory-page__card--locked' : ''}`}
                  onClick={() => {
                    if (itemLocked) racingAudio.playUiLocked()
                    else racingAudio.playUiClick()
                    onPreviewVehicle(item.id)
                  }}
                >
                  <div className="inventory-page__card-top">
                    <span className="inventory-page__card-kind">{item.category}</span>
                    {isEquipped && (
                      <span className="inventory-page__card-equipped">Equipped</span>
                    )}
                  </div>
                  <div className="inventory-page__card-name">{item.name}</div>
                  {itemLocked && (
                    <div className="inventory-page__card-locked-chip">
                      <RacingLockIcon className="inventory-page__chip-lock-icon" />
                      <span>{item.price.toLocaleString()} CR</span>
                    </div>
                  )}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            className="inventory-page__nav-arrow"
            onClick={() => stepVehicle(1)}
            aria-label="Next car"
            title="Next car [→]"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M9 5L16 12L9 19"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>

        <div className="inventory-page__actions">
          {isLocked ? (
            <button
              type="button"
              disabled={!canAfford}
              className={`inventory-page__equip-btn${
                canAfford
                  ? ' inventory-page__equip-btn--unlock'
                  : ' inventory-page__equip-btn--locked'
              }`}
              onClick={() => onUnlockVehicle(previewVehicleId)}
            >
              {canAfford ? (
                <span className="inventory-page__unlock-label">
                  <CurrencyCoinIcon size={17} />
                  <span>Unlock for {preview.price.toLocaleString()} CR</span>
                </span>
              ) : (
                <>
                  <RacingLockIcon className="inventory-page__btn-lock-icon" />
                  <span>Need {shortfall.toLocaleString()} More CR</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              className={`inventory-page__equip-btn${
                isAlreadyEquipped ? ' inventory-page__equip-btn--equipped' : ''
              }`}
              onClick={() => onEquipVehicle(previewVehicleId)}
            >
              {isAlreadyEquipped ? 'Equipped • Back to Lobby' : 'Equip Car'}
            </button>
          )}
        </div>

        <p className="inventory-page__hint">
          {isLocked && !canAfford
            ? 'Race, drift & hit near misses to earn Credits • Use ← / → arrows to switch'
            : 'Use ← / → arrows to switch • Drag to rotate'}
        </p>
      </footer>
    </div>
  )
}
