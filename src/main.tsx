import { createRoot } from 'react-dom/client';
import { GAME_NAME } from './config';
import { Game } from './game';
import { App } from './ui/App';
import { useUi } from './ui/store';
import './ui/style.css';

document.title = GAME_NAME;
const query = new URLSearchParams(location.search);
const canvas = document.querySelector('canvas')!;
const game = new Game(canvas, query);
createRoot(document.getElementById('app')!).render(<App game={game} />);

if (import.meta.env.DEV || query.has('debug')) (window as unknown as { game: Game }).game = game;

game.start().catch((e: unknown) => {
  console.error(e);
  (window as unknown as { __failed: boolean }).__failed = true;
  useUi.getState().set({ phase: 'failed', error: e instanceof Error ? e.message : String(e) });
});
