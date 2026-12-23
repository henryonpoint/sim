import { create } from 'zustand';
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
  panel: 'none' | 'settings' | 'keys' | 'homes';
  hour: number;
  speed: number;
  room: string;
  home: string;
  touch: boolean;
  stats: Stats | null;
  settings: Settings;
  set: (p: Partial<UiState>) => void;
  setting: (p: Partial<Settings>) => void;
}

export const useUi = create<UiState>((set, get) => ({
  phase: 'loading', progress: 0, step: 'Getting ready', error: '', offline: false, prompt: '', locked: false, hidden: false, overlay: false,
  panel: 'none', hour: 9, speed: 0, room: '', home: '', touch: matchMedia('(pointer: coarse)').matches, stats: null, settings: loadSettings(),
  set: (p) => set(p),
  setting: (p) => {
    const settings = { ...get().settings, ...p };
    saveSettings(settings);
    set({ settings });
  },
}));
