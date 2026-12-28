import { useEffect, useRef, useState } from 'react';
import type { Game } from '../game';
import { anyone, become, choicesOf, dyes, type Dye, isDress, type Look, outfit, PICTURE_COLUMNS, PICTURES, PRINTS, SHAPES, type Slot, SWATCHES } from '../live/looks';
import { useUi } from './store';

type Tab = 'body' | 'face' | 'hair' | 'clothes' | 'extras';
const TABS: [Tab, string][] = [['body', 'Body'], ['face', 'Face'], ['hair', 'Hair'], ['clothes', 'Clothes'], ['extras', 'Extras']];
const DYES: Record<Dye, string> = { skin: 'Skin', hair: 'Hair color', tips: 'Ends', brows: 'Eyebrows', eyes: 'Eye color', lips: 'Lips', top: 'Color', top2: 'Second color', bottom: 'Color', bottom2: 'Belt and trim', shoes: 'Color', shoes2: 'Soles and socks', glasses: 'Glasses', hat: 'Color', hat2: 'Second color' };
const ROWS = Math.ceil(PICTURES.length / PICTURE_COLUMNS);

/** Everything about the player: body, face, hair, clothes, each in any color. What is chosen is worn at once. */
export function YouPanel({ game }: { game: Game }) {
  const set = useUi((s) => s.set), saved = useUi((s) => s.settings.me);
  const [tab, setTab] = useState<Tab>('body');
  const [me, setMe] = useState<Look>(game.look);
  // Clothes can also change elsewhere: at a wardrobe, say.
  useEffect(() => { if (saved && saved !== last.current) { last.current = saved; setMe(saved); } }, [saved]);
  const last = useRef<Look | null>(null), waiting = useRef(0);
  const wear = (next: Look) => {
    last.current = next;
    setMe(next);
    // While a slider moves there are more changes than pictures; only the latest is worth making.
    if (!waiting.current) waiting.current = requestAnimationFrame(() => { waiting.current = 0; game.become(last.current!); });
  };
  useEffect(() => { game.closeUp = tab === 'face' || tab === 'hair' || tab === 'extras'; return () => { game.closeUp = false; }; }, [tab, game]);
  const colors = dyes(me);

  const picks = (slot: Slot, title: string) => {
    const now = (me[slot] as string | null | undefined) ?? 'none';
    return (
      <section className="you-part" aria-label={title}>
        <h4>{title}</h4>
        <div className="you-grid">
          {choicesOf(slot, me.kind).map(({ id, name }) => {
            const at = PICTURES.findIndex((p) => p.kind === me.kind && p.slot === slot && p.id === id);
            return (
              <button key={id} aria-pressed={now === id} onClick={() => wear({ ...me, [slot]: id === 'none' ? null : id })}>
                <i style={{ backgroundImage: `url(${import.meta.env.BASE_URL}assets/portraits.webp)`, backgroundSize: `${PICTURE_COLUMNS * 100}% ${ROWS * 100}%`, backgroundPosition: `${((at % PICTURE_COLUMNS) / (PICTURE_COLUMNS - 1)) * 100}% ${(Math.floor(at / PICTURE_COLUMNS) / Math.max(1, ROWS - 1)) * 100}%` }} />
                <span>{name}</span>
              </button>
            );
          })}
        </div>
      </section>
    );
  };
  const dye = (key: Dye, title = DYES[key]) => (
    <div className="you-dye" role="group" aria-label={title}>
      <span>{title}</span>
      <div>
        {SWATCHES[key].map((c, i) => <button key={c} aria-label={`${title} ${i + 1} of ${SWATCHES[key].length}`} aria-pressed={colors[key] === c} style={{ background: c }} onClick={() => wear({ ...me, colors: { ...me.colors, [key]: c } })} />)}
        <label title="Any color"><input type="color" value={colors[key]} aria-label={`${title}: any color`} onChange={(e) => wear({ ...me, colors: { ...me.colors, [key]: e.target.value } })} /></label>
      </div>
    </div>
  );
  const print = (key: 'top' | 'bottom') => (
    <label className="row"><span className="row-top"><span>Pattern</span></span>
      <select value={me.prints?.[key] ?? 'plain'} onChange={(e) => wear({ ...me, prints: { ...me.prints, [key]: e.target.value as never } })}>{PRINTS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  );
  const slide = (title: string, low: string, high: string, value: number, change: (v: number) => void, [min, max] = [-1, 1]) => (
    <label key={title} className="you-slide"><span>{title}</span><input type="range" min={min} max={max} step={(max! - min!) / 40} value={value} aria-label={`${title}, from ${low} to ${high}`} onChange={(e) => change(Number(e.target.value))} /><small>{low}</small><small>{high}</small></label>
  );
  const dress = isDress(me.top);

  return (
    <aside className="card panel you" aria-label="You">
      <header><h3>You</h3>
        <button className="text" onClick={() => wear(anyone(Math.random))}>Surprise me</button>
        <button className="text" onClick={() => set({ panel: 'none' })}>Done</button></header>
      <div className="you-tabs" role="tablist">{TABS.map(([k, name]) => <button key={k} role="tab" aria-selected={tab === k} aria-controls="you-body" tabIndex={tab === k ? 0 : -1} onKeyDown={(e) => { const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!by) return; const i = (TABS.findIndex(([x]) => x === k) + by + TABS.length) % TABS.length; setTab(TABS[i]![0]); (e.currentTarget.parentElement!.children[i] as HTMLElement).focus(); }} onClick={() => setTab(k)}>{name}</button>)}</div>
      <div className="you-body" id="you-body" role="tabpanel" aria-label={TABS.find(([k]) => k === tab)![1]} key={tab}>
        {tab === 'body' && <>
          <div className="segment">{(['her', 'his'] as const).map((k) => <button key={k} aria-pressed={me.kind === k} onClick={() => me.kind !== k && wear(become(me, k))}>{k === 'her' ? 'Feminine' : 'Masculine'}</button>)}</div>
          {dye('skin')}
          {slide('Height', 'Shorter', 'Taller', me.tall ?? 1, (tall) => wear({ ...me, tall }), [0.9, 1.1])}
          {slide('Build', 'Slighter', 'Sturdier', me.build ?? 0, (build) => wear({ ...me, build }))}
        </>}
        {tab === 'face' && <>
          {picks('face', 'Start from')}
          {dye('eyes')}{dye('lips')}{dye('brows')}
          {SHAPES.map((s) => slide(s.name, s.low, s.high, me.shape?.[s.id] ?? 0, (v) => wear({ ...me, shape: { ...me.shape, [s.id]: v } })))}
          <button className="text" onClick={() => wear({ ...me, shape: {} })}>Undo the shaping</button>
        </>}
        {tab === 'hair' && <>{picks('back', 'Hairstyle')}{picks('fringe', 'Front')}{dye('hair')}{dye('tips')}<button className="text" onClick={() => wear({ ...me, colors: { ...me.colors, tips: undefined, brows: undefined } })}>One color all over</button></>}
        {tab === 'clothes' && <>
          <button className="quiet" onClick={() => { const { colors: c, ...o } = outfit(me.kind, Math.random); wear({ ...me, ...o, colors: { ...me.colors, ...c } }); }}>Another outfit</button>
          {picks('top', 'Tops and dresses')}{dye('top')}{dye('top2')}{print('top')}
          {!dress && <>{picks('bottom', 'Bottoms')}{dye('bottom')}{dye('bottom2')}{print('bottom')}</>}
          {picks('shoes', 'Shoes')}{dye('shoes')}{dye('shoes2')}
          <label className="check"><input type="checkbox" checked={me.socks !== false} onChange={(e) => wear({ ...me, socks: e.target.checked })} />Socks</label>
        </>}
        {tab === 'extras' && <>{picks('glasses', 'Glasses')}{!me.hat && dye('glasses', 'Frames')}{picks('hat', 'Hats')}{me.hat && <>{dye('hat')}{dye('hat2')}</>}{picks('earrings', 'Earrings')}</>}
      </div>
    </aside>
  );
}
