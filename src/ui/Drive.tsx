import { useEffect, type ReactNode } from 'react';
import { CARS, type Game } from '../game';
import type { CarKind } from '../life/traffic';
import { useUi } from './store';

const PAINTS: [string, string][] = [
  ['#c8443c', 'Red'], ['#e5824a', 'Orange'], ['#e9b949', 'Yellow'], ['#7fa06a', 'Sage'], ['#2f7d6b', 'Green'], ['#7cc3b2', 'Mint'],
  ['#4f8fb5', 'Blue'], ['#2d3f66', 'Navy'], ['#8c7aa8', 'Lilac'], ['#e59ab0', 'Pink'], ['#f1eadb', 'Cream'], ['#3a3d42', 'Charcoal'],
];

/** The dashboard: speed, and what else there is to do at the wheel. */
export function Dash({ game }: { game: Game }) {
  const { drive, touch, panel, settings, set } = useUi();
  if (!drive) return null;
  const pace = Math.round(drive.speed * (settings.metric ? 3.6 : 2.237));
  const open = panel === 'car';
  return (
    <>
      <section className="card dash" aria-label="Dashboard">
        <div className="dash-speed"><strong>{pace}</strong><span>{settings.metric ? 'km/h' : 'mph'}{drive.back && ' R'}</span></div>
        <button className="quiet" aria-pressed={open} onClick={() => set({ panel: open ? 'none' : 'car' })}>{!touch && <kbd>C</kbd>}<i style={{ background: drive.color }} />Your car</button>
        <button className="quiet" onPointerDown={(e) => { e.preventDefault(); game.use(); }} onKeyDown={(e) => { if (e.key === 'Enter') game.use(); }}>{!touch && <kbd>E</kbd>}Get out</button>
      </section>
      {touch && <div className="pedals">
        <Hold on={(d) => { game.controls.hooting = d; }}>Horn</Hold>
        <Hold on={(d) => { game.controls.hand = d; }}>Handbrake</Hold>
      </div>}
      {open && <aside className="card panel car" aria-label="Your car">
        <header><h3>Your car</h3><button className="text" onClick={() => set({ panel: 'none' })}>Done</button></header>
        <div className="paints" role="group" aria-label="Paint">{PAINTS.map(([c, name]) => <button key={c} title={name} aria-label={name} aria-pressed={c === drive.color} style={{ background: c }} onClick={() => game.paintCar(c)} />)}</div>
        <div className="kinds" role="group" aria-label="Kind of car">{(Object.keys(CARS) as CarKind[]).map((k) => <button key={k} className="quiet" aria-pressed={k === drive.kind} disabled={drive.speed > 0.5 && k !== drive.kind} onClick={() => game.swapCar(k)}>{CARS[k].replace(/^./, (l) => l.toUpperCase())}</button>)}</div>
        <p className="faint">{drive.speed > 0.5 ? 'Stop to change to another kind of car.' : 'It stays where you leave it.'}</p>
      </aside>}
    </>
  );
}

/** A button that works for as long as a finger rests on it. */
function Hold({ on, children }: { on: (down: boolean) => void; children: ReactNode }) {
  useEffect(() => () => on(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  const end = () => on(false);
  return <button className="quiet" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); on(true); }} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>{children}</button>;
}
