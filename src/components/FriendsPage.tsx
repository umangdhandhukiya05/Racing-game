import { useEffect, useState } from 'react'
import { TRACK_BY_ID, TRACKS, type TrackId } from '../data/tracks'
import { BOT_PAINT_SWATCHES, VEHICLE_BY_ID, VEHICLES, type VehicleId } from '../data/vehicles'
import {
  connectFriends,
  createRoom,
  joinRoom,
  leaveRoom,
  loadPlayerName,
  savePlayerName,
  setReady,
  setRoomOptions,
  startFriendsRace,
  useFriends,
  type FriendProfile,
  type Room,
} from '../net/friends'
import { racingAudio } from '../utils/racingAudio'
import type { AiDifficulty } from '../utils/vehiclePhysics'
import { shuffleArray } from './scene/trackMath'
import './SettingsPanel.css'
import './FriendsPage.css'

const MAX_PLAYERS = 5
const CODE_LENGTH = 4

/** The link friends open to land straight in the room */
function inviteLink(code: string): string {
  const url = new URL(window.location.href)
  url.search = `?room=${code}`
  url.hash = ''
  return url.href
}

/** Falls back to the old copy command: browsers only allow the new one on https pages */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const box = document.createElement('textarea')
    box.value = text
    document.body.append(box)
    box.select()
    const ok = document.execCommand('copy')
    box.remove()
    return ok
  }
}

function pickComputerCars(count: number): FriendProfile[] {
  const colors = shuffleArray(BOT_PAINT_SWATCHES)
  return shuffleArray(VEHICLES)
    .slice(0, count)
    .sort((a, b) => b.stats.speed - a.stats.speed)
    .map((v, i) => ({ name: `CPU ${i + 1}`, vehicleId: v.id, paintHex: colors[i].hex }))
}

export interface FriendsPageProps {
  vehicleId: VehicleId
  paintHex: string | null
  difficulty: AiDifficulty
  /** From an invite link */
  initialCode: string
  onOpenInventory: () => void
  onBack: () => void
}

export function FriendsPage(props: FriendsPageProps) {
  const { room, error, status } = useFriends()

  useEffect(() => {
    void connectFriends()
  }, [])

  const close = () => {
    racingAudio.playUiClick()
    if (room) leaveRoom()
    props.onBack()
  }

  return (
    <div className="settings friends" role="dialog" aria-modal="true" aria-label="Play with friends">
      <div className="settings__card">
        <header className="settings__head">
          <h2>{room ? 'YOUR ROOM' : 'PLAY WITH FRIENDS'}</h2>
          <button type="button" className="settings__done friends__leave" onClick={close}>
            {room ? 'LEAVE' : 'BACK'}
          </button>
        </header>

        {status === 'connecting' && (
          <p className="friends__note" role="status">
            Connecting… the first time can take up to a minute.
          </p>
        )}
        {status === 'offline' && (
          <p className="friends__note friends__note--bad" role="status">
            No connection to the room server. Trying again…
          </p>
        )}
        {error && (
          <p className="friends__note friends__note--bad" role="alert">
            {error}
          </p>
        )}

        {room ? <RoomView room={room} {...props} /> : <JoinView {...props} />}
      </div>
    </div>
  )
}

function JoinView({ vehicleId, paintHex, initialCode }: FriendsPageProps) {
  const [name, setName] = useState(loadPlayerName)
  const [code, setCode] = useState(initialCode)
  const [busy, setBusy] = useState(false)
  const ready = name.trim() !== '' && !busy

  const enter = async (go: (profile: FriendProfile) => Promise<boolean>) => {
    racingAudio.playUiClick()
    savePlayerName(name.trim())
    setBusy(true)
    await go({ name: name.trim(), vehicleId, paintHex })
    setBusy(false)
  }

  return (
    <>
      <label className="settings__row">
        <span className="settings__label">Your name</span>
        <input
          className="friends__input"
          value={name}
          maxLength={12}
          autoComplete="nickname"
          placeholder="Up to 12 letters"
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <form
        className="settings__row"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready && code.length === CODE_LENGTH) void enter((profile) => joinRoom(profile, code))
        }}
      >
        <label className="settings__label" htmlFor="room-code">
          Room code
        </label>
        <input
          id="room-code"
          className="friends__input friends__input--code"
          value={code}
          maxLength={CODE_LENGTH}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="ABCD"
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
        />
        <button
          type="submit"
          className="settings__done friends__action"
          disabled={!ready || code.length !== CODE_LENGTH}
        >
          Join
        </button>
      </form>

      <div className="friends__or">or</div>
      <button
        type="button"
        className="settings__done friends__wide"
        disabled={!ready}
        onClick={() => void enter((profile) => createRoom(profile, TRACKS[0].id))}
      >
        {busy ? 'Please wait…' : 'Create a private room'}
      </button>
      {name.trim() === '' && <p className="friends__note">Type your name first.</p>}
    </>
  )
}

