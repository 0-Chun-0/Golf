import * as THREE from 'three';

function makeGrassTexture(c1, c2, stripeW = 48, noiseCount = 3500, size = 256) {
  const cvs = document.createElement('canvas');
  cvs.width = cvs.height = size;
  const ctx = cvs.getContext('2d');
  if (stripeW > 0) {
    for (let y = 0; y < size; y += stripeW) {
      ctx.fillStyle = (Math.floor(y / stripeW) % 2 === 0) ? c1 : c2;
      ctx.fillRect(0, y, size, stripeW);
    }
  } else {
    ctx.fillStyle = c1;
    ctx.fillRect(0, 0, size, size);
  }
  for (let i = 0; i < noiseCount; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = 0.04 + Math.random() * 0.1;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,230,${a})` : `rgba(10,35,10,${a})`;
    ctx.fillRect(x, y, 2, 2 + Math.random() * 2);
  }
  const tex = new THREE.CanvasTexture(cvs);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeSandTexture() {
  const size = 256;
  const cvs = document.createElement('canvas');
  cvs.width = cvs.height = size;
  const ctx = cvs.getContext('2d');
  ctx.fillStyle = '#f2dfa8';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 8) {
    ctx.fillStyle = 'rgba(182, 148, 86, 0.28)';
    ctx.fillRect(0, y, size, 3);
    ctx.fillStyle = 'rgba(255, 250, 230, 0.25)';
    ctx.fillRect(0, y + 3, size, 2);
  }
  for (let i = 0; i < 4000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(155,120,62,0.18)';
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(cvs);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(0.18, 0.18);
  return tex;
}

function makeWaterTexture() {
  const size = 256;
  const cvs = document.createElement('canvas');
  cvs.width = cvs.height = size;
  const ctx = cvs.getContext('2d');
  ctx.fillStyle = '#1b82b8';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 160; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const w = 16 + Math.random() * 34;
    ctx.fillStyle = Math.random() > 0.45 ? 'rgba(186,230,253,0.16)' : 'rgba(12,74,110,0.2)';
    ctx.beginPath();
    ctx.ellipse(x, y, w, 3, 0.1, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(cvs);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(0.06, 0.06);
  return tex;
}

export function makeSkyTexture() {
  const cvs = document.createElement('canvas');
  cvs.width = 1024;
  cvs.height = 512;
  const ctx = cvs.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#1f64b5');
  grad.addColorStop(0.32, '#5ca4e6');
  grad.addColorStop(0.50, '#cde8fa');
  grad.addColorStop(0.54, '#d9eef5');
  grad.addColorStop(1.0, '#3a6633');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 42; i++) {
    const cx = Math.random() * 1024;
    const cy = 115 + Math.random() * 125;
    const puffs = 3 + Math.floor(Math.random() * 4);
    for (let p = 0; p < puffs; p++) {
      const rx = 20 + Math.random() * 38;
      const ry = 8 + Math.random() * 14;
      ctx.fillStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.25})`;
      ctx.beginPath();
      ctx.ellipse(cx + (p - puffs / 2) * 26, cy + (Math.random() - 0.5) * 10, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Une seule texture par distance, réutilisée à chaque changement de visée
const distanceMaterials = new Map();

export function makeDistanceSprite(text) {
  if (!distanceMaterials.has(text)) distanceMaterials.set(text, makeDistanceMaterial(text));
  const sp = new THREE.Sprite(distanceMaterials.get(text));
  sp.scale.set(11, 4.1, 1);
  return sp;
}

function makeDistanceMaterial(text) {
  const cvs = document.createElement('canvas');
  cvs.width = 128;
  cvs.height = 48;
  const ctx = cvs.getContext('2d');
  ctx.fillStyle = 'rgba(11, 20, 15, 0.78)';
  ctx.beginPath();
  ctx.roundRect(4, 4, 120, 40, 12);
  ctx.fill();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 25);
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
}

export function makeNameSprite(text, color) {
  const cvs = document.createElement('canvas');
  cvs.width = 256;
  cvs.height = 56;
  const ctx = cvs.getContext('2d');
  const label = text.length > 14 ? text.slice(0, 13) + '…' : text;
  ctx.font = 'bold 26px system-ui, sans-serif';
  const tw = Math.min(232, Math.max(88, ctx.measureText(label).width + 36));
  const x = (256 - tw) / 2;
  ctx.fillStyle = 'rgba(11, 20, 15, 0.85)';
  ctx.beginPath();
  ctx.roundRect(x, 6, tw, 44, 14);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 29);
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(10, 2.2, 1);
  return sp;
}

// Textures partagées
export const texFairway = makeGrassTexture('#54b43e', '#439c30', 64, 4000);
texFairway.repeat.set(0.055, 0.055);
texFairway.center.set(0.5, 0.5);

export const texGreen = makeGrassTexture('#6be05a', '#5bcb4b', 32, 3000);
texGreen.repeat.set(0.08, 0.08);

export const texTee = makeGrassTexture('#5fd24c', '#4ebb3d', 32, 2000);
texTee.repeat.set(0.11, 0.11);

export const texRough = makeGrassTexture('#336625', '#2a551e', 0, 5500);
texRough.repeat.set(16, 16);

export const texSand = makeSandTexture();
export const texWater = makeWaterTexture();

// Matériaux PBR partagés
export const materials = {
  fairway: new THREE.MeshStandardMaterial({ map: texFairway, roughness: 0.9, metalness: 0.0 }),
  fringe: new THREE.MeshStandardMaterial({ color: 0x3f912d, roughness: 0.95 }),
  green: new THREE.MeshStandardMaterial({ map: texGreen, roughness: 0.85, metalness: 0.0 }),
  tee: new THREE.MeshStandardMaterial({ map: texTee, roughness: 0.86 }),
  sand: new THREE.MeshStandardMaterial({ map: texSand, roughness: 0.96, metalness: 0.0 }),
  sandEdge: new THREE.MeshStandardMaterial({ color: 0xb9985a, roughness: 1.0 }),
  bunkerLip: new THREE.MeshStandardMaterial({ color: 0x2e6122, roughness: 0.98 }),
  water: new THREE.MeshStandardMaterial({ map: texWater, roughness: 0.16, metalness: 0.15, transparent: true, opacity: 0.94 }),
  shore: new THREE.MeshStandardMaterial({ color: 0xc2ab78, roughness: 0.96 }),
  roughTerrain: new THREE.MeshStandardMaterial({ map: texRough, roughness: 0.98, vertexColors: true }),
  ghostFairway: new THREE.MeshStandardMaterial({ color: 0x3b7a30, roughness: 0.95, transparent: true, opacity: 0.35 }),
  obStake: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 }),
  obCap: new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 })
};
