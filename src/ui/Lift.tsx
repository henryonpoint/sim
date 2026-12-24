import { useEffect, useRef } from 'react';
import type { Game } from '../game';
import { useUi } from './store';

/** The buttons in an elevator. Works with the mouse, a finger, the wheel, and the keyboard: type a number or use the arrows, then E. */
export function LiftPanel({ game }: { game: Game }) {
  const lift = useUi((u) => u.lift)!;
  const touch = useUi((u) => u.touch);
  const typed = useRef({ text: '', at: 0 });
  const chosen = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const now = useUi.getState().lift;
      if (!now || now.to !== null || (e.target as HTMLElement).closest?.('input,select,textarea')) return;
      const step = e.code === 'ArrowUp' ? 1 : e.code === 'ArrowDown' ? -1 : 0;
      if (step) game.chooseFloor(now.pick + step);
      else if (e.code === 'Enter') game.chooseFloor(now.pick, true);
      else if (/^\d$/.test(e.key)) {
        const t = typed.current;
        // Digits typed close together make one number.
        t.text = performance.now() - t.at < 1200 ? t.text + e.key : e.key;
        if (Number(t.text) > now.floors) t.text = e.key;
        t.at = performance.now();
        if (Number(t.text) > 0 && Number(t.text) <= now.floors) game.chooseFloor(Number(t.text) - 1);
      } else return;
      // The arrows choose here; they must not walk the player into the wall as well.
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [game]);
  useEffect(() => { chosen.current?.scrollIntoView({ block: 'nearest' }); }, [lift.pick]);
  const going = lift.to !== null;
  return (
    <section className="card lift" aria-label="Elevator">
      <header><strong>{lift.at + 1}</strong><span>{going ? `Going to ${lift.to! + 1}` : 'Choose a floor'}</span></header>
      <div className="lift-floors" style={{ gridTemplateColumns: `repeat(${lift.floors > 12 ? 4 : lift.floors > 5 ? 3 : 2}, minmax(0, 1fr))` }}>
        {Array.from({ length: lift.floors }, (_, i) => lift.floors - 1 - i).map((i) => (
          <button key={i} ref={i === lift.pick ? chosen : undefined} disabled={going} aria-label={`Floor ${i + 1}`} aria-pressed={i === (going ? lift.to : lift.pick)} data-here={i === lift.at || undefined} onClick={(e) => { e.currentTarget.blur(); game.chooseFloor(i, true); }}>{i + 1}</button>
        ))}
      </div>
      {!touch && !going && <p className="faint">Type a number or use the arrows, then <kbd>E</kbd></p>}
    </section>
  );
}
