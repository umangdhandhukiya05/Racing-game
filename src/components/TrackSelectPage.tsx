import { useEffect } from 'react'
import { TRACK_BY_ID, TRACKS, type TrackConfig, type TrackId } from '../data/tracks'
import {
  computeRaceWinRatioPct,
  type RaceBestRecord,
} from '../utils/progressionStore'
import { racingAudio } from '../utils/racingAudio'
import { CurrencyCoinIcon, SoundIcon } from './HudIcons'
import type { AiDifficulty } from '../utils/vehiclePhysics'
import './TrackSelectPage.css'

export interface TrackSelectPageProps {
  selectedTrackId: TrackId
  credits: number
  trackRecords?: Partial<Record<TrackId, RaceBestRecord>>
  soundMuted: boolean
  onToggleSound: () => void
  onSelectTrack: (trackId: TrackId) => void
  difficulty: AiDifficulty
  onDifficulty: (difficulty: AiDifficulty) => void
  onStartRace: (trackId: TrackId) => void
  onBack: () => void
}

function TrackOutlineSvg({
  track,
  variant = 'hero',
}: {
  track: TrackConfig
  variant?: 'hero' | 'thumb'
}) {
  const isHero = variant === 'hero'
  const roadOuterW = isHero ? 14 : 18
  const roadInnerW = isHero ? 9.5 : 12
  const routeW = isHero ? 3.2 : 4.2
  const tunnelW = isHero ? 16 : 20
  const [sx, sy] = track.svgStart
  const gradId = `track-line-${track.id}-${variant}`
  const glowId = `track-glow-${track.id}-${variant}`

  return (
    <svg
      className={isHero ? 'track-select__map-svg' : 'track-select__thumb-svg'}
      viewBox={track.svgViewBox}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={track.accentHex} />
          <stop offset="55%" stopColor="#f87171" />
          <stop offset="100%" stopColor="#fbbf24" />
        </linearGradient>
        {isHero && (
          <filter id={glowId} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="3.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        )}
      </defs>

      {isHero && (
        <g opacity="0.22">
          <line x1="0" y1="45" x2="260" y2="45" stroke="#94a3b8" strokeWidth="0.6" strokeDasharray="3 6" />
          <line x1="0" y1="90" x2="260" y2="90" stroke="#94a3b8" strokeWidth="0.6" strokeDasharray="3 6" />
          <line x1="0" y1="135" x2="260" y2="135" stroke="#94a3b8" strokeWidth="0.6" strokeDasharray="3 6" />
          <line x1="65" y1="0" x2="65" y2="180" stroke="#94a3b8" strokeWidth="0.6" strokeDasharray="3 6" />
          <line x1="130" y1="0" x2="130" y2="180" stroke="#94a3b8" strokeWidth="0.6" strokeDasharray="3 6" />
          <line x1="195" y1="0" x2="195" y2="180" stroke="#94a3b8" strokeWidth="0.6" strokeDasharray="3 6" />
        </g>
      )}

      {/* Asphalt outer shoulder */}
      <path
        d={track.svgPath}
        fill="none"
        stroke="rgba(2, 6, 16, 0.96)"
        strokeWidth={roadOuterW}
        strokeLinejoin="round"
        strokeLinecap="round"
      />

      {/* Asphalt lane bed */}
      <path
        d={track.svgPath}
        fill="none"
        stroke="rgba(51, 65, 85, 0.92)"
        strokeWidth={roadInnerW}
        strokeLinejoin="round"
        strokeLinecap="round"
      />

      {/* LED tunnel segment highlights */}
      {track.svgTunnels.map((tun) => (
        <g key={tun.id}>
          <line
            x1={tun.start[0]}
            y1={tun.start[1]}
            x2={tun.end[0]}
            y2={tun.end[1]}
            stroke="rgba(14, 165, 233, 0.34)"
            strokeWidth={tunnelW}
            strokeLinecap="butt"
          />
          <line
            x1={tun.start[0]}
            y1={tun.start[1]}
            x2={tun.end[0]}
            y2={tun.end[1]}
            stroke="#38bdf8"
            strokeWidth={isHero ? 1.5 : 2}
            strokeDasharray={isHero ? '4 4' : 'none'}
            strokeLinecap="butt"
          />
        </g>
      ))}

      {/* Primary racing line */}
      <path
        d={track.svgPath}
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth={routeW}
        strokeLinejoin="round"
        strokeLinecap="round"
        filter={isHero ? `url(#${glowId})` : undefined}
      />

      {/* Animated pace pulse moving along the circuit on the hero preview */}
      {isHero && (
        <path
          className="track-select__map-pulse"
          d={track.svgPath}
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.8"
          strokeLinejoin="round"
          strokeLinecap="round"
          pathLength={100}
        />
      )}

      {/* Start / Finish gate marker */}
      <g transform={`translate(${sx}, ${sy})`}>
        <circle r={isHero ? 7 : 5} fill="#090d14" stroke="#ffffff" strokeWidth={isHero ? 2 : 1.5} />
        <rect
          x={isHero ? -3.2 : -2}
          y={isHero ? -3.2 : -2}
          width={isHero ? 3.2 : 2}
          height={isHero ? 3.2 : 2}
          fill="#ffffff"
        />
        <rect
          x="0"
          y="0"
          width={isHero ? 3.2 : 2}
          height={isHero ? 3.2 : 2}
          fill="#ffffff"
        />
      </g>

      {/* Finish marker for open point-to-point sprint */}
      {track.svgEnd && (
        <g transform={`translate(${track.svgEnd[0]}, ${track.svgEnd[1]})`}>
          <circle r={isHero ? 7 : 5} fill="#dc2626" stroke="#ffffff" strokeWidth={isHero ? 2 : 1.5} />
          <circle r={isHero ? 2.6 : 1.8} fill="#ffffff" />
        </g>
      )}

      {/* Tunnel labels on hero preview */}
      {isHero &&
        track.svgTunnels.map((tun) => {
          const mx = (tun.start[0] + tun.end[0]) * 0.5
          const my = (tun.start[1] + tun.end[1]) * 0.5 - 11
          return (
            <text
              key={`${tun.id}-lbl`}
              x={mx}
              y={my}
              textAnchor="middle"
              className="track-select__tunnel-lbl"
            >
              {tun.id}
            </text>
          )
        })}
    </svg>
  )
}

const DIFFICULTIES: AiDifficulty[] = ['easy', 'normal', 'hard']

export function TrackSelectPage({
  selectedTrackId,
  credits,
  trackRecords,
  soundMuted,
  onToggleSound,
  onSelectTrack,
  difficulty,
  onDifficulty,
  onStartRace,
  onBack,
}: TrackSelectPageProps) {
  const track = TRACK_BY_ID[selectedTrackId] ?? TRACKS[0]
  const record = trackRecords?.[track.id]

  // Keyboard shortcuts: Esc back, Enter launch, ArrowLeft/Right cycle tracks
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return
      if (e.code === 'Escape') {
        racingAudio.playUiClick()
        onBack()
      } else if (e.code === 'Enter') {
        onStartRace(track.id)
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        const curIdx = TRACKS.findIndex((t) => t.id === track.id)
        const nextTrack = TRACKS[(curIdx + 1) % TRACKS.length]
        racingAudio.playUiClick()
        onSelectTrack(nextTrack.id)
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        const curIdx = TRACKS.findIndex((t) => t.id === track.id)
        const prevTrack = TRACKS[(curIdx - 1 + TRACKS.length) % TRACKS.length]
        racingAudio.playUiClick()
        onSelectTrack(prevTrack.id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [track.id, onBack, onSelectTrack, onStartRace])

  return (
    <div className="track-select">
      <div className="track-select__backdrop" aria-hidden="true" />

      <header className="track-select__top">
        <div className="track-select__top-left">
          <button
            type="button"
            className={`track-select__sound-btn${
              soundMuted ? ' track-select__sound-btn--muted' : ''
            }`}
            onClick={onToggleSound}
            title={soundMuted ? 'Unmute Audio [M]' : 'Mute Audio [M]'}
            aria-label={soundMuted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={soundMuted}
          >
            <SoundIcon muted={soundMuted} size={19} />
            <span className="track-select__sound-key">M</span>
          </button>
          <button
            type="button"
            className="track-select__back"
            onClick={() => {
              racingAudio.playUiClick()
              onBack()
            }}
          >
            ← Back
          </button>
          <h1 className="track-select__heading">Race // Select Track</h1>
        </div>

        <div className="track-select__top-right">
          <div className="track-select__credits-pill" aria-label="Available Credits">
            <CurrencyCoinIcon size={19} className="track-select__coin-icon" />
            <span className="track-select__credits-val">
              {credits.toLocaleString()}
              <span className="track-select__credits-unit">CR</span>
            </span>
          </div>
          <div className="track-select__count-pill">
            {TRACKS.length} Circuits
          </div>
        </div>
      </header>

      <main className="track-select__middle">
        <section className="track-select__map-card" aria-label={`${track.name} layout preview`}>
          <div className="track-select__map-head">
            <div className="track-select__map-kicker">
              <span
                className="track-select__accent-dot"
                style={{ backgroundColor: track.accentHex }}
              />
              <span>
                {track.isPointToPoint
                  ? 'POINT-TO-POINT SPRINT'
                  : `CIRCUIT MAP • ${track.laps}-LAP RACE`}
              </span>
            </div>
            <span
              className={`track-select__difficulty-badge track-select__difficulty-badge--${track.difficulty.toLowerCase()}`}
            >
              {track.difficulty}
            </span>
          </div>

          <div className="track-select__map-stage">
            <TrackOutlineSvg track={track} variant="hero" />
          </div>

          <div className="track-select__map-legend">
            <span className="track-select__legend-item">
              <span className="track-select__legend-swatch track-select__legend-swatch--start" />
              Start / Finish
            </span>
            <span className="track-select__legend-item">
              <span
                className="track-select__legend-swatch track-select__legend-swatch--line"
                style={{ background: track.accentHex }}
              />
              Racing Line
            </span>
            {track.svgTunnels.length > 0 && (
              <span className="track-select__legend-item">
                <span className="track-select__legend-swatch track-select__legend-swatch--tunnel" />
                {track.svgTunnels.length} LED Tunnels
              </span>
            )}
          </div>
        </section>

        <aside className="track-select__info-card">
          <p className="track-select__env">{track.environment}</p>
          <h2 className="track-select__name">{track.name}</h2>
          <p className="track-select__subtitle">{track.subtitle}</p>

          <div className="track-select__metrics">
            <div className="track-select__metric">
              <span className="track-select__metric-label">Length</span>
              <span className="track-select__metric-val">{track.lengthKm.toFixed(2)} KM</span>
            </div>
            <div className="track-select__metric">
              <span className="track-select__metric-label">
                {track.isPointToPoint ? 'Format' : 'Laps'}
              </span>
              <span className="track-select__metric-val">
                {track.isPointToPoint ? 'Sprint' : track.laps}
              </span>
            </div>
            <div className="track-select__metric">
              <span className="track-select__metric-label">Width</span>
              <span className="track-select__metric-val">{track.roadWidthM}M</span>
            </div>
            <div className="track-select__metric">
              <span className="track-select__metric-label">Turns</span>
              <span className="track-select__metric-val">{track.turns}</span>
            </div>
          </div>

          <div className="track-select__bars">
            <div className="track-select__bar-row">
              <div className="track-select__bar-meta">
                <span>Top Speed Flow</span>
                <span>{track.speedRating}</span>
              </div>
              <div className="track-select__bar-track">
                <div
                  className="track-select__bar-fill"
                  style={{ width: `${track.speedRating}%` }}
                />
              </div>
            </div>

            <div className="track-select__bar-row">
              <div className="track-select__bar-meta">
                <span>Technical Rating</span>
                <span>{track.technicalRating}</span>
              </div>
              <div className="track-select__bar-track">
                <div
                  className="track-select__bar-fill"
                  style={{ width: `${track.technicalRating}%` }}
                />
              </div>
            </div>

            <div className="track-select__bar-row">
              <div className="track-select__bar-meta">
                <span>Difficulty</span>
                <span>{track.difficultyScore}</span>
              </div>
              <div className="track-select__bar-track">
                <div
                  className="track-select__bar-fill track-select__bar-fill--accent"
                  style={{ width: `${track.difficultyScore}%` }}
                />
              </div>
            </div>
          </div>

          <div className="track-select__features">
            {track.features.map((feat) => (
              <span key={feat} className="track-select__feature-chip">
                {feat}
              </span>
            ))}
          </div>

          <div className="track-select__record-box">
            <div className="track-select__record-title">Track Record</div>
            {record && record.racesPlayed > 0 ? (
              <div className="track-select__record-grid">
                <div>
                  <span className="track-select__record-label">Best Time</span>
                  <span className="track-select__record-val">
                    {record.bestTimeSec !== null ? `${record.bestTimeSec.toFixed(2)}s` : '--'}
                  </span>
                </div>
                <div>
                  <span className="track-select__record-label">Win Rate</span>
                  <span className="track-select__record-val">
                    {computeRaceWinRatioPct(record)}% ({record.wins}/{record.racesPlayed})
                  </span>
                </div>
                <div>
                  <span className="track-select__record-label">Best Score</span>
                  <span className="track-select__record-val">
                    {record.bestScore.toLocaleString()}
                  </span>
                </div>
              </div>
            ) : (
              <div className="track-select__record-empty">
                No races completed on this circuit yet
              </div>
            )}
          </div>
        </aside>
      </main>

      <footer className="track-select__bottom">
        <div
          className="track-select__carousel"
          role="listbox"
          aria-label="Available Race Tracks"
        >
          {TRACKS.map((item) => {
            const isSelected = item.id === track.id
            const itemRec = trackRecords?.[item.id]
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`track-select__card${
                  isSelected ? ' track-select__card--selected' : ''
                }`}
                onClick={() => {
                  racingAudio.playUiConfirm()
                  onSelectTrack(item.id)
                }}
              >
                <div className="track-select__card-thumb">
                  <TrackOutlineSvg track={item} variant="thumb" />
                </div>
                <div className="track-select__card-body">
                  <div className="track-select__card-top">
                    <span className="track-select__card-env">{item.lengthKm.toFixed(2)} KM</span>
                    {isSelected ? (
                      <span className="track-select__card-selected-chip">Selected</span>
                    ) : (
                      <span className="track-select__card-diff">{item.difficulty}</span>
                    )}
                  </div>
                  <div className="track-select__card-name">{item.shortName}</div>
                  <div className="track-select__card-meta">
                    {item.isPointToPoint
                      ? 'Point-to-Point Sprint'
                      : item.isTunnelCircuit
                        ? '4 LED Tunnels • 3 Laps'
                        : 'City Street • 3 Laps'}
                    {itemRec?.bestTimeSec ? ` • ${itemRec.bestTimeSec.toFixed(1)}s` : ''}
                  </div>
                </div>
              </button>
            )
          })}
        </div>

        <div className="track-select__launch">
          <div className="track-select__levels" role="group" aria-label="Rival difficulty">
            <span className="track-select__levels-label">Rivals</span>
            {DIFFICULTIES.map((level) => (
              <button
                key={level}
                type="button"
                className="track-select__level"
                aria-pressed={difficulty === level}
                onClick={() => {
                  racingAudio.playUiClick()
                  onDifficulty(level)
                }}
              >
                {level}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="track-select__start-btn"
            onClick={() => onStartRace(track.id)}
          >
            Start Race • {track.shortName}
          </button>
        </div>

        <p className="track-select__hint">
          Select a circuit • Enter to race • Esc to return to menu
        </p>
      </footer>
    </div>
  )
}