function RoomView({
  room,
  vehicleId,
  difficulty,
  onOpenInventory,
}: FriendsPageProps & { room: Room }) {
  const { myId } = useFriends()
  const [copied, setCopied] = useState(false)
  const me = room.players.find((p) => p.id === myId)
  const isHost = room.hostId === myId
  const here = room.players.filter((p) => p.here)
  const waitingFor = here.filter((p) => p.id !== room.hostId && !p.ready)
  const racing = room.phase === 'racing'
  const canStart = isHost && !racing && here.length >= 2 && waitingFor.length === 0

  const invite = async () => {
    racingAudio.playUiClick()
    const url = inviteLink(room.code)
    if (navigator.share) {
      // Rejected when the player closes the share sheet
      await navigator.share({ title: 'ZIG RACE', text: `Race me! Room ${room.code}`, url }).catch(() => {})
    } else if (await copyText(url)) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }
  }

  const status = racing
    ? 'A race is running. You can join the next one.'
    : here.length < 2
      ? 'Invite at least one friend to start.'
      : waitingFor.length > 0
        ? `Waiting for ${waitingFor.map((p) => p.name).join(', ')} to be ready.`
        : isHost
          ? 'Everyone is ready.'
          : 'Waiting for the host to start.'

  return (
    <>
      <div className="friends__invite">
        <div>
          <small>Room code</small>
          <strong className="friends__code">{room.code}</strong>
        </div>
        <button type="button" className="settings__choice friends__action" onClick={() => void invite()}>
          {copied ? 'Link copied' : 'Invite friends'}
        </button>
      </div>

      <h3>
        Players {room.players.length}/{MAX_PLAYERS}
      </h3>
      <ul className="friends__players">
        {room.players.map((p) => (
          <li key={p.id} className={p.here ? undefined : 'friends__player--away'}>
            <span className="friends__dot" style={{ background: p.paintHex ?? '#e4e4e7' }} />
            <span className="friends__name">
              {p.name}
              {p.id === myId && ' (you)'}
              <small>{VEHICLE_BY_ID[p.vehicleId].name}</small>
            </span>
            <span className={`friends__tag${p.ready ? ' friends__tag--ready' : ''}`}>
              {!p.here ? 'Away' : p.id === room.hostId ? 'Host' : p.ready ? 'Ready' : 'Not ready'}
            </span>
          </li>
        ))}
      </ul>

      <h3>Race</h3>
      <div className="settings__row">
        <span className="settings__label">Track</span>
        {isHost ? (
          <div className="settings__choices" role="group" aria-label="Track">
            {TRACKS.map((track) => (
              <button
                key={track.id}
                type="button"
                className="settings__choice"
                aria-pressed={room.trackId === track.id}
                disabled={racing}
                onClick={() => {
                  racingAudio.playUiClick()
                  setRoomOptions({ trackId: track.id as TrackId })
                }}
              >
                {track.shortName}
              </button>
            ))}
          </div>
        ) : (
          <span>{TRACK_BY_ID[room.trackId].name}</span>
        )}
      </div>
      <div className="settings__row">
        <span className="settings__label">Computer cars</span>
        {isHost ? (
          <div className="settings__choices" role="group" aria-label="Computer cars">
            {[true, false].map((on) => (
              <button
                key={String(on)}
                type="button"
                className="settings__choice"
                aria-pressed={room.computerCars === on}
                disabled={racing}
                onClick={() => {
                  racingAudio.playUiClick()
                  setRoomOptions({ computerCars: on })
                }}
              >
                {on ? 'Fill empty places' : 'Friends only'}
              </button>
            ))}
          </div>
        ) : (
          <span>{room.computerCars ? 'Fill empty places' : 'Friends only'}</span>
        )}
      </div>
      <div className="settings__row">
        <span className="settings__label">Your car</span>
        <span className="friends__car">{VEHICLE_BY_ID[vehicleId].name}</span>
        <button type="button" className="settings__choice friends__action" onClick={onOpenInventory}>
          Change
        </button>
      </div>

      <footer className="friends__foot">
        <p role="status">{status}</p>
        {isHost ? (
          <button
            type="button"
            className="settings__done friends__action"
            disabled={!canStart}
            onClick={() => {
              racingAudio.playUiConfirm()
              startFriendsRace(difficulty, pickComputerCars(MAX_PLAYERS - here.length))
            }}
          >
            Start race
          </button>
        ) : (
          <button
            type="button"
            className={`${me?.ready ? 'settings__choice' : 'settings__done'} friends__action`}
            disabled={racing}
            onClick={() => {
              racingAudio.playUiClick()
              setReady(!me?.ready)
            }}
          >
            {me?.ready ? 'Not ready' : 'I am ready'}
          </button>
        )}
      </footer>
    </>
  )
}
