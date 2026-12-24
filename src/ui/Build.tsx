import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MATERIALS } from '../engine/materials';
import palettes from '../content/palettes.json';
import surfaces from '../content/surfaces.json';
import options from '../content/options.json';
import { ITEMS } from '../catalog/items';
import { DOORS, WINDOWS } from '../edit/kinds';
import { fitOpening, findOpening } from '../edit/plan';
import { STYLES, type Style } from '../edit/style';
import { PRESETS, SHELVES as ROOM_SHELVES } from '../edit/whole';
import { useEdit, type OpeningKind, type PaintWhere, type Tool } from '../edit/state';
import { area, length, readLength } from '../edit/units';
import { TEMPLATES, type Game } from '../game';
import { covered, isOpen, WALL_STYLES, canOpen } from '../model/outdoors';
import type { Finish, Roof, RoomFinish, WallType } from '../model/types';
import { dist } from '../model/walls';
import { homes, type HomeEntry } from '../storage/homes';
import { PlanOverlay } from './overlay';
import { useUi } from './store';

interface Surface { material: string; color: string; palette: string; name?: string }
const SURFACES = surfaces as Record<string, Surface[]>;
const LISTS = palettes as unknown as Record<string, string[]> & { paint: { name: string; colors: string[] }[] };

const G = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const TOOLS: { id: Tool; name: string; key: string; d: string }[] = [
  { id: 'select', name: 'Select', key: 'V', d: 'M6 3.5l12.5 9-5.6 1-3 5.2z' },
  { id: 'room', name: 'Rooms', key: 'B', d: 'M4 5h16v14H4zM7 8h10v8H7z' },
  { id: 'wall', name: 'Wall', key: 'W', d: 'M4 17.5L17.5 4 20 6.5 6.5 20zM8 13.5l2.5 2.5M12 9.5l2.5 2.5' },
  { id: 'door', name: 'Doors', key: 'D', d: 'M5 20h14M7.5 20V4h9v16M13.7 12.3v.1' },
  { id: 'window', name: 'Windows', key: 'N', d: 'M5 4h14v16H5zM12 4v16M5 12h14' },
  { id: 'stairs', name: 'Stairs', key: 'T', d: 'M4 19h4v-4h4v-4h4V7h4' },
  { id: 'elevator', name: 'Elevator', key: 'E', d: 'M5 3.5h14v17H5zM12 3.5v17M8.500 13.500v-3M7.300 11.500l1.200-1.200 1.200 1.200M15.500 10.500v3M14.300 12.500l1.200 1.200 1.200-1.200' },
  { id: 'furnish', name: 'Furnish', key: 'F', d: 'M5 11V7.5A2.5 2.5 0 017.500 5h9A2.500 2.500 0 0119 7.500V11M3.500 11.500a1.800 1.800 0 013.500 0V14h10v-2.500a1.800 1.800 0 013.500 0V18h-17zM6 18v2M18 18v2' },
  { id: 'paint', name: 'Finishes', key: 'P', d: 'M5 4h12v5H5zM17 6.5h2.5V12H11v3M9.5 15h3v5.5h-3z' },
];
const UNDO = 'M9 7L4.5 11.5 9 16M5 11.5h9a5 5 0 010 10h-2';
const REDO = 'M15 7l4.5 4.5L15 16M19 11.5h-9a5 5 0 000 10h2';

export function BuildMode({ game }: { game: Game }) {
  const s = useEdit();
  const metric = useUi((u) => u.settings.metric);
  const covered = useUi((u) => u.panel === 'homes');
  // On a phone the panel takes the lower part of the screen, so the plan moves up out of its way.
  const panel = covered || ['room', 'door', 'window', 'furnish', 'paint'].includes(s.tool) || (!!s.picked && s.picked.kind !== 'node');
  useEffect(() => {
    if (!panel || innerWidth > 860) return;
    game.editor.nudge(0.3);
    return () => game.editor.nudge(-0.3);
  }, [panel, game]);
  return (
    <>
      <Overlay game={game} />
      <div className="card dock" role="toolbar" aria-label="Building tools">
        {TOOLS.map((t) => <button key={t.id} className={`tool ${s.tool === t.id ? 'tool-on' : ''}`} aria-pressed={s.tool === t.id} title={`${t.name} (${t.key})`} onClick={() => game.editor.setTool(t.id)}><G d={t.d} /><span>{t.name}</span></button>)}
      </div>
      {!covered && s.tool === 'room' && <ReadyRooms game={game} metric={metric} />}
      {!covered && (s.tool === 'door' || s.tool === 'window') && <Openings kind={s.tool} metric={metric} />}
      {!covered && s.tool === 'furnish' && <Furnish game={game} metric={metric} />}
      {!covered && s.tool === 'paint' && <Finishes game={game} />}
      {s.picked && s.picked.kind !== 'node' && <Inspector game={game} metric={metric} />}
      <Floors game={game} metric={metric} />
      <Hint />
      {s.note && <div className="note" role="status">{s.note}</div>}
    </>
  );
}

