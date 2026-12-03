// The race itself, with no drawing and no browser in it: the cars on the Emberloop,
// their speed and lateral position, laps, weather per lap, boost pads, collisions,
// overtakes, drafts and the floating numbers they throw off. step() advances one fixed
// step and returns what happened as bit flags, so the caller can react without the
// world knowing about screens or sound. Nothing here allocates after createWorld returns.
import { LAPS, PALETTE, PLAYER, RIVALS, SCORES, STEP, TRACK, WEATHER } from './config.js';
import { boostPads, buildTrack, carPosition, sectorAt } from './track.js';

export const EVENT_OVERTAKE = 1;
export const EVENT_DRAFT = 2;
export const EVENT_BOOST = 4;
export const EVENT_BUMP = 8;
export const EVENT_LAP = 16;
export const EVENT_OVER = 32;

const CAR_COUNT = 1 + RIVALS.length;
const BUMP_COOLDOWN = 1.0;
const DRAFT_COOLDOWN = 6.0;
const DRAFT_TIME = 1.0;
const DRAFT_DIST = 78;

function makeCar(name, team, color, topSpeed, skill, isPlayer) {
  return {
    name, team, color, topSpeed, skill, isPlayer,
    s: 0, lat: 0, latVel: 0, speed: 0, lap: 1, total: 0,
    boost: 0, boostUsed: false, bumped: 0, wobble: 0,
    finished: false, finishTime: 0, x: 0, y: 0, angle: 0,
  };
}

