import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeSkyTexture, makeDistanceSprite, texWater } from './textures.js';
import { GRAVITY, FIXED_DT, SURFACE_PROPS, parseShot, parseValue, buildShot, autoPuttCount, simulateGroundPhase } from './physics.js';
import { CourseManager, BALL_RADIUS, SURFACE_TOP, disposeGroup } from './courses.js';
import { PlayerManager, escapeHtml } from './players.js';
import { COURSES } from './catalog.js';
import { CLUBS, DEFAULT_BAG, MAX_BAG, bagOf, recordShot, clubStats, suggestClub, longestShot } from './clubs.js';
import { CHIP_ZONE, CHIP_TARGET, chipResult, chipError, matchStatus, rulesHtml } from './rules.js';
import { saveRound, removeRound, historyHtml, roundCount, backupFile, csvFile, restore } from './history.js';
import { NEWS, VERSION, newsHtml, unseenNews, markSeen, onlineVersion } from './news.js';
import { scanFile } from './scan.js';
import { play, unlockSound, toggleSound, soundOn } from './sound.js';

const GAME_KEY = 'golf3d_game_v1';
const MAX_UNDO = 30;

// =========================================================
// 1. SCÈNE THREE.JS, CIEL, LUMIÈRES
// =========================================================
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc7e4f4);
scene.fog = new THREE.FogExp2(0xc7e4f4, 0.00105);

const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.5, 5000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.85));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.domElement.className = 'webgl';
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI / 2 - 0.04;
controls.minDistance = 4;
controls.maxDistance = 650;

const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(2400, 32, 16),
  new THREE.MeshBasicMaterial({ map: makeSkyTexture(), side: THREE.BackSide, fog: false, depthWrite: false })
);
scene.add(skyDome);

scene.add(new THREE.HemisphereLight(0xc2e4ff, 0x2f5e24, 0.85));

const sun = new THREE.DirectionalLight(0xfff4d6, 1.55);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.04;
scene.add(sun);
scene.add(sun.target);

const farGround = new THREE.Mesh(
  new THREE.PlaneGeometry(10000, 10000),
  new THREE.MeshStandardMaterial({ color: 0x29501f, roughness: 1.0 })
);
farGround.rotation.x = -Math.PI / 2;
farGround.position.y = -0.35;
scene.add(farGround);

const holeGroup = new THREE.Group();
const envGroup = new THREE.Group();
const trailGroup = new THREE.Group();
const aimGroup = new THREE.Group();
const teeMarkersGroup = new THREE.Group();
const playersBallGroup = new THREE.Group();
const particleGroup = new THREE.Group();
scene.add(envGroup, holeGroup, teeMarkersGroup, aimGroup, trailGroup, playersBallGroup, particleGroup);

// Halo sous la balle active
const activeHaloMat = new THREE.MeshBasicMaterial({
  color: 0xfde047,
  side: THREE.DoubleSide,
  transparent: true,
  opacity: 0.85
});
const activeBallHalo = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.45, 24), activeHaloMat);
activeBallHalo.rotation.x = -Math.PI / 2;
scene.add(activeBallHalo);

// Drapeau rouge animé posé flush sur le green
const flagGroup = new THREE.Group();
const holeCup = new THREE.Mesh(
  new THREE.CylinderGeometry(0.28, 0.28, 0.08, 16),
  new THREE.MeshBasicMaterial({ color: 0x0b0b0b })
);
holeCup.position.y = 0.02;
const pole = new THREE.Mesh(
  new THREE.CylinderGeometry(0.07, 0.09, 9.5, 10),
  new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 })
);
pole.position.y = 4.75;
pole.castShadow = true;
const flagPivot = new THREE.Group();
flagPivot.position.set(0, 8.75, 0);
const flagShape = new THREE.Shape();
flagShape.moveTo(0, 0.9);
flagShape.lineTo(3.1, 0.15);
flagShape.lineTo(0, -0.75);
flagShape.closePath();
const flagCloth = new THREE.Mesh(
  new THREE.ShapeGeometry(flagShape),
  new THREE.MeshStandardMaterial({ color: 0xef4444, side: THREE.DoubleSide, roughness: 0.55 })
);
flagCloth.castShadow = true;
flagPivot.add(flagCloth);
flagGroup.add(holeCup, pole, flagPivot);
scene.add(flagGroup);

// =========================================================
// 2. SYSTÈME DE PARTICULES (SABLE, EAU, HERBE)
// =========================================================
const activeParticles = [];
const particleGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);

function spawnImpactBurst(x, y, z, zone, intensity = 0.7) {
  const props = SURFACE_PROPS[zone] || SURFACE_PROPS.fairway;
  const count = Math.max(4, Math.round(props.particleCount * (0.55 + intensity * 0.65)));
  const isWater = zone === 'water';
  const isSand = zone === 'bunker';
  const baseY = y - BALL_RADIUS + 0.12;

  for (let i = 0; i < count; i++) {
    const color = isWater && Math.random() > 0.45 ? 0xffffff : props.particleColor;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 });
    const m = new THREE.Mesh(particleGeo, mat);
    const sc = isWater ? 0.8 + Math.random() * 1.1 : isSand ? 0.7 + Math.random() * 0.9 : 0.55 + Math.random() * 0.55;
    m.scale.setScalar(sc);
    m.position.set(x, baseY, z);

    const ang = Math.random() * Math.PI * 2;
    const horiz = (isWater ? 2.0 : isSand ? 2.4 : 1.5) * (0.4 + Math.random() * 1.0) * (0.55 + intensity * 0.75);
    const up = (isWater ? 6.2 : isSand ? 4.4 : 3.2) * (0.45 + Math.random() * 0.85) * (0.5 + intensity * 0.65);

    particleGroup.add(m);
    activeParticles.push({
      mesh: m,
      vx: Math.cos(ang) * horiz,
      vy: up,
      vz: Math.sin(ang) * horiz,
      life: 0,
      maxLife: isWater ? 0.75 : isSand ? 0.68 : 0.45
    });
  }
}

function updateParticles(dt) {
  for (let i = activeParticles.length - 1; i >= 0; i--) {
    const pt = activeParticles[i];
    pt.life += dt;
    if (pt.life >= pt.maxLife) {
      particleGroup.remove(pt.mesh);
      pt.mesh.material.dispose();
      activeParticles.splice(i, 1);
      continue;
    }
    pt.vy -= GRAVITY * 1.1 * dt;
    pt.mesh.position.x += pt.vx * dt;
    pt.mesh.position.y += pt.vy * dt;
    pt.mesh.position.z += pt.vz * dt;
    pt.mesh.rotation.x += 5 * dt;
    pt.mesh.rotation.z += 4 * dt;
    pt.mesh.material.opacity = 1 - pt.life / pt.maxLife;
  }
}

// =========================================================
// 3. GESTIONNAIRES & ÉTAT GLOBAL
// =========================================================
const course = new CourseManager();
const playerMgr = new PlayerManager(playersBallGroup);

let isolateMode = true;
let isOverviewCam = false;
let aimAngle = 0;
let baseAngle = 0;
let anim = null;
let autoPutts = true;
let chipShot = true; // petit jeu : coup de rattrapage joué (sinon coups ajoutés d'office)

const exactDistToFlag = p => playerMgr.distToFlag(p.pos, course.currentHole);

// Balle arrêtée près du drapeau mais hors du green : le prochain coup est le rattrapage
function isChipTurn(p) {
  return !!p && !!course.currentHole && !p.finished && p.strokes > 0 && p.zone !== 'green' && p.zone !== 'tee' && exactDistToFlag(p) <= CHIP_ZONE;
}

function plural(n, word) {
  return `${n} ${word}${n > 1 ? 's' : ''}`;
}
let undoStack = [];
let roundIds = {}; // partie de l'historique en cours, par parcours

// Sauvegarde de la partie : appelée quand aucune balle n'est en l'air
function saveGame() {
  if (!course.currentHole) return;
  syncHistory();
  try {
    localStorage.setItem(GAME_KEY, JSON.stringify({
      courseId: course.currentCourseUrl,
      holeIdx: course.currentHoleIdx,
      autoPutts,
      chipShot,
      undo: undoStack.slice(-5),
      rounds: roundIds,
      ...playerMgr.serialize()
    }));
  } catch (e) {}
}