function Overlay({ game }: { game: Game }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const o = new PlanOverlay(ref.current!, game.editor, () => useUi.getState().settings.metric);
    game.onFrame = () => o.draw();
    return () => { game.onFrame = () => {}; };
  }, [game]);
  return <canvas ref={ref} className="plan" aria-hidden />;
}

function Hint() {
  const tool = useEdit((e) => e.tool);
  const picked = useEdit((e) => e.picked);
  const item = useEdit((e) => e.item);
  const preset = useEdit((e) => e.preset);
  const where = useEdit((e) => e.where);
  const touch = useUi((u) => u.touch);
  const text: Record<Tool, string> = {
    select: picked ? (picked.kind === 'room' ? 'Drag the room to move it, furniture and all. R turns it.' : '') : 'Drag walls, corners, doors or furniture to move them. Drag open ground to look around.',
    room: preset ? (touch ? 'Tap where it goes, or tap a room to furnish it.' : 'Click where it goes, or on a room to furnish it. R turns it, Shift keeps placing.') : 'Pick a furnished room, or press and drag to draw an empty one.',
    wall: touch ? 'Tap to start, tap again for each corner. Tap the last corner to stop.' : 'Click for each corner. Type a length for an exact size. Esc to stop.',
    door: 'Point at a wall and click.', window: 'Point at a wall and click.',
    stairs: touch ? 'Tap inside a room.' : 'Click inside a room. R turns them.',
    elevator: touch ? 'Tap inside a room. It stops on every floor.' : 'Click inside a room. R turns its doors. It stops on every floor.',
    paint: where === 'style' ? 'Pick a style, then a room.' : 'Pick a finish, then click what it goes on.', furnish: item ? (touch ? 'Tap where it goes.' : 'Click where it goes. R turns it, Shift keeps placing, Alt places freely.') : 'Choose a piece to place, or click one in the plan.',
  };
  return text[tool] ? <p className="hint">{text[tool]}</p> : null;
}

export function TopBar({ game }: { game: Game }) {
  const { on, canUndo, canRedo, saved } = useEdit();
  const { home, panel, map, set } = useUi();
  return (
    <div className="topbar">
      <button className="card home" aria-expanded={panel === 'homes'} onClick={() => set({ panel: panel === 'homes' ? 'none' : 'homes' })}>
        <strong>{home}</strong><span>{saved === 'saving' ? 'Saving' : saved === 'failed' ? 'Could not save' : 'My homes'}</span>
      </button>
      <div className="card modes" role="group" aria-label="Mode">
        <button aria-pressed={!on && !map} onClick={() => game.walk()}>Live</button>
        <button aria-pressed={on} onClick={() => game.build()}>Build</button>
        <button aria-pressed={map} onClick={() => game.openMap()}>Map</button>
      </div>
      {on && <div className="card steps">
        <button className="icon" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={() => game.editor.undo()}><G d={UNDO} /></button>
        <button className="icon" aria-label="Redo" title="Redo" disabled={!canRedo} onClick={() => game.editor.redo()}><G d={REDO} /></button>
      </div>}
    </div>
  );
}

function Picture({ k }: { k: OpeningKind }) {
  const m = Math.max(k.width, k.height, 1.5);
  const f = 46 / m;
  const [w, h] = [k.width * f, k.height * f];
  const [x, y] = [30 - w / 2, 52 - h];
  const wide = k.width > 1.3;
  const [nx, ny] = k.grid ?? [1, 1];
  const lines: string[] = [];
  const rise = k.top ? Math.min(w / 2, h * 0.45) : 0;
  const shape = `M${x} ${y + h}V${y + rise}${rise ? `A${w / 2} ${rise} 0 0 1 ${x + w} ${y + rise}` : `H${x + w}`}V${y + h}Z`;
  const panes = k.style === 'glazed' ? Math.max(1, Math.round(k.width / 1.3)) : k.style === 'slider' ? (k.width < 3.3 ? 2 : 4) : k.style === 'casement' ? Math.max(1, Math.round(k.width / 0.75)) : wide && k.kind === 'door' ? 2 : 1;
  const rows = k.style === 'double-hung' ? 2 : 1;
  for (let p = 0; p < panes; p++) {
    const px = x + (w * p) / panes;
    if (p) lines.push(`M${px} ${y}v${h}`);
    if (k.kind === 'window' || k.style === 'glass') for (let i = 1; i < nx; i++) lines.push(`M${px + ((w / panes) * i) / nx} ${y}v${h}`);
    if (k.kind === 'door' && k.style === 'panel') lines.push(`M${px + 4} ${y + 5}h${w / panes - 8}v${h * 0.45}h${-(w / panes - 8)}zM${px + 4} ${y + h * 0.62}h${w / panes - 8}v${h * 0.3}h${-(w / panes - 8)}z`);
    if (k.style === 'craftsman') lines.push(`M${px + 4} ${y + 5}h${w - 8}v${h * 0.24}h${-(w - 8)}zM${px + w / 2} ${y + h * 0.42}v${h * 0.5}`);
  }
  if (rows === 2) lines.push(`M${x} ${y + h / 2}h${w}`);
  if (k.kind === 'window' || k.style === 'glass') for (let i = 1; i < ny * rows; i++) lines.push(`M${x} ${y + (h * i) / (ny * rows)}h${w}`);
  const glass = k.kind === 'window' || k.style === 'glass' || k.style === 'slider';
  return (
    <svg viewBox="0 0 60 56" width="60" height="56" aria-hidden>
      {k.shutters && [x - 9, x + w + 1].map((q) => <rect key={q} x={q} y={y} width="8" height={h} rx="1" fill="#4f6656" />)}
      <path d={shape} fill={glass ? 'var(--glass)' : k.kind === 'arch' ? 'none' : k.leaf} stroke={k.frame ?? 'var(--soft)'} strokeWidth={k.kind === 'arch' ? 2.4 : 1.6} />
      <path d={lines.join('')} style={rise ? { clipPath: `path('${shape}')` } : undefined} fill="none" stroke={glass ? k.frame ?? 'var(--soft)' : '#0005'} strokeWidth="1" />
    </svg>
  );
}

