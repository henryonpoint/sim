import { useEffect, useRef, useState } from 'react';
import { TEMPLATES, type Game } from '../game';
import { STREETS } from '../model/city';
import { siteOf } from '../model/town';
import type { Vec2 } from '../model/types';
import { homes, type HomeEntry } from '../storage/homes';
import type { Pick } from '../town/neighborhood';
import { useUi } from './store';

/** Homes narrower than this on the screen show their sign only if they matter to the player. */
const CLOSE = 58;
/** Streets with lots along them, and short names for some. */
const LIVED = STREETS.filter((s) => s.zone);
const SHORT: Record<string, string> = { willow: 'Willow', crescent: 'Park', court: 'Acorn' };

/** The city from above: every home is a sign you can tap, as many as fit without covering each other. */
export function MapView({ game }: { game: Game }) {
  useUi((u) => u.town);
  const { set, moving } = useUi();
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const signs = useRef(new Map<string, HTMLElement>());
  const sign = (k: string) => (el: HTMLElement | null) => { if (el) signs.current.set(k, el); else signs.current.delete(k); };
  const { hood } = game;

  const [street, setStreet] = useState(siteOf(hood.here).street);
  const [all, setAll] = useState(false);
  const chosen = useRef<string | null>(null);
  chosen.current = picked;

  useEffect(() => {
    let id = 0;
    const shown = new Set<string>();
    const sizes = new Map<string, { text: string; w: number; h: number }>();
    const follow = () => {
      id = requestAnimationFrame(follow);
      const [W, H] = [innerWidth, innerHeight];
      const at = game.signs(W, H);
      const close = Math.abs(at.n2![0] - at.n1![0]) > CLOSE;
      const rank = (k: string): number => {
        if (k === chosen.current) return 0;
        if (k === 'car') return 0.5;
        if (k === hood.town.here) return 1;
        const name = k.split('/');
        if (name[1]) return name[1] === '0' && LIVED.some((s) => s.id === name[0]) ? 2 : 7;
        const p = hood.plot(k);
        const own = !!p.home && !hood.madeOn(p);
        return own ? 3 : !close ? 9 : p.home ? 5 : 4;
      };
      // What shows already keeps its place, so signs do not flicker while the view moves.
      const all = Object.entries(at).map(([k, p]) => ({ k, p, rank: rank(k) - (shown.has(k) ? 0.5 : 0), far: Math.hypot(p[0] - W / 2, p[1] - H / 2) })).sort((a, b) => a.rank - b.rank || a.far - b.far);
      const boxes: [number, number, number, number][] = [];
      const seen = new Set<string>();
      for (const { k, p: [x, y], rank: n } of all) {
        const el = signs.current.get(k);
        if (!el) continue;
        let size = sizes.get(k);
        const text = el.textContent!;
        if (size?.text !== text || size.w === 0) sizes.set(k, (size = { text, w: el.offsetWidth, h: el.offsetHeight }));
        const flat = k.includes('/');
        const box: (typeof boxes)[number] = [x - size.w / 2 - 3, y - (flat ? size.h / 2 : size.h) - 3, x + size.w / 2 + 3, y + (flat ? size.h / 2 : 0) + 3];
        const fits = n < 8 && box[2] > 0 && box[0] < W && box[3] > 0 && box[1] < H && !boxes.some((q) => q[0] < box[2] && q[2] > box[0] && q[1] < box[3] && q[3] > box[1]);
        // One name per street is enough where its middle shows.
        const spare = flat && !k.endsWith('/0') && [...seen].some((q) => q.startsWith(`${k.split('/')[0]}/`));
        el.classList.toggle('sign-off', !fits || spare);
        if (!fits || spare) continue;
        boxes.push(box);
        seen.add(k);
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, ${flat ? -50 : -100}%)`;
      }
      shown.clear();
      for (const k of seen) shown.add(k);
      setStreet(game.surveyed);
    };
    follow();
    return () => cancelAnimationFrame(id);
  }, [game, hood]);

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
    if (other) game.zoomMap(Math.max(0.5, Math.min(2, Math.hypot(was[0] - other[0], was[1] - other[1]) / Math.max(1, Math.hypot(now[0] - other[0], now[1] - other[1])))));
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
    const wheel = (e: WheelEvent) => { e.preventDefault(); game.zoomMap(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.002)); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setPicked((p) => { if (!p) game.closeMap(); return null; }); };
    el.addEventListener('wheel', wheel, { passive: false });
    addEventListener('keydown', key);
    return () => { el.removeEventListener('wheel', wheel); removeEventListener('keydown', key); };
  }, [game]);

  const plot = picked ? hood.plot(picked) : null;
  const driving = useUi((u) => !!u.drive);
  const run = (job: Promise<unknown>) => { setBusy(true); void job.catch(console.error).finally(() => setBusy(false)); };
  return (
    <>
      <div ref={box} className="map" onPointerDown={down} onPointerMove={move} onPointerUp={(e) => up(e, true)} onPointerCancel={(e) => up(e, false)} />
      <div className="signs">
        {hood.town.plots.map((p) => (
          <button key={p.id} data-plot={p.id} title={hood.nameOf(p)} ref={sign(p.id)} className={`sign ${p.id === hood.town.here ? 'sign-here' : ''} ${p.home ? '' : 'sign-free'}`} aria-pressed={p.id === picked} onClick={() => { setPicked(p.id); set({ panel: 'none' }); }}>
            {p.id === hood.town.here && <small>You are here</small>}
            {hood.shortOf(p)}
          </button>
        ))}
        <span ref={sign('car')} className="sign-car">{driving ? 'You' : 'Your car'}</span>
        {STREETS.flatMap((q) => [0, 1, 2].map((i) => <span key={`${q.id}/${i}`} ref={sign(`${q.id}/${i}`)} className="sign-street" aria-hidden={i > 0}>{q.name}</span>))}
      </div>
      {!plot && !moving && <div className="card town" >
        <input aria-label="Name of the neighborhood" defaultValue={hood.town.name} maxLength={32} onBlur={(e) => { const n = e.target.value.trim(); if (n) hood.rename(n); else e.target.value = hood.town.name; }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        <p className="faint">Tap a home to visit or change it.</p>
        <div className="jumps" role="group" aria-label="Go to a street">
          {LIVED.map((q) => <button key={q.id} data-street={q.id} aria-pressed={!all && q.id === street} onClick={() => { setAll(false); game.survey(q.id); }}>{SHORT[q.id] ?? q.name.replace(' Street', '')}</button>)}
          <button data-street="all" aria-pressed={all} onClick={() => { setAll(true); game.survey(null); }}>Whole city</button>
        </div>
        <button className="quiet fresh" disabled={busy} title="Your own homes stay where they are" onClick={() => run(game.newNeighbors(street))}>{busy ? 'Drawing new homes' : `New neighbors on ${STREETS.find((q) => q.id === street)!.name}`}</button>
      </div>}
      {plot && !moving && <PlotCard key={plot.id} game={game} id={plot.id} busy={busy} run={run} close={() => setPicked(null)} />}
    </>
  );
}

const SURPRISE = { homes: 'A new furnished home, drawn just now', rows: 'A new town house, drawn just now', shops: 'A new shop to walk into, drawn just now', downtown: 'A new tall building, drawn just now' };

function PlotCard({ game, id, busy, run, close }: { game: Game; id: string; busy: boolean; run: (job: Promise<unknown>) => void; close: () => void }) {
  const { hood } = game;
  const plot = hood.plot(id);
  const { home } = plot;
  const here = hood.town.here === id;
  const name = hood.nameOf(plot);
  const made = hood.madeOn(plot);
  const { zone } = siteOf(plot);
  const [swap, setSwap] = useState(!home);
  const [mine, setMine] = useState<Omit<HomeEntry, 'doc'>[]>([]);
  useEffect(() => void homes.list().then((l) => setMine(l.filter((h) => !h.made && !hood.plotOf(h.id))), () => {}), [hood, plot.home]);
  const put = (what: Pick) => { setSwap(false); run(game.put(plot, what)); };
  return (
    <aside className="card side plot" aria-label={name}>
      <header><h3>{name}</h3><button className="text" onClick={close}>Done</button></header>
      {home && <div className="pair">
        <button className="primary" disabled={busy} onClick={() => run(game.go(plot))}>{here ? 'Walk here' : 'Go there'}</button>
        <button className="quiet" disabled={busy} onClick={() => run(game.go(plot, 'build'))}>Build here</button>
      </div>}
      {!home && <button className="primary" disabled={busy} onClick={() => run(game.go(plot, 'build'))}>Build here yourself</button>}
      {home && !swap && <button className="text" disabled={busy} onClick={() => setSwap(true)}>{busy ? 'One moment' : 'Put another home here'}</button>}
      {swap && <>
        {home && <p className="faint">{made ? 'This one was drawn by the game and makes room.' : `"${name}" stays safe in My homes.`}</p>}
        <button className="quiet start" disabled={busy} onClick={() => put({ surprise: true })}><strong>Surprise me</strong><small>{SURPRISE[zone]}</small></button>
        {mine.map((h) => <button key={h.id} className="quiet start" disabled={busy} onClick={() => put({ home: h.id })}><strong>{h.name}</strong><small>From My homes</small></button>)}
        {Object.entries(TEMPLATES).filter(([k]) => k !== 'empty' || home).map(([k, t]) => <button key={k} className="quiet start" disabled={busy} onClick={() => put({ template: k })}><strong>{t.name}</strong><small>{t.note}</small></button>)}
      </>}
    </aside>
  );
}