// Recopie les scores du parcours affiché dans l'historique
function syncHistory() {
  const id = course.currentCourseUrl;
  const players = playerMgr.players.map(p => ({
    name: p.name,
    scores: course.holes.map((_, i) => p.scoresByHole[course.getHoleKey(i)] ?? null)
  }));
  if (players.some(p => p.scores.some(s => s !== null))) {
    roundIds[id] = saveRound(roundIds[id], {
      courseId: id,
      label: COURSES.find(c => c.id === id)?.label || 'Parcours',
      holes: course.holes.map((h, i) => ({ ref: h.ref || i + 1, par: h.par || 0 })),
      players
    });
  } else if (roundIds[id]) {
    removeRound(roundIds[id]); // dernier score annulé
    delete roundIds[id];
  }
}

const holePlayed = i => playerMgr.players.some(p => p.scoresByHole[course.getHoleKey(i)] !== undefined);
const roundComplete = () => course.holes.length > 0 &&
  course.holes.every((_, i) => playerMgr.players.every(p => p.scoresByHole[course.getHoleKey(i)] !== undefined));

// Oublie les scores du parcours affiché ; la partie reste dans l'historique
function startNewRound() {
  playerMgr.players.forEach(p => course.holes.forEach((_, i) => { delete p.scoresByHole[course.getHoleKey(i)]; }));
  delete roundIds[course.currentCourseUrl];
}

// Demande confirmation si des coups du trou en cours seraient perdus
function canLeaveHole() {
  if (anim) return false;
  const pending = playerMgr.players.some(p => p.strokes > 0) && playerMgr.players.some(p => !p.finished);
  return !pending || confirm("Ce trou n'est pas terminé : les coups déjà joués seront perdus. Continuer ?");
}

// Change de trou sans jamais effacer un score par surprise
function goToHole(index) {
  const same = index === course.currentHoleIdx;
  let ok = canLeaveHole();
  if (ok && !same && roundComplete()) {
    ok = confirm("Parcours terminé, la partie est gardée dans l'historique. Commencer une nouvelle partie ?");
    if (ok) startNewRound();
  } else if (ok && holePlayed(index) && !(same && playerMgr.players.some(p => !p.finished))) {
    ok = confirm('Ce trou est déjà joué. Le rejouer effacera son score. Continuer ?');
  }
  if (ok) selectHole(index, true);
  else document.getElementById('hole-select').value = String(course.currentHoleIdx);
}

function readSavedGame() {
  try {
    const g = JSON.parse(localStorage.getItem(GAME_KEY));
    const ok = g && Array.isArray(g.players) && g.players.length && Array.isArray(g.honor) &&
      g.players.every(p => Array.isArray(p.pos) && p.pos.length === 3 && p.pos.every(Number.isFinite));
    return ok ? g : null;
  } catch (e) {
    return null;
  }
}

function refreshUndoButton() {
  const off = !undoStack.length || !!anim;
  document.getElementById('btn-undo').disabled = off;
  document.getElementById('btn-summary-undo').disabled = off;
}

function undoLastShot() {
  if (anim || !undoStack.length) return;
  const last = undoStack.pop();
  playerMgr.applyState(last.state);
  disposeGroup(trailGroup);
  closeModals();
  switchToPlayer(playerMgr.activeIdx, true);
  aimAngle = last.aimAngle;
  updateAimAndCamera(true);
  shotEntry.set(last.entry); // les chiffres reviennent, prêts à être corrigés
  refreshUndoButton();
  saveGame();
}

function setStatusZone(zone, text) {
  const label = SURFACE_PROPS[zone]?.label || zone;
  document.getElementById('status').innerHTML =
    `<span class="zone-pill zone-${zone}">${label}</span>${escapeHtml(text)}`;
}

function setStatusRaw(text) {
  document.getElementById('status').innerHTML = escapeHtml(text);
}

function closeModals() {
  document.getElementById('players-modal').classList.remove('open');
  document.getElementById('summary-modal').classList.remove('open');
  document.getElementById('rules-modal').classList.remove('open');
  document.getElementById('history-modal').classList.remove('open');
}

function syncVisuals() {
  playerMgr.syncVisuals(
    course.currentHole,
    baseAngle,
    activeBallHalo,
    activeHaloMat,
    !!anim && anim.phase !== 'hold'
  );
  playerMgr.renderHud(course.currentHole, idx => {
    if (anim) return;
    const p = playerMgr.players[idx];
    if (!p || p.finished) return;
    switchToPlayer(idx, true);
  });
}

// =========================================================
// 4. CHARGEMENT PARCOURS & TROU
// =========================================================
async function loadCourse(courseId, saved = null) {
  const entry = COURSES.find(c => c.id === courseId) || COURSES[0];
  document.getElementById('course-select').value = entry.id;
  setStatusRaw('Chargement du parcours...');
  closeModals();
  anim = null;
  disposeGroup(holeGroup);
  disposeGroup(envGroup);
  disposeGroup(trailGroup);
  disposeGroup(teeMarkersGroup);

  try {
    const holes = await course.loadCourse(entry);
    const sel = document.getElementById('hole-select');
    sel.innerHTML = '';
    if (!holes.length) {
      setStatusRaw('Aucun tracé de trou (golf=hole) dans ce fichier.');
      return;
    }
    holes.forEach((h, i) => {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = `Trou ${h.ref || i + 1}${h.par ? ' · P' + h.par + (h.parEstimated ? '≈' : '') : ''} · ${h.dist}m`;
      sel.appendChild(opt);
    });
    if (saved && holes[saved.holeIdx]) {
      playerMgr.applyState(saved);
      undoStack = Array.isArray(saved.undo) ? saved.undo : [];
      selectHole(saved.holeIdx, false);
      if (playerMgr.players.every(p => p.finished)) showHoleSummary();
    } else {
      // Reprend le parcours au premier trou non joué, ou repart de zéro s'il est terminé
      if (roundComplete()) startNewRound();
      const todo = holes.findIndex((_, i) => !holePlayed(i));
      selectHole(todo < 0 ? 0 : todo, true);
    }
  } catch (err) {
    console.error(err);
    setStatusRaw('Erreur de chargement du fichier GeoJSON.');
  }
}

function selectHole(index, resetPlayersState = true) {
  if (!course.holes[index]) return;
  document.getElementById('hole-select').value = String(index);
  document.getElementById('summary-modal').classList.remove('open');
  disposeGroup(trailGroup);
  anim = null;
  isOverviewCam = false;
  document.getElementById('btn-cam').textContent = 'Vue haute';

  const info = course.buildHole(index, isolateMode, {
    holeGroup, envGroup, teeMarkersGroup, farGround, sun, flagGroup
  });
  if (!info) return;

  baseAngle = info.baseAngle;
  const hole = course.currentHole;

  if (resetPlayersState) {
    undoStack = [];
    const startY = SURFACE_TOP.tee + BALL_RADIUS;
    playerMgr.resetForHole(hole, course.getHoleKey(index), startY);
  }

  const active = playerMgr.getActive();
  if (active) {
    aimAlongHole(active);
  }

  syncVisuals();
  updateAimAndCamera(true);
  drawMinimap();

  const infoObst = `${info.bunkerCount} bunker${info.bunkerCount > 1 ? 's' : ''}${info.waterCount ? ` · ${info.waterCount} eau` : ''}`;
  document.getElementById('minimap-meta').textContent = `Trou ${hole.ref || index + 1} · ${infoObst}`;
  const startMsg = active && playerMgr.players.length > 1
    ? `${active.name} commence — ${infoObst}`
    : (active && active.strokes ? `Partie reprise — coup #${active.strokes + 1}` : `Prêt au départ — ${infoObst}`);
  setStatusZone(active ? active.zone : 'tee', startMsg);
  refreshUndoButton();
  saveGame();
}

// Vise le drapeau s'il est à portée du joueur, sinon le tracé du trou (doglegs)
function aimAlongHole(p) {
  const target = course.getAimPoint(p.pos, longestShot(p));
  baseAngle = Math.atan2(target.x - p.pos.x, -(target.z - p.pos.z));
  aimAngle = baseAngle;
}

function switchToPlayer(idx, announce = false) {
  const hole = course.currentHole;
  if (!hole || !playerMgr.players[idx]) return;
  playerMgr.activeIdx = idx;
  const p = playerMgr.players[idx];
  aimAlongHole(p);
  syncVisuals();
  updateAimAndCamera(true);
  if (announce) {
    const d = Math.round(playerMgr.distToFlag(p.pos, hole));
    setStatusZone(p.zone, isChipTurn(p)
      ? `Tour de ${p.name} — rattrapage (balle à ${d} m)`
      : `Tour de ${p.name} — coup #${p.strokes + 1} (${d} m)`);
  }
}

