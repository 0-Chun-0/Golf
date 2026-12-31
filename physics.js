export const GRAVITY = 9.81;
export const FIXED_DT = 1 / 60;

// Propriétés physiques de chaque surface
export const SURFACE_PROPS = {
  tee: {
    label: 'Départ',
    restitution: 0.42,
    tangentialRetain: 0.78,
    rollDecel: 4.5,
    maxBounces: 3,
    maxFirstBounceH: 1.6,
    rollScale: 1.0,
    minBounceVy: 1.55,
    sinkOffset: 0.0,
    particleColor: 0x65a30d,
    particleCount: 10
  },
  fairway: {
    label: 'Fairway',
    restitution: 0.44,
    tangentialRetain: 0.80,
    rollDecel: 4.2,
    maxBounces: 3,
    maxFirstBounceH: 1.75,
    rollScale: 1.0,
    minBounceVy: 1.55,
    sinkOffset: 0.0,
    particleColor: 0x65a30d,
    particleCount: 12
  },
  green: {
    label: 'Green',
    restitution: 0.34,
    tangentialRetain: 0.62, // effet "check" au premier rebond
    rollDecel: 2.35,        // roule longue et douce sur green tondu ras
    maxBounces: 2,
    maxFirstBounceH: 0.9,
    rollScale: 1.0,
    minBounceVy: 1.45,
    sinkOffset: 0.0,
    particleColor: 0x86efac,
    particleCount: 8
  },
  bunker: {
    label: 'Bunker',
    restitution: 0.08,      // le sable absorbe ~92 % du rebond
    tangentialRetain: 0.16, // freinage brutal instantané
    rollDecel: 18.0,        // arrêt quasi immédiat
    maxBounces: 1,
    maxFirstBounceH: 0.16,
    rollScale: 0.08,
    minBounceVy: 1.65,
    sinkOffset: -0.14,      // balle légèrement enfouie dans le sable
    particleColor: 0xfde68a,
    particleCount: 28
  },
  rough: {
    label: 'Rough',
    restitution: 0.24,      // herbe haute = rebond mou
    tangentialRetain: 0.48,
    rollDecel: 9.8,         // roule fortement freinée
    maxBounces: 1,
    maxFirstBounceH: 0.50,
    rollScale: 0.45,
    minBounceVy: 1.65,
    sinkOffset: -0.05,
    particleColor: 0x4d7c0f,
    particleCount: 16
  },
  water: {
    label: 'Eau',
    restitution: 0.0,
    tangentialRetain: 0.0,
    rollDecel: 99,
    maxBounces: 0,
    maxFirstBounceH: 0.0,
    rollScale: 0.0,
    minBounceVy: 99,
    sinkOffset: -0.45,
    particleColor: 0xbae6fd,
    particleCount: 34
  },
  ob: {
    label: 'Hors-limites',
    restitution: 0.26,
    tangentialRetain: 0.55,
    rollDecel: 8.5,
    maxBounces: 2,
    maxFirstBounceH: 0.65,
    rollScale: 0.65,
    minBounceVy: 1.6,
    sinkOffset: 0.0,
    particleColor: 0x84cc16,
    particleCount: 14
  }
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// Lit un nombre écrit à la française ou à l'anglaise : "165,5", "165.5", "3,6G" (gauche = négatif), "0,8D"
export function parseValue(text) {
  const m = String(text ?? '').trim().match(/^(-?\d*(?:[.,]\d*)?)\s*([GDgd])?$/);
  if (!m || !/\d/.test(m[1])) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  if (!m[2]) return v;
  return m[2].toUpperCase() === 'G' ? -Math.abs(v) : Math.abs(v);
}

const DEG = Math.PI / 180;

/**
 * Construit un coup à partir des valeurs Trackman.
 * dirDeg : direction initiale en degrés (- gauche / + droite)
 * side   : dispersion finale en mètres (- gauche / + droite)
 * curve  : courbe en mètres au point de chute ; si absente, elle est déduite de dirDeg et side
 *
 * Résultat : sideCarry = écart latéral au point de chute,
 *            launchSide = où serait la balle au point de chute sans aucun effet.
 */
export function buildShot({ total, carry, side = null, dirDeg = null, curve = null, apex = null }) {
  total = Math.max(0, total ?? carry ?? 0);
  carry = Math.max(0, carry ?? total);

  if (carry <= 0.1) {
    const s = side ?? (dirDeg !== null ? Math.tan(dirDeg * DEG) * total : 0);
    return { total, carry: 0, side: s, sideCarry: 0, launchSide: 0, curve: 0, apex: 0, isPutt: true };
  }

  const slope = dirDeg !== null ? Math.tan(dirDeg * DEG) : null;
  if (side === null) side = slope !== null ? slope * total : 0;

  let k;
  let sideCarry;
  if (curve !== null) {
    k = curve;
    sideCarry = total > 0 ? side * Math.min(1, carry / total) : side;
  } else if (slope !== null) {
    // La balle roule dans le prolongement de sa trajectoire à l'atterrissage :
    // side = slope * total + k * (1 + 2 * roule / carry)
    k = (side - slope * total) / Math.max(0.4, 1 + (2 * (total - carry)) / carry);
    sideCarry = slope * carry + k;
  } else {
    k = 0;
    sideCarry = total > 0 ? side * Math.min(1, carry / total) : side;
  }

  return {
    total,
    carry,
    side,
    sideCarry,
    launchSide: sideCarry - k,
    curve: k,
    apex: apex !== null ? Math.max(0, apex) : Math.max(3.5, carry * 0.16),
    isPutt: false
  };
}

// Saisie sur une ligne : Total Carry Side Curve Apex (virgule ou point décimal)
export function parseShot(text) {
  let t = String(text || '').trim();
  // "165,152,-6" sans espace : les virgules séparent les valeurs
  if (!/\s/.test(t) && (t.match(/,/g) || []).length > 1) t = t.replace(/,/g, ' ');
  const v = t.split(/[\s;]+/).filter(Boolean).map(parseValue);
  if (!v.length || v.some(x => x === null)) return null;
  return buildShot({
    total: v[0],
    carry: v[1] ?? null,
    side: v[2] ?? null,
    curve: v[3] ?? null,
    apex: v[4] ?? null
  });
}

// Nombre de putts comptés selon la distance au drapeau
export function autoPuttCount(dist) {
  if (dist <= 0.5) return 0;
  if (dist <= 3) return 1;
  if (dist <= 15) return 2;
  return 3;
}

// Estime l'angle de descente réel (avec traînée aérodynamique) et la vitesse d'impact
export function estimateLandingMetrics(shot) {
  if (shot.isPutt || shot.carry <= 0.1) {
    return { angleDeg: 0, angleRad: 0, vImpact: 0, isChipOrLow: true };
  }
  // Facteur ~1.35 pour reproduire la asymétrie de descente due à la traînée du golf
  const tanAngle = (4 * Math.max(0.5, shot.apex) / Math.max(1, shot.carry)) * 1.35;
  const angleRad = clamp(Math.atan(tanAngle), (8 * Math.PI) / 180, (62 * Math.PI) / 180);
  const angleDeg = (angleRad * 180) / Math.PI;
  const vImpact = clamp(Math.sqrt(GRAVITY * shot.carry * 0.48), 3.5, 42);
  const isChipOrLow = shot.carry <= 28 && shot.apex <= 3.0;
  return { angleDeg, angleRad, vImpact, isChipOrLow };
}

/**
 * Simule intégralement la phase au sol (rebonds + roulement + transitions entre zones).
 * Calibre la vitesse horizontale initiale par dichotomie sur la zone d'atterrissage afin
 * de respecter le Total Trackman sur surface homogène, tout en stoppant/freinant
 * réellement si la balle tombe dans un bunker, l'eau ou le rough.
 */
export function simulateGroundPhase({
  startPos,
  carryEnd,
  finalEnd,
  shot,
  aimAngle,
  detectZone,
  getSurfaceY
}) {
  const frames = [];
  const impacts = [];
  const transitions = new Set();

  // Direction horizontale de la roule
  let dx = finalEnd.x - (shot.isPutt ? startPos.x : carryEnd.x);
  let dz = finalEnd.z - (shot.isPutt ? startPos.z : carryEnd.z);
  const rawRoll = Math.hypot(dx, dz);
  if (rawRoll > 0.01) {
    dx /= rawRoll;
    dz /= rawRoll;
  } else {
    dx = Math.sin(aimAngle);
    dz = -Math.cos(aimAngle);
  }

  // --- CAS A : PUTT / ROULE PURE (carry = 0) ---
  if (shot.isPutt || shot.carry <= 0.1) {
    const startZone = detectZone(startPos.x, startPos.z);
    const startProps = SURFACE_PROPS[startZone] || SURFACE_PROPS.green;
    const targetRoll = startZone === 'bunker'
      ? Math.min(rawRoll, 0.9)
      : startZone === 'rough'
        ? rawRoll * 0.55
        : rawRoll;

    const vh0 = calibrateHorizontalSpeed(0, startPos.x, startPos.z, dx, dz, startZone, targetRoll, 99, getSurfaceY);
    const res = runSimulationStep({
      x0: startPos.x,
      z0: startPos.z,
      dx,
      dz,
      vh0,
      vy0: 0,
      landingZone: startZone,
      landingAngleDeg: 0,
      isPutt: true,
      uniformZone: null,
      detectZone,
      getSurfaceY,
      frames,
      impacts,
      transitions
    });

    const note = buildSummaryNote({
      isPutt: true,
      landingZone: startZone,
      finalZone: res.finalZone,
      bounceCount: 0,
      actualRoll: res.distTravelled,
      rawRoll,
      transitions
    });

    return {
      frames,
      impacts,
      landingZone: startZone,
      finalZone: res.finalZone,
      bounceCount: 0,
      actualRollDist: res.distTravelled,
      expectedRollDist: targetRoll,
      totalDuration: frames.length * FIXED_DT,
      landingAngleDeg: 0,
      summaryNote: note
    };
  }

  // --- CAS B : COUP AÉRIEN QUI ATTERRIT EN carryEnd ---
  const landingZone = detectZone(carryEnd.x, carryEnd.z);
  const props = SURFACE_PROPS[landingZone] || SURFACE_PROPS.fairway;
  const { angleDeg, angleRad, vImpact, isChipOrLow } = estimateLandingMetrics(shot);
  const baseY = getSurfaceY(carryEnd.x, carryEnd.z);

  // Plouf direct dans l'eau
  if (landingZone === 'water') {
    impacts.push({
      time: 0,
      x: carryEnd.x,
      y: baseY,
      z: carryEnd.z,
      zone: 'water',
      kind: 'splash',
      intensity: clamp(vImpact / 22, 0.5, 1.0),
      fired: false
    });
    frames.push({
      x: carryEnd.x,
      y: baseY + SURFACE_PROPS.water.sinkOffset,
      z: carryEnd.z,
      vy: 0,
      speed: 0,
      zone: 'water',
      isAirborne: false
    });
    return {
      frames,
      impacts,
      landingZone: 'water',
      finalZone: 'water',
      bounceCount: 0,
      actualRollDist: 0,
      expectedRollDist: 0,
      totalDuration: 0.15,
      landingAngleDeg: Math.round(angleDeg),
      summaryNote: "Plouf direct dans l'eau !"
    };
  }

  // Calcul du premier rebond vertical réaliste selon surface, angle et roule Trackman
  const vyIn = vImpact * Math.sin(angleRad);
  let maxFirstH = props.maxFirstBounceH;

  if (landingZone === 'green' && angleDeg >= 44) {
    maxFirstH = 0.58; // wedge haut sur green = check bas et propre
  } else if (landingZone === 'bunker') {
    // Dans le sable : angle >= 34° -> 0 rebond ; coup rasant -> minuscule soubresaut max 0.14 m
    maxFirstH = angleDeg >= 34 ? 0.0 : 0.14;
  } else if (isChipOrLow) {
    maxFirstH = Math.min(maxFirstH, 0.22);
  }

  // Si Total est quasi égal à Carry, la balle s'est arrêtée très vite (effet check / sol tendre)
  const checkScale = landingZone === 'bunker'
    ? 1.0
    : clamp(Math.sqrt(Math.max(0.15, rawRoll) / 14), 0.28, 1.0);

  let vy0 = Math.min(vyIn * props.restitution * 0.72, Math.sqrt(2 * GRAVITY * maxFirstH)) * checkScale;
  if (rawRoll <= 0.75 && landingZone !== 'bunker') {
    vy0 = Math.min(vy0, Math.sqrt(2 * GRAVITY * 0.15));
  }
  if (vy0 < props.minBounceVy || maxFirstH <= 0.0) {
    vy0 = 0;
  }

  // Distance de roule cible si la surface reste uniforme
  let targetRoll = rawRoll;
  if (landingZone === 'bunker') {
    const plugCap = angleDeg >= 38
      ? clamp(0.18 + vImpact * 0.014, 0.18, 0.55)
      : clamp(0.28 + vImpact * 0.03 * Math.cos(angleRad), 0.28, 1.25);
    targetRoll = Math.min(Math.max(rawRoll, 0.2), plugCap);
  } else if (landingZone === 'rough' || landingZone === 'ob') {
    targetRoll = rawRoll <= 0.75 ? rawRoll : rawRoll * props.rollScale;
  }

  // Impact initial au point de Carry
  impacts.push({
    time: 0,
    x: carryEnd.x,
    y: baseY,
    z: carryEnd.z,
    zone: landingZone,
    kind: landingZone === 'bunker' ? 'plug' : 'bounce',
    intensity: clamp(vImpact / 26, 0.3, 1.0),
    fired: false
  });

  // Si arrêt instantané (Total === Carry et 0 rebond)
  if (targetRoll <= 0.05 && vy0 === 0) {
    frames.push({
      x: carryEnd.x,
      y: baseY + props.sinkOffset,
      z: carryEnd.z,
      vy: 0,
      speed: 0,
      zone: landingZone,
      isAirborne: false
    });
    return {
      frames,
      impacts,
      landingZone,
      finalZone: landingZone,
      bounceCount: 0,
      actualRollDist: 0,
      expectedRollDist: 0,
      totalDuration: 0.18,
      landingAngleDeg: Math.round(angleDeg),
      summaryNote: landingZone === 'bunker'
        ? 'Stoppé net dans le sable'
        : 'Arrêt net à l\'impact'
    };
  }

  // Calibration de la vitesse horizontale initiale
  const vh0 = targetRoll <= 0.05
    ? 0
    : calibrateHorizontalSpeed(vy0, carryEnd.x, carryEnd.z, dx, dz, landingZone, targetRoll, angleDeg, getSurfaceY);

  // Simulation finale avec détection dynamique des zones à chaque pas de temps
  const res = runSimulationStep({
    x0: carryEnd.x,
    z0: carryEnd.z,
    dx,
    dz,
    vh0,
    vy0,
    landingZone,
    landingAngleDeg: angleDeg,
    isPutt: false,
    uniformZone: null,
    detectZone,
    getSurfaceY,
    frames,
    impacts,
    transitions
  });

  const note = buildSummaryNote({
    isPutt: false,
    landingZone,
    finalZone: res.finalZone,
    bounceCount: res.bounceCount,
    actualRoll: res.distTravelled,
    rawRoll,
    transitions
  });

  return {
    frames,
    impacts,
    landingZone,
    finalZone: res.finalZone,
    bounceCount: res.bounceCount,
    actualRollDist: res.distTravelled,
    expectedRollDist: targetRoll,
    totalDuration: Math.max(0.2, frames.length * FIXED_DT),
    landingAngleDeg: Math.round(angleDeg),
    summaryNote: note
  };
}

function calibrateHorizontalSpeed(vy0, x0, z0, dx, dz, landingZone, targetRoll, angleDeg, getSurfaceY) {
  let lo = 0;
  let hi = Math.max(16, targetRoll * 2.4 + 12);
  const dummyDetect = () => landingZone;

  // Trouve par dichotomie le vh0 qui s'arrête exactement à targetRoll sur surface homogène
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) * 0.5;
    const trial = runSimulationStep({
      x0,
      z0,
      dx,
      dz,
      vh0: mid,
      vy0,
      landingZone,
      landingAngleDeg: angleDeg,
      isPutt: vy0 === 0,
      uniformZone: landingZone,
      detectZone: dummyDetect,
      getSurfaceY,
      frames: null,
      impacts: null,
      transitions: null
    });
    if (trial.distTravelled < targetRoll) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}

