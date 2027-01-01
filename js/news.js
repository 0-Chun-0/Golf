// Nouveautés affichées au démarrage après une mise à jour.
//
// POUR ANNONCER UNE MISE À JOUR : copier un bloc { ... }, le coller tout en haut de la liste,
// mettre un numéro "version" plus grand de 1, puis changer la date et les phrases.
// Chaque phrase est entre guillemets "..." et se termine par une virgule.
export const NEWS = [
  {
    version: 5,
    date: '1er janvier 2027',
    items: [
      "Trois nouveaux parcours américains : Poppy Hills, Spanish Bay et Spyglass Hill.",
    ],
  },
  {
    version: 4,
    date: '1er janvier 2027',
    items: [
      "Nouveaux parcours français : Chantilly, Fontainebleau, Les Bordes, Morfontaine et Ozoir-la-Ferrière.",
      "Nouveaux parcours américains : Augusta et Cypress Point.",
      "Les noms des parcours commencent par le pays : FR_, US_ ou SCO_ (Écosse).",
    ],
  },
  {
    version: 3,
    date: '1er janvier 2027',
    items: [
      "Cette fenêtre : les nouveautés s'affichent au démarrage après chaque mise à jour.",
      "Un message prévient quand une nouvelle version est disponible pendant que le jeu est ouvert.",
    ],
  },
  {
    version: 2,
    date: '1er janvier 2027',
    items: [
      "Historique des parties avec les records par parcours.",
      "Sauvegarde et restauration de l'historique, et export pour Excel.",
      "Confirmation avant d'effacer le score d'un trou déjà joué.",
    ],
  },
  {
    version: 1,
    date: '1er janvier 2027',
    items: [
      "Nouveaux parcours : Disney, Torcy et Parc du Tremblay.",
      "Lecture des chiffres Trackman sur une photo ou une capture d'écran.",
      "Clubs à cocher pour chaque joueur.",
      "Jeu installable sur le téléphone et jouable sans réseau.",
    ],
  },
];

export const VERSION = Math.max(...NEWS.map(n => n.version));
const KEY = 'golf3d_version_vue';

const escape = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function newsHtml(list) {
  return list.map(n => `<div class="section-title">Version ${n.version} · ${escape(n.date)}</div><ul>${n.items.map(i => `<li>${escape(i)}</li>`).join('')}</ul>`).join('');
}

// Nouveautés pas encore vues sur ce téléphone. Rien à la toute première ouverture du jeu.
export function unseenNews(hasPlayed) {
  let seen = null;
  try { seen = localStorage.getItem(KEY); } catch (e) { return []; }
  if (seen === null) return hasPlayed ? NEWS.filter(n => n.version === VERSION || n.version === VERSION - 1) : [];
  return NEWS.filter(n => n.version > Number(seen));
}

export function markSeen() {
  try { localStorage.setItem(KEY, String(VERSION)); } catch (e) {}
}

// Numéro de la version en ligne, ou null sans réseau
export async function onlineVersion() {
  try {
    const res = await fetch(new URL(import.meta.url).pathname + '?en-ligne=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return null;
    const found = [...(await res.text()).matchAll(/^\s*version:\s*(\d+)/gm)].map(m => Number(m[1]));
    return found.length ? Math.max(...found) : null;
  } catch (e) {
    return null;
  }
}
