import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const ABOUT = 'PV-Simulator ist ein 3D-Spiel im Browser. Man baut auf vier Häusern Gerüst, Dachhaken, Schienen, Module und Elektrik Teil für Teil selbst und bekommt am Ende eine Abnahme mit Sternen. Handwerkssimulator, Photovoltaik, Solaranlage, First-Person.';
const about: Plugin = {
  name: 'vorschau-beschreibung',
  transformIndexHtml: (html) => html.replace('</title>', `</title>\n<meta name="claude:search" content="${ABOUT}">`),
};

// Relativer Basispfad, damit das Spiel unter https://<name>.github.io/<repo>/ läuft.
// `npm run build:single` erzeugt zusätzlich eine einzelne HTML-Datei in dist-single/.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [viteSingleFile(), about] : [],
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist', chunkSizeWarningLimit: 1200 },
}));