export function createWorld(random) {
  const track = buildTrack();
  const pads = boostPads(track);
  const cars = [];
  cars.push(makeCar('YOU', 'Emberline', '#ff8c1a', PLAYER.maxSpeed, 1.0, true));
  for (const r of RIVALS) cars.push(makeCar(r.name, r.team, r.color, r.topSpeed, r.skill, false));

  // Seeded scenery: grandstand crowds, trees, buildings, rocks, pines and skid marks.
  // Generated once from the seeded random, so the same seed always draws the same track.
  const scenery = buildScenery(random, track);

  const state = {
    cars, track, pads, scenery,
    /** Metres per px, from the 2.4 km lap length and the real loop length. */
    pxPerM: TRACK.lengthMetres / track.length,
    time: 0, lap: 1, score: 0, bestLap: 0, lapStart: 0, topSpeed: 0,
    overtakes: 0, drafts: 0, boosts: 0, bumps: 0,
    position: 6, lastRank: 6, draftTimer: 0, draftCooldown: 0, bumpCooldown: 0,
    banner: '', bannerUntil: 0, weather: 0, finished: false, finishOrder: [],
    floaters: [], sparks: [],
  };

  function gridPlace(car, index) {
    // Starting grid: two columns just past the line, player last (POS 6) so the race
    // opens with rivals ahead to chase — and the cover shows labels ahead.
    const row = Math.floor(index / 2);
    const col = index % 2;
    car.s = 30 + row * 42;
    car.lat = col === 0 ? -0.42 : 0.42;
    car.lap = 1;
    car.total = car.s;
    car.speed = 0;
  }

  function reset() {
    for (let i = 0; i < cars.length; i += 1) {
      const c = cars[i];
      gridPlace(c, i);
      c.latVel = 0;
      c.boost = 0;
      c.boostUsed = false;
      c.bumped = 0;
      c.wobble = random() * Math.PI * 2;
      c.finished = false;
      c.finishTime = 0;
    }
    state.time = 0;
    state.lap = 1;
    state.score = 0;
    state.bestLap = 0;
    state.lapStart = 0;
    state.topSpeed = 0;
    state.overtakes = 0;
    state.drafts = 0;
    state.boosts = 0;
    state.bumps = 0;
    state.position = 6;
    state.lastRank = 6;
    state.draftTimer = 0;
    state.draftCooldown = 0;
    state.bumpCooldown = 0;
    state.banner = 'GREEN LIGHT — GO!';
    state.bannerUntil = 3;
    state.weather = 0;
    state.finished = false;
    state.finishOrder = [];
    state.floaters.length = 0;
    state.sparks.length = 0;
    updatePositions();
  }

  function rankOf(car) {
    let rank = 1;
    for (const other of cars) {
      if (other === car) continue;
      if (other.total > car.total) rank += 1;
    }
    return rank;
  }

  function updatePositions() {
    for (const c of cars) {
      const p = carPosition(track, c.s, c.lat);
      c.x = p.x;
      c.y = p.y;
      c.angle = p.angle;
    }
    state.position = rankOf(cars[0]);
  }

  function addFloater(x, y, text, color, big) {
    if (state.floaters.length > 24) state.floaters.shift();
    state.floaters.push({ x, y, text, color, ttl: 1.7, big: !!big });
  }

  function addSparks(x, y, color) {
    for (let i = 0; i < 10; i += 1) {
      if (state.sparks.length > 120) state.sparks.shift();
      const a = random() * Math.PI * 2;
      const sp = 60 + random() * 160;
      state.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, ttl: 0.5 + random() * 0.3, color });
    }
  }

  function setBanner(text, seconds) {
    state.banner = text;
    state.bannerUntil = state.time + seconds;
  }

  /** Distance in metres from the player to the next lap/finish line. */
  function finishDistance() {
    const player = cars[0];
    return Math.max(0, Math.round((track.length - (player.s % track.length)) * state.pxPerM));
  }

  /** Seconds until the weather changes (end of the current lap, at current speed). */
  function weatherCountdown() {
    if (state.weather >= 2) return 0;
    const player = cars[0];
    const remain = track.length - (player.s % track.length);
    const speed = Math.max(60, player.speed);
    return remain / speed;
  }

  function drivePlayer(car, dt, input) {
    // input: { accel: 0|1, brake: 0|1, steer: -1|0|1 }
    const offLine = Math.abs(car.lat) > 0.55;
    let max = car.boost > 0 ? PLAYER.boostSpeed : PLAYER.maxSpeed;
    if (offLine) max = Math.min(max, PLAYER.offLineMax);
    // Drafting a rival ahead adds top speed, so a pass can be completed.
    // It does not stack with a boost pad: the boost is already the faster tool.
    if (car.boost <= 0 && (state.draftTimer > 0 || isDrafting(car))) max *= PLAYER.draftBoost;
    if (input.accel) car.speed += PLAYER.accel * dt;
    if (input.brake) car.speed -= PLAYER.brake * dt;
    car.speed -= PLAYER.drag * dt * (car.speed > 0 ? 1 : 0);
    if (car.speed > max) car.speed = Math.max(max, car.speed - 500 * dt);
    if (car.speed < 0) car.speed = 0;
    car.latVel = input.steer * PLAYER.steerSpeed;
    car.lat += (car.latVel / (TRACK.halfWidth - 12)) * dt;
    if (car.lat > 0.92) car.lat = 0.92;
    if (car.lat < -0.92) car.lat = -0.92;
    if (car.boost > 0) car.boost -= dt;
  }

  function driveAI(car, dt) {
    // Chase the racing line with a per-driver wobble, and rubber-band toward the player
    // so the pack stays close: slower when ahead, faster when behind.
    const player = cars[0];
    const gap = player.total - car.total;
    let target = car.topSpeed * car.skill;
    if (gap > 200) target *= 1.05;
    else if (gap < -200) target *= 0.96;
    // Ease toward the target speed.
    const diff = target - car.speed;
    car.speed += Math.max(-260 * dt, Math.min(240 * dt, diff));
    if (car.speed < 0) car.speed = 0;
    if (car.boost > 0) {
      car.speed = Math.min(car.speed + 320 * dt, PLAYER.boostSpeed);
      car.boost -= dt;
    }
    // Lateral: racing line plus a slow wobble, plus avoidance of a car directly ahead.
    let want = Math.sin(state.time * 0.5 + car.wobble) * 0.3;
    for (const other of cars) {
      if (other === car || other.finished) continue;
      const ahead = other.total - car.total;
      if (ahead > 0 && ahead < 90 && Math.abs(other.lat - car.lat) < 0.5) {
        want = other.lat > 0 ? -0.55 : 0.55;
        break;
      }
    }
    const dl = want - car.lat;
    car.lat += Math.max(-1.6 * dt, Math.min(1.6 * dt, dl));
    if (car.lat > 0.92) car.lat = 0.92;
    if (car.lat < -0.92) car.lat = -0.92;
  }

  function checkBoost(car) {
    if (car.boostUsed) return false;
    for (const pad of pads) {
      let d = Math.abs(car.s - pad);
      if (d > track.length / 2) d = track.length - d;
      if (d < 26 && Math.abs(car.lat) < 0.62) {
        car.boost = PLAYER.boostTime;
        car.boostUsed = true;
        return true;
      }
    }
    return false;
  }

  /**
   * Separate overlapping cars laterally and return the colliding pairs. The speed
   * penalty and sparks live in step(), once per bump — applying them here, every
   * frame the cars touch, would grind both cars to a halt.
   */
  function collide() {
    const pairs = [];
    for (let i = 0; i < cars.length; i += 1) {
      for (let j = i + 1; j < cars.length; j += 1) {
        const a = cars[i];
        const b = cars[j];
        if (a.finished || b.finished) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d < 30 && d > 0.01) {
          const push = (30 - d) / 2;
          const nx = dx / d;
          a.lat -= (nx * push) / (TRACK.halfWidth - 12);
          b.lat += (nx * push) / (TRACK.halfWidth - 12);
          a.lat = Math.max(-0.92, Math.min(0.92, a.lat));
          b.lat = Math.max(-0.92, Math.min(0.92, b.lat));
          pairs.push([a, b]);
        }
      }
    }
    return pairs;
  }

  /** True when the player is tucked behind a rival, close enough to draft. */
  function isDrafting(car) {
    for (let i = 1; i < cars.length; i += 1) {
      const c = cars[i];
      if (c.finished) continue;
      const gap = c.total - car.total;
      if (gap > 0 && gap < DRAFT_DIST && Math.abs(c.lat - car.lat) < 0.45) return true;
    }
    return false;
  }

  /**
   * One fixed step. `input` drives the player ({ accel, brake, steer }); rivals drive
   * themselves. Returns bit flags of what happened.
   */
  function step(dt, input) {
    let events = 0;
    state.time += dt;
    if (state.bumpCooldown > 0) state.bumpCooldown -= dt;
    if (state.draftCooldown > 0) state.draftCooldown -= dt;

    const player = cars[0];
    if (!player.finished) drivePlayer(player, dt, input);
    for (let i = 1; i < cars.length; i += 1) {
      if (!cars[i].finished) driveAI(cars[i], dt);
    }

    // Advance along the track and count laps.
    for (const car of cars) {
      if (car.finished) continue;
      car.s += car.speed * dt;
      if (car.s >= track.length) {
        car.s -= track.length;
        car.lap += 1;
        car.total = (car.lap - 1) * track.length + car.s;
        if (car.isPlayer) {
          const lapTime = state.time - state.lapStart;
          if (state.lap > 1 && (state.bestLap === 0 || lapTime < state.bestLap)) state.bestLap = lapTime;
          state.lapStart = state.time;
          if (car.lap > LAPS) {
            car.finished = true;
            car.finishTime = state.time;
            state.finishOrder.push(car);
            state.finished = true;
            const pos = rankOf(car);
            state.score += SCORES.finishBonus[Math.min(5, pos - 1)];
            events |= EVENT_OVER;
          } else {
            state.lap = car.lap;
            state.weather = Math.min(2, car.lap - 1);
            if (car.lap === LAPS) setBanner('FINAL LAP', 3);
            else setBanner(`LAP ${car.lap} — ${WEATHER[car.lap - 1].name} ${car.lap === 2 ? 'FALLS' : ''}`, 3);
            events |= EVENT_LAP;
          }
        } else if (car.lap > LAPS) {
          car.finished = true;
          car.finishTime = state.time;
          state.finishOrder.push(car);
        }
      } else {
        car.total = (car.lap - 1) * track.length + car.s;
      }
    }

    // Boost pads.
    for (const car of cars) {
      if (car.finished) continue;
      if (checkBoost(car)) {
        state.boosts += 1;
        if (car.isPlayer) {
          state.score += SCORES.boost;
          addFloater(car.x, car.y - 26, '+BOOST', PALETTE.boost, false);
          events |= EVENT_BOOST;
        }
      }
    }

    // Collisions: one speed penalty per bump, not one per frame of contact.
    const pairs = collide();
    if (pairs.length > 0 && state.bumpCooldown <= 0) {
      for (const [a, b] of pairs) {
        a.speed *= 0.88;
        b.speed *= 0.88;
        addSparks((a.x + b.x) / 2, (a.y + b.y) / 2, '#ffd34d');
      }
      state.bumps += 1;
      state.bumpCooldown = BUMP_COOLDOWN;
      events |= EVENT_BUMP;
    }

    // Overtakes: the player's rank improving.
    const rank = rankOf(player);
    if (rank < state.lastRank) {
      const passed = cars.filter((c) => !c.isPlayer && rankOf(c) > rank && c.total < player.total + 400).sort((a, b) => b.total - a.total)[0];
      state.overtakes += 1;
      state.score += SCORES.overtake;
      addFloater(player.x, player.y - 30, `+${SCORES.overtake} OVERTAKE`, PALETTE.gold, true);
      setBanner(`OVERTAKE! ${passed ? passed.name : 'RIVAL'} PASSED +${SCORES.overtake}`, 2.5);
      events |= EVENT_OVERTAKE;
    }
    state.lastRank = rank;
    state.position = rank;

    // Draft: tucked behind a rival for a second.
    const drafting = isDrafting(player);
    if (drafting && state.draftCooldown <= 0) {
      state.draftTimer += dt;
      if (state.draftTimer >= DRAFT_TIME) {
        state.draftTimer = 0;
        state.draftCooldown = DRAFT_COOLDOWN;
        state.drafts += 1;
        state.score += SCORES.draft;
        addFloater(player.x, player.y - 30, `+${SCORES.draft} DRAFT`, '#22d3ee', true);
        events |= EVENT_DRAFT;
      }
    } else {
      state.draftTimer = 0;
    }

    // Top speed in km/h.
    const kmh = player.speed * 3.6 * state.pxPerM;
    if (kmh > state.topSpeed) state.topSpeed = kmh;

    // Floaters rise and fade; sparks fly and die.
    for (let i = state.floaters.length - 1; i >= 0; i -= 1) {
      const f = state.floaters[i];
      f.ttl -= dt;
      f.y -= 26 * dt;
      if (f.ttl <= 0) state.floaters.splice(i, 1);
    }
    for (let i = state.sparks.length - 1; i >= 0; i -= 1) {
      const s = state.sparks[i];
      s.ttl -= dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.ttl <= 0) state.sparks.splice(i, 1);
    }

    updatePositions();
    return events;
  }

  reset();
  return {
    state, reset, step, rankOf, finishDistance, weatherCountdown,
    track,
  };
}

