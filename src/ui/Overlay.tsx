import { useEffect } from 'react'

import { SCORE } from '../game/config'
import { ARROWS } from '../game/input'
import { type MapId, MAPS } from '../game/maps'
import { chooseMap, startRun } from '../game/runtime'
import { CAMERA_MODES, type CameraMode, CHARACTERS, type Option, sendPhase, TIMES_OF_DAY, useGame } from '../game/store'
import { attachMenuKeys } from './menuKeys'
import { Screen } from './Screen'

import './overlay.css'

const fmtTime = (t: number) => {
  const m = Math.floor(t / 60)
  const s = Math.floor(t % 60)
  const cs = Math.floor((t * 100) % 100)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`
}

function Row({ label, value, unit }: { label: string; value: number; unit: string }) {
  return (
    <div className="row">
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      <span className="unit">{unit}</span>
    </div>
  )
}

function CameraHint() {
  const camera = useGame((s) => s.camera)
  return (
    <div className="camera-hint">
      <span className="label">Camera</span>
      <span>{CAMERA_MODES.find((m) => m.id === camera)?.label}</span>
      <kbd>C</kbd>
    </div>
  )
}

function Hud() {
  const hud = useGame((s) => s.hud)
  return (
    <div className="hud card">
      <div className="label">Your run</div>
      <div className="time">{fmtTime(hud.time)}</div>
      <Row label="Distance" value={Math.floor(hud.distance)} unit="m" />
      <Row label="Speed" value={Math.round(hud.speed)} unit="km/h" />
      <Row label="Style" value={hud.style} unit="pts" />
      <CameraHint />
    </div>
  )
}

function Picker<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly Option<T>[]
  value: T
  onChange: (id: T) => void
}) {
  return (
    <div className="picker" role="group" aria-label={label}>
      <span className="label" aria-hidden>
        {label}
      </span>
      <div className="segmented">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={o.id === value}
            // a mouse click doesn't take focus, so Enter still starts the run after picking a skier
            onMouseDown={(e) => {
              e.preventDefault()
            }}
            className={o.id === value ? 'active' : ''}
            onClick={() => {
              onChange(o.id)
            }}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

const mapName = (map: MapId) => MAPS.find(({ id }) => id === map)?.label

function MapPicker() {
  const map = useGame((s) => s.map)
  return <Picker label="Map" options={MAPS} value={map} onChange={chooseMap} />
}

function CameraPicker() {
  const camera = useGame((s) => s.camera)
  const setCamera = useGame((s) => s.setCamera)
  return <Picker label="Camera" options={CAMERA_MODES} value={camera} onChange={setCamera} />
}

function TimeOfDayPicker() {
  const timeOfDay = useGame((s) => s.timeOfDay)
  const setTimeOfDay = useGame((s) => s.setTimeOfDay)
  return <Picker label="Time of day" options={TIMES_OF_DAY} value={timeOfDay} onChange={setTimeOfDay} />
}

function CharacterPicker() {
  const character = useGame((s) => s.character)
  const setCharacter = useGame((s) => s.setCharacter)
  return <Picker label="Skier" options={CHARACTERS} value={character} onChange={setCharacter} />
}

function Combo() {
  const combo = useGame((s) => s.combo)
  if (!combo) return null
  return (
    <div className="combo">
      <div className="combo-tricks">{combo.tricks.join(' + ')}</div>
      <div className="combo-pot">
        {combo.base} <span>× {combo.multiplier}</span>
      </div>
    </div>
  )
}

function AirReadout() {
  const air = useGame((s) => s.air)
  if (air === null) return null
  return <div className="air">{air}</div>
}

function Toasts() {
  const toasts = useGame((s) => s.toasts)
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>
          <div>{t.text}</div>
          {t.sub !== undefined && <small>{t.sub}</small>}
        </div>
      ))}
    </div>
  )
}

const UP_DOWN = { up: 'brake · backflip in air', down: 'tuck: faster, but wide turns · frontflip in air' }

/** ↑ and ↓ depend on the camera; every camera has the same rows, so the card keeps its height. */
const controlsFor = (camera: CameraMode): [string, string][] => [
  ['← →', 'turn · spin in air'],
  ['↑', UP_DOWN[ARROWS[camera].ArrowUp]],
  ['↓', UP_DOWN[ARROWS[camera].ArrowDown]],
  ['Space', 'jump · pop at the lip of a kicker'],
  ['Shift', 'Safety grab (hold in air)'],
  ['X', 'Mute grab (hold in air)'],
  ['Z', 'Tail grab (hold in air)'],
  ['', 'let go of a grab before you land, or you crash'],
  ['', 'quick ←/→ tap in air and let go: shifty'],
  ['', 'let go of ←→ / ↑↓ and the rotation finishes itself'],
  ['', `new kickers raise the combo (up to ×${SCORE.maxMultiplier}), flat-snow tricks fade`],
  ['C', 'switch camera'],
  ['Esc', 'pause'],
]

function Controls() {
  const camera = useGame((s) => s.camera)
  return (
    <div className="controls">
      {controlsFor(camera).map(([k, v]) => (
        <div key={v}>
          {k ? <kbd>{k}</kbd> : <span />}
          <span>{v}</span>
        </div>
      ))}
    </div>
  )
}

function Menu() {
  return (
    <Screen>
      <h1>POWDER</h1>
      <p className="tag">Pick a mountain. One run. Land it clean.</p>
      <button onClick={startRun}>New game</button>
      <div className="hint">or press Enter</div>
      <MapPicker />
      <CharacterPicker />
      <CameraPicker />
      <TimeOfDayPicker />
      <Controls />
    </Screen>
  )
}

function Paused() {
  return (
    <Screen>
      <h2>Paused</h2>
      <button
        type="button"
        onClick={() => {
          sendPhase({ type: 'RESUME' })
        }}
      >
        Resume
      </button>
      <button className="secondary" onClick={startRun}>
        Restart
      </button>
      <CameraPicker />
    </Screen>
  )
}

function ResultsScreen() {
  const r = useGame((s) => s.results)
  if (!r) return null
  return (
    <Screen>
      <h2>Finish!</h2>
      <div className="results">
        <span>Time</span>
        <b>{fmtTime(r.time)}</b>
        <span>Style</span>
        <b>{r.style}</b>
        <span>Time bonus</span>
        <b>{r.bonus}</b>
        <span className="total">Total</span>
        <b className="total">{r.total}</b>
      </div>
      <p className="tag">{r.newBest ? `New personal best on ${mapName(r.map)}!` : `Best on ${mapName(r.map)}: ${r.best}`}</p>
      <button onClick={startRun}>New game</button>
      <div className="hint">or press Enter</div>
      <MapPicker />
    </Screen>
  )
}

export function Overlay() {
  const phase = useGame((s) => s.phase)

  useEffect(() => attachMenuKeys(), [])

  return (
    <div className="overlay">
      {phase !== 'menu' && <Hud />}
      {phase === 'playing' && (
        <>
          <Combo />
          <AirReadout />
          <Toasts />
        </>
      )}
      {phase === 'menu' && <Menu />}
      {phase === 'paused' && <Paused />}
      {phase === 'finished' && <ResultsScreen />}
    </div>
  )
}