function Openings({ kind, metric }: { kind: 'door' | 'window'; metric: boolean }) {
  const s = useEdit();
  return (
    <aside className="card side" aria-label={kind === 'door' ? 'Doors' : 'Windows'}>
      <h3>{kind === 'door' ? 'Doors' : 'Windows'}</h3>
      <div className="tiles">
        {(kind === 'door' ? DOORS : WINDOWS).map((k) => (
          <button key={k.id} className="tile" aria-pressed={s[kind] === k.id} onClick={() => s.set({ [kind]: k.id })}>
            <Picture k={k} /><span>{k.name}</span><small>{length(k.width, metric)} × {length(k.height, metric)}</small>
          </button>
        ))}
      </div>
    </aside>
  );
}

/** A small picture of a style: wall over floor, with its main colors in front. */
const Swatch = ({ s }: { s: Style }) => (
  <i className="look" aria-hidden style={{ '--w': typeof s.walls === 'string' ? s.walls : s.walls.color, '--f': s.floor.material.includes('oak') && s.floor.color === '#ffffff' ? '#c79a66' : s.floor.color } as never}>
    {[s.fabric, s.accent, s.cabinet].map((c, i) => <b key={i} style={{ background: c }} />)}
  </i>
);
function Looks({ value, own, onPick }: { value: string | null; own?: string; onPick: (id: string | null) => void }) {
  return (
    <div className="looks" role="group" aria-label="Styles">
      {own && <button aria-pressed={value === null} onClick={() => onPick(null)}><i className="look look-own" aria-hidden /><span>{own}</span></button>}
      {STYLES.map((s) => <button key={s.id} aria-pressed={value === s.id} onClick={() => onPick(s.id)}><Swatch s={s} /><span>{s.name}</span></button>)}
    </div>
  );
}

function ReadyRooms({ game, metric }: { game: Game; metric: boolean }) {
  const s = useEdit();
  const [shelf, setShelf] = useState(ROOM_SHELVES[0]!);
  const [styles, setStyles] = useState(false);
  return (
    <aside className="card side" aria-label="Rooms">
      <button className="quiet" aria-pressed={!s.preset} onClick={() => game.editor.setPreset(null)}>Draw an empty room</button>
      <div className="tabs" role="tablist">{ROOM_SHELVES.map((n) => <button key={n} role="tab" aria-selected={shelf === n} onClick={() => setShelf(n)}>{n}</button>)}</div>
      <div className="tiles strip">
        {PRESETS.filter((p) => p.shelf === shelf).map((p) => (
          <button key={p.id} className="tile" aria-pressed={s.preset === p.id} onClick={() => game.editor.setPreset(s.preset === p.id ? null : p.id)}>
            <img className="wide" src={`${import.meta.env.BASE_URL}assets/thumbs/room-${p.id}.webp`} width="108" height="81" alt="" loading="lazy" /><span>{p.name}</span><small>{length(p.size[0], metric)} × {length(p.size[1], metric)}</small>
          </button>
        ))}
      </div>
      {s.preset && <button className="quiet" onClick={() => game.editor.rotate(Math.PI / 2)}>Turn it before placing</button>}
      <button className="quiet" aria-expanded={styles} onClick={() => setStyles(!styles)}>Style: {STYLES.find((x) => x.id === s.look)?.name ?? 'as pictured'}</button>
      {styles && <Looks value={s.look} own="As pictured" onPick={(id) => game.editor.setLook(id)} />}
    </aside>
  );
}

const SHELVES = ['Living', 'Bedroom', 'Dining', 'Kitchen', 'Bathroom', 'Study', 'Lighting', 'Rugs', 'Decor', 'Outside', 'Shop'];