// =========================================================
// 5. VISÉE, CAMÉRA & MINI-CARTE
// =========================================================
function updateAimGuide(distToFlagVal) {
  disposeGroup(aimGroup);
  const active = playerMgr.getActive();
  if (!active || active.finished) return;

  const len = Math.min(Math.max(distToFlagVal, 60), 270);
  aimGroup.position.set(active.pos.x, active.pos.y - BALL_RADIUS + 0.08, active.pos.z);
  aimGroup.rotation.y = -aimAngle;

  // Ligne centrale affinée et semi-transparente pour dégager la vue sur l'axe et le drapeau
  const ribbon = new THREE.Mesh(
    new THREE.PlaneGeometry(0.38, len),
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.62, side: THREE.DoubleSide })
  );
  ribbon.rotation.x = -Math.PI / 2;
  ribbon.position.z = -len / 2;
  aimGroup.add(ribbon);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.5, 2.0, 24),
    new THREE.MeshBasicMaterial({ color: 0xfef08a, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(0, 0.05, -len);
  aimGroup.add(ring);

  // Décalage progressif vers la droite et étagé en biais pour éviter tout chevauchement
  const badgeOffsets = [
    { x: 10.5, y: 2.0, s: 0.78 },   // 50 m
    { x: 24.0, y: 5.2, s: 0.96 },   // 100 m
    { x: 42.0, y: 9.8, s: 1.15 },   // 150 m
    { x: 64.0, y: 15.6, s: 1.35 },  // 200 m
    { x: 90.0, y: 22.8, s: 1.56 }   // 250 m
  ];

  const tickMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.8,
    side: THREE.DoubleSide
  });
  const stemMat = new THREE.LineBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.65
  });

  [50, 100, 150, 200, 250].forEach((d, idx) => {
    if (d > len - 8) return;
    const offset = badgeOffsets[idx] || {
      x: 10.5 + idx * 19,
      y: 2.0 + idx * 5,
      s: 0.78 + idx * 0.2
    };

    // Petit trait au sol partant à droite en biais
    const tickStartX = 0.3;
    const tickDx = 4.2;
    const tickDz = 2.6;
    const tickLen = Math.hypot(tickDx, tickDz);
    const tickGeo = new THREE.PlaneGeometry(tickLen, 0.32);
    tickGeo.rotateX(-Math.PI / 2);
    const tick = new THREE.Mesh(tickGeo, tickMat);
    tick.position.set(tickStartX + tickDx / 2, 0.04, -d - tickDz / 2);
    tick.rotation.y = Math.atan2(tickDz, tickDx);
    aimGroup.add(tick);

    // Tige oblique reliant l'extrémité du trait au panneau de distance
    const endX = tickStartX + tickDx;
    const endZ = -d - tickDz;
    const stemGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(endX, 0.05, endZ),
      new THREE.Vector3(offset.x - 11 * offset.s * 0.25, offset.y - 4.1 * offset.s * 0.2, endZ)
    ]);
    aimGroup.add(new THREE.Line(stemGeo, stemMat));

    // Pastille de distance décalée à droite et étagée en hauteur
    const sp = makeDistanceSprite(`${d} m`);
    sp.scale.set(11 * offset.s, 4.1 * offset.s, 1);
    sp.position.set(offset.x, offset.y, endZ);
    sp.renderOrder = 10;
    aimGroup.add(sp);
  });

  let diff = ((aimAngle - baseAngle) * 180 / Math.PI) % 360;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  const deg = Math.round(diff);
  document.getElementById('aim-label').textContent = deg === 0 ? '0°' : deg > 0 ? `+${deg}° D` : `${deg}° G`;
}

// Liste des clubs avec les moyennes du joueur, et club conseillé pour la distance restante
function renderClubs(p, dist) {
  const sel = document.getElementById('club-select');
  const tip = document.getElementById('btn-club-tip');
  const chosen = sel.value;
  const stats = p ? Object.fromEntries(clubStats(p).map(c => [c.id, c])) : {};
  sel.replaceChildren(new Option('Club joué : non précisé', ''), ...(p ? bagOf(p) : CLUBS).map(([id, name]) =>
    new Option(stats[id] ? `${name} · ${Math.round(stats[id].total)} m` : name, id)));
  sel.value = chosen;
  if (sel.selectedIndex < 0) sel.value = '';
  const best = p && !p.finished ? suggestClub(p, dist) : null;
  tip.hidden = !best;
  if (best) {
    tip.textContent = `Conseil : ${best.name}`;
    tip.dataset.club = best.id;
  }
}

function updateAimAndCamera(moveCam = true) {
  const hole = course.currentHole;
  if (!hole) return;
  const active = playerMgr.getActive();
  const focusPos = active ? active.pos : new THREE.Vector3(hole.start.x, SURFACE_TOP.tee + BALL_RADIUS, hole.start.z);
  const dist = Math.round(playerMgr.distToFlag(focusPos, hole));
  document.getElementById('dist-flag').textContent = active && active.finished ? '0' : dist;
  updateAimGuide(dist);
  const chip = isChipTurn(active);
  renderClubs(active, chip ? CHIP_TARGET : dist);
  const banner = document.getElementById('chip-banner');
  if (banner.hidden === chip) {
    banner.hidden = !chip;
    banner.textContent = `Rattrapage : vise une cible à ${CHIP_TARGET} m`;
    updateViewOffset();
  }
  drawMinimap();

  if (!moveCam) return;

  if (isOverviewCam) {
    const holeDir = Math.atan2(hole.end.x - hole.start.x, -(hole.end.z - hole.start.z));
    const mx = (hole.start.x + hole.end.x) / 2;
    const mz = (hole.start.z + hole.end.z) / 2;
    camera.position.set(mx - Math.sin(holeDir) * 140, Math.max(190, hole.dist * 0.72), mz + Math.cos(holeDir) * 140);
    controls.target.set(mx, 0, mz);
  } else {
    const camBack = dist <= 25 ? 14 : 23;
    const camH = dist <= 25 ? 6.5 : 11.5;
    camera.position.set(
      focusPos.x - Math.sin(aimAngle) * camBack,
      Math.max(camH, focusPos.y + camH - 0.8),
      focusPos.z + Math.cos(aimAngle) * camBack
    );
    controls.target.set(
      focusPos.x + Math.sin(aimAngle) * Math.min(dist, 90),
      1.2,
      focusPos.z - Math.cos(aimAngle) * Math.min(dist, 90)
    );
  }
  skyDome.position.copy(camera.position);
  controls.update();
}

