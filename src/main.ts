import './ui/style.css';
import { Game } from './game/game.ts';

const ui = document.getElementById('ui')!; const game = new Game(document.getElementById('view') as HTMLCanvasElement, ui);
(window as any).__game = game;
game.load().then(() => {
  let auto: string | null = new URLSearchParams(location.search).get('auto'); try { auto ??= sessionStorage.getItem('sod-autostart'); sessionStorage.removeItem('sod-autostart'); } catch { /* private mode */ }
  if (auto === 'shift' || auto === 'free' || auto === 'rampage') game.start(auto); (window as any).__ready = true;
}).catch(e => {
  console.error(e?.stack ?? e); (window as any).__error = String(e?.stack ?? e);
  ui.innerHTML = '<p style="font:16px/1.5 system-ui;color:#f3e3b8;padding:3rem;max-width:40rem">The game could not start. It needs a browser with WebGL 2 and hardware acceleration (current Chrome, Edge or Firefox).<br><br><code></code></p>'; ui.querySelector('code')!.textContent = String(e?.message ?? e);
});