function Furnish({ game, metric }: { game: Game; metric: boolean }) {
  const s = useEdit();
  const [shelf, setShelf] = useState(SHELVES[0]!);
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const list = Object.entries(ITEMS).filter(([, i]) => i.category && (words ? `${i.name} ${i.category}`.toLowerCase().includes(words) : i.category === shelf));
  return (
    <aside className="card side" aria-label="Furniture">
      <input className="find" type="search" placeholder="Search furniture" aria-label="Search furniture" value={find} onChange={(e) => setFind(e.target.value)} />
      {!words && <div className="tabs" role="tablist">{SHELVES.map((n) => <button key={n} role="tab" aria-selected={shelf === n} onClick={() => setShelf(n)}>{n}</button>)}</div>}
      {list.length === 0 && <p className="faint">Nothing matches "{find.trim()}".</p>}
      <div className="tiles">
        {list.map(([id, i]) => (
          <button key={id} className="tile" aria-pressed={s.item === id} onClick={() => game.editor.setItem(s.item === id ? null : id)}>
            <img src={`${import.meta.env.BASE_URL}assets/thumbs/${id}.webp`} width="104" height="78" alt="" loading="lazy" /><span>{i.name}</span><small>{length(i.size[0]!, metric)} × {length(i.size[2]!, metric)}</small>
          </button>
        ))}
      </div>
    </aside>
  );
}

const CHOICES = options as Record<string, { finishes: Finish[]; paint?: string; dye?: boolean }>;
const same = (a: Finish, b: Finish) => a.material === b.material && (a.color ?? '') === (b.color ?? '');
const sample = (f: Finish) => (f.material === 'oak-solid' && !f.color ? '#c79a66' : f.color ?? MATERIALS[f.material]?.color ?? '#ccc');

/** Every part of a piece that can be made in something else. */
function Parts({ game, id, item, finishes }: { game: Game; id: string; item: string; finishes: Record<string, Finish> }) {
  const parts = ITEMS[item]?.parts ?? [];
  const [open, setOpen] = useState(0);
  const p = parts[Math.min(open, parts.length - 1)];
  if (!p) return null;
  const now = finishes[p.slot] ?? p.finish;
  const c = CHOICES[p.options]!;
  const dye = c.dye ? p.finish.material : c.paint;
  return (
    <div className="parts">
      {parts.length > 1 && <div className="tabs" role="tablist">{parts.map((q, i) => <button key={q.slot} role="tab" aria-selected={q === p} onClick={() => setOpen(i)}>{q.name}</button>)}</div>}
      {parts.length === 1 && <small className="faint">{p.name}</small>}
      {c.finishes.length > 0 && <div className="color-row"><div>{c.finishes.map((f) => <button key={JSON.stringify(f)} className="chip" title={MATERIALS[f.material]!.name} aria-label={`${MATERIALS[f.material]!.name} ${f.color ?? ''}`} aria-pressed={same(f, now)} style={{ background: sample(f) }} onClick={() => game.editor.dress(id, p.slot, f)} />)}</div></div>}
      {dye && <Colors palette="paint" value={now.material === dye ? now.color ?? '' : ''} onPick={(color) => game.editor.dress(id, p.slot, { material: dye, color })} />}
    </div>
  );
}

const PLACES: { id: PaintWhere; name: string; list: string }[] = [
  { id: 'style', name: 'Styles', list: '' },
  { id: 'inside', name: 'Walls', list: 'inside' }, { id: 'floor', name: 'Floor', list: 'floor' }, { id: 'ceiling', name: 'Ceiling', list: 'inside' },
  { id: 'outside', name: 'Outside', list: 'outside' }, { id: 'roof', name: 'Roof', list: 'roof' }, { id: 'trim', name: 'Trim', list: 'trim' },
];
const TRIM: Surface[] = [{ material: 'trim-paint', color: '#efece4', palette: 'paint' }, { material: 'oak-solid', color: '#ffffff', palette: 'wood', name: 'Oak' }, { material: 'walnut', color: '#b59a88', palette: 'wood' }];
const listFor = (w: PaintWhere) => (w === 'trim' ? TRIM : SURFACES[PLACES.find((p) => p.id === w)!.list]!);