function drawMinimap() {
  const cvs = document.getElementById('minimap');
  const ctx = cvs.getContext('2d');
  const w = cvs.width, h = cvs.height;
  ctx.fillStyle = '#1f441c';
  ctx.fillRect(0, 0, w, h);
  const hole = course.currentHole;
  if (!hole) return;

  const holeDir = Math.atan2(hole.end.x - hole.start.x, -(hole.end.z - hole.start.z));
  const fx = Math.sin(holeDir), fz = -Math.cos(holeDir);
  const rx = Math.cos(holeDir), rz = Math.sin(holeDir);

  const toLocal = (x, z) => {
    const dx = x - hole.start.x;
    const dz = z - hole.start.z;
    return { u: dx * rx + dz * rz, v: dx * fx + dz * fz };
  };

  let minU = -40, maxU = 40, minV = -20, maxV = hole.dist + 25;
  course.activeHoleFeatures.forEach(f => {
    f.outer.forEach(p => {
      const l = toLocal(p.x, p.z);
      if (l.v >= -35 && l.v <= hole.dist + 50) {
        if (l.u < minU) minU = l.u - 10;
        if (l.u > maxU) maxU = l.u + 10;
        if (l.v < minV) minV = l.v - 10;
        if (l.v > maxV) maxV = l.v + 15;
      }
    });
  });

  const scale = Math.min((w - 14) / Math.max(40, maxU - minU), (h - 14) / Math.max(60, maxV - minV));
  const midU = (minU + maxU) / 2;
  const mapPt = (x, z) => {
    const l = toLocal(x, z);
    return [w / 2 + (l.u - midU) * scale, h - 10 - (l.v - minV) * scale];
  };

  const order = { water: '#38bdf8', fairway: '#4ade80', tee: '#86efac', green: '#bef264', bunker: '#fde68a' };
  ['water', 'fairway', 'tee', 'green', 'bunker'].forEach(type => {
    ctx.fillStyle = order[type];
    course.activeHoleFeatures.filter(f => f.type === type).forEach(f => {
      ctx.beginPath();
      f.outer.forEach((p, i) => {
        const [px, py] = mapPt(p.x, p.z);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
    });
  });

  course.obStakePositions.forEach(s => {
    const [sx, sy] = mapPt(s.x, s.z);
    if (sx >= 2 && sx <= w - 2 && sy >= 2 && sy <= h - 2) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(sx, sy, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 0.7; ctx.stroke();
    }
  });

  const active = playerMgr.getActive();
  if (active && !active.finished) {
    const [bx, by] = mapPt(active.pos.x, active.pos.z);
    const aimLen = Math.min(220, playerMgr.distToFlag(active.pos, hole));
    const [ax, ay] = mapPt(active.pos.x + Math.sin(aimAngle) * aimLen, active.pos.z - Math.cos(aimAngle) * aimLen);
    ctx.strokeStyle = 'rgba(253,224,71,0.85)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ax, ay); ctx.stroke();
    ctx.setLineDash([]);
  }

  const [gx, gy] = mapPt(hole.end.x, hole.end.z);
  ctx.fillStyle = '#ef4444';
  ctx.beginPath(); ctx.arc(gx, gy, 3.8, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();

  playerMgr.players.forEach((p, idx) => {
    if (idx === playerMgr.activeIdx || p.finished || p.strokes === 0) return;
    const [px, py] = mapPt(p.pos.x, p.pos.z);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(px, py, 3.0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 0.9; ctx.stroke();
  });

  if (active && !active.finished) {
    const [bx, by] = mapPt(active.pos.x, active.pos.z);
    ctx.fillStyle = active.color;
    ctx.beginPath(); ctx.arc(bx, by, 4.1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = active.color === '#ffffff' ? '#0f172a' : '#fde047';
    ctx.lineWidth = 1.4; ctx.stroke();
  }
}

// =========================================================
// 6. TRACÉ DU COUP (VOL + REBONDS RÉALISTES)
// =========================================================
function buildGroundTrailMesh(frames, colorHex) {
  const uniquePts = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const p = new THREE.Vector3(f.x, f.y, f.z);
    if (!uniquePts.length || p.distanceTo(uniquePts[uniquePts.length - 1]) > 0.08) {
      uniquePts.push(p);
    }
  }
  if (uniquePts.length < 2) return null;

  try {
    const curve = new THREE.CatmullRomCurve3(uniquePts);
    const segs = Math.min(120, Math.max(16, uniquePts.length));
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    return new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 0.1, 5, false), mat);
  } catch {
    return new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(uniquePts),
      new THREE.LineBasicMaterial({ color: colorHex })
    );
  }
}

const AIR_STEPS = 160;
const airTime = shot => Math.max(0.85, Math.min(3.1, shot.carry * 0.017));

function curveText(curve) {
  if (Math.abs(curve) < 0.5) return '';
  return `, courbe ${Math.abs(curve).toFixed(1).replace('.', ',')} m ${curve < 0 ? 'G' : 'D'}`;
}

// Coup de rattrapage : le vrai coup est comparé à la cible, et la balle
// s'arrête dans le jeu avec le même écart autour du drapeau
function traceChip(p, hole, shot) {
  const error = chipError(shot);
  const start = p.pos.clone();
  const angle = Math.atan2(hole.end.x - start.x, -(hole.end.z - start.z));
  const k = Math.min(1, 12 / Math.max(error, 0.01));
  const along = (shot.total - CHIP_TARGET) * k;
  const side = shot.side * k;
  const x = hole.end.x + Math.sin(angle) * along + Math.cos(angle) * side;
  const z = hole.end.z - Math.cos(angle) * along + Math.sin(angle) * side;
  const end = new THREE.Vector3(x, course.getSurfaceY(x, z), z);
  const mid = start.clone().lerp(end, 0.5);
  mid.y = Math.max(start.y, end.y) + 5;
  const airCurve = new THREE.QuadraticBezierCurve3(start, mid, end);
  const airTube = new THREE.Mesh(
    new THREE.TubeGeometry(airCurve, 40, 0.14, 6, false),
    new THREE.MeshBasicMaterial({ color: p.color === '#ffffff' ? 0xfde047 : p.color })
  );
  trailGroup.add(airTube);
  activeBallHalo.visible = false;
  anim = {
    airCurve, airTube, groundTrail: null, start, carryEnd: end, shot,
    playerIdx: playerMgr.activeIdx,
    treeTime: null,
    chip: { error, ...chipResult(p.zone, error) },
    groundSim: {
      frames: [{ x: end.x, y: end.y, z: end.z }],
      impacts: [{ time: 0, x: end.x, y: end.y, z: end.z, zone: 'green', kind: 'bounce', intensity: 0.4, fired: false }],
      totalDuration: 0.25, finalZone: 'green', summaryNote: ''
    },
    phase: 'air', airTime: 0, airDuration: 1.3, groundTime: 0, timer: 0, action: null
  };
  setStatusZone(p.zone, `${p.name} : rattrapage en vol...`);
  refreshUndoButton();
}

// Termine le trou pour un joueur, met à jour son score et affiche le message
function finishHole(p, text) {
  p.finished = true;
  p.scoresByHole[course.getHoleKey()] = p.strokes;
  setStatusZone('green', `${p.name} : ${text} — trou fini en ${plural(p.strokes, 'coup')}`);
  play('success');
}

function traceShot() {
  const active = playerMgr.getActive();
  const hole = course.currentHole;
  if (!hole || anim || !active || active.finished) return;
  if (document.querySelector('.modal-backdrop.open')) return;

  const read = shotEntry.read();
  if (read.error) {
    setStatusZone(active.zone, read.error);
    return;
  }
  const shot = read.shot;

  const chipTurn = isChipTurn(active);

  undoStack.push({ state: playerMgr.serialize(), aimAngle, entry: shotEntry.get() });
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  const club = document.getElementById('club-select').value;
  if (club) recordShot(active, club, shot);
  unlockSound();
  play('hit');
  shotEntry.clear();

  active.strokes++;
  playerMgr.renderHud(hole, () => {});
  disposeGroup(trailGroup);

  if (chipTurn) {
    traceChip(active, hole, shot);
    return;
  }

  const start = active.pos.clone();
  const sin = Math.sin(aimAngle);
  const cos = Math.cos(aimAngle);

  const carryX = start.x + sin * shot.carry + cos * shot.sideCarry;
  const carryZ = start.z - cos * shot.carry + sin * shot.sideCarry;
  const finalX = start.x + sin * shot.total + cos * shot.side;
  const finalZ = start.z - cos * shot.total + sin * shot.side;

  let carryEnd = new THREE.Vector3(carryX, course.getSurfaceY(carryX, carryZ), carryZ);
  let finalEnd = new THREE.Vector3(finalX, course.getSurfaceY(finalX, finalZ), finalZ);

  let airCurve = null;
  let airTube = null;
  let airSteps = AIR_STEPS;
  let treeStep = -1;
  let groundShot = shot;
  if (!shot.isPutt && shot.carry > 0.1) {
    // Le point de contrôle est sur la ligne de départ : la balle part dans la direction
    // initiale puis tourne du côté de l'effet (slice = départ à gauche, retour à droite)
    const midDist = shot.carry * 0.52;
    const midSide = shot.launchSide * 0.52;
    const control = new THREE.Vector3(
      start.x + sin * midDist + cos * midSide,
      start.y + shot.apex * 2,
      start.z - cos * midDist + sin * midSide
    );
    airCurve = new THREE.QuadraticBezierCurve3(start, control, carryEnd);

    // Un arbre sur la trajectoire arrête la balle, qui tombe à côté
    for (let i = 2; i <= AIR_STEPS; i++) {
      const pt = airCurve.getPoint(i / AIR_STEPS);
      if (!course.hitTree(pt.x, pt.y, pt.z, start)) continue;
      treeStep = i;
      const points = Array.from({ length: i + 1 }, (_, k) => airCurve.getPoint(k / AIR_STEPS));
      const away = aimAngle + Math.PI + (Math.random() - 0.5) * 2.4; // repart plutôt en arrière
      const drift = 1.5 + Math.random() * 2.5;
      const landX = pt.x + Math.sin(away) * drift;
      const landZ = pt.z - Math.cos(away) * drift;
      carryEnd = new THREE.Vector3(landX, course.getSurfaceY(landX, landZ), landZ);
      finalEnd = new THREE.Vector3(landX + Math.sin(away) * 1.2, 0, landZ - Math.cos(away) * 1.2);
      const fall = Math.sqrt((2 * Math.max(0.2, pt.y - carryEnd.y)) / GRAVITY);
      const n = Math.max(3, Math.ceil(fall / (airTime(shot) / AIR_STEPS)));
      for (let k = 1; k <= n; k++) {
        const u = k / n;
        points.push(new THREE.Vector3(
          pt.x + (landX - pt.x) * u,
          pt.y + (carryEnd.y - pt.y) * u * u,
          pt.z + (landZ - pt.z) * u
        ));
      }
      airCurve = new THREE.CatmullRomCurve3(points);
      airSteps = points.length - 1;
      groundShot = { ...shot, carry: 8, total: 9.2, apex: 2 };
      break;
    }
  }

  // Simulation réaliste des rebonds et du roulement
  const groundSim = simulateGroundPhase({
    startPos: start,
    carryEnd,
    finalEnd,
    shot: groundShot,
    aimAngle,
    detectZone: (x, z) => course.detectZone(x, z),
    getSurfaceY: (x, z) => course.getSurfaceY(x, z)
  });

  // Tronc sur le chemin de la balle qui roule
  const trunk = groundSim.frames.findIndex((fr, i) => i > 0 && course.hitTree(fr.x, fr.y - BALL_RADIUS + 0.3, fr.z, start));
  if (trunk > 0 && groundSim.finalZone !== 'water') {
    groundSim.frames.length = trunk;
    groundSim.finalZone = groundSim.frames[trunk - 1].zone;
    groundSim.totalDuration = Math.max(0.2, trunk * FIXED_DT);
    groundSim.impacts = groundSim.impacts.filter(m => m.time <= groundSim.totalDuration);
    groundSim.summaryNote += ' → arrêté par un arbre';
  }
  if (treeStep >= 0) groundSim.summaryNote = 'Dans un arbre !';

  const trailColor = active.color === '#ffffff' ? 0xfde047 : new THREE.Color(active.color).getHex();

  if (airCurve) {
    airTube = new THREE.Mesh(
      new THREE.TubeGeometry(airCurve, airSteps, 0.22, 6, false),
      new THREE.MeshBasicMaterial({ color: trailColor })
    );
    trailGroup.add(airTube);

    // Repère au point de chute (Carry)
    const dotCarry = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 1.0, 16),
      new THREE.MeshBasicMaterial({ color: trailColor, side: THREE.DoubleSide })
    );
    dotCarry.rotation.x = -Math.PI / 2;
    dotCarry.position.set(carryEnd.x, carryEnd.y - BALL_RADIUS + 0.09, carryEnd.z);
    trailGroup.add(dotCarry);
  }

  // Trajectoire exacte des rebonds et de la roule en 3D
  const groundTrailColor = shot.isPutt ? trailColor : 0xffffff;
  const groundTrail = buildGroundTrailMesh(groundSim.frames, groundTrailColor);
  if (groundTrail) trailGroup.add(groundTrail);

  activeBallHalo.visible = false;
  isOverviewCam = false;
  document.getElementById('btn-cam').textContent = 'Vue haute';

  const airDuration = airCurve ? airTime(shot) * (airSteps / AIR_STEPS) : 0;

  anim = {
    airCurve,
    airTube,
    groundTrail,
    groundSim,
    start,
    carryEnd,
    shot,
    playerIdx: playerMgr.activeIdx,
    treeTime: treeStep >= 0 ? airDuration * (treeStep / airSteps) : null,
    phase: airCurve ? 'air' : 'ground',
    airTime: 0,
    airDuration,
    groundTime: 0,
    timer: 0,
    action: null
  };

  setStatusZone(
    active.zone,
    shot.isPutt
      ? `${active.name} : balle au sol, ${shot.total} m...`
      : `${active.name} : en vol... portée ${shot.carry} m, total ${shot.total} m${curveText(shot.curve)}`
  );
  refreshUndoButton();
}