function runSimulationStep({
  x0,
  z0,
  dx,
  dz,
  vh0,
  vy0,
  landingZone,
  landingAngleDeg,
  isPutt,
  uniformZone,
  detectZone,
  getSurfaceY,
  frames,
  impacts,
  transitions
}) {
  let px = x0;
  let pz = z0;
  let vh = vh0;
  let vy = vy0;
  let yRel = 0;
  let wasAirborne = vy0 > 0;
  let bounceCount = vy0 > 0 ? 1 : 0;
  let distTravelled = 0;

  let curZone = landingZone;
  let prevZone = landingZone;
  let curProps = SURFACE_PROPS[curZone] || SURFACE_PROPS.fairway;

  const maxSteps = 480; // ~8 secondes simulées max
  let time = 0;

  if (frames) {
    const y0 = getSurfaceY(px, pz);
    frames.push({
      x: px,
      y: y0 + (wasAirborne ? 0 : curProps.sinkOffset * 0.5),
      z: pz,
      vy,
      speed: Math.hypot(vh, vy),
      zone: curZone,
      isAirborne: wasAirborne
    });
  }

  for (let step = 0; step < maxSteps; step++) {
    time += FIXED_DT;
    px += dx * vh * FIXED_DT;
    pz += dz * vh * FIXED_DT;
    distTravelled += vh * FIXED_DT;

    curZone = uniformZone || detectZone(px, pz);

    // Changement de surface dynamique en cours de rebond/roulement
    if (!uniformZone && curZone !== prevZone) {
      curProps = SURFACE_PROPS[curZone] || SURFACE_PROPS.fairway;
      const surfY = getSurfaceY(px, pz);

      if (curZone === 'water') {
        if (transitions) transitions.add('water');
        if (impacts) {
          impacts.push({
            time,
            x: px,
            y: surfY,
            z: pz,
            zone: 'water',
            kind: 'splash',
            intensity: clamp(vh / 14, 0.45, 1.0),
            fired: false
          });
        }
        if (frames) {
          frames.push({
            x: px,
            y: surfY + SURFACE_PROPS.water.sinkOffset,
            z: pz,
            vy: 0,
            speed: 0,
            zone: 'water',
            isAirborne: false
          });
        }
        return { finalZone: 'water', bounceCount, distTravelled };
      }

      if (curZone === 'bunker') {
        vh *= 0.22; // freinage brutal immédiat dans le sable
        if (wasAirborne && yRel < 0.35) {
          vy = 0;
          yRel = 0;
          wasAirborne = false;
        }
        if (transitions) transitions.add('bunker');
        if (impacts) {
          impacts.push({
            time,
            x: px,
            y: surfY,
            z: pz,
            zone: 'bunker',
            kind: 'plug',
            intensity: clamp(vh / 10 + 0.35, 0.35, 0.9),
            fired: false
          });
        }
      } else if (curZone === 'rough' && prevZone !== 'bunker') {
        vh *= 0.85;
        if (transitions) transitions.add('rough');
      } else if (curZone === 'green') {
        if (transitions) transitions.add('green');
      }
      prevZone = curZone;
    }

    if (wasAirborne) {
      vy -= GRAVITY * FIXED_DT;
      yRel += vy * FIXED_DT;

      if (yRel <= 0 && vy < 0) {
        yRel = 0;
        const impactSpeed = Math.hypot(vh, vy);
        const surfY = getSurfaceY(px, pz);

        // Perte de vitesse horizontale au contact du sol
        vh *= curProps.tangentialRetain;

        let nextVy = Math.abs(vy) * curProps.restitution;
        if (curZone === 'green' && landingAngleDeg >= 44) {
          nextVy *= 0.68; // contrôle backspin réaliste
        }

        if (bounceCount < curProps.maxBounces && nextVy >= curProps.minBounceVy) {
          vy = nextVy;
          bounceCount++;
          wasAirborne = true;
          if (impacts) {
            impacts.push({
              time,
              x: px,
              y: surfY,
              z: pz,
              zone: curZone,
              kind: 'bounce',
              intensity: clamp(impactSpeed / 22, 0.2, 0.8),
              fired: false
            });
          }
        } else {
          vy = 0;
          wasAirborne = false;
          if (impacts && !isPutt) {
            impacts.push({
              time,
              x: px,
              y: surfY,
              z: pz,
              zone: curZone,
              kind: curZone === 'bunker' ? 'plug' : 'settle',
              intensity: clamp(impactSpeed / 26, 0.15, 0.55),
              fired: false
            });
          }
        }
      }
    } else {
      // Roulement au sol avec friction réaliste de la surface
      vh = Math.max(0, vh - curProps.rollDecel * FIXED_DT);
      vh *= 1 - 0.015 * FIXED_DT;
    }

    if (frames) {
      const surfY = getSurfaceY(px, pz);
      const sink = wasAirborne ? 0 : curProps.sinkOffset * (vh < 2.2 ? 1 : 0.45);
      frames.push({
        x: px,
        y: surfY + yRel + sink,
        z: pz,
        vy,
        speed: Math.hypot(vh, vy),
        zone: curZone,
        isAirborne: wasAirborne
      });
    }

    if (!wasAirborne && vh <= 0.06) {
      break;
    }
  }

  return { finalZone: curZone, bounceCount, distTravelled };
}

