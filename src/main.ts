import './style.css';
import { App } from './app';

const root = document.getElementById('app')!;
try {
  const app = new App(root);
  // Zugriff für die automatischen Browsertests
  (window as unknown as { __pv: App }).__pv = app;
} catch (e) {
  root.innerHTML = '<div class="modal"><div class="sheet"><h2>Das Spiel konnte nicht starten</h2><p>Dein Browser stellt keine 3D-Grafik (WebGL 2) bereit. Aktualisiere den Browser oder schalte die Hardwarebeschleunigung ein.</p></div></div>';
  console.error(e);
}