// =========================================================
// 7. MODALES & ÉVÉNEMENTS UI
// =========================================================
function refreshPlayersModal() {
  playerMgr.renderModal(
    course.currentHole,
    course.holes,
    course.currentCourseUrl,
    course.currentHoleIdx,
    {
      isBusy: () => !!anim,
      onChange: () => {
        saveGame();
        syncVisuals();
        drawMinimap();
        refreshPlayersModal();
      },
      onPlay: idx => {
        if (anim) return;
        switchToPlayer(idx, true);
        closeModals();
      },
      onEdit: idx => openEditor(playerMgr.players[idx]),
      onDelete: () => {
        // Sans ce joueur il ne reste aucun score : la partie reste telle quelle dans l'historique
        if (!playerMgr.players.some(p => Object.keys(p.scoresByHole).length)) roundIds = {};
        undoStack = [];
        refreshUndoButton();
        saveGame();
        syncVisuals();
        if (playerMgr.players.every(p => p.finished)) {
          closeModals();
          showHoleSummary();
          return;
        }
        switchToPlayer(playerMgr.activeIdx);
        refreshPlayersModal();
      }
    }
  );
}

function showHoleSummary() {
  const hk = course.getHoleKey();
  playerMgr.updateHonorFromHole(hk);
  const hole = course.currentHole;
  const par = hole.par || 0;
  saveGame();
  document.getElementById('summary-title').textContent =
    `Trou ${hole.ref || course.currentHoleIdx + 1} terminé${par ? ` (Par ${par}${hole.parEstimated ? ' estimé' : ''})` : ''} !`;
  const match = matchStatus(playerMgr.players, course.holes.map((_, i) => course.getHoleKey(i)));
  document.getElementById('summary-match').hidden = !match;
  document.getElementById('summary-match').textContent = match || '';
  document.getElementById('summary-body').innerHTML =
    playerMgr.buildSummaryHtml(hole, course.holes, course.currentCourseUrl, course.currentHoleIdx);
  document.getElementById('btn-next-hole').style.display =
    course.currentHoleIdx + 1 < course.holes.length ? 'inline-block' : 'none';
  document.getElementById('summary-modal').classList.add('open');
}

// Fiche joueur : même fenêtre pour créer et pour modifier
let editing = null;

function countBag() {
  const n = document.querySelectorAll('#bag-list input:checked').length;
  const el = document.getElementById('bag-count');
  el.textContent = !n ? 'aucun coché = tous proposés' : `${n} coché${n > 1 ? 's' : ''}${n > MAX_BAG ? ` (${MAX_BAG} maximum au golf)` : ''}`;
  el.classList.toggle('over', n > MAX_BAG);
}

function openEditor(player = null) {
  editing = player;
  const checked = player ? (player.bag || []) : DEFAULT_BAG;
  document.getElementById('editor-title').textContent = player ? 'Modifier le joueur' : 'Nouveau joueur';
  document.getElementById('player-name').value = player ? player.name : '';
  document.getElementById('bag-list').innerHTML = CLUBS.map(([id, name]) =>
    `<label><input type="checkbox" value="${id}" ${checked.includes(id) ? 'checked' : ''} /> ${name}</label>`).join('');
  countBag();
  document.getElementById('editor-modal').classList.add('open');
  document.querySelector('#editor-modal .modal-card').scrollTop = 0;
}

function closeEditor() {
  document.getElementById('editor-modal').classList.remove('open');
  editing = null;
}

function saveEditor() {
  const name = document.getElementById('player-name').value.trim();
  const bag = [...document.querySelectorAll('#bag-list input:checked')].map(i => i.value);
  if (editing) {
    if (name) editing.name = name;
    editing.bag = bag.length ? bag : null;
    playerMgr.refreshVisual(editing);
  } else {
    playerMgr.addPlayer(name, bag.length ? bag : null, course.currentHole, SURFACE_TOP.tee + BALL_RADIUS);
    undoStack = [];
    refreshUndoButton();
  }
  closeEditor();
  if (!anim) {
    saveGame();
    syncVisuals();
    updateAimAndCamera(false);
  }
  refreshPlayersModal();
}

