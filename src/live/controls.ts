import type { Input } from './player';

export const DEFAULT_KEYS: Record<string, string> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', run: 'ShiftLeft', crouch: 'KeyC', jump: 'Space', use: 'KeyE', fly: 'KeyF', build: 'KeyB', view: 'KeyV', map: 'KeyM',
};

/** Keyboard, mouse and touch, turned into what the player wants to do. */
export class Controls {
  readonly keys = new Set<string>();
  bindings = { ...DEFAULT_KEYS };
  sensitivity = 1;
  onLook: (dx: number, dy: number) => void = () => {};
  onPress: (action: string) => void = () => {};
  onZoom: (steps: number) => void = () => {};
  onLock: (locked: boolean) => void = () => {};
  /** Off while something else owns the pointer, such as the plan. */
  active = true;
  /** Held buttons of the touch interface, at the wheel. */
  hand = false;
  hooting = false;
  get horn(): boolean { return this.hooting || this.keys.has('KeyH'); }
  /** Joystick from the touch interface. */
  stick = { x: 0, y: 0 };
  private drag: { id: number; x: number; y: number; moved: number; touch: boolean } | null = null;

  constructor(private readonly el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).closest?.('input,select,textarea') && e.code !== 'Escape') return;
      if ((e.code === 'Space' || e.code.startsWith('Arrow')) && (e.target as HTMLElement).closest?.('.panel.you')) return;
      if (e.repeat || e.ctrlKey || e.metaKey) return;
      this.keys.add(e.code);
      for (const [action, code] of Object.entries(this.bindings)) if (code === e.code) this.onPress(action);
      if (e.code === 'Backquote') this.onPress('overlay');
      if (e.code === 'KeyH') this.onPress('hide');
      if (e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => this.onLock(this.locked));
    el.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, touch: e.pointerType !== 'mouse' };
      if (e.pointerType === 'mouse' && this.locked) this.onPress('click');
    });
    addEventListener('pointermove', (e) => {
      const k = 0.0021 * this.sensitivity;
      if (this.locked) return this.onLook(e.movementX * k, e.movementY * k);
      if (this.drag?.id !== e.pointerId) return;
      const dx = e.clientX - this.drag.x;
      const dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      this.drag.moved += Math.abs(dx) + Math.abs(dy);
      const s = this.drag.touch ? 2.2 : 1.6;
      this.onLook(-dx * k * s, -dy * k * s);
    });
    addEventListener('pointerup', (e) => {
      if (this.drag?.id !== e.pointerId) return;
      const tap = this.drag.moved < 8;
      const touch = this.drag.touch;
      this.drag = null;
      if (tap && !touch && !this.locked) this.lock();
    });
    el.addEventListener('wheel', (e) => { if (this.active) { e.preventDefault(); this.onZoom(Math.sign(e.deltaY)); } }, { passive: false });
    addEventListener('pointercancel', () => (this.drag = null));
  }

  get locked(): boolean {
    return document.pointerLockElement === this.el;
  }

  free(): void { this.active = false; this.drag = null; if (this.locked) document.exitPointerLock(); }

  lock(): void {
    this.active = true;
    // Some embedded pages refuse this; dragging to look still works there.
    try { void (this.el.requestPointerLock() as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* drag to look */ }
  }

  read(): Input {
    const on = (a: string) => (this.keys.has(this.bindings[a]!) ? 1 : 0);
    const arrow = (c: string) => (this.keys.has(c) ? 1 : 0);
    return {
      forward: on('forward') + arrow('ArrowUp') - on('back') - arrow('ArrowDown') - this.stick.y,
      right: on('right') + arrow('ArrowRight') - on('left') - arrow('ArrowLeft') + this.stick.x,
      up: on('jump') - on('crouch'),
      run: this.keys.has(this.bindings.run!) || Math.hypot(this.stick.x, this.stick.y) > 0.95,
      crouch: !!on('crouch'),
      jump: !!on('jump'),
    };
  }
}
