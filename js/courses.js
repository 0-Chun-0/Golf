import * as THREE from 'three';
import { texFairway, materials } from './textures.js';
import { getLoopName } from './catalog.js';

export const OB_MARGIN = 35;
export const BALL_RADIUS = 0.55;

// Hauteurs exactes du dessus de chaque surface extrudée
export const SURFACE_TOP = {
  water: 0.07,
  fairway: 0.21,
  tee: 0.34,
  green: 0.38,
  bunker: 0.35
};

const MAX_TOTAL_TREES = 320;
const WATERWAY_WIDTHS = {
  river: 7.0,
  canal: 6.0,
  stream: 2.8,
  brook: 2.6,
  ditch: 1.8,
  drain: 1.8
};

// Matériaux partagés pour les arbres (évite de les recréer à chaque trou)
const treeMaterials = {
  trunk: new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 1.0 }),
  pine1: new THREE.MeshStandardMaterial({ color: 0x1e4d23, roughness: 0.92 }),
  pine2: new THREE.MeshStandardMaterial({ color: 0x26632a, roughness: 0.90 }),
  leaf: new THREE.MeshStandardMaterial({ color: 0x3b7d2c, roughness: 0.88 })
};

export function disposeGroup(grp) {
  while (grp.children.length > 0) {
    const obj = grp.children.pop();
    if (obj.geometry) obj.geometry.dispose();
    if (obj.children && obj.children.length) disposeGroup(obj);
  }
}

export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x, zi = ring[i].z;
    const xj = ring[j].x, zj = ring[j].z;
    const intersect = ((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPoly(x, z, feat) {
  if (x < feat.minX || x > feat.maxX || z < feat.minZ || z > feat.maxZ) return false;
  if (!pointInRing(x, z, feat.outer)) return false;
  if (feat.innerHoles && feat.innerHoles.length > 0) {
    for (let i = 0; i < feat.innerHoles.length; i++) {
      if (pointInRing(x, z, feat.innerHoles[i])) return false;
    }
  }
  return true;
}

function pointToSegDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  let t = 0;
  if (lenSq > 1e-5) t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  return Math.hypot(px - (ax + t * vx), pz - (az + t * vz));
}

function distToPolyline(px, pz, poly) {
  let min = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const d = pointToSegDist(px, pz, poly[i].x, poly[i].z, poly[i + 1].x, poly[i + 1].z);
    if (d < min) min = d;
  }
  return min;
}