// =========================================================
// 7 bis. SAISIE DES CHIFFRES TRACKMAN
// =========================================================
const shotEntry = (() => {
  const ORDER = ['carry', 'total', 'apex', 'dir', 'side'];
  const SIDED = new Set(['dir', 'side']);
  const values = Object.fromEntries(ORDER.map(k => [k, '']));
  const keypad = document.getElementById('keypad');
  const lineRow = document.getElementById('line-row');
  const clubSelect = document.getElementById('club-select');
  const lineInput = document.getElementById('shot-input');
  const els = Object.fromEntries(ORDER.map(k => [k, document.querySelector(`[data-field="${k}"]`)]));
  let current = null;
  let fresh = false; // la première touche remplace l'ancienne valeur

  const lineMode = () => !lineRow.hidden;

  function render() {
    ORDER.forEach(k => {
      els[k].querySelector('b').textContent = values[k];
      els[k].classList.toggle('current', k === current);
    });
    keypad.hidden = !current;
    document.getElementById('panel').classList.toggle('typing', !!current);
    keypad.querySelectorAll('.k-side').forEach(b => { b.disabled = !SIDED.has(current); });
    keypad.querySelector('.k-next').textContent = current === 'side' ? 'OK' : 'Suivant';
  }

  function select(k) {
    current = k;
    fresh = true;
    if (k) els[k].classList.remove('missing');
    render();
    updateViewOffset();
  }

  function next() {
    const i = ORDER.indexOf(current);
    select(ORDER[i + 1] || null);
  }

  function press(key) {
    if (key === 'hide') return select(null);
    if (!current) return;
    if (key === 'next') return next();
    let v = values[current];
    if (key === 'back') {
      values[current] = v.slice(0, -1);
    } else if (key === 'G' || key === 'D') {
      if (!SIDED.has(current)) return;
      v = v.replace(/[GD]$/, '');
      if (!/\d/.test(v)) return;
      values[current] = v + key;
      return next(); // "0,8D" est complet : on passe à la case suivante
    } else {
      if (fresh) v = '';
      if (/[GD]$/.test(v) || v.length >= 5) return;
      if (key === ',' && v.includes(',')) return;
      values[current] = key === ',' && !v ? '0,' : v + key;
    }
    fresh = false;
    render();
  }

  function fail(k, error) {
    select(k);
    els[k].classList.add('missing');
    return { error };
  }

  function read() {
    if (lineMode()) {
      const shot = parseShot(lineInput.value);
      return shot && shot.total > 0 ? { shot } : { error: 'Entre au moins Total et Carry (ex : 165 152 -6)' };
    }
    const n = Object.fromEntries(ORDER.map(k => [k, parseValue(values[k])]));
    if (n.carry === null) return fail('carry', 'Il manque la portée');
    if (n.total === null || n.total <= 0) return fail('total', 'Il manque le total');
    for (const k of SIDED) {
      if (n[k] && !/[GD]$/.test(values[k])) return fail(k, 'Précise G (gauche) ou D (droite)');
    }
    return { shot: buildShot({ total: n.total, carry: n.carry, apex: n.apex, dirDeg: n.dir, side: n.side }) };
  }

  Object.entries(els).forEach(([k, el]) => el.addEventListener('click', () => select(k)));
  keypad.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) press(b.dataset.key);
  });

  // Clavier d'ordinateur : chiffres, virgule, G / D, Tab ou Entrée
  window.addEventListener('keydown', e => {
    if (lineMode() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(INPUT|SELECT)$/.test(document.activeElement?.tagName) || document.querySelector('.modal-backdrop.open')) return;
    const key = e.key === '.' ? ',' : e.key.toUpperCase();
    if (/^[0-9,]$/.test(key) || (current && /^[GD]$/.test(key))) {
      if (!current) select('carry');
      press(key);
    } else if (current && e.key === 'Backspace') press('back');
    else if (current && e.key === 'Tab') next();
    else if (e.key === 'Enter') { if (current && current !== 'side') next(); else traceShot(); }
    else return;
    e.preventDefault();
  });

  return {
    read,
    get: () => ({ values: { ...values }, line: lineInput.value, club: clubSelect.value }),
    set: entry => { Object.assign(values, entry.values); lineInput.value = entry.line; clubSelect.value = entry.club;
      if (clubSelect.selectedIndex < 0) clubSelect.value = '';
      select(null); },
    clear: () => {
      ORDER.forEach(k => { values[k] = ''; els[k].classList.remove('missing'); });
      lineInput.value = '';
      clubSelect.value = '';
      lineInput.blur();
      select(null);
    },
    // Remplit les cases lues sur une photo ; renvoie les noms des cases non lues
    fill: found => {
      if (lineMode()) document.getElementById('btn-line').click();
      const missing = [];
      ORDER.forEach(k => {
        values[k] = found[k] || '';
        els[k].classList.toggle('missing', !values[k]);
        if (!values[k]) missing.push(els[k].querySelector('span').textContent);
      });
      select(null);
      return missing;
    },
    toggleLine: () => {
      const on = !lineMode();
      lineRow.hidden = !on;
      document.getElementById('fields').hidden = on;
      document.getElementById('btn-line').classList.toggle('active', on);
      select(null);
      if (on) lineInput.focus();
    }
  };
})();

// Remonte l'image pour que la balle ne soit pas cachée derrière le panneau
function updateViewOffset() {
  if (!document.getElementById('keypad').hidden) return;
  const w = window.innerWidth, h = window.innerHeight;
  camera.setViewOffset(w, h, 0, Math.round(document.getElementById('panel').offsetHeight * 0.7), w, h);
}

document.getElementById('btn-club-tip').addEventListener('click', e => {
  document.getElementById('club-select').value = e.currentTarget.dataset.club;
});
// Lecture d'une photo de l'écran Trackman
const scanChoice = document.getElementById('scan-choice');
const scanBtn = document.getElementById('btn-scan');
scanBtn.addEventListener('click', () => {
  scanChoice.hidden = !scanChoice.hidden;
  updateViewOffset();
});
['camera', 'gallery'].forEach(kind => {
  const input = document.getElementById(`scan-${kind}`);
  document.getElementById(`btn-scan-${kind}`).addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    scanChoice.hidden = true;
    updateViewOffset();
    scanBtn.disabled = true;
    shotEntry.fill({}); // jamais d'anciens chiffres si la lecture échoue
    setStatusRaw('Lecture de la photo...');
    await new Promise(done => setTimeout(done, 60)); // laisse le message s'afficher
    try {
      const { values } = await scanFile(file);
      if (!Object.keys(values).length) {
        setStatusRaw("Écran non reconnu : cadre bien les cases blanches, de face et sans reflet");
        return;
      }
      const missing = shotEntry.fill(values);
      setStatusRaw(missing.length
        ? `Non lu : ${missing.join(', ')}. Complète à la main, puis trace`
        : 'Écran lu : vérifie les chiffres, puis trace le coup');
    } catch (err) {
      console.error(err);
      setStatusRaw("Cette image n'a pas pu être ouverte");
    } finally {
      scanBtn.disabled = false;
    }
  });
});

const soundBtn = document.getElementById('btn-sound');
const showSound = () => { soundBtn.textContent = soundOn() ? 'Son : activé' : 'Son : coupé'; };
soundBtn.addEventListener('click', () => { toggleSound(); unlockSound(); showSound(); });
showSound();

const courseSelect = document.getElementById('course-select');
[...new Set(COURSES.map(c => c.group))].forEach(group => {
  const og = document.createElement('optgroup');
  og.label = group;
  COURSES.filter(c => c.group === group).forEach(c => og.appendChild(new Option(c.label, c.id)));
  courseSelect.appendChild(og);
});

