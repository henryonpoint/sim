import { create } from 'zustand';
import type { CarKind } from '../life/traffic';
import { loadSettings, saveSettings, type Settings } from '../storage/settings';

export interface Stats {
  fps: number;
  ms: number;
  gpu: number | null;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  memory: number | null;
  backend: string;
  quality: string;
  pixels: string;
  light: string;
  position: string;
}

interface UiState {
  phase: 'loading' | 'ready' | 'playing' | 'failed';
  progress: number;
  step: string;
  error: string;
  /** The start failed for lack of a connection. */
  offline: boolean;
  prompt: string;
  locked: boolean;
  hidden: boolean;
  overlay: boolean;
  panel: 'none' | 'settings' | 'keys' | 'homes' | 'car' | 'you';
  hour: number;
  speed: number;
  room: string;
  /** The panel of the elevator the player stands in. Floors count from 0. */
  lift: { floors: number; at: number; to: number | null; pick: number } | null;
  /** The car the player drives, and its speed in meters per second. */
  drive: { kind: CarKind; color: string; speed: number; back: boolean } | null;
  home: string;
  /** The neighborhood from above. */
  map: boolean;
  /** On the way to another home. */
  moving: string;
  /** Goes up whenever a home on the street changes. */
  town: number;
  touch: boolean;
  stats: Stats | null;
  settings: Settings;
  set: (p: Partial<UiState>) => void;
  setting: (p: Partial<Settings>) => void;
}

export const useUi = create<UiState>((set, get) => ({
  phase: 'loading', progress: 0, step: 'Getting ready', error: '', offline: false, prompt: '', locked: false, hidden: false, overlay: false,
  panel: 'none', hour: 9, speed: 0, room: '', lift: null, drive: null, home: '', map: false, moving: '', town: 0, touch: matchMedia('(pointer: coarse)').matches, stats: null, settings: loadSettings(),
  set: (p) => set(p),
  setting: (p) => {
    const settings = { ...get().settings, ...p };
    saveSettings(settings);
    set({ settings });
  },
}));
