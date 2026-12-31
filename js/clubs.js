// Sac de clubs : chaque joueur garde ses derniers coups par club
export const CLUBS = [
  ['D', 'Driver'], ['3W', 'Bois 3'], ['5W', 'Bois 5'], ['7W', 'Bois 7'],
  ['H', 'Hybride'], ['3H', 'Hybride 3'], ['4H', 'Hybride 4'], ['5H', 'Hybride 5'],
  ['3i', 'Fer 3'], ['4i', 'Fer 4'], ['5i', 'Fer 5'], ['6i', 'Fer 6'], ['7i', 'Fer 7'], ['8i', 'Fer 8'], ['9i', 'Fer 9'],
  ['PW', 'Pitch (PW)'], ['GW', 'Gap (GW)'], ['SW', 'Sand (SW)'], ['LW', 'Lob (LW)']
];
// Clubs déjà cochés pour un nouveau joueur
export const DEFAULT_BAG = ['D', '3W', 'H', '5i', '6i', '7i', '8i', '9i', 'PW', 'SW'];
export const MAX_BAG = 14; // limite des règles du golf (indication, non bloquante)

// Clubs du joueur ; sans choix enregistré, tous sont proposés
export const bagOf = player => (player.bag?.length ? CLUBS.filter(([id]) => player.bag.includes(id)) : CLUBS);
const inBag = player => c => !player.bag?.length || player.bag.includes(c.id);

const KEEP = 20;      // moyenne sur les 20 derniers coups
const MIN_SHOTS = 3;  // nombre de coups avant de conseiller un club

export function recordShot(player, club, shot) {
  const list = player.clubs[club] || [];
  player.clubs = { ...player.clubs, [club]: [...list, [shot.carry, shot.total, shot.side]].slice(-KEEP) };
}

export function clubStats(player) {
  return CLUBS.flatMap(([id, name]) => {
    const shots = player.clubs[id];
    if (!shots?.length) return [];
    const avg = f => shots.reduce((s, x) => s + f(x), 0) / shots.length;
    return [{
      id, name, count: shots.length, ready: shots.length >= MIN_SHOTS,
      carry: avg(s => s[0]), total: avg(s => s[1]), spread: avg(s => Math.abs(s[2]))
    }];
  });
}

export function suggestClub(player, dist) {
  const ready = clubStats(player).filter(c => c.ready).filter(inBag(player));
  if (!ready.length) return null;
  return ready.reduce((a, b) => (Math.abs(b.total - dist) < Math.abs(a.total - dist) ? b : a));
}

// Longueur du plus long club connu : sert à viser la bonne zone dans les doglegs
export function longestShot(player) {
  const ready = clubStats(player).filter(c => c.ready).filter(inBag(player));
  return ready.length ? Math.max(...ready.map(c => c.total)) : 180;
}