document.getElementById('btn-undo').addEventListener('click', undoLastShot);
document.getElementById('btn-summary-undo').addEventListener('click', undoLastShot);
document.getElementById('btn-line').addEventListener('click', () => shotEntry.toggleLine());
document.getElementById('opt-putts').addEventListener('change', e => {
  autoPutts = e.target.checked;
  if (!anim) saveGame();
});
document.getElementById('opt-chip').addEventListener('change', e => {
  chipShot = e.target.checked;
  if (!anim) saveGame();
});
document.getElementById('btn-rules').addEventListener('click', () => {
  document.getElementById('rules-body').innerHTML = rulesHtml({ autoPutts, chipShot });
  document.getElementById('rules-modal').classList.add('open');
});
document.getElementById('btn-close-rules').addEventListener('click', closeModals);
document.getElementById('rules-modal').addEventListener('click', e => { if (e.target.id === 'rules-modal') closeModals(); });
document.getElementById('btn-new-game').addEventListener('click', () => {
  if (anim || !confirm("Commencer une nouvelle partie au premier trou ? Les trous terminés restent dans l'historique.")) return;
  playerMgr.players.forEach(p => { p.scoresByHole = {}; });
  roundIds = {};
  closeModals();
  selectHole(0, true);
});

document.getElementById('course-select').addEventListener('change', e => {
  if (canLeaveHole()) loadCourse(e.target.value);
  else e.target.value = course.currentCourseUrl;
});
document.getElementById('hole-select').addEventListener('change', e => goToHole(parseInt(e.target.value, 10)));
document.getElementById('btn-trace').addEventListener('click', traceShot);
document.getElementById('shot-input').addEventListener('keydown', e => { if (e.key === 'Enter') traceShot(); });

document.getElementById('btn-left').addEventListener('click', () => {
  if (anim) return;
  aimAngle -= 0.0436;
  updateAimAndCamera(true);
});
document.getElementById('btn-right').addEventListener('click', () => {
  if (anim) return;
  aimAngle += 0.0436;
  updateAimAndCamera(true);
});
document.getElementById('btn-center').addEventListener('click', () => {
  const p = playerMgr.getActive();
  const hole = course.currentHole;
  if (anim || !hole || !p) return;
  baseAngle = Math.atan2(hole.end.x - p.pos.x, -(hole.end.z - p.pos.z));
  aimAngle = baseAngle;
  updateAimAndCamera(true);
});
document.getElementById('btn-route').addEventListener('click', () => {
  const p = playerMgr.getActive();
  if (anim || !course.currentHole || !p) return;
  aimAlongHole(p);
  updateAimAndCamera(true);
});
document.getElementById('btn-isolate').addEventListener('click', e => {
  if (anim) return;
  isolateMode = !isolateMode;
  e.target.classList.toggle('active', isolateMode);
  e.target.textContent = isolateMode ? 'Trou seul' : 'Tout';
  selectHole(course.currentHoleIdx, false);
});
document.getElementById('btn-cam').addEventListener('click', e => {
  isOverviewCam = !isOverviewCam;
  e.target.textContent = isOverviewCam ? 'Vue joueur' : 'Vue haute';
  updateAimAndCamera(true);
});
document.getElementById('btn-reset').addEventListener('click', () => goToHole(course.currentHoleIdx));

// Historique
function renderHistory(status = '') {
  const body = document.getElementById('history-body');
  const open = new Set([...body.querySelectorAll('details[open]')].map(d => d.dataset.id));
  body.innerHTML = historyHtml(open);
  document.getElementById('history-status').textContent = status;
  document.getElementById('btn-backup').disabled = document.getElementById('btn-csv').disabled = !roundCount();
}

async function shareFile(file) {
  if (/; wv\)/.test(navigator.userAgent)) {
    return renderHistory("L'export ne fonctionne pas dans l'APK. Installe le jeu depuis Chrome pour en profiter.");
  }
  // Sur téléphone : feuille de partage (Fichiers, Mail, WhatsApp...). Sur ordinateur : téléchargement.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

document.getElementById('btn-history').addEventListener('click', () => {
  renderHistory();
  document.getElementById('history-modal').classList.add('open');
});
document.getElementById('btn-close-history').addEventListener('click', closeModals);
document.getElementById('history-modal').addEventListener('click', e => { if (e.target.id === 'history-modal') closeModals(); });
document.getElementById('history-body').addEventListener('click', e => {
  const id = e.target.dataset.remove;
  if (!id) return;
  if (Object.values(roundIds).includes(id)) return renderHistory('Cette partie est en cours : touche d\'abord « Nouvelle partie » dans Joueurs.');
  if (!confirm('Supprimer définitivement cette partie ?')) return;
  removeRound(id);
  renderHistory('Partie supprimée.');
});
document.getElementById('btn-backup').addEventListener('click', () => shareFile(backupFile()));
document.getElementById('btn-csv').addEventListener('click', () => shareFile(csvFile()));
document.getElementById('btn-restore').addEventListener('click', () => document.getElementById('restore-file').click());
document.getElementById('restore-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  const n = restore(await file.text());
  e.target.value = '';
  renderHistory(n === null ? "Ce fichier n'est pas une sauvegarde du jeu." : n ? `${n} partie${n > 1 ? 's' : ''} ajoutée${n > 1 ? 's' : ''}.` : 'Toutes ces parties étaient déjà là.');
});

document.getElementById('btn-players').addEventListener('click', () => {
  refreshPlayersModal();
  document.getElementById('players-modal').classList.add('open');
});
document.getElementById('btn-close-players').addEventListener('click', closeModals);
document.getElementById('btn-new-player').addEventListener('click', () => openEditor());
document.getElementById('btn-editor-cancel').addEventListener('click', closeEditor);
document.getElementById('btn-editor-save').addEventListener('click', saveEditor);
document.getElementById('player-name').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
document.getElementById('bag-list').addEventListener('change', countBag);
document.getElementById('btn-bag-none').addEventListener('click', () => {
  document.querySelectorAll('#bag-list input').forEach(i => { i.checked = false; });
  countBag();
});
document.getElementById('players-modal').addEventListener('click', e => { if (e.target.id === 'players-modal') closeModals(); });

document.getElementById('btn-close-summary').addEventListener('click', closeModals);
document.getElementById('btn-replay-hole').addEventListener('click', () => selectHole(course.currentHoleIdx, true));
document.getElementById('btn-next-hole').addEventListener('click', () => {
  if (course.currentHoleIdx + 1 < course.holes.length) goToHole(course.currentHoleIdx + 1);
});
document.getElementById('summary-modal').addEventListener('click', e => { if (e.target.id === 'summary-modal') closeModals(); });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  updateViewOffset();
});

