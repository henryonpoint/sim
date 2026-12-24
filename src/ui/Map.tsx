import { useEffect, useRef, useState } from 'react';
import { TEMPLATES, type Game } from '../game';
import type { Vec2 } from '../model/types';
import { homes, type HomeEntry } from '../storage/homes';
import type { Pick } from '../town/neighborhood';
import { useUi } from './store';

/** The neighborhood from above: every home is a sign you can tap. */
export function MapView({ game }: { game: Game }) {
  useUi((u) => u.town);
  const { set, moving } = useUi();
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const signs = useRef(new Map<string, HTMLButtonElement>());
  const { hood } = game;

  useEffect(() => {
    let id = 0;
    const follow = () => {
      id = requestAnimationFrame(follow);
      for (const [k, [x, y]] of Object.entries(game.signs(innerWidth, innerHeight))) { const el = signs.current.get(k); if (el) el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`; }
    };
    follow();
    return () => cancelAnimationFrame(id);
  }, [game]);

  // One finger moves the view, two pinch it, a tap picks a lot.
  const fingers = useRef(new Map<number, Vec2>());
  const moved = useRef(0);
  const down = (e: React.PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); if (!fingers.current.size) moved.current = 0; else moved.current = 99; fingers.current.set(e.pointerId, [e.clientX, e.clientY]); };
  const move = (e: React.PointerEvent) => {
    const was = fingers.current.get(e.pointerId);
    if (!was) return;
    const now: Vec2 = [e.clientX, e.clientY];
    moved.current += Math.hypot(now[0] - was[0], now[1] - was[1]);
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (other) game.overview.zoom(Math.max(0.5, Math.min(2, Math.hypot(was[0] - other[0], was[1] - other[1]) / Math.max(1, Math.hypot(now[0] - other[0], now[1] - other[1])))), null);
    if (moved.current > 6) game.pan(other ? [was[0] / 2, was[1] / 2] : was, other ? [now[0] / 2, now[1] / 2] : now, innerWidth, innerHeight);
    fingers.current.set(e.pointerId, now);
  };
  const up = (e: React.PointerEvent, tap: boolean) => {
    if (!fingers.current.delete(e.pointerId) || !tap || moved.current > 6 || fingers.current.size) return;
    setPicked(game.plotUnder(innerWidth, innerHeight, e.clientX, e.clientY)?.id ?? null);
    set({ panel: 'none' });
  };
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => { e.preventDefault(); game.overview.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.002), null); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setPicked((p) => { if (!p) game.closeMap(); return null; }); };
    el.addEventListener('wheel', wheel, { passive: false });
    addEventListener('keydown', key);
    return () => { el.removeEventListener('wheel', wheel); removeEventListener('keydown', key); };
  }, [game]);

  const plot = picked ? hood.plot(picked) : null;
  const run = (job: Promise<unknown>) => { setBusy(true); void job.catch(console.error).finally(() => setBusy(false)); };
  return (
    <>
      <div ref={box} className="map" onPointerDown={down} onPointerMove={move} onPointerUp={(e) => up(e, true)} onPointerCancel={(e) => up(e, false)} />
      <div className="signs">
        {hood.town.plots.map((p) => (
          <button key={p.id} data-plot={p.id} ref={(el) => { if (el) signs.current.set(p.id, el); else signs.current.delete(p.id); }} className={`sign ${p.id === hood.town.here ? 'sign-here' : ''} ${p.home ? '' : 'sign-free'}`} aria-pressed={p.id === picked} onClick={() => { setPicked(p.id); set({ panel: 'none' }); }}>
            {p.id === hood.town.here && <small>You are here</small>}
            {hood.on(p)?.name ?? 'Empty lot'}
          </button>
        ))}
      </div>
      {!plot && !moving && <div className="card town" >
        <input aria-label="Name of the neighborhood" defaultValue={hood.town.name} maxLength={32} onBlur={(e) => { const n = e.target.value.trim(); if (n) hood.rename(n); else e.target.value = hood.town.name; }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        <p className="faint">Tap a home to visit or change it.</p>
        <button className="quiet" disabled={busy} title="Your own homes stay where they are" onClick={() => run(game.newNeighbors())}>{busy ? 'Drawing new homes' : 'Surprise me with new neighbors'}</button>
      </div>}
      {plot && !moving && <PlotCard key={plot.id} game={game} id={plot.id} busy={busy} run={run} close={() => setPicked(null)} />}
    </>
  );
}

function PlotCard({ game, id, busy, run, close }: { game: Game; id: string; busy: boolean; run: (job: Promise<unknown>) => void; close: () => void }) {
  const { hood } = game;
  const plot = hood.plot(id);
  const home = hood.on(plot);
  const here = hood.town.here === id;
  const [swap, setSwap] = useState(!home);
  const [mine, setMine] = useState<Omit<HomeEntry, 'doc'>[]>([]);
  useEffect(() => void homes.list().then((l) => setMine(l.filter((h) => !h.made && !hood.plotOf(h.id))), () => {}), [hood, home?.id]);
  const put = (what: Pick) => { setSwap(false); run(game.put(plot, what)); };
  return (
    <aside className="card side plot" aria-label={home?.name ?? 'Empty lot'}>
      <header><h3>{home?.name ?? 'Empty lot'}</h3><button className="text" onClick={close}>Done</button></header>
      {home && <div className="pair">
        <button className="primary" disabled={busy} onClick={() => run(game.go(plot))}>{here ? 'Walk here' : 'Go there'}</button>
        <button className="quiet" disabled={busy} onClick={() => run(game.go(plot, 'build'))}>Build here</button>
      </div>}
      {!home && <button className="primary" disabled={busy} onClick={() => run(game.go(plot, 'build'))}>Build here yourself</button>}
      {home && !swap && <button className="text" disabled={busy} onClick={() => setSwap(true)}>{busy ? 'One moment' : 'Put another home here'}</button>}
      {swap && <>
        {home && <p className="faint">{home.made ? 'This one was drawn by the game and makes room.' : `"${home.name}" stays safe in My homes.`}</p>}
        <button className="quiet start" disabled={busy} onClick={() => put({ surprise: true })}><strong>Surprise me</strong><small>A new furnished home, drawn just now</small></button>
        {mine.map((h) => <button key={h.id} className="quiet start" disabled={busy} onClick={() => put({ home: h.id })}><strong>{h.name}</strong><small>From My homes</small></button>)}
        {Object.entries(TEMPLATES).filter(([k]) => k !== 'empty' || home).map(([k, t]) => <button key={k} className="quiet start" disabled={busy} onClick={() => put({ template: k })}><strong>{t.name}</strong><small>{t.note}</small></button>)}
      </>}
    </aside>
  );
}