/** Seeded trackside scenery: crowds, trees, buildings, rocks, pines, skid marks. */
function buildScenery(random, track) {
  const crowds = [];
  const trees = [];
  const buildings = [];
  const rocks = [];
  const pines = [];
  const skids = [];
  const dirt = [];
  const flowers = [];
  const gravel = [];
  const spectatorColors = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#f472b6', '#f8fafc', '#fb923c', '#a78bfa'];
  // Grandstands: blocks of spectators just outside the track at fixed arc positions.
  // Each dot is checked off-track, so no spectator ever lands on the asphalt.
  for (let k = 0; k < 20; k += 1) {
    const s = (k / 20) * track.length + random() * 40;
    const side = random() < 0.5 ? -1 : 1;
    const base = carPosition(track, s, side * 2.6);
    const count = 50 + Math.floor(random() * 30);
    for (let i = 0; i < count; i += 1) {
      const x = base.x + (random() - 0.5) * 130;
      const y = base.y + (random() - 0.5) * 40;
      if (!offTrack(track, x, y, TRACK.halfWidth + 6)) continue;
      crowds.push({ x, y, color: spectatorColors[Math.floor(random() * spectatorColors.length)] });
    }
  }
  // Trees, rocks and pines scattered off-track, never on the ribbon.
  for (let i = 0; i < 260; i += 1) {
    const x = 60 + random() * (1280 - 120);
    const y = 60 + random() * (720 - 120);
    if (!offTrack(track, x, y, TRACK.halfWidth + 26)) continue;
    const r = random();
    if (r < 0.55) trees.push({ x, y, size: 7 + random() * 9 });
    else if (r < 0.75) rocks.push({ x, y, size: 5 + random() * 8 });
    else pines.push({ x, y, size: 9 + random() * 10 });
  }
  // City buildings hugging the first sector, clear of the ribbon.
  for (let i = 0; i < 16; i += 1) {
    const s = (i / 16) * (track.length / 3) + random() * 30;
    const side = random() < 0.5 ? -1 : 1;
    const base = carPosition(track, s, side * 3.0);
    const w = 26 + random() * 34;
    const h = 20 + random() * 30;
    const x = base.x + (random() - 0.5) * 20;
    const y = base.y + (random() - 0.5) * 20;
    if (!offTrack(track, x, y, TRACK.halfWidth + Math.max(w, h) / 2 + 4)) continue;
    buildings.push({ x, y, w, h, lit: random() });
  }
  // Dirt patches and wildflower drifts on the grass, never on the ribbon: big
  // coarse features, so they survive the 320x180 downscale the density test uses.
  const dirtColors = ['#5a4632', '#6b543a', '#4a3826'];
  for (let i = 0; i < 26; i += 1) {
    const x = 60 + random() * (1280 - 120);
    const y = 60 + random() * (720 - 120);
    if (!offTrack(track, x, y, TRACK.halfWidth + 46)) continue;
    dirt.push({ x, y, rx: 26 + random() * 44, ry: 18 + random() * 30, color: dirtColors[Math.floor(random() * dirtColors.length)] });
  }
  const flowerColors = ['#f472b6', '#fbbf24', '#f8fafc', '#c084fc', '#fb7185'];
  for (let i = 0; i < 320; i += 1) {
    const x = 40 + random() * (1280 - 80);
    const y = 40 + random() * (720 - 80);
    if (!offTrack(track, x, y, TRACK.halfWidth + 14)) continue;
    flowers.push({ x, y, r: 2 + random() * 2.5, color: flowerColors[Math.floor(random() * flowerColors.length)] });
  }
  // Skid marks along the racing line: dark arcs that make the track read as raced on.
  for (let i = 0; i < 90; i += 1) {
    const s = random() * track.length;
    const lat = (random() - 0.5) * 0.9;
    const p = carPosition(track, s, lat);
    skids.push({ x: p.x, y: p.y, angle: p.angle, len: 14 + random() * 22 });
  }
  // Gravel traps at the corners: large tan runoff areas just outside the ribbon.
  // Tan differs from grass by >100, so they read as real content at any downscale.
  // Drawn before the track, so the asphalt covers any overlap at the edges.
  for (let k = 0; k < 6; k += 1) {
    const s = [0.06, 0.2, 0.38, 0.56, 0.7, 0.88][k] * track.length;
    const side = k % 2 === 0 ? -1 : 1;
    const base = carPosition(track, s, side * 3.5);
    gravel.push({ x: base.x, y: base.y, rx: 70 + random() * 40, ry: 40 + random() * 20 });
  }
  // Fixed infield features, placed from the loop geometry: at x=330 the track runs at
  // y≈232 and y≈512, so a lake at (330,372) rx 100 ry 70 sits inside the left lobe;
  // at x=930 the track runs at y≈238 and y≈506, so a car park at (930,372) sits
  // inside the right lobe. Both fill the empty infield the top-down view exposes.
  const lake = { x: 330, y: 372, rx: 100, ry: 70 };
  const parking = { x: 930, y: 372, w: 170, h: 90, cars: [] };
  for (let i = 0; i < 18; i += 1) {
    parking.cars.push({
      x: parking.x - parking.w / 2 + 14 + (i % 6) * 26,
      y: parking.y - parking.h / 2 + 14 + Math.floor(i / 6) * 26,
      color: spectatorColors[Math.floor(random() * spectatorColors.length)],
    });
  }
  return { crowds, trees, buildings, rocks, pines, skids, dirt, flowers, gravel, lake, parking };
}

/** True when (x, y) is at least `clear` px from every centerline sample. */
function offTrack(track, x, y, clear) {
  const step = 6;
  for (let i = 0; i < track.pts.length; i += step) {
    const p = track.pts[i];
    const dx = p.x - x;
    const dy = p.y - y;
    if (dx * dx + dy * dy < clear * clear) return false;
  }
  return true;
}