// =========================================================
// 8. BOUCLE D'ANIMATION PRINCIPALE
// =========================================================
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  texWater.offset.x = (elapsed * 0.015) % 1;
  texWater.offset.y = (elapsed * 0.009) % 1;
  flagPivot.rotation.y = baseAngle + Math.sin(elapsed * 2.8) * 0.2;

  updateParticles(dt);

  if (anim) {
    const p = playerMgr.players[anim.playerIdx];
    const hole = course.currentHole;

    if (anim.phase === 'air') {
      // Ralenti à l'approche du sol
      anim.airTime += dt * (anim.airTime > anim.airDuration - 0.3 ? 0.4 : 1);
      if (anim.treeTime !== null && anim.airTime >= anim.treeTime) {
        anim.treeTime = null;
        play('tree');
        spawnImpactBurst(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z, 'rough', 0.9);
      }
      const t = Math.min(1, anim.airTime / anim.airDuration);
      const pt = anim.airCurve.getPoint(t);
      p.mesh.position.copy(pt);
      camera.position.lerp(
        new THREE.Vector3(pt.x - Math.sin(aimAngle) * 20, pt.y + 8, pt.z + Math.cos(aimAngle) * 20),
        0.09
      );
      controls.target.lerp(pt, 0.14);

      if (t >= 1) {
        anim.phase = 'ground';
        anim.groundTime = 0;
      }
    } else if (anim.phase === 'ground') {
      anim.groundTime += dt * (anim.airCurve && anim.groundTime < 0.45 ? 0.4 : 1);
      const frames = anim.groundSim.frames;

      // Déclenchement des gerbes de particules aux instants exacts des rebonds
      anim.groundSim.impacts.forEach(imp => {
        if (!imp.fired && anim.groundTime >= imp.time) {
          imp.fired = true;
          if (imp.kind !== 'settle') play(imp.zone === 'water' ? 'water' : imp.zone === 'bunker' ? 'bunker' : 'bounce', imp.intensity);
          spawnImpactBurst(imp.x, imp.y, imp.z, imp.zone, imp.intensity);
        }
      });

      const fFloat = anim.groundTime / FIXED_DT;
      const idx = Math.min(frames.length - 1, Math.floor(fFloat));
      const fNext = Math.min(frames.length - 1, idx + 1);
      const alpha = Math.min(1, fFloat - idx);

      const a = frames[idx];
      const b = frames[fNext];
      p.mesh.position.set(
        a.x + (b.x - a.x) * alpha,
        a.y + (b.y - a.y) * alpha,
        a.z + (b.z - a.z) * alpha
      );

      // Caméra légèrement rapprochée pour bien lire le rebond / bunker / green
      camera.position.lerp(
        new THREE.Vector3(
          p.mesh.position.x - Math.sin(aimAngle) * 14,
          p.mesh.position.y + 5.2,
          p.mesh.position.z + Math.cos(aimAngle) * 14
        ),
        0.075
      );
      controls.target.lerp(p.mesh.position, 0.16);

      if (anim.groundTime >= anim.groundSim.totalDuration) {
        anim.groundSim.impacts.forEach(imp => {
          if (!imp.fired) {
            imp.fired = true;
            spawnImpactBurst(imp.x, imp.y, imp.z, imp.zone, imp.intensity);
          }
        });
        anim.phase = 'landed';
      }
    }

    if (anim.phase === 'landed') {
      const lastFrame = anim.groundSim.frames[anim.groundSim.frames.length - 1];
      const landX = lastFrame ? lastFrame.x : p.mesh.position.x;
      const landZ = lastFrame ? lastFrame.z : p.mesh.position.z;
      const landY = lastFrame ? lastFrame.y : p.mesh.position.y;
      const zone = anim.chip ? 'green' : anim.groundSim.finalZone === 'water' ? 'water' : course.detectZone(landX, landZ);
      const dist = Math.round(Math.hypot(hole.end.x - landX, hole.end.z - landZ));

      if (zone === 'water' || zone === 'ob') {
        play('penalty');
        p.strokes++;
        const markColor = zone === 'ob' ? 0xf87171 : 0x38bdf8;
        if (anim.airTube) anim.airTube.material.color.setHex(markColor);
        if (anim.groundTrail?.material) anim.groundTrail.material.color.setHex(markColor);

        const ring = new THREE.Mesh(
          new THREE.RingGeometry(1.1, 2.0, 24),
          new THREE.MeshBasicMaterial({ color: markColor, side: THREE.DoubleSide })
        );
        ring.rotation.x = -Math.PI / 2;
        const ringY = zone === 'water' ? SURFACE_TOP.water + 0.08 : course.getSurfaceY(landX, landZ) - BALL_RADIUS + 0.08;
        ring.position.set(landX, ringY, landZ);
        trailGroup.add(ring);

        p.pos.copy(anim.start);
        p.zone = course.detectZone(anim.start.x, anim.start.z);

        const msg = zone === 'ob'
          ? `Hors-limites ! +1 — ${p.name} rejoue (coup #${p.strokes + 1})`
          : `${anim.groundSim.summaryNote} +1 — ${p.name} rejoue (coup #${p.strokes + 1})`;
        setStatusZone(zone, msg);
        playerMgr.renderHud(hole, () => {});

        anim.phase = 'hold';
        anim.timer = 1.6;
        anim.action = 'penalty';
      } else {
        p.pos.set(landX, landY, landZ);
        p.mesh.position.copy(p.pos);
        p.zone = zone;

        const exactDist = Math.hypot(hole.end.x - landX, hole.end.z - landZ);
        if (anim.chip) {
          const { error, chips } = anim.chip;
          const putts = autoPutts ? anim.chip.putts : 0;
          p.strokes += chips - 1 + putts; // le coup joué est déjà compté
          finishHole(p, `rattrapage à ${error.toFixed(1).replace('.', ',')} m de la cible, +${plural(chips + putts, 'coup')}`);
        } else if (exactDist <= 0.5) {
          finishHole(p, 'dans le trou !');
        } else if (zone === 'green') {
          const putts = autoPutts ? autoPuttCount(exactDist) : 0;
          p.strokes += putts;
          finishHole(p, `sur le green à ${dist} m${putts ? `, +${plural(putts, 'putt')}` : ''}`);
        } else if (exactDist <= CHIP_ZONE && !chipShot) {
          const r = chipResult(zone);
          const added = r.chips + (autoPutts ? r.putts : 0);
          p.strokes += added;
          finishHole(p, `${SURFACE_PROPS[zone].label.toLowerCase()} à ${dist} m, petit jeu +${plural(added, 'coup')}`);
        } else if (exactDist <= CHIP_ZONE) {
          setStatusZone(zone, `${p.name} : à ${dist} m, hors du green — coup de rattrapage à jouer`);
        } else {
          setStatusZone(zone, `${p.name} : ${anim.groundSim.summaryNote} — Reste ${dist} m`);
        }
        playerMgr.renderHud(hole, () => {});
        drawMinimap();

        anim.phase = 'hold';
        anim.timer = playerMgr.players.length > 1 ? 1.35 : 0.85;
        anim.action = 'next';
      }
    } else if (anim.phase === 'hold') {
      anim.timer -= dt;
      if (anim.timer <= 0) {
        const action = anim.action;
        anim = null;
        refreshUndoButton();
        saveGame();
        if (action === 'penalty') {
          p.mesh.position.copy(p.pos);
          aimAlongHole(p);
          syncVisuals();
          updateAimAndCamera(true);
        } else {
          const nextIdx = playerMgr.pickNextIndex(hole);
          if (nextIdx === -1) {
            syncVisuals();
            showHoleSummary();
          } else {
            switchToPlayer(nextIdx, playerMgr.players.length > 1);
            saveGame();
          }
        }
      }
    }
  }

  controls.update();
  skyDome.position.copy(camera.position);
  renderer.render(scene, camera);
}

const savedGame = readSavedGame();
if (savedGame) {
  autoPutts = savedGame.autoPutts !== false;
  chipShot = savedGame.chipShot !== false;
  if (savedGame.rounds && typeof savedGame.rounds === 'object') roundIds = { ...savedGame.rounds };
}
document.getElementById('opt-chip').checked = chipShot;
document.getElementById('opt-putts').checked = autoPutts;
playerMgr.init(savedGame?.players);
updateViewOffset();
const firstLoad = loadCourse(savedGame?.courseId || COURSES[0].id, savedGame);
animate();

// Nouveautés, une fois le parcours affiché
function showNews(list, title) {
  document.getElementById('news-title').textContent = title;
  document.getElementById('news-body').innerHTML = newsHtml(list);
  document.getElementById('news-modal').classList.add('open');
}
document.getElementById('btn-close-news').addEventListener('click', () => {
  document.getElementById('news-modal').classList.remove('open');
  markSeen();
});
document.getElementById('btn-news').addEventListener('click', () => showNews(NEWS, 'Nouveautés'));
firstLoad.then(() => {
  const fresh = unseenNews(!!savedGame);
  if (fresh.length) showNews(fresh, 'Le jeu a été mis à jour');
  else markSeen();
});

// Nouvelle version mise en ligne pendant que le jeu est ouvert ou resté en arrière-plan
const updateBanner = document.getElementById('update-banner');
let lastCheck = 0;
let postponed = 0;
async function checkUpdate() {
  if (document.hidden || Date.now() - lastCheck < 60000) return;
  lastCheck = Date.now();
  const v = await onlineVersion();
  if (v && v > VERSION && v !== postponed) {
    updateBanner.dataset.version = v;
    updateBanner.hidden = false;
    updateViewOffset();
  }
}
document.addEventListener('visibilitychange', checkUpdate);
setInterval(checkUpdate, 15 * 60000);
setTimeout(checkUpdate, 4000);
document.getElementById('btn-update').addEventListener('click', () => {
  if (anim) return setStatusRaw("Attends l'arrêt de la balle, puis touche « Mettre à jour »");
  saveGame();
  location.reload();
});
document.getElementById('btn-update-later').addEventListener('click', () => {
  postponed = Number(updateBanner.dataset.version);
  updateBanner.hidden = true;
  updateViewOffset();
});

// Jeu sans réseau : le téléphone garde une copie du jeu et des parcours
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const offline = document.getElementById('offline-status');
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data?.offlineReady) offline.textContent = '✓ Jeu et parcours enregistrés : jouable sans réseau.';
  });
  navigator.serviceWorker.register('./sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(reg => reg.active.postMessage({ courses: [...new Set(COURSES.map(c => c.url))] }))
    .catch(err => console.warn('Mode sans réseau indisponible', err));
}
