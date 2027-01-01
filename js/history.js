// Historique des parties, gardé dans le téléphone
import { matchStatus } from './rules.js';
import { escapeHtml } from './players.js';
import { COURSES } from './catalog.js';

const KEY = 'golf3d_history_v1';
const MAX_ROUNDS = 400;

const int = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);

// À garder après « int », utilisé par clean()
let rounds = [];
try { rounds = clean(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) { console.error('Historique illisible', e); }

// Ne garde que des parties bien formées (fichier restauré abîmé ou modifié)
function clean(list) {
  if (!Array.isArray(list)) return [];
  return list.flatMap(r => {
    if (!r || typeof r.id !== 'string' || !Array.isArray(r.holes) || !Array.isArray(r.players)) return [];
    if (!Number.isFinite(r.start) || !r.holes.length || r.holes.length > 36 || !r.players.length) return [];
    return [{
      id: r.id.slice(0, 40),
      start: r.start,
      updated: Number.isFinite(r.updated) ? r.updated : r.start,
      courseId: String(r.courseId ?? '').slice(0, 200),
      label: String(r.label ?? 'Parcours').slice(0, 80),
      holes: r.holes.map((h, i) => ({ ref: int(h?.ref, 99) ?? i + 1, par: int(h?.par, 9) ?? 0 })),
      players: r.players.slice(0, 12).map(p => ({
        name: String(p?.name ?? 'Joueur').slice(0, 18),
        scores: r.holes.map((_, i) => int(p?.scores?.[i], 99))
      }))
    }];
  });
}

function store() {
  rounds.sort((a, b) => b.start - a.start);
  rounds.length = Math.min(rounds.length, MAX_ROUNDS);
  try {
    localStorage.setItem(KEY, JSON.stringify(rounds));
    return true;
  } catch (e) {
    return false;
  }
}

// Crée ou met à jour la partie en cours ; renvoie son identifiant
export function saveRound(id, { courseId, label, holes, players }) {
  const old = rounds.find(r => r.id === id);
  const data = { courseId, label, holes, players };
  if (old) {
    if (JSON.stringify([old.holes, old.players]) === JSON.stringify([holes, players])) return id;
    Object.assign(old, data, { updated: Date.now() });
  } else {
    id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    rounds.push({ id, start: Date.now(), updated: Date.now(), ...data });
  }
  store();
  return id;
}

export function removeRound(id) {
  rounds = rounds.filter(r => r.id !== id);
  store();
}

// Nom actuel du parcours, même s'il a été renommé depuis la partie
const courseName = r => COURSES.find(c => c.id === r.courseId)?.label || r.label;

// ---------- Calculs ----------
const played = p => p.scores.filter(s => s !== null).length;
const isFull = (r, p) => played(p) === r.holes.length;

function total(r, p) {
  let strokes = 0, par = 0;
  p.scores.forEach((s, i) => { if (s !== null) { strokes += s; par += r.holes[i].par; } });
  const d = strokes - par;
  return { strokes, diff: d === 0 ? 'par' : d > 0 ? `+${d}` : String(d) };
}

function match(r) {
  const keys = r.holes.map((_, i) => String(i));
  return matchStatus(r.players.map(p => ({
    name: p.name,
    scoresByHole: Object.fromEntries(p.scores.flatMap((s, i) => (s === null ? [] : [[String(i), s]])))
  })), keys);
}

const day = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

// Meilleur score par parcours et par joueur, sur les parcours terminés
function records() {
  const best = new Map();
  for (const r of rounds) for (const p of r.players) {
    if (!isFull(r, p)) continue;
    const k = `${r.courseId}|${p.name.toLowerCase()}`, t = total(r, p);
    const b = best.get(k);
    if (!b) best.set(k, { label: courseName(r), name: p.name, ...t, start: r.start, count: 1 });
    else {
      b.count++;
      if (t.strokes < b.strokes) Object.assign(b, t, { start: r.start });
    }
  }
  return [...best.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr') || a.strokes - b.strokes);
}

// ---------- Affichage ----------
export function historyHtml(openIds = new Set()) {
  if (!rounds.length) return '<p>Aucune partie pour le moment. Elles s\'enregistrent toutes seules dès le premier trou terminé.</p>';
  const rec = records();
  const best = rec.length
    ? `<div class="scorecard-wrap"><table class="scorecard"><thead><tr><th>Parcours</th><th>Joueur</th><th>Record</th><th>Parties</th></tr></thead><tbody>${rec.map(b =>
      `<tr><td>${escapeHtml(b.label)}</td><td>${escapeHtml(b.name)}</td><td><b>${b.strokes}</b> (${b.diff})</td><td>${b.count}</td></tr>`).join('')}</tbody></table></div>`
    : '<p>Termine un parcours complet pour voir tes records.</p>';
  const list = rounds.map(r => {
    const done = Math.max(...r.players.map(played));
    const m = match(r);
    return `<details class="round" data-id="${escapeHtml(r.id)}" ${openIds.has(r.id) ? 'open' : ''}>
      <summary>
        <span><b>${escapeHtml(courseName(r))}</b><small>${day(r.start)} · ${done}/${r.holes.length} trous</small></span>
        <span class="round-scores">${r.players.map(p => { const t = total(r, p); return played(p) ? `${escapeHtml(p.name)} <b>${t.strokes}</b> (${t.diff})` : `${escapeHtml(p.name)} –`; }).join('<br>')}</span>
      </summary>
      ${m ? `<div class="match-status">${escapeHtml(m)}</div>` : ''}
      <div class="scorecard-wrap"><table class="scorecard"><thead><tr><th>Trou</th>${r.players.map(p => `<th>${escapeHtml(p.name)}</th>`).join('')}</tr></thead><tbody>${r.holes.map((h, i) =>
        r.players.every(p => p.scores[i] === null) ? '' : `<tr><td>${h.ref} · P${h.par}</td>${r.players.map(p => `<td>${p.scores[i] ?? '–'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <button class="btn-small btn-danger" data-remove="${escapeHtml(r.id)}">Supprimer cette partie</button>
    </details>`;
  }).join('');
  return `<div class="section-title">Records (parcours terminés)</div>${best}<div class="section-title">Parties</div>${list}`;
}

export const roundCount = () => rounds.length;

// ---------- Export et restauration ----------
const stamp = () => new Date().toLocaleDateString('sv-SE');

export function backupFile() {
  return new File([JSON.stringify({ app: 'golf3d', version: 1, rounds })], `golf3d-historique-${stamp()}.json`, { type: 'application/json' });
}

export function csvFile() {
  // Un nom commençant par = + - @ serait pris pour une formule par Excel
  const cell = v => `"${String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
  const rows = [['Date', 'Parcours', 'Trou', 'Par', 'Joueur', 'Coups'].map(cell).join(';')];
  for (const r of rounds) for (const p of r.players) p.scores.forEach((s, i) => {
    if (s !== null) rows.push([cell(new Date(r.start).toLocaleDateString('fr-FR')), cell(courseName(r)), r.holes[i].ref, r.holes[i].par, cell(p.name), s].join(';'));
  });
  return new File(['\ufeff' + rows.join('\r\n')], `golf3d-scores-${stamp()}.csv`, { type: 'text/csv' });
}

// Ajoute les parties du fichier à celles du téléphone, sans doublon
export function restore(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { return null; }
  if (data?.app !== 'golf3d') return null;
  let added = 0;
  for (const r of clean(data.rounds)) {
    const i = rounds.findIndex(x => x.id === r.id);
    if (i < 0) { rounds.push(r); added++; } else if (r.updated > rounds[i].updated) { rounds[i] = r; added++; }
  }
  return store() ? added : null;
}
