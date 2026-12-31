// Règles du jeu et chiffres à ajuster
export const CHIP_ZONE = 20;     // hors du green, à cette distance ou moins : petit jeu
export const CHIP_TARGET = 40;   // cible du coup de rattrapage (m)
export const CHIP_GOOD = 4;      // écart à la cible : chip réussi
export const CHIP_OK = 10;       // écart à la cible : chip moyen

// Petit jeu : { chips, putts } ajoutés. error = écart à la cible, ou null pour la règle simple
export function chipResult(zone, error = null) {
  const extra = zone === 'bunker' ? 1 : 0;
  if (error === null) return { chips: 1 + extra, putts: 2 };
  if (error < CHIP_GOOD) return { chips: 1 + extra, putts: 1 };
  if (error <= CHIP_OK) return { chips: 1 + extra, putts: 2 };
  return { chips: 2 + extra, putts: 2 };
}

// Écart entre l'arrêt de la balle Trackman et la cible
export function chipError(shot) {
  return Math.hypot(shot.total - CHIP_TARGET, shot.side);
}

// Match-play : seulement à deux joueurs. Renvoie null s'il n'y a rien à afficher.
export function matchStatus(players, holeKeys) {
  if (players.length !== 2) return null;
  const [a, b] = players;
  let up = 0, played = 0;
  for (const k of holeKeys) {
    const sa = a.scoresByHole[k], sb = b.scoresByHole[k];
    if (sa === undefined || sb === undefined) continue;
    played++;
    up += Math.sign(sb - sa);
    const left = holeKeys.length - played;
    if (Math.abs(up) > left) {
      const name = (up > 0 ? a : b).name;
      return left ? `${name} gagne le match ${Math.abs(up)} & ${left}` : `${name} gagne le match, ${Math.abs(up)} up`;
    }
  }
  if (!played) return null;
  const left = holeKeys.length - played;
  if (!left) return 'Match nul';
  const rest = `${left} trou${left > 1 ? 's' : ''} à jouer`;
  return up === 0 ? `Égalité, ${rest}` : `${(up > 0 ? a : b).name} ${Math.abs(up)} up, ${rest}`;
}

export function rulesHtml({ autoPutts, chipShot }) {
  const table = rows => `<table class="scorecard rules-table"><tbody>${rows.map(r => `<tr><td>${r[0]}</td><td><b>${r[1]}</b></td></tr>`).join('')}</tbody></table>`;
  const cost = (zone, err) => { const r = chipResult(zone, err); return '+' + (r.chips + (autoPutts ? r.putts : 0)); };
  const good = 0, ok = CHIP_OK, far = CHIP_OK + 1;
  const chip = chipShot
    ? `<p>Balle hors du green à ${CHIP_ZONE} m ou moins du drapeau : joue un <b>coup de rattrapage</b> vers une cible à <b>${CHIP_TARGET} m</b>. L'écart entre l'arrêt de ta balle et la cible donne les coups ajoutés.</p>
       <table class="scorecard rules-table"><thead><tr><th>Écart à la cible</th><th>Herbe</th><th>Bunker</th></tr></thead><tbody>
       <tr><td>Moins de ${CHIP_GOOD} m</td><td><b>${cost('rough', good)}</b></td><td><b>${cost('bunker', good)}</b></td></tr>
       <tr><td>De ${CHIP_GOOD} à ${CHIP_OK} m</td><td><b>${cost('rough', ok)}</b></td><td><b>${cost('bunker', ok)}</b></td></tr>
       <tr><td>Plus de ${CHIP_OK} m</td><td><b>${cost('rough', far)}</b></td><td><b>${cost('bunker', far)}</b></td></tr></tbody></table>
       <p>Ces coups comprennent le rattrapage${autoPutts ? ' et les putts' : ''}. Le trou est ensuite terminé.</p>`
    : `<p>Balle hors du green à ${CHIP_ZONE} m ou moins du drapeau : le trou se termine, sans coup à jouer.</p>
       ${table([['Fairway ou rough', cost('rough', null)], ['Bunker', cost('bunker', null)]])}`;
  return `
    <div class="section-title">Ordre de jeu</div>
    <p>Au départ, celui qui a l'honneur commence. Ensuite, le plus loin du drapeau joue.</p>
    <div class="section-title">Sur le green</div>
    ${autoPutts
      ? `<p>Le trou se termine et les putts s'ajoutent selon la distance au drapeau.</p>${table([["Jusqu'à 3 m", '+1'], ["Jusqu'à 15 m", '+2'], ['Plus de 15 m', '+3']])}`
      : '<p>Le trou se termine, sans putt ajouté (option coupée).</p>'}
    <div class="section-title">Petit jeu</div>
    ${chip}
    <div class="section-title">Pénalités et arbres</div>
    <p>Eau ou hors-limites : +1 et tu rejoues du même endroit. Un arbre arrête la balle, sans pénalité.</p>
    <div class="section-title">Match-play (à deux)</div>
    <p>Le plus petit score gagne le trou. « 2 up » veut dire deux trous d'avance. Le match est gagné quand l'avance dépasse le nombre de trous restants.</p>
    <p>Cartes des parcours : © les contributeurs d'OpenStreetMap.</p>`;
}
