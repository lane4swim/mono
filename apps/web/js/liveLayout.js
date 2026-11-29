// Vollbild-Layout für Wettkampf- und Trainingsmodus: blendet die
// Navigation (Seitenleiste am Desktop, untere Leiste mobil) aus, damit die
// Zeit-Schaltflächen am Beckenrand mehr Platz bekommen. Gleiches Muster
// wie wakeLock.js: die Live-Renderer schalten es ein, shell.js:
// renderRoute() schaltet es bei JEDEM Routenwechsel wieder aus — der
// nächste Live-Render (z. B. nächster Lauf/Tag) schaltet es erneut ein.
const CLASS_NAME = 'live-layout';

export function enterLiveLayout() {
  if (typeof document !== 'undefined') document.body.classList.add(CLASS_NAME);
}

export function exitLiveLayout() {
  if (typeof document !== 'undefined') document.body.classList.remove(CLASS_NAME);
}