function samplePolyline(poly, step = 12) {
  const out = [];
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i], b = poly[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  if (poly.length) out.push(poly[poly.length - 1]);
  return out;
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function makeRng(seed) {
  let s = ((seed + 1) * 16807) % 2147483647;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function parseNumericTag(val) {
  if (val === undefined || val === null) return NaN;
  const m = String(val).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
}

function resolveLeafType(props) {
  const lt = props.leaf_type || '';
  const wd = props.wood || '';
  if (lt === 'needleleaved' || wd === 'coniferous') return 'pine';
  if (lt === 'broadleaved' || wd === 'deciduous') return 'leaf';
  return 'mixed';
}

function normalizeType(props) {
  if (!props) return null;
  const g = (props.golf || '').split(';')[0];
  if (g === 'fairway') return 'fairway';
  if (g === 'green') return 'green';
  if (g === 'tee') return 'tee';
  if (g === 'bunker' || g === 'sand_trap' || g === 'waste_area') return 'bunker';
  if (g === 'water_hazard' || g === 'lateral_water_hazard' || g === 'water' || g === 'pond') return 'water';
  if (props.natural === 'water' || props.water) return 'water';
  if (props.waterway === 'riverbank' || props.waterway === 'basin' || props.waterway === 'pond') return 'water';
  return null;
}

function computeRingMeta(outer) {
  let cx = 0, cz = 0;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < outer.length; i++) {
    const p = outer[i];
    cx += p.x; cz += p.z;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { cx: cx / outer.length, cz: cz / outer.length, minX, maxX, minZ, maxZ };
}

export class CourseManager {
  constructor() {
    this.trees = [];
    this.origin = { lat: 0, lon: 0 };
    this.parsedFeatures = [];
    this.parsedRoughs = [];
    this.parsedForests = [];
    this.parsedTrees = [];
    this.parsedTreeRows = [];
    this.parsedWaterways = [];
    this.holes = [];      // trous du parcours choisi
    this.allHoles = [];   // tous les trous du fichier (parcours voisins compris)
    this.currentCourseUrl = '';
    this.currentHoleIdx = 0;
    this.currentHole = null;
    this.activeHoleFeatures = [];
    this.activeWaterways = [];
    this.obStakePositions = [];
    this.terrainBounds = { minX: -500, maxX: 500, minZ: -500, maxZ: 500 };
  }

  getHoleKey(holeIdx = this.currentHoleIdx) {
    return `${this.currentCourseUrl}::${holeIdx}`;
  }

  gpsToXZ(lon, lat) {
    const x = (lon - this.origin.lon) * 111320 * Math.cos((this.origin.lat * Math.PI) / 180);
    const z = -(lat - this.origin.lat) * 111320;
    return { x, z };
  }

  cleanRing(coords) {
    const pts = [];
    for (let i = 0; i < coords.length; i++) {
      const p = this.gpsToXZ(coords[i][0], coords[i][1]);
      if (pts.length === 0 || Math.hypot(p.x - pts[pts.length - 1].x, p.z - pts[pts.length - 1].z) > 0.12) {
        pts.push(p);
      }
    }
    if (pts.length > 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].z - pts[pts.length - 1].z) < 0.25) {
      pts.pop();
    }
    return pts;
  }

  featureDistanceToHole(feat, hole) {
    for (let i = 0; i < hole.samples.length; i++) {
      const s = hole.samples[i];
      if (pointInRing(s.x, s.z, feat.outer)) return 0;
    }
    let min = distToPolyline(feat.cx, feat.cz, hole.polyline);
    const step = Math.max(1, Math.floor(feat.outer.length / 28));
    for (let i = 0; i < feat.outer.length; i += step) {
      const p = feat.outer[i];
      const d = distToPolyline(p.x, p.z, hole.polyline);
      if (d < min) min = d;
    }
    return min;
  }

  featureDistanceToPoint(feat, px, pz) {
    if (pointInRing(px, pz, feat.outer)) return 0;
    let min = Math.hypot(feat.cx - px, feat.cz - pz);
    for (let i = 0; i < feat.outer.length; i++) {
      const d = Math.hypot(feat.outer[i].x - px, feat.outer[i].z - pz);
      if (d < min) min = d;
    }
    return min;
  }

  belongsToHole(feat, hole) {
    const others = this.allHoles;
    const t = feat.type;
    const featRef = parseInt(feat.ref || '0', 10);

    if (t === 'green') {
      const dEnd = this.featureDistanceToPoint(feat, hole.end.x, hole.end.z);
      if (dEnd === 0) return true; // le drapeau est dessus (y compris double green partagé)
      if (featRef && hole.ref && featRef === hole.ref && dEnd < 60) return true;
      if (dEnd > 38) return false;
      for (let j = 0; j < others.length; j++) {
        if (others[j] === hole) continue;
        if (this.featureDistanceToPoint(feat, others[j].end.x, others[j].end.z) + 2 < dEnd) return false;
      }
      return true;
    }

    if (t === 'tee') {
      if (featRef && hole.ref && featRef !== hole.ref) return false;
      const dStart = this.featureDistanceToPoint(feat, hole.start.x, hole.start.z);
      const dCurr = this.featureDistanceToHole(feat, hole);
      if (dStart > 55 && dCurr > 18) return false;
      for (let j = 0; j < others.length; j++) {
        if (others[j] === hole) continue;
        if (this.featureDistanceToPoint(feat, others[j].start.x, others[j].start.z) + 6 < dStart) return false;
      }
      return true;
    }

    if (t === 'fairway') {
      const dCurr = this.featureDistanceToHole(feat, hole);
      if (dCurr > 32) return false;
      if (dCurr === 0) return true;
      for (let j = 0; j < others.length; j++) {
        if (others[j] === hole) continue;
        if (this.featureDistanceToHole(feat, others[j]) + 4 < dCurr) return false;
      }
      return true;
    }

    if (t === 'bunker') {
      const dCurr = this.featureDistanceToHole(feat, hole);
      const dEnd = this.featureDistanceToPoint(feat, hole.end.x, hole.end.z);
      if (dEnd <= 38) return true;
      if (dCurr > 56) return false;
      for (let j = 0; j < others.length; j++) {
        if (others[j] === hole) continue;
        if (this.featureDistanceToHole(feat, others[j]) + 12 < dCurr) return false;
      }
      return true;
    }

    if (t === 'water') {
      return this.featureDistanceToHole(feat, hole) <= 80;
    }

    return false;
  }

  distToHoleArea(x, z) {
    if (!this.currentHole) return 0;
    let minD = distToPolyline(x, z, this.currentHole.polyline);
    for (let i = 0; i < this.activeHoleFeatures.length; i++) {
      const f = this.activeHoleFeatures[i];
      if (f.type === 'water') continue;
      if (x < f.minX - minD || x > f.maxX + minD || z < f.minZ - minD || z > f.maxZ + minD) continue;
      if (pointInRing(x, z, f.outer)) return 0;
      const ring = f.outer;
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k];
        const b = ring[(k + 1) % ring.length];
        const d = pointToSegDist(x, z, a.x, a.z, b.x, b.z);
        if (d < minD) minD = d;
      }
    }
    return minD;
  }

  getHillHeight(x, z, d, seedIdx = this.currentHoleIdx) {
    const ramp = smoothstep(14, 52, d);
    const rawHill =
      Math.sin(x * 0.022 + seedIdx) * Math.cos(z * 0.019) * 6.5 +
      Math.sin(x * 0.048 - z * 0.036) * 2.8 +
      Math.cos((x + z) * 0.012) * 5.0 + 4.5;
    return Math.max(0, rawHill) * ramp;
  }

  detectZone(x, z) {
    for (const f of this.activeHoleFeatures) if (f.type === 'green' && pointInRing(x, z, f.outer)) return 'green';
    for (const f of this.activeHoleFeatures) if (f.type === 'bunker' && pointInRing(x, z, f.outer)) return 'bunker';
    for (const f of this.activeHoleFeatures) if (f.type === 'water' && pointInRing(x, z, f.outer)) return 'water';
    for (const w of this.activeWaterways) {
      if (x >= w.minX && x <= w.maxX && z >= w.minZ && z <= w.maxZ && distToPolyline(x, z, w.points) <= w.halfWidth) {
        return 'water';
      }
    }
    for (const f of this.activeHoleFeatures) if (f.type === 'tee' && pointInRing(x, z, f.outer)) return 'tee';
    for (const f of this.activeHoleFeatures) if (f.type === 'fairway' && pointInRing(x, z, f.outer)) return 'fairway';
    const b = this.terrainBounds;
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ || this.distToHoleArea(x, z) > OB_MARGIN) {
      return 'ob';
    }
    return 'rough';
  }

  // Point à viser : le drapeau s'il est à portée, sinon le tracé du trou à "reach" mètres devant
  getAimPoint(pos, reach) {
    const hole = this.currentHole;
    if (Math.hypot(hole.end.x - pos.x, hole.end.z - pos.z) <= reach) return hole.end;
    const pts = hole.polyline;
    let best = Infinity, seg = 0, along = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const vx = pts[i + 1].x - pts[i].x, vz = pts[i + 1].z - pts[i].z;
      const t = clamp(((pos.x - pts[i].x) * vx + (pos.z - pts[i].z) * vz) / (vx * vx + vz * vz || 1), 0, 1);
      const d = Math.hypot(pos.x - pts[i].x - vx * t, pos.z - pts[i].z - vz * t);
      if (d < best) { best = d; seg = i; along = t; }
    }
    let left = reach;
    for (let i = seg; i < pts.length - 1; i++) {
      const vx = pts[i + 1].x - pts[i].x, vz = pts[i + 1].z - pts[i].z;
      const len = Math.hypot(vx, vz) || 1;
      const from = i === seg ? along * len : 0;
      if (left <= len - from) {
        const t = (from + left) / len;
        return { x: pts[i].x + vx * t, z: pts[i].z + vz * t };
      }
      left -= len - from;
    }
    return hole.end;
  }

  // Arbre touché au point (x, y, z), ou null. "from" : on ignore l'arbre collé à la balle au départ.
  hitTree(x, y, z, from) {
    for (const t of this.trees) {
      const d = Math.hypot(x - t.x, z - t.z);
      if (d > 4 * t.sx) continue;
      if (Math.hypot(from.x - t.x, from.z - t.z) < 5) continue;
      const h = (y - t.y) / t.sy; // hauteur ramenée au modèle d'arbre
      if (h < 0) continue;
      let r = h < 3.6 ? 0.55 : 0;
      if (t.kind === 'pine') {
        if (h > 1.8 && h < 11) r = Math.max(r, 3.2 * (1 - (h - 1.8) / 9.2));
      } else {
        const k = (h - 5.3) / 2.9;
        if (Math.abs(k) < 1) r = Math.max(r, 3.3 * Math.sqrt(1 - k * k));
      }
      if (d < r * t.sx) return t;
    }
    return null;
  }

  // Retourne la hauteur exacte du CENTRE de la balle posée sur la surface (x, z)
  getSurfaceY(x, z) {
    const zone = this.detectZone(x, z);
    if (SURFACE_TOP[zone] !== undefined) {
      return SURFACE_TOP[zone] + BALL_RADIUS;
    }
    const h = this.getHillHeight(x, z, this.distToHoleArea(x, z), this.currentHoleIdx);
    return h + BALL_RADIUS;
  }

  async loadCourse({ id, url, loop }) {
    this.currentCourseUrl = id;
    this.parsedFeatures = [];
    this.parsedRoughs = [];
    this.parsedForests = [];
    this.parsedTrees = [];
    this.parsedTreeRows = [];
    this.parsedWaterways = [];
    this.holes = [];
    this.currentHole = null;
    this.activeHoleFeatures = [];
    this.activeWaterways = [];

    const res = await fetch(url);
    const data = await res.json();

    const first = data.features.find(f => f.geometry && (f.properties?.golf === 'hole' || f.properties?.golf === 'fairway'));
    if (first) {
      const g = first.geometry;
      const c = g.type === 'Polygon' ? g.coordinates[0][0]
              : g.type === 'LineString' ? g.coordinates[0]
              : g.type === 'MultiPolygon' ? g.coordinates[0][0][0]
              : g.coordinates;
      this.origin = { lon: c[0], lat: c[1] };
    }

    const pushPolys = (targetArr, geom, extra) => {
      const polys = geom.type === 'Polygon' ? [geom.coordinates]
                  : geom.type === 'MultiPolygon' ? geom.coordinates
                  : [];
      for (let i = 0; i < polys.length; i++) {
        const rings = polys[i];
        const outer = this.cleanRing(rings[0]);
        if (outer.length < 3) continue;
        const innerHoles = rings.slice(1).map(r => this.cleanRing(r)).filter(r => r.length >= 3);
        const meta = computeRingMeta(outer);
        targetArr.push({ ...extra, outer, innerHoles, ...meta });
      }
    };

    data.features.forEach(f => {
      if (!f.geometry) return;
      const props = f.properties || {};
      const gType = f.geometry.type;

      // 1. Arbres isolés réels
      if (props.natural === 'tree' && gType === 'Point') {
        const p = this.gpsToXZ(f.geometry.coordinates[0], f.geometry.coordinates[1]);
        this.parsedTrees.push({
          x: p.x,
          z: p.z,
          leafType: resolveLeafType(props),
          height: parseNumericTag(props.height),
          crownDiam: parseNumericTag(props.diameter_crown)
        });
        return;
      }

      // 2. Rangées d'arbres / haies arborées réelles
      if (props.natural === 'tree_row' && gType === 'LineString') {
        const points = f.geometry.coordinates.map(([lon, lat]) => this.gpsToXZ(lon, lat));
        if (points.length >= 2) {
          const meta = computeRingMeta(points);
          this.parsedTreeRows.push({
            points,
            leafType: resolveLeafType(props),
            height: parseNumericTag(props.height),
            minX: meta.minX, maxX: meta.maxX, minZ: meta.minZ, maxZ: meta.maxZ
          });
        }
        return;
      }

      // 3. Ruisseaux / rivières / fossés linéaires (ignore les conduites souterraines)
      if (props.waterway && gType === 'LineString') {
        if (props.tunnel === 'yes' || props.tunnel === 'culvert' || props.covered === 'yes') return;
        const defaultW = WATERWAY_WIDTHS[props.waterway];
        if (!defaultW) return;
        const customW = parseNumericTag(props.width);
        const width = !Number.isNaN(customW) ? clamp(customW, 0.8, 40) : defaultW;
        const halfWidth = width * 0.5;
        const points = f.geometry.coordinates.map(([lon, lat]) => this.gpsToXZ(lon, lat));
        if (points.length >= 2) {
          const meta = computeRingMeta(points);
          this.parsedWaterways.push({
            points,
            halfWidth,
            minX: meta.minX - halfWidth,
            maxX: meta.maxX + halfWidth,
            minZ: meta.minZ - halfWidth,
            maxZ: meta.maxZ + halfWidth
          });
        }
        return;
      }

      // 4. Forêts / bois réels
      if ((props.natural === 'wood' || props.landuse === 'forest') && (gType === 'Polygon' || gType === 'MultiPolygon')) {
        pushPolys(this.parsedForests, f.geometry, { leafType: resolveLeafType(props) });
        return;
      }

      // 5. Zones de rough mappées
      if (props.golf === 'rough' && (gType === 'Polygon' || gType === 'MultiPolygon')) {
        pushPolys(this.parsedRoughs, f.geometry, {});
        return;
      }

      // 6. Éléments de jeu (fairway, green, tee, bunker, eau)
      const type = normalizeType(props);
      if (type && (gType === 'Polygon' || gType === 'MultiPolygon')) {
        pushPolys(this.parsedFeatures, f.geometry, { type, ref: props.ref || '' });
        return;
      }

      // 7. Tracé central du trou
      if (props.golf === 'hole' && gType === 'LineString') {
        const polyline = f.geometry.coordinates.map(([lon, lat]) => this.gpsToXZ(lon, lat));
        if (polyline.length < 2) return;
        const ref = parseInt(props.ref || '0', 10);
        const par = props.par ? parseInt(props.par, 10) : 0;
        this.holes.push({ ref, par, polyline, loop: getLoopName(props, url) });
      }
    });

    // Oriente et finalise chaque trou maintenant que tous les greens sont chargés
    this.holes = this.holes.map(h => {
      const polyline = h.polyline;
      let start = polyline[0];
      let end = polyline[polyline.length - 1];
      const nearGreenStart = this.parsedFeatures.some(p => p.type === 'green' && this.featureDistanceToPoint(p, start.x, start.z) < 20);
      const nearGreenEnd = this.parsedFeatures.some(p => p.type === 'green' && this.featureDistanceToPoint(p, end.x, end.z) < 20);
      if (nearGreenStart && !nearGreenEnd) {
        polyline.reverse();
        start = polyline[0];
        end = polyline[polyline.length - 1];
      }
      let dist = 0;
      for (let i = 0; i < polyline.length - 1; i++) {
        dist += Math.hypot(polyline[i + 1].x - polyline[i].x, polyline[i + 1].z - polyline[i].z);
      }
      return {
        ref: h.ref,
        // Par absent des données : estimé d'après la longueur
        par: h.par || (dist <= 225 ? 3 : dist <= 455 ? 4 : 5),
        parEstimated: !h.par,
        loop: h.loop,
        dist: Math.round(dist),
        start,
        end,
        polyline,
        samples: samplePolyline(polyline, 12)
      };
    });

    this.allHoles = this.holes;
    this.holes = this.allHoles.filter(h => loop === undefined || h.loop === loop);
    this.holes.sort((a, b) => (a.ref || 99) - (b.ref || 99));
    return this.holes;
  }

  buildShapeFromFeature(feat) {
    const shape = new THREE.Shape();
    feat.outer.forEach((p, i) => {
      if (i === 0) shape.moveTo(p.x, -p.z);
      else shape.lineTo(p.x, -p.z);
    });
    shape.closePath();
    feat.innerHoles.forEach(ring => {
      const hp = new THREE.Path();
      ring.forEach((p, i) => {
        if (i === 0) hp.moveTo(p.x, -p.z);
        else hp.lineTo(p.x, -p.z);
      });
      hp.closePath();
      shape.holes.push(hp);
    });
    return shape;
  }

  addExtruded(holeGroup, feat, mat, depth, yPos, bevel = null, cast = false, receive = true) {
    try {
      const shape = this.buildShapeFromFeature(feat);
      const opts = bevel
        ? { depth, bevelEnabled: true, bevelThickness: bevel.t, bevelSize: bevel.s, bevelSegments: 2 }
        : { depth, bevelEnabled: false };
      let geo;
      try {
        geo = new THREE.ExtrudeGeometry(shape, opts);
      } catch {
        geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
      }
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = yPos;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      holeGroup.add(mesh);
    } catch (e) {}
  }

  addWaterwayRibbon(holeGroup, w) {
    const pts = w.points;
    if (pts.length < 2) return;
    const hw = w.halfWidth;
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];
    const y = SURFACE_TOP.water - 0.004;

    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len; tz /= len;
      const nx = -tz;
      const nz = tx;

      const lx = pts[i].x - nx * hw;
      const lz = pts[i].z - nz * hw;
      const rx = pts[i].x + nx * hw;
      const rz = pts[i].z + nz * hw;

      positions.push(lx, y, lz, rx, y, rz);
      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(lx, -lz, rx, -rz);

      if (i < pts.length - 1) {
        const a = i * 2;
        const b = i * 2 + 1;
        const a2 = i * 2 + 2;
        const b2 = i * 2 + 3;
        indices.push(a, b, a2, b, b2, a2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, materials.water);
    mesh.receiveShadow = true;
    holeGroup.add(mesh);
  }

  addBunkerRim(holeGroup, ring) {
    try {
      const rimPts = [];
      const n = ring.length;
      for (let i = 0; i < n; i++) {
        const prev = ring[(i - 1 + n) % n];
        const curr = ring[i];
        const next = ring[(i + 1) % n];
        let tx = next.x - prev.x, tz = next.z - prev.z;
        const tLen = Math.hypot(tx, tz) || 1;
        tx /= tLen; tz /= tLen;
        let nx = -tz, nz = tx;
        if (pointInRing(curr.x + nx * 0.6, curr.z + nz * 0.6, ring)) {
          nx = -nx; nz = -nz;
        }
        rimPts.push(new THREE.Vector3(curr.x + nx * 0.55, 0.34, curr.z + nz * 0.55));
      }
      const curve = new THREE.CatmullRomCurve3(rimPts, true);
      const segs = Math.min(90, Math.max(24, n * 3));
      const lipGeo = new THREE.TubeGeometry(curve, segs, 0.95, 7, true);
      lipGeo.scale(1, 0.68, 1);
      const lipMesh = new THREE.Mesh(lipGeo, materials.bunkerLip);
      lipMesh.position.y = 0.08;
      lipMesh.castShadow = true;
      lipMesh.receiveShadow = true;
      holeGroup.add(lipMesh);
    } catch (e) {}
  }

  addWaterShore(holeGroup, ring) {
    try {
      const pts = ring.map(p => new THREE.Vector3(p.x, 0.08, p.z));
      const curve = new THREE.CatmullRomCurve3(pts, true);
      const geo = new THREE.TubeGeometry(curve, Math.min(100, ring.length * 2), 0.85, 5, true);
      geo.scale(1, 0.3, 1);
      const mesh = new THREE.Mesh(geo, materials.shore);
      mesh.receiveShadow = true;
      holeGroup.add(mesh);
    } catch (e) {}
  }

  buildOBStakes(envGroup, hole, seedIdx) {
    this.obStakePositions = [];
    const stakeGeo = new THREE.CylinderGeometry(0.18, 0.18, 2.3, 8);
    const capGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.25, 8);
    const samples = hole.samples;

    const tryPlaceStake = (px, pz) => {
      if (this.activeHoleFeatures.some(f => pointInRing(px, pz, f.outer))) return;
      if (this.obStakePositions.some(s => Math.hypot(s.x - px, s.z - pz) < 20)) return;
      const d = this.distToHoleArea(px, pz);
      const y = this.getHillHeight(px, pz, d, seedIdx);

      const g = new THREE.Group();
      const post = new THREE.Mesh(stakeGeo, materials.obStake);
      post.position.y = 1.15;
      post.castShadow = true;
      const cap = new THREE.Mesh(capGeo, materials.obCap);
      cap.position.y = 2.22;
      g.add(post, cap);
      g.position.set(px, y - 0.1, pz);
      envGroup.add(g);
      this.obStakePositions.push({ x: px, z: pz });
    };

    for (let i = 0; i < samples.length; i += 3) {
      const s = samples[i];
      const prev = samples[Math.max(0, i - 1)];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      let tx = next.x - prev.x, tz = next.z - prev.z;
      const tLen = Math.hypot(tx, tz) || 1;
      tx /= tLen; tz /= tLen;
      const nx = -tz, nz = tx;

      [-1, 1].forEach(side => {
        for (let dist = 12; dist <= 130; dist += 2) {
          const px = s.x + nx * side * dist;
          const pz = s.z + nz * side * dist;
          if (this.distToHoleArea(px, pz) >= OB_MARGIN) {
            tryPlaceStake(px, pz);
            break;
          }
        }
      });
    }

    const gx = hole.end.x, gz = hole.end.z;
    const last = samples[samples.length - 1];
    const prevL = samples[Math.max(0, samples.length - 2)];
    let fx = last.x - prevL.x, fz = last.z - prevL.z;
    const fLen = Math.hypot(fx, fz) || 1;
    fx /= fLen; fz /= fLen;
    [-0.7, -0.35, 0, 0.35, 0.7].forEach(ang => {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const rx = fx * ca - fz * sa;
      const rz = fx * sa + fz * ca;
      for (let dist = 12; dist <= 120; dist += 2) {
        const px = gx + rx * dist;
        const pz = gz + rz * dist;
        if (this.distToHoleArea(px, pz) >= OB_MARGIN) {
          tryPlaceStake(px, pz);
          break;
        }
      }
    });
  }

  isTreeBlocked(x, z, includeFairway) {
    for (let i = 0; i < this.parsedFeatures.length; i++) {
      const f = this.parsedFeatures[i];
      if (!includeFairway && f.type === 'fairway') continue;
      if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) continue;
      if (pointInPoly(x, z, f)) return true;
    }
    for (let i = 0; i < this.activeWaterways.length; i++) {
      const w = this.activeWaterways[i];
      if (x < w.minX - 1.5 || x > w.maxX + 1.5 || z < w.minZ - 1.5 || z > w.maxZ + 1.5) continue;
      if (distToPolyline(x, z, w.points) <= w.halfWidth + 1.2) return true;
    }
    return false;
  }

  buildTrees(envGroup, hole, holeForests, baseAngle, cx, cz, span, seedIdx) {
    const rng = makeRng(seedIdx + 7);
    const bounds = this.terrainBounds;
    const fwdX = Math.sin(baseAngle), fwdZ = -Math.cos(baseAngle);

    // Grille spatiale pour éviter que deux arbres se chevauchent
    const cellSize = 6.0;
    const grid = new Map();
    const hasNearby = (x, z, minDist) => {
      const gx = Math.floor(x / cellSize);
      const gz = Math.floor(z / cellSize);
      const r = Math.ceil(minDist / cellSize);
      const minSq = minDist * minDist;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          const bucket = grid.get(`${gx + dx},${gz + dz}`);
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const ex = bucket[i].x - x;
            const ez = bucket[i].z - z;
            if (ex * ex + ez * ez < minSq) return true;
          }
        }
      }
      return false;
    };
    const registerPos = (x, z) => {
      const key = `${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`;
      let bucket = grid.get(key);
      if (!bucket) { bucket = []; grid.set(key, bucket); }
      bucket.push({ x, z });
    };

    const pickKind = (leafType) => {
      if (leafType === 'pine') return 'pine';
      if (leafType === 'leaf') return 'leaf';
      return rng() > 0.45 ? 'pine' : 'leaf';
    };

    const makeTreeEntry = (x, z, leafType, heightTag, crownTag, dHole) => {
      const kind = pickKind(leafType);
      const baseH = kind === 'pine' ? 11.0 : 8.4;
      const baseW = kind === 'pine' ? 6.8 : 6.6;
      const sy = !Number.isNaN(heightTag)
        ? clamp(heightTag / baseH, 0.5, 2.0)
        : (0.85 + rng() * 0.72);
      const sx = !Number.isNaN(crownTag)
        ? clamp(crownTag / baseW, 0.55, 1.85)
        : (0.82 + rng() * 0.52);
      const ty = this.getHillHeight(x, z, dHole, seedIdx);
      return { x, y: ty, z, kind, sx, sy, rotY: rng() * Math.PI * 2 };
    };

    const trees = [];

    // 1. Arbres isolés réels (priorité absolue : positions exactes)
    for (let i = 0; i < this.parsedTrees.length && trees.length < MAX_TOTAL_TREES; i++) {
      const t = this.parsedTrees[i];
      if (t.x < bounds.minX || t.x > bounds.maxX || t.z < bounds.minZ || t.z > bounds.maxZ) continue;
      if (this.isTreeBlocked(t.x, t.z, false)) continue;
      if (hasNearby(t.x, t.z, 2.2)) continue;
      const dHole = this.distToHoleArea(t.x, t.z);
      registerPos(t.x, t.z);
      trees.push(makeTreeEntry(t.x, t.z, t.leafType, t.height, t.crownDiam, dHole));
    }

    // 2. Rangées d'arbres réelles (sampled tous les ~7.5 m)
    for (let i = 0; i < this.parsedTreeRows.length && trees.length < MAX_TOTAL_TREES; i++) {
      const row = this.parsedTreeRows[i];
      if (row.maxX < bounds.minX || row.minX > bounds.maxX || row.maxZ < bounds.minZ || row.minZ > bounds.maxZ) continue;
      const samples = samplePolyline(row.points, 7.5);
      for (let k = 0; k < samples.length && trees.length < MAX_TOTAL_TREES; k++) {
        const tx = samples[k].x + (rng() - 0.5) * 1.1;
        const tz = samples[k].z + (rng() - 0.5) * 1.1;
        if (tx < bounds.minX || tx > bounds.maxX || tz < bounds.minZ || tz > bounds.maxZ) continue;
        const relX = tx - hole.start.x;
        const relZ = tz - hole.start.z;
        const alongTee = relX * fwdX + relZ * fwdZ;
        const perpTee = Math.abs(relX * (-fwdZ) + relZ * fwdX);
        if (alongTee > -22 && alongTee < 12 && perpTee < 10) continue;
        if (this.isTreeBlocked(tx, tz, true)) continue;
        if (hasNearby(tx, tz, 4.4)) continue;
        const dHole = this.distToHoleArea(tx, tz);
        registerPos(tx, tz);
        trees.push(makeTreeEntry(tx, tz, row.leafType, row.height, NaN, dHole));
      }
    }

    // 3. Forêts et bois réels (grille irrégulière priorisée par proximité au trou)
    const forestCandidates = [];
    const step = 9.5;
    for (let i = 0; i < holeForests.length; i++) {
      const forest = holeForests[i];
      const minX = Math.max(forest.minX, bounds.minX);
      const maxX = Math.min(forest.maxX, bounds.maxX);
      const minZ = Math.max(forest.minZ, bounds.minZ);
      const maxZ = Math.min(forest.maxZ, bounds.maxZ);
      for (let gx = minX + step * 0.5; gx < maxX; gx += step) {
        for (let gz = minZ + step * 0.5; gz < maxZ; gz += step) {
          const tx = gx + (rng() - 0.5) * step * 0.78;
          const tz = gz + (rng() - 0.5) * step * 0.78;
          if (!pointInPoly(tx, tz, forest)) continue;
          const approxD = distToPolyline(tx, tz, hole.polyline);
          if (approxD > 165) continue;
          if (approxD < 8) continue; // position inventée : on laisse la ligne de jeu dégagée
          forestCandidates.push({ tx, tz, leafType: forest.leafType, approxD });
        }
      }
    }
    forestCandidates.sort((a, b) => a.approxD - b.approxD);

    for (let i = 0; i < forestCandidates.length && trees.length < MAX_TOTAL_TREES; i++) {
      const c = forestCandidates[i];
      const relX = c.tx - hole.start.x;
      const relZ = c.tz - hole.start.z;
      const alongTee = relX * fwdX + relZ * fwdZ;
      const perpTee = Math.abs(relX * (-fwdZ) + relZ * fwdX);
      if (alongTee > -22 && alongTee < 12 && perpTee < 10) continue;
      if (this.isTreeBlocked(c.tx, c.tz, true)) continue;
      if (hasNearby(c.tx, c.tz, 6.2)) continue;
      const dHole = this.distToHoleArea(c.tx, c.tz);
      registerPos(c.tx, c.tz);
      trees.push(makeTreeEntry(c.tx, c.tz, c.leafType, NaN, NaN, dHole));
    }

    // Secours uniquement si l'export .geojson ne contient aucune donnée d'arbre réelle
    const totalCourseTreeData = this.parsedTrees.length + this.parsedTreeRows.length + this.parsedForests.length;
    if (trees.length === 0 && totalCourseTreeData < 10) {
      for (let attempt = 0; attempt < 550 && trees.length < 95; attempt++) {
        const tx = cx + (rng() - 0.5) * span * 0.76;
        const tz = cz + (rng() - 0.5) * span * 0.76;
        const relX = tx - hole.start.x;
        const relZ = tz - hole.start.z;
        const alongTee = relX * fwdX + relZ * fwdZ;
        const perpTee = Math.abs(relX * (-fwdZ) + relZ * fwdX);
        if (alongTee > -45 && alongTee < 35 && perpTee < 18) continue;
        const d = this.distToHoleArea(tx, tz);
        if (d < 16 || d > 95) continue;
        if (this.isTreeBlocked(tx, tz, true)) continue;
        if (hasNearby(tx, tz, 6.5)) continue;
        registerPos(tx, tz);
        trees.push(makeTreeEntry(tx, tz, 'mixed', NaN, NaN, d));
      }
    }

    this.trees = trees;
    if (!trees.length) return 0;

    // Rendu optimisé en InstancedMesh (max 6 draw calls pour tous les arbres)
    const dummy = new THREE.Object3D();
    const buildInst = (geo, mat, list, castShadow) => {
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        dummy.position.set(t.x, t.y - 0.1, t.z);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(t.sx, t.sy, t.sx);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      envGroup.add(mesh);
    };

    const trunkGeo = new THREE.CylinderGeometry(0.32, 0.48, 3.6, 6);
    trunkGeo.translate(0, 1.8, 0);
    buildInst(trunkGeo, treeMaterials.trunk, trees, true);

    const pines = trees.filter(t => t.kind === 'pine');
    if (pines.length > 0) {
      const c1 = new THREE.ConeGeometry(3.4, 5.8, 7); c1.translate(0, 4.6, 0);
      const c2 = new THREE.ConeGeometry(2.6, 4.8, 7); c2.translate(0, 7.1, 0);
      const c3 = new THREE.ConeGeometry(1.7, 3.6, 7); c3.translate(0, 9.2, 0);
      buildInst(c1, treeMaterials.pine1, pines, true);
      buildInst(c2, treeMaterials.pine2, pines, true);
      buildInst(c3, treeMaterials.pine1, pines, true);
    }

    const leafs = trees.filter(t => t.kind === 'leaf');
    if (leafs.length > 0) {
      const b1 = new THREE.DodecahedronGeometry(3.0, 0); b1.scale(1.2, 0.95, 1.15); b1.translate(0, 5.4, 0);
      const b2 = new THREE.DodecahedronGeometry(2.25, 0); b2.translate(1.2, 4.7, 0.5);
      buildInst(b1, treeMaterials.leaf, leafs, true);
      buildInst(b2, treeMaterials.pine2, leafs, true);
    }

    return trees.length;
  }

  buildHole(index, isolateMode, groups) {
    const { holeGroup, envGroup, teeMarkersGroup, farGround, sun, flagGroup } = groups;
    if (!this.holes[index]) return null;

    this.currentHoleIdx = index;
    this.currentHole = this.holes[index];
    const hole = this.currentHole;

    disposeGroup(holeGroup);
    disposeGroup(envGroup);
    disposeGroup(teeMarkersGroup);

    const dx = hole.end.x - hole.start.x;
    const dz = hole.end.z - hole.start.z;
    const baseAngle = Math.atan2(dx, -dz);

    texFairway.rotation = -baseAngle;
    this.activeHoleFeatures = this.parsedFeatures.filter(f => this.belongsToHole(f, hole));

    // Green absent des données : on en crée un rond autour du drapeau
    const flagOnGreen = this.activeHoleFeatures.some(f => f.type === 'green' && pointInRing(hole.end.x, hole.end.z, f.outer));
    const hasGreen = this.activeHoleFeatures.some(f => f.type === 'green');
    // Les greens d'entraînement voisins ne terminent pas le trou
    if (flagOnGreen) {
      this.activeHoleFeatures = this.activeHoleFeatures.filter(f => f.type !== 'green' || pointInRing(hole.end.x, hole.end.z, f.outer));
    }
    if (!flagOnGreen && !hasGreen) {
      const outer = [];
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const r = 11 + Math.sin(a * 2 + index) * 1.6;
        outer.push({ x: hole.end.x + Math.cos(a) * r, z: hole.end.z + Math.sin(a) * r });
      }
      this.activeHoleFeatures.push({ type: 'green', ref: '', outer, innerHoles: [], ...computeRingMeta(outer) });
    }

    if (!isolateMode) {
      const activeSet = new Set(this.activeHoleFeatures);
      this.parsedFeatures.forEach(f => {
        if (!activeSet.has(f) && (f.type === 'fairway' || f.type === 'green' || f.type === 'tee')) {
          this.addExtruded(holeGroup, f, materials.ghostFairway, 0.08, 0.02, null, false, true);
        }
      });
    }

    let bunkerCount = 0;
    let waterCount = 0;
    this.activeHoleFeatures.forEach(f => {
      if (f.type === 'water') {
        waterCount++;
        this.addExtruded(holeGroup, f, materials.water, 0.06, 0.01, null, false, true);
        this.addWaterShore(holeGroup, f.outer);
      } else if (f.type === 'fairway') {
        this.addExtruded(holeGroup, f, materials.fairway, 0.14, 0.02, { t: 0.05, s: 0.45 }, false, true);
      } else if (f.type === 'tee') {
        this.addExtruded(holeGroup, f, materials.tee, 0.24, 0.04, { t: 0.06, s: 0.25 }, false, true);
      } else if (f.type === 'green') {
        this.addExtruded(holeGroup, f, materials.fringe, 0.18, 0.05, { t: 0.06, s: 1.5 }, false, true);
        this.addExtruded(holeGroup, f, materials.green, 0.28, 0.06, { t: 0.04, s: 0.25 }, false, true);
      } else if (f.type === 'bunker') {
        bunkerCount++;
        this.addExtruded(holeGroup, f, materials.sandEdge, 0.24, 0.05, { t: 0.05, s: 0.35 }, false, true);
        this.addExtruded(holeGroup, f, materials.sand, 0.30, 0.05, null, false, true);
        this.addBunkerRim(holeGroup, f.outer);
      }
    });

    // Emprise du relief autour du trou
    const allPts = [...hole.polyline];
    this.activeHoleFeatures.forEach(f => {
      if (f.type !== 'water') {
        const step = Math.max(1, Math.floor(f.outer.length / 8));
        for (let i = 0; i < f.outer.length; i += step) allPts.push(f.outer[i]);
      }
    });
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    allPts.forEach(p => {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
    });
    const pad = 160;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const span = Math.max(maxX - minX, maxZ - minZ) + pad * 2;

    this.terrainBounds = { minX: cx - span / 2, maxX: cx + span / 2, minZ: cz - span / 2, maxZ: cz + span / 2 };
    farGround.position.set(cx, -0.35, cz);

    // Ruisseaux / rivières réels traversant ou bordant le trou
    this.activeWaterways = this.parsedWaterways.filter(w =>
      w.maxX >= this.terrainBounds.minX && w.minX <= this.terrainBounds.maxX &&
      w.maxZ >= this.terrainBounds.minZ && w.minZ <= this.terrainBounds.maxZ
    );
    this.activeWaterways.forEach(w => {
      this.addWaterwayRibbon(holeGroup, w);
      const nearHole = w.points.some(p => distToPolyline(p.x, p.z, hole.polyline) <= 80);
      if (nearHole) waterCount++;
    });

    const holeRoughs = this.parsedRoughs.filter(r =>
      r.maxX >= this.terrainBounds.minX && r.minX <= this.terrainBounds.maxX &&
      r.maxZ >= this.terrainBounds.minZ && r.minZ <= this.terrainBounds.maxZ
    );
    const holeForests = this.parsedForests.filter(f =>
      f.maxX >= this.terrainBounds.minX && f.minX <= this.terrainBounds.maxX &&
      f.maxZ >= this.terrainBounds.minZ && f.minZ <= this.terrainBounds.maxZ
    );

    const segs = 72;
    const tGeo = new THREE.PlaneGeometry(span, span, segs, segs);
    tGeo.rotateX(-Math.PI / 2);
    const pos = tGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i) + cx;
      const vz = pos.getZ(i) + cz;
      pos.setX(i, vx);
      pos.setZ(i, vz);

      const d = this.distToHoleArea(vx, vz);
      const h = this.getHillHeight(vx, vz, d, index);
      const inWaterPoly = this.activeHoleFeatures.some(f => f.type === 'water' && pointInRing(vx, vz, f.outer));
      const inWaterway = this.activeWaterways.some(w =>
        vx >= w.minX - 4 && vx <= w.maxX + 4 && vz >= w.minZ - 4 && vz <= w.maxZ + 4 &&
        distToPolyline(vx, vz, w.points) <= w.halfWidth + 3.5
      );
      const yFinal = (inWaterPoly || inWaterway) ? -0.25 : h;
      pos.setY(i, yFinal);

      const inForest = holeForests.some(f => pointInPoly(vx, vz, f));
      const inRough = !inForest && holeRoughs.some(r => pointInPoly(vx, vz, r));
      const shade = Math.min(1, yFinal / 14);

      if (inForest) {
        tmpCol.setRGB(0.50 + shade * 0.08, 0.58 + shade * 0.08, 0.42 + shade * 0.06);
      } else if (d > OB_MARGIN) {
        tmpCol.setRGB(0.68 + shade * 0.14, 0.72 + shade * 0.10, 0.62 + shade * 0.06);
      } else if (inRough) {
        tmpCol.setRGB(0.76 + shade * 0.14, 0.86 + shade * 0.10, 0.68 + shade * 0.06);
      } else {
        tmpCol.setRGB(0.84 + shade * 0.16, 0.90 + shade * 0.10, 0.78 + shade * 0.06);
      }
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    tGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    tGeo.computeVertexNormals();

    const terrainMesh = new THREE.Mesh(tGeo, materials.roughTerrain);
    terrainMesh.receiveShadow = true;
    envGroup.add(terrainMesh);

    this.buildOBStakes(envGroup, hole, index);
    this.buildTrees(envGroup, hole, holeForests, baseAngle, cx, cz, span, index);

    // Plots de départ
    const rx = Math.cos(baseAngle), rz = Math.sin(baseAngle);
    const teeMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.3 });
    [-2.1, 2.1].forEach(side => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), teeMat);
      m.position.set(hole.start.x + rx * side, SURFACE_TOP.tee + 0.22, hole.start.z + rz * side);
      m.castShadow = true;
      teeMarkersGroup.add(m);
    });

    // Drapeau posé exactement sur le green
    flagGroup.position.set(hole.end.x, SURFACE_TOP.green, hole.end.z);

    // Ombres solaires centrées sur le trou
    const half = Math.max(150, hole.dist * 0.65);
    sun.position.set(cx + half * 0.75, half * 0.95, cz + half * 0.45);
    sun.target.position.set(cx, 0, cz);
    sun.target.updateMatrixWorld();
    sun.shadow.camera.left = -half;
    sun.shadow.camera.right = half;
    sun.shadow.camera.top = half;
    sun.shadow.camera.bottom = -half;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = half * 4;
    sun.shadow.camera.updateProjectionMatrix();

    return { baseAngle, bunkerCount, waterCount };
  }
}
