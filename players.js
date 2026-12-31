import * as THREE from 'three';
import { makeNameSprite } from './textures.js';
import { BALL_RADIUS } from './courses.js';
import { clubStats } from './clubs.js';
import { matchStatus } from './rules.js';

export const PLAYER_PALETTE = [
  '#ffffff', '#38bdf8', '#fb7185', '#fbbf24',
  '#c084fc', '#fb923c', '#2dd4bf', '#f43f5e'
];

const STORAGE_KEY = 'golf3d_players_v1';

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
}

export class PlayerManager {
  constructor(ballGroup) {
    this.ballGroup = ballGroup;
    this.ballGeoShared = new THREE.SphereGeometry(BALL_RADIUS, 20, 20);
    this.nextId = 1;
    this.players = [];
    this.activeIdx = 0;
    this.honorOrder = [];
  }

  // État complet de la partie (joueurs, positions, scores), relisible après rechargement
  serialize() {
    return {
      players: this.players.map(p => ({
        name: p.name, color: p.color,
        pos: [p.pos.x, p.pos.y, p.pos.z],
        zone: p.zone, strokes: p.strokes, finished: p.finished,
        scoresByHole: { ...p.scoresByHole },
        clubs: p.clubs,
        bag: p.bag
      })),
      activeIdx: this.activeIdx,
      honor: this.honorOrder.map(id => this.players.findIndex(p => p.id === id)).filter(i => i >= 0)
    };
  }

  // Applique un état aux joueurs existants (même ordre que dans serialize)
  applyState(state) {
    state.players.forEach((s, i) => {
      const p = this.players[i];
      if (!p) return;
      p.pos.set(...s.pos);
      p.zone = s.zone;
      p.strokes = s.strokes;
      p.finished = s.finished;
      p.scoresByHole = { ...s.scoresByHole };
      p.clubs = s.clubs || {};
    });
    this.activeIdx = state.activeIdx;
    this.honorOrder = state.honor.map(i => this.players[i]?.id).filter(id => id !== undefined);
  }