function Finishes({ game }: { game: Game }) {
  const s = useEdit();
  const choose = (where: PaintWhere) => { if (where === 'style') return s.set({ where, wear: s.wear ?? STYLES[0]!.id }); const f = listFor(where)[0]!; s.set({ where, finish: { material: f.material, color: f.color } }); };
  const tabs = <div className="tabs" role="tablist">{PLACES.map((p) => <button key={p.id} role="tab" aria-selected={s.where === p.id} onClick={() => choose(p.id)}>{p.name}</button>)}</div>;
  if (s.where === 'style') return (
    <aside className="card side" aria-label="Finishes">
      {tabs}
      <p className="faint">Pick a style, then a room. Walls, floor and furniture change together.</p>
      <Looks value={s.wear ?? ''} onPick={(wear) => s.set({ wear })} />
      <button className="primary" disabled={!s.wear} onClick={() => s.wear && game.editor.restyle(s.wear, null)}>Use in the whole home</button>
    </aside>
  );
  const list = listFor(s.where);
  const now = list.find((f) => f.material === s.finish.material) ?? list[0]!;
  const everywhere = s.where === 'roof' || s.where === 'trim';
  return (
    <aside className="card side" aria-label="Finishes">
      {tabs}
      <div className="materials">
        {list.map((f) => <button key={f.material} className="material" aria-pressed={now === f} onClick={() => s.set({ finish: { material: f.material, color: f.color } })}><i className={`swatch sw-${f.material}`} style={{ '--c': f.material.includes('oak') && f.color === '#ffffff' ? '#c79a66' : f.color } as never} /><span>{f.name ?? MATERIALS[f.material]!.name}</span></button>)}
      </div>
      <Colors palette={now.palette} value={s.finish.color ?? now.color} onPick={(color) => s.set({ finish: { ...s.finish, color } })} />
      {(s.where === 'inside' || s.where === 'outside') && (
        <div className="segment" role="group" aria-label="How much to cover">
          <button aria-pressed={s.whole} onClick={() => s.set({ whole: true })}>{s.where === 'inside' ? 'Whole room' : 'Whole house'}</button>
          <button aria-pressed={!s.whole} onClick={() => s.set({ whole: false })}>One wall</button>
        </div>
      )}
      {everywhere && <button className="primary" onClick={() => game.editor.paint(null)}>{s.where === 'roof' ? 'Use on the roof' : 'Use on all trim'}</button>}
    </aside>
  );
}

function Colors({ palette, value, onPick }: { palette: string; value: string; onPick: (c: string) => void }) {
  const groups = palette === 'paint' ? LISTS.paint : [{ name: '', colors: LISTS[palette] ?? [] }];
  return (
    <div className="colors">
      {groups.map((g) => (
        <div key={g.name} className="color-row">{g.name && <small>{g.name}</small>}
          <div>{g.colors.map((c) => <button key={c} className="chip" aria-label={`${g.name} ${c}`} aria-pressed={c === value} style={{ background: palette === 'wood' ? `color-mix(in srgb, ${c} 100%, #c79a66)`.replace('100%', c === '#ffffff' ? '0%' : '75%') : c }} onClick={() => onPick(c)} />)}</div>
        </div>
      ))}
      <label className="custom"><input type="color" value={value || '#cccccc'} onChange={(e) => onPick(e.target.value)} /><span>Mix your own</span></label>
    </div>
  );
}

/** A number typed the way people say it. Applies on Enter or when leaving the field. */
function Size({ label, value, metric, onSet }: { label: string; value: number; metric: boolean; onSet: (m: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const done = () => { const m = text === null ? null : readLength(text, metric); setText(null); if (m !== null && Math.abs(m - value) > 1e-3) onSet(m); };
  return <label className="size"><span>{label}</span><input value={text ?? length(value, metric)} onFocus={(e) => { setText(length(value, metric)); e.target.select(); }} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(null); requestAnimationFrame(() => (document.activeElement as HTMLElement)?.blur()); } }} /></label>;
}

const ROOMS = ['Living room', 'Kitchen', 'Dining room', 'Bedroom', 'Bathroom', 'Hall', 'Study', 'Laundry', 'Garage', 'Library', 'Sunroom'];