function buildSummaryNote({ isPutt, landingZone, finalZone, bounceCount, actualRoll, transitions }) {
  const rollStr = actualRoll >= 0.4 ? `${actualRoll.toFixed(1)} m` : '0 m';
  if (finalZone === 'water') {
    return landingZone === 'water' ? "Plouf direct dans l'eau !" : "Roulé dans l'eau !";
  }
  if (landingZone === 'bunker') {
    return bounceCount > 0
      ? `1 rebond étouffé, stoppé dans le sable (${rollStr})`
      : `Stoppé net dans le sable (${rollStr})`;
  }
  if (isPutt) {
    if (transitions.has('bunker')) return `Roulé dans un bunker (${rollStr})`;
    return `Roule douce (${rollStr})`;
  }

  let base = '';
  if (bounceCount === 0) {
    base = actualRoll <= 0.7 ? 'Arrêt net' : `Roule directe (${rollStr})`;
  } else if (bounceCount === 1) {
    base = actualRoll <= 2.2
      ? '1 rebond + arrêt court'
      : `1 rebond + roule ${rollStr}`;
  } else {
    base = `${bounceCount} rebonds + roule ${rollStr}`;
  }

  if (transitions.has('bunker')) base += ' → stoppé bunker';
  else if (transitions.has('green') && landingZone !== 'green') base += ' → green';
  else if (transitions.has('rough') && landingZone !== 'rough') base += ' → freiné rough';
  return base;
}
