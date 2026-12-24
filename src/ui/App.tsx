import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GAME_NAME } from '../config';
import type { Game } from '../game';
import { CAST } from '../live/manners';
import { DEFAULTS } from '../storage/settings';
import { useEdit } from '../edit/state';
import { BuildMode, Homes, TopBar } from './Build';
import { Dash } from './Drive';
import { LiftPanel } from './Lift';
import { MapView } from './Map';
import { useUi } from './store';

const clock = (h: number) => {
  const m = Math.round(h * 60) % 1440;
  const hh = Math.floor(m / 60);
  return `${((hh + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
};
const feet = (m: number) => {
  const inches = Math.round(m / 0.0254);
  return `${Math.floor(inches / 12)} ft ${inches % 12} in`;
};

const Icon = ({ d, fill }: { d: string; fill?: boolean }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
const PLAY = 'M8 5.5v13l10.5-6.5z';
const PAUSE = 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z';
const SLIDERS = 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8v4.4M9 14.8v4.4';
const SHIRT = 'M8 4 3.5 7l2 4L8 10v10h8V10l2.5 1 2-4L16 4c-.8 1.6-2.2 2.4-4 2.4S8.8 5.6 8 4Z';
const PERSON = 'M12 4.2a3 3 0 1 0 0 6 3 3 0 0 0 0-6M5.5 20c0-4 2.8-6.5 6.5-6.5s6.5 2.5 6.5 6.5';
const KEYS = 'M3.5 7h17v10h-17zM7 10.5h.01M10.3 10.5h.01M13.6 10.5h.01M17 10.5h.01M8 14h8';

export function App({ game }: { game: Game }) {
  const s = useUi();
  const { theme, textScale } = s.settings;
  const building = useEdit((e) => e.on);
  const note = useEdit((e) => e.note);
  useEffect(() => {
    const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.style.setProperty('--text', String(textScale));
  }, [theme, textScale]);

  if (s.phase === 'failed') return <Failed />;
  return (
    <>
      <div className={`veil ${s.phase === 'loading' ? '' : 'veil-gone'}`} aria-hidden={s.phase !== 'loading'}>
        <div className="loading">
          <h1>{GAME_NAME}</h1>
          <div className="bar" role="progressbar" aria-valuenow={Math.round(s.progress * 100)}><i style={{ width: `${s.progress * 100}%` }} /></div>
          <p>{s.step}</p>
        </div>
      </div>
      {s.phase === 'ready' && <Welcome game={game} />}
      {s.phase === 'playing' && !s.hidden && (
        <>
          {building && <BuildMode game={game} />}
          {!building && note && <div className="note" role="status">{note}</div>}
          {s.map && <MapView game={game} />}
          <TopBar game={game} />
          {s.panel === 'homes' && <Homes game={game} />}
          {!building && !s.map && !s.drive && !s.settings.third && <div className={`dot ${s.prompt ? 'dot-on' : ''}`} />}
          {!building && !s.map && !s.drive && s.prompt && (
            <button className={`prompt ${s.settings.third ? "low" : ""}`} onPointerDown={(e) => { e.stopPropagation(); game.use(); }}>
              {!s.touch && <kbd>E</kbd>}{s.prompt}
            </button>
          )}
          {!building && !s.map && s.lift && <LiftPanel game={game} />}
          {!building && !s.map && s.drive && <Dash game={game} />}
          {!building && <Time game={game} />}
          <nav className="corner">
            {!building && !s.map && <IconButton label={s.drive ? (s.settings.third ? 'Look over the hood' : 'See the car from behind') : s.settings.third ? 'Look through your own eyes' : 'See yourself from behind'} on={s.settings.third} onClick={() => game.toggleView()}><Icon d={PERSON} /></IconButton>}
            {!s.touch && <IconButton label="Controls" on={s.panel === 'keys'} onClick={() => s.set({ panel: s.panel === 'keys' ? 'none' : 'keys' })}><Icon d={KEYS} /></IconButton>}
            {!building && !s.map && <IconButton label="Choose who you are" on={s.panel === 'you'} onClick={() => { s.set({ panel: s.panel === 'you' ? 'none' : 'you' }); if (!s.drive && s.panel !== 'you') s.setting({ third: true }); }}><Icon d={SHIRT} /></IconButton>}
            <IconButton label="Settings" on={s.panel === 'settings'} onClick={() => s.set({ panel: s.panel === 'settings' ? 'none' : 'settings' })}><Icon d={SLIDERS} /></IconButton>
          </nav>
          {s.panel === 'settings' && <SettingsPanel />}
          {s.panel === 'you' && <YouPanel game={game} />}
          {s.panel === 'keys' && (building ? <BuildKeys /> : s.drive ? <Keys keys={DRIVE_KEYS} /> : <KeysPanel />)}
          {!building && !s.map && s.touch && <Stick game={game} />}
        </>
      )}
      <div className={`veil travel ${s.moving ? '' : 'veil-gone'}`} aria-hidden={!s.moving}><p>{s.moving && `Walking over to ${s.moving}`}</p></div>
      {s.overlay && s.stats && <Overlay />}
    </>
  );
}

function Failed() {
  const { error, offline } = useUi();
  return (
    <div className="veil"><div className="card welcome">
      <h2>The game could not start</h2>
      <p>{offline ? 'Part of the game could not be downloaded, even after several tries. Check your connection, then try again.' : 'The graphics on this device could not run it, even with the lightest picture. A current version of Safari, Chrome, Edge or Firefox may help.'}</p>
      <p className="faint">{error}</p>
      <button className="primary" onClick={() => location.reload()}>Try again</button>
    </div></div>
  );
}

function Welcome({ game }: { game: Game }) {
  const { touch } = useUi();
  return (
    <div className="card welcome">
      <h2>{GAME_NAME}</h2>
      <p>Draw your own house from above, then step inside and walk through it. Start here, or stroll down the street: you can visit every home and change it too.</p>
      <div className="pair"><button className="primary" autoFocus onClick={() => game.play()}>Step inside</button>
        <button className="quiet" onClick={() => { useUi.getState().set({ phase: 'playing' }); game.build(); }}>Start building</button></div>
      <p className="faint">{touch ? 'Left thumb to walk, right thumb to look. Walk up to a parked car to drive it' : 'W A S D to walk, Shift to run, mouse to look, V to change the view, E to use things and to drive any parked car'}</p>
    </div>
  );
}

function IconButton({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: ReactNode }) {
  return <button className={`icon ${on ? 'icon-on' : ''}`} aria-label={label} aria-pressed={on} title={label} onClick={onClick}>{children}</button>;
}

function Time({ game }: { game: Game }) {
  const { hour, speed, room } = useUi();
  return (
    <section className="card time" aria-label="Time of day">
      <IconButton label={speed ? 'Hold the time' : 'Let time pass'} onClick={() => game.setSpeed(speed ? 0 : 0.1)}><Icon d={speed ? PAUSE : PLAY} fill /></IconButton>
      <div className="time-main">
        <div className="time-row"><strong>{clock(hour)}</strong><span>{room || 'Outside'}</span></div>
        <input type="range" min={0} max={23.98} step={0.02} value={hour} aria-label="Time of day" aria-valuetext={clock(hour)} onChange={(e) => game.setHour(Number(e.target.value))} />
      </div>
    </section>
  );
}

function Row({ label, value, children }: { label: string; value?: string; children: ReactNode }) {
  return <label className="row"><span className="row-top"><span>{label}</span>{value && <span className="faint">{value}</span>}</span>{children}</label>;
}

/** Pick a face, then clothes. Everything fits everybody. */
function YouPanel({ game }: { game: Game }) {
  const { settings, set } = useUi();
  const [tab, setTab] = useState<'face' | 'clothes'>('face');
  const me = settings.me ?? game.look;
  const now = tab === 'face' ? me.who : me.outfit;
  return (
    <aside className="card panel you" aria-label="You">
      <header><h3>You</h3><button className="text" onClick={() => set({ panel: 'none' })}>Done</button></header>
      <div className="you-tabs">{(['face', 'clothes'] as const).map((k) => <button key={k} className="text" aria-pressed={tab === k} onClick={() => setTab(k)}>{k === 'face' ? 'Person' : 'Clothes'}</button>)}</div>
      <div className="you-grid">
        {CAST.map((id, i) => {
          const at = i + (tab === 'face' ? 0 : CAST.length);
          return <button key={id} aria-label={`${tab === 'face' ? 'Person' : 'Outfit'} ${i + 1}`} aria-pressed={now === id} style={{ backgroundImage: `url(${import.meta.env.BASE_URL}assets/portraits.webp)`, backgroundPosition: `${((at % 8) / 7) * 100}% ${(Math.floor(at / 8) / (CAST.length / 4 - 1)) * 100}%` }}
            onClick={() => game.become(tab === 'face' ? { ...me, who: id } : { ...me, outfit: id, paint: undefined })} />;
        })}
      </div>
    </aside>
  );
}

function SettingsPanel() {
  const { settings: v, setting, set } = useUi();
  const range = (key: 'eyeHeight' | 'fov' | 'brightness' | 'sensitivity' | 'textScale', min: number, max: number, step: number) => (
    <input type="range" min={min} max={max} step={step} value={v[key]} onChange={(e) => setting({ [key]: Number(e.target.value) })} />
  );
  return (
    <aside className="card panel" aria-label="Settings">
      <header><h3>Settings</h3><button className="text" onClick={() => set({ panel: 'none' })}>Done</button></header>
      <Row label="Picture quality">
        <select value={v.quality} onChange={(e) => setting({ quality: e.target.value as never })}>
          <option value="auto">Automatic</option><option value="lite">Lightest</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="ultra">Ultra</option>
        </select>
      </Row>
      <Row label="Brightness" value={v.brightness === 0 ? 'Normal' : `${v.brightness > 0 ? '+' : ''}${v.brightness.toFixed(1)}`}>{range('brightness', -1.5, 1.5, 0.1)}</Row>
      <Row label="Eye height" value={v.metric ? `${v.eyeHeight.toFixed(2)} m` : feet(v.eyeHeight)}>{range('eyeHeight', 1.2, 1.95, 0.01)}</Row>
      <Row label="Field of view" value={`${v.fov}°`}>{range('fov', 45, 85, 1)}</Row>
      <Row label="Look speed" value={`${v.sensitivity.toFixed(1)}×`}>{range('sensitivity', 0.3, 2.5, 0.1)}</Row>
      <Row label="Text size" value={`${Math.round(v.textScale * 100)}%`}>{range('textScale', 0.9, 1.4, 0.05)}</Row>
      <Row label="Appearance">
        <select value={v.theme} onChange={(e) => setting({ theme: e.target.value as never })}><option value="auto">Match my device</option><option value="light">Light</option><option value="dark">Dark</option></select>
      </Row>
      <label className="check"><input type="checkbox" checked={v.third} onChange={(e) => setting({ third: e.target.checked })} />See yourself from behind</label>
      <label className="check"><input type="checkbox" checked={v.autoDoors} onChange={(e) => setting({ autoDoors: e.target.checked })} />Doors open as you walk up</label>
      <label className="check"><input type="checkbox" checked={v.sound} onChange={(e) => setting({ sound: e.target.checked })} />Car sounds</label>
      <label className="check"><input type="checkbox" checked={v.headBob} onChange={(e) => setting({ headBob: e.target.checked })} />Walking motion</label>
      <label className="check"><input type="checkbox" checked={v.metric} onChange={(e) => setting({ metric: e.target.checked })} />Metric units</label>
      <button className="text" onClick={() => setting(DEFAULTS)}>Reset to defaults</button>
    </aside>
  );
}

const BUILD_KEYS: [string, string][] = [['V', 'Select and move'], ['B', 'Rooms'], ['W', 'Draw walls'], ['D', 'Doors'], ['N', 'Windows'], ['T', 'Stairs'], ['F', 'Furniture'], ['P', 'Finishes'], ['R', 'Turn or flip'], ['Ctrl D', 'Copy'], ['Alt', 'Hold to place freely'], ['Delete', 'Remove'], ['Ctrl Z', 'Undo'], ['Page Up', 'Floor above'], ['Page Down', 'Floor below'], ['Wheel', 'Zoom'], ['Right drag', 'Move the view'], ['Esc', 'Stop or let go']];
const BuildKeys = () => <Keys keys={BUILD_KEYS} />;
const KeysPanel = () => <Keys keys={LIVE_KEYS} />;
const DRIVE_KEYS: [string, string][] = [['W', 'Drive'], ['S', 'Brake, then back up'], ['A D', 'Steer'], ['Space', 'Handbrake, to slide round corners'], ['H', 'Horn'], ['C', 'Paint the car or change it'], ['E', 'Stop and get out'], ['Mouse', 'Look around'], ['V', 'Behind the car or over the hood'], ['Wheel', 'Move the camera closer or back'], ['M', 'See the city']];
const LIVE_KEYS: [string, string][] = [['W A S D', 'Walk'], ['Mouse', 'Look around'], ['E or click', 'Use what you are looking at'], ['Shift', 'Run'], ['V', 'Switch between first and third person'], ['M', 'See the neighborhood'], ['Wheel', 'Move the camera closer or back'], ['C', 'Crouch, or go down when flying'], ['Space', 'Jump, or go up when flying'], ['F', 'Fly or walk'], ['B', 'Build'], ['H', 'Hide everything but the world'], ['`', 'Performance readout'], ['Esc', 'Free the mouse']];

function Keys({ keys }: { keys: [string, string][] }) {
  const { set } = useUi();
  return (
    <aside className="card panel" aria-label="Controls">
      <header><h3>Controls</h3><button className="text" onClick={() => set({ panel: 'none' })}>Done</button></header>
      <dl className="keys">{keys.map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl>
    </aside>
  );
}

function Overlay() {
  const s = useUi((u) => u.stats)!;
  const rows: [string, string][] = [
    ['Frames per second', s.fps.toFixed(0)], ['Slowest frame', `${s.ms.toFixed(1)} ms`], ['GPU time', s.gpu === null ? 'not available' : `${s.gpu.toFixed(1)} ms`],
    ['Draw calls', String(s.calls)], ['Triangles', s.triangles.toLocaleString()], ['Geometries', String(s.geometries)], ['Textures', String(s.textures)],
    ['GPU memory', s.memory === null ? 'unknown' : `${s.memory.toFixed(0)} MB`], ['Renderer', s.backend], ['Quality', s.quality], ['Pixels', s.pixels], ['Bounced light', s.light], ['Position', s.position],
  ];
  return <table className="card overlay"><tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>;
}

function Stick({ game }: { game: Game }) {
  const ref = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const move = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const l = Math.max(1, Math.hypot(x, y));
    x /= l; y /= l;
    setKnob({ x, y });
    game.controls.stick = { x, y };
  };
  const end = () => { setKnob({ x: 0, y: 0 }); game.controls.stick = { x: 0, y: 0 }; };
  // Whatever takes it off the screen, such as the map, also lets go of it.
  useEffect(() => () => { game.controls.stick = { x: 0, y: 0 }; }, [game]);
  return (
    <div className="stick" ref={ref} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }} onPointerMove={(e) => e.buttons && move(e)} onPointerUp={end} onPointerCancel={end}>
      <i style={{ transform: `translate(${knob.x * 34}px, ${knob.y * 34}px)` }} />
    </div>
  );
}