function Inspector({ game, metric }: { game: Game; metric: boolean }) {
  const s = useEdit();
  const e = game.editor;
  const p = s.picked!;
  const l = e.level;
  let title = '';
  let body: ReactNode = null;
  let turn: string | null = null;
  if (p.kind === 'wall') {
    const w = l.walls[p.id];
    if (!w) return null;
    title = 'Wall';
    const now = isOpen(w) ? w.type : 'solid';
    const kinds: [WallType | 'solid', string][] = [['solid', 'Solid'], ['columns', 'Columns'], ['arches', 'Arches'], ['railing', 'Railing'], ['half', 'Low wall'], ...(s.level === 0 || now === 'open' ? [['open', 'Open edge'] as [WallType, string]] : [])];
    body = <><small className="faint">Kind of wall</small>
      <div className="segment wrap" role="group" aria-label="Kind of wall">{kinds.map(([t, n]) => <button key={t} aria-pressed={now === t} onClick={() => e.wallKind(p.id, t)}>{n}</button>)}</div>
      {WALL_STYLES[w.type] && <><small className="faint">Style</small><div className="segment wrap" role="group" aria-label="Style">{WALL_STYLES[w.type]!.map((t) => <button key={t.id} aria-pressed={(w.style ?? WALL_STYLES[w.type]![0]!.id) === t.id} onClick={() => e.wallStyle(p.id, t.id)}>{t.name}</button>)}</div></>}
      <Fact name="Length" value={length(dist(l.nodes[w.a]!, l.nodes[w.b]!), metric)} /><Size label="Thickness" value={w.thickness} metric={metric} onSet={(m) => e.edit('wall thickness', (x) => { x.walls[p.id]!.thickness = Math.max(0.08, Math.min(0.6, m)); })} /></>;
  } else if (p.kind === 'opening') {
    const f = findOpening(l, p.id);
    if (!f) return null;
    const o = f.opening;
    title = o.kind === 'window' ? 'Window' : o.kind === 'door' ? 'Door' : 'Open doorway';
    if (o.kind === 'door') turn = 'Flip';
    const change = (fn: (x: typeof o) => void, label: string) => e.edit(label, (x) => { const g = findOpening(x, p.id)!; fn(g.opening); });
    const resize = (width: number) => { const w = l.walls[f.wall]!; const v = Math.max(0.4, Math.min(8, width)); const at = fitOpening(l, w, o.offset + o.width / 2, v, o.id); if (at === null) return e.say('There is not enough wall for that'); change((x) => { x.width = v; x.offset = at; }, 'opening width'); };
    const top = l.wallHeight - 0.06;
    const within = e.space.inside.has(`${f.wall}left`) && e.space.inside.has(`${f.wall}right`);
    body = <>
      <Size label="Width" value={o.width} metric={metric} onSet={resize} />
      {!isOpen(l.walls[f.wall]!) && <Size label="Height" value={o.height} metric={metric} onSet={(m) => change((x) => { x.height = Math.max(0.3, Math.min(top - x.sill, m)); }, 'opening height')} />}
      {o.kind === 'window' && <Size label="Above floor" value={o.sill} metric={metric} onSet={(m) => change((x) => { x.sill = Math.max(0.02, Math.min(top - x.height, m)); }, 'sill height')} />}
      {o.style !== 'gap' && o.style !== 'slider' && o.style !== 'glazed' && <div className="pair">
        <button className="quiet" aria-pressed={o.top === 'round'} onClick={() => change((x) => { if (x.top) delete x.top; else x.top = 'round'; }, 'round top')}>Round top</button>
        {o.kind !== 'arch' && !within && <button className="quiet" aria-pressed={!!o.shutters} onClick={() => change((x) => { if (x.shutters) delete x.shutters; else x.shutters = true; }, 'shutters')}>Shutters</button>}
      </div>}
      {o.shutters && !within && <><small className="faint">Shutter color</small><Colors palette="paint" value={o.finishes.shutter?.color ?? '#4f6656'} onPick={(color) => change((x) => { x.finishes.shutter = { material: 'door-paint', color }; }, 'shutter color')} /></>}
      {o.kind === 'door' && <><small className="faint">Door color</small><Colors palette="paint" value={o.finishes.leaf?.color ?? '#efece4'} onPick={(color) => change((x) => { x.finishes.leaf = { material: 'door-paint', color }; }, 'door color')} /></>}
      {o.kind === 'window' && <><small className="faint">Frame color</small><Colors palette="paint" value={o.finishes.frame?.color ?? '#efece4'} onPick={(color) => change((x) => { x.finishes.frame = { material: 'trim-paint', color }; }, 'frame color')} /></>}
    </>;
  } else if (p.kind === 'room') {
    const r = e.rooms[p.id];
    const doc = r && e.roomDoc(l, p.id);
    if (!r || !doc) return null;
    title = 'Room';
    const out = e.space.outdoor[p.id]!;
    const roofed = covered(l, r, doc);
    const set = (fn: (x: RoomFinish) => void, label: string) => e.edit(label, (x) => { const d = e.roomDoc(x, p.id); if (d) fn(d); });
    const paint = (where: PaintWhere) => { const cur: Finish = where === 'floor' ? doc.floor : l.walls[r.edges[0]!.wall]![r.edges[0]!.side]; e.setTool('paint'); s.set({ where, finish: { ...cur }, whole: true }); };
    body = <>
      <label className="size"><span>Name</span><input list="room-names" key={doc.name + p.id} defaultValue={doc.name} onBlur={(x) => { const name = x.target.value.trim(); if (name && name !== doc.name) set((d) => { d.name = name; }, 'name a room'); }} onKeyDown={(x) => x.key === 'Enter' && x.currentTarget.blur()} /></label>
      <datalist id="room-names">{ROOMS.map((n) => <option key={n} value={n} />)}</datalist>
      <Fact name="Area" value={area(r.area, metric)} />
      {out && (!roofed || canOpen(l, p.id, e.space)) && <div className="segment" role="group" aria-label="Cover">{([true, false] as const).map((v) => <button key={String(v)} aria-pressed={roofed === v} onClick={() => roofed !== v && set((d) => { d.sky = !v; }, v ? 'cover a terrace' : 'open to the sky')}>{v ? 'Covered' : 'Open sky'}</button>)}</div>}
      <div className="pair"><button className="quiet" onClick={() => e.turnRoom(p.id)}>Turn</button><button className="quiet" onClick={() => e.copyRoom(p.id)}>Copy</button></div>
      <Furnishers key={p.id} game={game} room={p.id} outdoor={out} />
      <small className="faint">Style</small>
      <Looks value="" onPick={(id) => id && e.restyle(id, p.id)} />
      <div className="pair">{!out && <button className="quiet" onClick={() => paint('inside')}>Walls</button>}<button className="quiet" onClick={() => paint('floor')}>Floor</button></div>
      <button className="primary" onClick={() => game.walk()}>Step into this room</button>
    </>;
  } else if (p.kind === 'stair') {
    const st = l.stairs?.[p.id];
    if (!st) return null;
    title = 'Stairs';
    turn = 'Turn';
    body = <Size label="Width" value={st.width} metric={metric} onSet={(m) => e.widenStair(p.id, m)} />;
  } else if (p.kind === 'elevator') {
    const x = e.building.elevators?.[p.id];
    if (!x) return null;
    title = 'Elevator';
    turn = 'Turn';
    body = <><Fact name="Stops" value={`${e.building.levels.length} floors`} /><Size label="Width" value={x.width} metric={metric} onSet={(m) => e.sizeLift(p.id, { width: m })} /><Size label="Depth" value={x.depth} metric={metric} onSet={(m) => e.sizeLift(p.id, { depth: m })} /></>;
  } else if (p.kind === 'object') {
    const o = l.objects[p.id];
    if (!o) return null;
    title = game.itemName(o.item);
    turn = 'Turn';
    const says = o.text ?? ITEMS[o.item]?.text;
    body = <>{says !== undefined && <label className="size"><span>Says</span><input key={p.id + says} defaultValue={says} maxLength={24} onBlur={(x) => { const text = x.target.value.trim(); if (text && text !== says) e.letter(p.id, text); }} onKeyDown={(x) => { if (x.key === 'Enter') x.currentTarget.blur(); }} /></label>}<Parts key={p.id} game={game} id={p.id} item={o.item} finishes={o.finishes ?? {}} /><button className="quiet" onClick={() => e.duplicate()}>Make a copy</button></>;
  }
  return (
    <aside className="card side inspect" aria-label={title}>
      <header><h3>{title}</h3><button className="text" onClick={() => s.set({ picked: null })}>Done</button></header>
      {body}
      <div className="pair">{turn && <button className="quiet" onClick={() => e.rotate()}>{turn}</button>}<button className="quiet danger" onClick={() => e.remove(p)}>Remove</button></div>
    </aside>
  );
}
/** Fills the room with a ready-made set of furniture. */
function Furnishers({ game, room, outdoor }: { game: Game; room: number; outdoor: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>Furnish it for me</button>
    {open && <div className="segment wrap" role="group" aria-label="Furnish as">{PRESETS.filter((p) => !!p.edge === outdoor).map((p) => <button key={p.id} onClick={() => game.editor.furnishRoom(room, p.id)}>{p.name}</button>)}</div>}
  </>;
}
const Fact = ({ name, value }: { name: string; value: string }) => <div className="size"><span>{name}</span><b>{value}</b></div>;

function Floors({ game, metric }: { game: Game; metric: boolean }) {
  const s = useEdit();
  const e = game.editor;
  const b = e.building;
  const [open, setOpen] = useState(false);
  const [times, setTimes] = useState(1);
  const here = useRef<HTMLButtonElement>(null);
  useEffect(() => { here.current?.scrollIntoView({ block: 'nearest' }); }, [s.level, b.levels.length]);
  const roof = b.roofs.find((r) => !r.low);
  const lean = b.roofs.find((r) => r.low);
  const main = (label: string, fn: (r: Roof) => void) => e.editBuilding(label, (x) => { for (const r of x.roofs) if (!r.low) fn(r); });
  const lower = (type: 'none' | 'shed' | 'slab') => e.editBuilding('lower roofs', (x) => { const top = x.roofs.find((r) => !r.low)!; x.roofs = x.roofs.filter((r) => !r.low); if (type !== 'none') x.roofs.push({ ...structuredClone(top), id: 'low', low: true, type, pitch: Math.min(0.42, top.pitch) }); });
  const card = useRef<HTMLElement>(null);
  // The panel above keeps clear of this card however tall it gets.
  useEffect(() => {
    const o = new ResizeObserver(() => document.documentElement.style.setProperty('--floors', `${card.current?.offsetHeight ?? 150}px`));
    if (card.current) o.observe(card.current);
    return () => o.disconnect();
  }, []);
  const name = (i: number) => (i ? `Floor ${i + 1}` : 'Ground floor');
  return (
    <section ref={card} className="card floors" aria-label="Floors">
      <div className="stack">
        <button className="add" onClick={() => e.addFloor()}>Add a floor</button>
        {b.levels.map((l, i) => <button key={l.id} ref={s.level === i ? here : undefined} aria-pressed={s.level === i} onClick={() => e.setLevel(i)}>{name(i)}</button>).reverse()}
      </div>
      <div className="repeat">
        <button className="quiet" onClick={() => e.repeatFloor(times)}>Repeat this floor</button>
        <button className="quiet" aria-label="Fewer copies" disabled={times < 2} onClick={() => setTimes(times - 1)}>−</button>
        <output aria-label="Copies">{times}×</output>
        <button className="quiet" aria-label="More copies" disabled={times > 23} onClick={() => setTimes(times + 1)}>+</button>
      </div>
      <div className="pair">
        <button className="quiet" aria-pressed={s.tilted} onClick={() => e.setTilt(!s.tilted)}>{s.tilted ? 'Flat view' : 'Angled view'}</button>
        <button className="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>Roof & height</button>
      </div>
      {open && <div className="more">
        <Size label="Ceiling height" value={e.level.wallHeight} metric={metric} onSet={(m) => e.setWallHeight(Math.max(2.1, Math.min(7, m)))} />
        {roof && <>
          <div className="segment" role="group" aria-label="Roof shape">{([['gable', 'Gable'], ['hip', 'Hip'], ['flat', 'Flat'], ['slab', 'Modern']] as const).map(([t, n]) => <button key={t} aria-pressed={roof.type === t} onClick={() => main('roof shape', (r) => { r.type = t; if (t === 'slab') r.overhang = Math.max(0.7, r.overhang); })}>{n}</button>)}</div>
          {roof.type !== 'flat' && <Size label="Overhang" value={roof.overhang} metric={metric} onSet={(m) => main('roof overhang', (r) => { r.overhang = Math.max(0.1, Math.min(1.8, m)); })} />}
          {roof.type !== 'flat' && roof.type !== 'slab' && <>
            <label className="row"><span className="row-top"><span>Roof steepness</span><span className="faint">{Math.round((Math.atan(roof.pitch) * 180) / Math.PI)}°</span></span>
              <input type="range" min={0.15} max={1.2} step={0.05} defaultValue={roof.pitch} key={`p${roof.pitch}`} onPointerUp={(x) => { const v = Number(x.currentTarget.value); main('roof steepness', (r) => { r.pitch = v; }); }} onKeyUp={(x) => { const v = Number(x.currentTarget.value); main('roof steepness', (r) => { r.pitch = v; }); }} /></label>
            {roof.type === 'gable' && <button className="quiet" onClick={() => main('turn the roof', (r) => { r.ridge = r.ridge === 'x' ? 'z' : 'x'; })}>Turn the ridge</button>}
          </>}
          {b.levels.length > 1 && <><small className="faint">Roofs on lower floors</small><div className="segment" role="group" aria-label="Roofs on lower floors">{([['none', 'Flat'], ['shed', 'Sloped'], ['slab', 'Modern']] as const).map(([t, n]) => <button key={t} aria-pressed={(lean?.type ?? 'none') === t} onClick={() => lower(t)}>{n}</button>)}</div></>}
        </>}
        {b.levels.length > 1 && <button className="quiet danger" onClick={() => e.removeFloor()}>Remove {name(s.level).toLowerCase()}</button>}
      </div>}
    </section>
  );
}

export function Homes({ game }: { game: Game }) {
  const { home, set } = useUi();
  const [list, setList] = useState<Omit<HomeEntry, 'doc'>[] | null>(null);
  const [sure, setSure] = useState('');
  useUi((u) => u.town);
  const load = () => void homes.list().then(setList, () => setList([]));
  useEffect(load, []);
  return (
    <aside className="card side homes" aria-label="My homes">
      <header><h3>My homes</h3><button className="text" onClick={() => set({ panel: 'none' })}>Done</button></header>
      <label className="size"><span>This home</span><input defaultValue={home} maxLength={40} onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== home) game.rename(n); }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>
      <button className="quiet start" onClick={() => game.openMap()}><strong>{game.hood.town.name}</strong><small>See the whole neighborhood from above</small></button>
      {list?.filter((h) => h.id !== game.homeId && !h.made).map((h) => (
        <div key={h.id} className="saved"><button onClick={() => void game.visit(h.id)}><strong>{h.name}</strong><small>{game.hood.plotOf(h.id) ? 'On your street · ' : ''}{new Date(h.changed).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</small></button>
          <button className="text danger" onClick={() => { if (sure !== h.id) return setSure(h.id); void game.forget(h.id).then(load); }}>{sure === h.id ? 'Delete for good?' : 'Delete'}</button></div>
      ))}
      <h3>Start something new</h3>
      {Object.entries(TEMPLATES).map(([id, t]) => <button key={id} className="quiet start" onClick={() => void game.startNew(id)}><strong>{t.name}</strong><small>{t.note}</small></button>)}
    </aside>
  );
}