  createObject(name, color, startVec = new THREE.Vector3(0, BALL_RADIUS, 0)) {
    const id = this.nextId++;
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.05 });
    const mesh = new THREE.Mesh(this.ballGeoShared, mat);
    mesh.castShadow = true;
    this.ballGroup.add(mesh);

    const label = makeNameSprite(name, color);
    this.ballGroup.add(label);

    return {
      id,
      name,
      color,
      pos: startVec.clone(),
      zone: 'tee',
      strokes: 0,
      finished: false,
      scoresByHole: {},
      clubs: {},
      bag: null, // identifiants des clubs du sac (null = tous)
      mesh,
      label
    };
  }

  refreshVisual(p) {
    p.mesh.material.color.set(p.color);
    if (p.label) {
      this.ballGroup.remove(p.label);
      if (p.label.material.map) p.label.material.map.dispose();
      p.label.material.dispose();
    }
    p.label = makeNameSprite(p.name, p.color);
    this.ballGroup.add(p.label);
  }

  disposeVisual(p) {
    if (p.mesh) {
      this.ballGroup.remove(p.mesh);
      p.mesh.material.dispose();
    }
    if (p.label) {
      this.ballGroup.remove(p.label);
      if (p.label.material.map) p.label.material.map.dispose();
      p.label.material.dispose();
    }
  }

  init(savedPlayers = null) {
    let saved = savedPlayers;
    if (!saved) try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length > 0) saved = arr;
      }
    } catch (e) {}

    if (saved) {
      saved.forEach((s, idx) => {
        const name = String(s.name || `Joueur ${idx + 1}`).trim().slice(0, 18) || `Joueur ${idx + 1}`;
        const color = /^#[0-9a-fA-F]{6}$/.test(s.color) ? s.color : PLAYER_PALETTE[idx % PLAYER_PALETTE.length];
        const p = this.createObject(name, color);
        if (Array.isArray(s.bag)) p.bag = s.bag.filter(id => typeof id === 'string');
        this.players.push(p);
      });
    } else {
      this.players.push(this.createObject('Joueur 1', PLAYER_PALETTE[0]));
    }
    this.honorOrder = this.players.map(p => p.id);
    this.activeIdx = 0;
  }

  getActive() {
    if (!this.players.length) return null;
    if (this.activeIdx < 0 || this.activeIdx >= this.players.length) this.activeIdx = 0;
    return this.players[this.activeIdx];
  }

  distToFlag(pos, hole) {
    if (!hole) return 0;
    return Math.hypot(hole.end.x - pos.x, hole.end.z - pos.z);
  }

  resetForHole(hole, holeKey, startY) {
    this.players.forEach(p => {
      p.pos.set(hole.start.x, startY, hole.start.z);
      p.zone = 'tee';
      p.strokes = 0;
      p.finished = false;
      delete p.scoresByHole[holeKey];
    });
    const next = this.pickNextIndex(hole);
    this.activeIdx = next === -1 ? 0 : next;
  }

  pickNextIndex(hole) {
    const unfinished = [];
    this.players.forEach((p, idx) => {
      if (!p.finished) unfinished.push({ p, idx, d: this.distToFlag(p.pos, hole) });
    });
    if (!unfinished.length) return -1;

    const maxD = Math.max(...unfinished.map(u => u.d));
    const candidates = unfinished.filter(u => u.d >= maxD - 0.5);

    candidates.sort((a, b) => {
      if ((a.p.strokes === 0) !== (b.p.strokes === 0)) return a.p.strokes === 0 ? -1 : 1;
      const ia = this.honorOrder.indexOf(a.p.id);
      const ib = this.honorOrder.indexOf(b.p.id);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
    return candidates[0].idx;
  }

  addPlayer(rawName, bag, hole, startY) {
    const name = rawName.trim() || `Joueur ${this.players.length + 1}`;
    const used = new Set(this.players.map(p => p.color));
    const color = PLAYER_PALETTE.find(c => !used.has(c)) || PLAYER_PALETTE[this.players.length % PLAYER_PALETTE.length];
    const startVec = hole ? new THREE.Vector3(hole.start.x, startY, hole.start.z) : new THREE.Vector3(0, BALL_RADIUS, 0);
    const p = this.createObject(name.slice(0, 18), color, startVec);
    p.bag = bag;
    this.players.push(p);
    this.honorOrder.push(p.id);
    return p;
  }

  updateHonorFromHole(holeKey) {
    this.honorOrder = [...this.players]
      .sort((a, b) => (a.scoresByHole[holeKey] ?? a.strokes) - (b.scoresByHole[holeKey] ?? b.strokes))
      .map(p => p.id);
  }

  syncVisuals(hole, baseAngle, haloMesh, haloMat, isMoving) {
    const active = this.getActive();
    const holeActive = !!hole;

    const rx = Math.cos(baseAngle), rz = Math.sin(baseAngle);
    const bx = -Math.sin(baseAngle), bz = Math.cos(baseAngle);
    let waitSlot = 0;

    this.players.forEach((p, idx) => {
      if (!holeActive || p.finished) {
        p.mesh.visible = false;
        p.label.visible = false;
        return;
      }
      p.mesh.visible = true;

      if (idx === this.activeIdx) {
        p.mesh.position.copy(p.pos);
        p.label.visible = false;
      } else if (p.strokes === 0) {
        const back = 2.6 + Math.floor(waitSlot / 3) * 1.4;
        const side = ((waitSlot % 3) - 1) * 1.9;
        p.mesh.position.set(
          hole.start.x + bx * back + rx * side,
          p.pos.y,
          hole.start.z + bz * back + rz * side
        );
        p.label.visible = false;
        waitSlot++;
      } else {
        p.mesh.position.copy(p.pos);
        p.label.position.set(p.pos.x, p.pos.y + 3.2, p.pos.z);
        p.label.visible = true;
      }
    });

    if (active && holeActive && !active.finished && !isMoving) {
      haloMesh.visible = true;
      haloMesh.position.set(
        active.mesh.position.x,
        active.mesh.position.y - BALL_RADIUS + 0.06,
        active.mesh.position.z
      );
      haloMat.color.set(active.color === '#ffffff' ? '#fde047' : active.color);
    } else {
      haloMesh.visible = false;
    }
  }

  renderHud(hole, onSelectPlayer) {
    document.getElementById('btn-players').textContent = `👥 Joueurs (${this.players.length})`;

    const hud = document.getElementById('players-hud');
    if (this.players.length <= 1) {
      hud.innerHTML = '';
    } else {
      hud.innerHTML = this.players.map((p, idx) => {
        const isAct = idx === this.activeIdx && !p.finished;
        const d = Math.round(this.distToFlag(p.pos, hole));
        const info = p.finished ? `✓ ${p.strokes}` : `${p.strokes} c · ${d}m`;
        return `<div class="player-chip ${isAct ? 'active' : ''} ${p.finished ? 'finished' : ''}" data-idx="${idx}">
          <span class="p-dot" style="background:${p.color}"></span>
          <span>${escapeHtml(p.name)}</span>
          <span class="p-meta">${info}</span>
        </div>`;
      }).join('');
      hud.querySelectorAll('.player-chip').forEach(el => {
        el.addEventListener('click', () => onSelectPlayer(parseInt(el.dataset.idx, 10)));
      });
    }

    const active = this.getActive();
    if (active) {
      document.getElementById('strokes').textContent = active.strokes;
      document.getElementById('turn-dot').style.background = active.color;
      document.getElementById('turn-text').textContent = active.finished
        ? `${active.name} · Terminé (${active.strokes})`
        : `${active.name} · Coup #${active.strokes + 1}`;
      document.getElementById('dist-flag').textContent = active.finished ? '0' : Math.round(this.distToFlag(active.pos, hole));

    }
  }

  renderModal(hole, holes, courseUrl, holeIdx, callbacks) {
    const listEl = document.getElementById('players-list');
    listEl.innerHTML = this.players.map((p, idx) => {
      const isAct = idx === this.activeIdx && !p.finished;
      const d = Math.round(this.distToFlag(p.pos, hole));
      const info = p.finished
        ? `Rentré (${p.strokes} c)`
        : p.strokes === 0
          ? 'Au départ'
          : `${p.strokes} c · ${d} m`;
      return `<div class="player-row ${isAct ? 'active-row' : ''}">
        <button class="color-btn" data-color="${idx}" title="Changer la couleur" style="background:${p.color}"></button>
        <span class="player-row-name">${escapeHtml(p.name)}</span>
        <span class="player-row-info">${info}</span>
        <button class="btn-small" data-edit="${idx}">Clubs</button>
        ${!p.finished ? `<button class="btn-small" data-play="${idx}">Jouer</button>` : ''}
        <button class="btn-del" data-del="${idx}" ${this.players.length <= 1 || callbacks.isBusy() ? 'disabled' : ''}>✕</button>
      </div>`;
    }).join('');

    listEl.querySelectorAll('[data-color]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.dataset.color, 10);
        const p = this.players[i];
        const curIdx = PLAYER_PALETTE.indexOf(p.color);
        p.color = PLAYER_PALETTE[(curIdx + 1) % PLAYER_PALETTE.length];
        this.refreshVisual(p);
        callbacks.onChange();
      });
    });

    listEl.querySelectorAll('[data-edit]').forEach(btn => {
      btn.addEventListener('click', () => callbacks.onEdit(parseInt(btn.dataset.edit, 10)));
    });

    listEl.querySelectorAll('[data-play]').forEach(btn => {
      btn.addEventListener('click', () => callbacks.onPlay(parseInt(btn.dataset.play, 10)));
    });

    listEl.querySelectorAll('[data-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (this.players.length <= 1 || callbacks.isBusy()) return;
        const i = parseInt(btn.dataset.del, 10);
        const removed = this.players.splice(i, 1)[0];
        this.disposeVisual(removed);
        this.honorOrder = this.honorOrder.filter(id => id !== removed.id);
        const wasActive = i === this.activeIdx;
        if (i < this.activeIdx) this.activeIdx--;
        if (this.activeIdx >= this.players.length) this.activeIdx = 0;
        if (wasActive || this.players[this.activeIdx]?.finished) {
          const nxt = this.pickNextIndex(hole);
          this.activeIdx = nxt === -1 ? 0 : nxt;
        }
        callbacks.onDelete();
      });
    });

    // Sac de clubs du joueur actif
    const act = this.getActive();
    const stats = clubStats(act);
    document.getElementById('bag-title').textContent = `Sac de clubs · ${act.name}`;
    document.getElementById('bag-wrap').innerHTML = stats.length
      ? `<table class="scorecard"><thead><tr><th>Club</th><th>Coups</th><th>Portée</th><th>Total</th><th>Écart côté</th></tr></thead><tbody>${stats.map(c =>
        `<tr><td>${c.name}</td><td>${c.count}</td><td>${Math.round(c.carry)} m</td><td><b>${Math.round(c.total)} m</b></td><td>${Math.round(c.spread)} m</td></tr>`).join('')}</tbody></table>`
      : '<div style="padding:10px;font-size:12px;color:#cbd5e1;">Choisis ton club avant de tracer : les moyennes se remplissent toutes seules.</div>';

    // Match-play
    const match = matchStatus(this.players, holes.map((_, i) => `${courseUrl}::${i}`));
    const matchEl = document.getElementById('match-status');
    matchEl.hidden = !match;
    matchEl.textContent = match || '';

    // Carte de score
    const scWrap = document.getElementById('scorecard-wrap');
    const playedHoles = [];
    holes.forEach((h, hIdx) => {
      const key = `${courseUrl}::${hIdx}`;
      const anyPlayed = this.players.some(p => p.scoresByHole[key] !== undefined);
      if (anyPlayed || hIdx === holeIdx) playedHoles.push({ h, hIdx, key });
    });

    if (!playedHoles.length) {
      scWrap.innerHTML = '<div style="padding:10px;font-size:12px;color:#94a3b8;">Aucun score enregistré.</div>';
      return;
    }

    const header = `<tr><th>Joueur</th>${playedHoles.map(ph => `<th>T${ph.h.ref || ph.hIdx + 1}${ph.h.par ? `<br><span style="font-weight:400;font-size:10px;color:#94a3b8">P${ph.h.par}${ph.h.parEstimated ? '≈' : ''}</span>` : ''}</th>`).join('')}<th>Total</th></tr>`;
    const rows = this.players.map(p => {
      let total = 0;
      const cells = playedHoles.map(ph => {
        const val = p.scoresByHole[ph.key];
        if (val !== undefined) {
          total += val;
          return `<td><b>${val}</b></td>`;
        }
        if (ph.hIdx === holeIdx && p.strokes > 0) return `<td style="color:#fde047">${p.strokes}*</td>`;
        return `<td style="color:#64748b">-</td>`;
      }).join('');
      return `<tr>
        <td><span class="p-dot" style="display:inline-block;background:${p.color};margin-right:6px;vertical-align:middle"></span>${escapeHtml(p.name)}</td>
        ${cells}
        <td><b>${total}</b></td>
      </tr>`;
    }).join('');
    scWrap.innerHTML = `<table class="scorecard"><thead>${header}</thead><tbody>${rows}</tbody></table>`;
  }

  buildSummaryHtml(hole, holes, courseUrl, holeIdx) {
    const hk = `${courseUrl}::${holeIdx}`;
    const par = hole.par || 0;
    const ranked = [...this.players].map(p => {
      const scoreHole = p.scoresByHole[hk] ?? p.strokes;
      let total = 0;
      holes.forEach((_, i) => {
        const v = p.scoresByHole[`${courseUrl}::${i}`];
        if (v !== undefined) total += v;
      });
      return { p, scoreHole, total };
    }).sort((a, b) => a.scoreHole - b.scoreHole || a.total - b.total);

    const rows = ranked.map((r, i) => {
      let tag = '';
      if (par) {
        const diff = r.scoreHole - par;
        tag = diff === 0 ? ' (Par)' : diff === -1 ? ' (Birdie)' : diff <= -2 ? ' (Eagle)' : diff === 1 ? ' (Bogey)' : ` (+${diff})`;
      }
      return `<tr>
        <td>#${i + 1} · <span class="p-dot" style="display:inline-block;background:${r.p.color};margin-right:5px;vertical-align:middle"></span>${escapeHtml(r.p.name)}</td>
        <td><b>${r.scoreHole}</b>${tag}</td>
        <td><b>${r.total}</b></td>
      </tr>`;
    }).join('');

    return `<table class="scorecard"><thead><tr><th>Joueur</th><th>Ce trou</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
}
