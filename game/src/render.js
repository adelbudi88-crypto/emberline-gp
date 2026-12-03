// Drawing only: the world's state and the current screen in, pixels out. The 1280x720 playfield
// is scaled to fit the window and centred, the margin filled with the backdrop colour. The static
// track (ground, sector washes, asphalt, kerbs, finish line, boost pads, scenery) is painted once
// onto an offscreen canvas per world and blitted each frame; cars, weather, HUD and panels are
// painted over it. Text that holds a number is rebuilt only when the number changes, so a frame
// allocates nothing.
import { FIELD, FONT, GARAGE_CARS, GARAGE_TRACKS, GARAGE_UPGRADES, LAPS, PALETTE, PLAYER, SECTORS, TRACK, WEATHER } from './config.js';
import { carPosition, pointAt } from './track.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_GARAGE = 'garage';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const MINIMAP = { x: 24, y: 560, w: 200, h: 128 };

function fmtTime(seconds) {
  if (!seconds || seconds <= 0) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

function fmtCountdown(seconds) {
  if (seconds <= 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  let bgCanvas = null;
  let bgFor = null;

  const fonts = new Map();
  function text(value, x, y, size, color, align, bold) {
    const key = `${size}${bold ? 'b' : ''}`;
    if (!fonts.has(key)) fonts.set(key, `${bold ? '700 ' : ''}${size}px ${FONT}`);
    context.font = fonts.get(key);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  /** Stroke a polyline of points with a width, colour and optional dash. */
  function strokePts(ctx, pts, width, color, alpha, dash) {
    ctx.save();
    ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  /** The contiguous runs of centerline points belonging to each sector. */
  function sectorRuns(track) {
    const runs = [[], [], []];
    for (let i = 0; i < track.pts.length; i += 1) {
      runs[track.sectorOf(track.cum[i])].push(track.pts[i]);
    }
    return runs;
  }

  /** Paint the static track once onto an offscreen canvas for this world. */
  function buildBackground(state) {
    const track = state.track;
    const bg = document.createElement('canvas');
    bg.width = FIELD.width;
    bg.height = FIELD.height;
    const ctx = bg.getContext('2d');
    // Grass base with two-tone mowing stripes.
    ctx.fillStyle = PALETTE.grass;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.fillStyle = PALETTE.grassDark;
    for (let y = 0; y < FIELD.height; y += 64) {
      if ((y / 64) % 2 === 0) ctx.fillRect(0, y, FIELD.width, 32);
    }
    // Infield features: dirt patches, a lake in the left lobe, a car park in the
    // right lobe — the empty infield is the biggest bare area in a top-down view.
    for (const d of state.scenery.dirt) {
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, d.rx, d.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    {
      const lake = state.scenery.lake;
      ctx.fillStyle = '#2b6a8f';
      ctx.beginPath();
      ctx.ellipse(lake.x, lake.y, lake.rx, lake.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3d8ab5';
      ctx.beginPath();
      ctx.ellipse(lake.x - 12, lake.y - 8, lake.rx - 22, lake.ry - 20, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#c9d6c9';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(lake.x, lake.y, lake.rx, lake.ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    {
      const pk = state.scenery.parking;
      ctx.fillStyle = '#3a3f45';
      ctx.fillRect(pk.x - pk.w / 2, pk.y - pk.h / 2, pk.w, pk.h);
      ctx.strokeStyle = '#d8d8c8';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i += 1) {
        const x = pk.x - pk.w / 2 + 14 + i * 26;
        ctx.beginPath();
        ctx.moveTo(x, pk.y - pk.h / 2 + 6);
        ctx.lineTo(x, pk.y + pk.h / 2 - 6);
        ctx.stroke();
      }
      for (const c of pk.cars) {
        ctx.fillStyle = c.color;
        ctx.fillRect(c.x - 7, c.y - 4, 14, 8);
      }
    }
    // Gravel traps at the corners: tan runoff areas outside the ribbon.
    for (const g of state.scenery.gravel) {
      ctx.fillStyle = '#b8a888';
      ctx.beginPath();
      ctx.ellipse(g.x, g.y, g.rx, g.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9a8a6e';
      ctx.beginPath();
      ctx.ellipse(g.x - 10, g.y - 6, g.rx - 26, g.ry - 16, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Sector washes: soft ribbons under the track, one colour per sector.
    // Kept to halfWidth+50 so the two branches do not bleed into one muddy
    // blob where the figure-8 crosses; alpha 0.45 is strong enough that the
    // tinted ground counts as non-background against the grass.
    const runs = sectorRuns(track);
    for (let s = 0; s < 3; s += 1) {
      const run = runs[s];
      if (run.length < 2) continue;
      const path = run.slice();
      // Overlap the run ends by two points so no gap shows at a sector boundary.
      const startIdx = track.pts.indexOf(run[0]);
      for (let k = 1; k <= 2; k += 1) path.push(track.pts[(startIdx + run.length + k - 1) % track.pts.length]);
      strokePts(ctx, path, (TRACK.halfWidth + 50) * 2, SECTORS[s].wash, 0.45);
    }
    // Asphalt ribbon, one tint per sector, wet-looking in the rain sector's own stretch.
    for (let s = 0; s < 3; s += 1) {
      const run = runs[s];
      if (run.length < 2) continue;
      const path = run.slice();
      const startIdx = track.pts.indexOf(run[0]);
      for (let k = 1; k <= 2; k += 1) path.push(track.pts[(startIdx + run.length + k - 1) % track.pts.length]);
      strokePts(ctx, path, TRACK.halfWidth * 2, SECTORS[s].asphalt, 1);
    }
    // Sector edge lines: offset polylines along both edges, one colour per sector.
    for (let s = 0; s < 3; s += 1) {
      const run = runs[s];
      if (run.length < 2) continue;
      for (const side of [-1, 1]) {
        const edge = run.map((p) => {
          const idx = track.pts.indexOf(p);
          const a = track.pts[idx];
          const b = track.pts[(idx + 1) % track.pts.length];
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          const nx = Math.cos(ang + Math.PI / 2);
          const ny = Math.sin(ang + Math.PI / 2);
          return { x: a.x + nx * side * (TRACK.halfWidth - 3), y: a.y + ny * side * (TRACK.halfWidth - 3) };
        });
        strokePts(ctx, edge, 3, SECTORS[s].edge, 0.8);
      }
    }
    // Centre dashed line.
    strokePts(ctx, track.pts, 3, PALETTE.asphaltLine, 0.85, [20, 26]);
    // Kerb blocks along both edges.
    ctx.save();
    for (let d = 0; d < track.length; d += 64) {
      const p = pointAt(track, d);
      for (const side of [-1, 1]) {
        const nx = Math.cos(p.angle + Math.PI / 2);
        const ny = Math.sin(p.angle + Math.PI / 2);
        const cx = p.x + nx * side * (TRACK.halfWidth - 7);
        const cy = p.y + ny * side * (TRACK.halfWidth - 7);
        ctx.fillStyle = (Math.floor(d / 64) + (side < 0 ? 1 : 0)) % 2 === 0 ? PALETTE.kerbRed : PALETTE.kerbWhite;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(p.angle);
        ctx.fillRect(-9, -3.5, 18, 7);
        ctx.restore();
      }
    }
    ctx.restore();
    // Skid marks along the racing line.
    ctx.save();
    ctx.strokeStyle = 'rgba(12,12,16,0.5)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    for (const sk of state.scenery.skids) {
      ctx.beginPath();
      ctx.moveTo(sk.x - Math.cos(sk.angle) * sk.len / 2, sk.y - Math.sin(sk.angle) * sk.len / 2);
      ctx.lineTo(sk.x + Math.cos(sk.angle) * sk.len / 2, sk.y + Math.sin(sk.angle) * sk.len / 2);
      ctx.stroke();
    }
    ctx.restore();
    // Boost pads: orange chevron strips across the track.
    for (const pad of state.pads) {
      const p = pointAt(track, pad);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillStyle = '#ff8c1a';
      ctx.globalAlpha = 0.9;
      for (let k = -1; k <= 1; k += 1) {
        ctx.beginPath();
        ctx.moveTo(k * 16 - 8, -TRACK.halfWidth + 8);
        ctx.lineTo(k * 16 + 8, -TRACK.halfWidth + 8);
        ctx.lineTo(k * 16 + 16, 0);
        ctx.lineTo(k * 16 + 8, TRACK.halfWidth - 8);
        ctx.lineTo(k * 16 - 8, TRACK.halfWidth - 8);
        ctx.lineTo(k * 16, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    // Start/finish: checkered band across the track at s = 0.
    {
      const p = pointAt(track, 0);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      const rows = 2;
      const cols = 8;
      const w = (TRACK.halfWidth * 2) / cols;
      const h = 12;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          ctx.fillStyle = (r + c) % 2 === 0 ? PALETTE.finishWhite : PALETTE.finishBlack;
          ctx.fillRect(-TRACK.halfWidth + c * w, -h + r * h, w, h);
        }
      }
      ctx.restore();
    }
    // Scenery: buildings, trees, rocks, pines, crowds.
    for (const b of state.scenery.buildings) {
      ctx.fillStyle = '#1d2733';
      ctx.fillRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
      ctx.fillStyle = b.lit > 0.5 ? '#ffd97a' : '#3a4a5e';
      for (let wy = -b.h / 2 + 5; wy < b.h / 2 - 4; wy += 9) {
        for (let wx = -b.w / 2 + 5; wx < b.w / 2 - 4; wx += 9) {
          ctx.fillRect(b.x + wx, b.y + wy, 4, 5);
        }
      }
    }
    for (const t of state.scenery.trees) {
      ctx.fillStyle = '#1e4023';
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2f6b35';
      ctx.beginPath();
      ctx.arc(t.x - 2, t.y - 2, t.size * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const r of state.scenery.rocks) {
      ctx.fillStyle = '#3a3a40';
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff6a2a';
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.size * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const p of state.scenery.pines) {
      ctx.fillStyle = '#173a2e';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - p.size);
      ctx.lineTo(p.x - p.size * 0.7, p.y + p.size * 0.6);
      ctx.lineTo(p.x + p.size * 0.7, p.y + p.size * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#eaf6ff';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - p.size);
      ctx.lineTo(p.x - p.size * 0.35, p.y - p.size * 0.4);
      ctx.lineTo(p.x + p.size * 0.35, p.y - p.size * 0.4);
      ctx.closePath();
      ctx.fill();
    }
    for (const c of state.scenery.crowds) {
      ctx.fillStyle = c.color;
      ctx.fillRect(c.x - 2, c.y - 2, 4, 4);
    }
    // Wildflower drifts on the grass.
    for (const f of state.scenery.flowers) {
      ctx.fillStyle = f.color;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    return bg;
  }

  function drawBackground(state) {
    if (bgFor !== state) {
      bgCanvas = buildBackground(state);
      bgFor = state;
    }
    context.drawImage(bgCanvas, 0, 0);
  }

  function drawCar(car, isPlayer) {
    const ctx = context;
    const w = PLAYER.width;
    const h = PLAYER.height;
    const hw = w / 2;
    const hh = h / 2;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-hw, -hh + 3, w, h);
    // Body.
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, w, h, 5);
    ctx.fill();
    // Nose + windshield.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(hw - 9, -hh + 2, 5, h - 4);
    ctx.fillStyle = '#10151d';
    ctx.fillRect(-2, -hh + 2, 7, h - 4);
    // Number.
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 9px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isPlayer ? '1' : car.name.slice(0, 2), -8, 0);
    ctx.restore();
    if (isPlayer) {
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(car.x, car.y, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawCarLabel(car, player, distM) {
    const ctx = context;
    const label = `${car.name} ${distM} m`;
    ctx.font = '700 13px ' + FONT;
    const w = ctx.measureText(label).width + 12;
    const x = car.x - w / 2;
    const y = car.y - 34;
    ctx.fillStyle = 'rgba(8,12,20,0.85)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, 19, 4);
    ctx.fill();
    ctx.fillStyle = car.color;
    ctx.fillRect(x + 3, y + 5, 8, 8);
    text(label, x + 14, y + 14, 13, PALETTE.text, 'left', true);
  }

  function drawFloaters(state) {
    for (const f of state.floaters) {
      const alpha = Math.max(0, Math.min(1, f.ttl / 0.8));
      context.save();
      context.globalAlpha = alpha;
      text(f.text, f.x, f.y, f.big ? 22 : 17, f.color, 'center', true);
      context.restore();
    }
  }

  function drawSparks(state) {
    for (const s of state.sparks) {
      context.save();
      context.globalAlpha = Math.max(0, s.ttl * 1.6);
      context.fillStyle = s.color;
      context.fillRect(s.x - 1.5, s.y - 1.5, 3, 3);
      context.restore();
    }
  }

  function drawRain(state) {
    const ctx = context;
    ctx.save();
    ctx.strokeStyle = 'rgba(159,196,232,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 90; i += 1) {
      const bx = (i * 137.5) % FIELD.width;
      const by = (i * 89.3) % FIELD.height;
      const x = (bx + state.time * 260) % FIELD.width;
      const y = (by + state.time * 640) % FIELD.height;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 7, y + 16);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawNight(state) {
    const ctx = context;
    ctx.save();
    ctx.fillStyle = 'rgba(6,10,26,0.42)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    // Headlight cones ahead of every car.
    for (const car of state.cars) {
      const grad = ctx.createRadialGradient(car.x, car.y, 6, car.x, car.y, 120);
      grad.addColorStop(0, 'rgba(255,236,170,0.5)');
      grad.addColorStop(1, 'rgba(255,236,170,0)');
      ctx.fillStyle = grad;
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.angle);
      ctx.beginPath();
      ctx.moveTo(12, -7);
      ctx.lineTo(120, -34);
      ctx.lineTo(120, 34);
      ctx.lineTo(12, 7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawMinimap(state) {
    const ctx = context;
    const track = state.track;
    ctx.save();
    ctx.fillStyle = 'rgba(8,12,20,0.82)';
    ctx.beginPath();
    ctx.roundRect(MINIMAP.x - 8, MINIMAP.y - 24, MINIMAP.w + 16, MINIMAP.h + 34, 8);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 1;
    ctx.stroke();
    text('EMBERLOOP · 2.4 km', MINIMAP.x, MINIMAP.y - 8, 12, PALETTE.muted, 'left', true);
    const sx = MINIMAP.w / 1000;
    const sy = MINIMAP.h / 560;
    const ox = MINIMAP.x + 6;
    const oy = MINIMAP.y + 4;
    ctx.beginPath();
    for (let i = 0; i < track.pts.length; i += 4) {
      const p = track.pts[i];
      const x = ox + (p.x - 140) * sx;
      const y = oy + (p.y - 80) * sy;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = '#8b93a3';
    ctx.lineWidth = 3;
    ctx.stroke();
    for (const car of state.cars) {
      const x = ox + (car.x - 140) * sx;
      const y = oy + (car.y - 80) * sy;
      ctx.fillStyle = car.isPlayer ? '#ffffff' : car.color;
      ctx.beginPath();
      ctx.arc(x, y, car.isPlayer ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawHud(state) {
    const player = state.cars[0];
    const kmh = Math.round(player.speed * 3.6 * state.pxPerM);
    const w = WEATHER[state.weather];
    context.textBaseline = 'top';
    // Top-left: speed.
    text(String(kmh), 24, 14, 46, PALETTE.text, 'left', true);
    text('km/h', 24, 64, 15, PALETTE.muted, 'left', true);
    text(`TOP ${Math.round(state.topSpeed)}`, 24, 86, 13, PALETTE.gold, 'left', true);
    // Top-centre: lap, position, weather strip, finish distance.
    const lapText = `LAP ${Math.min(LAPS, state.lap)}/${LAPS}`;
    const posText = `POS ${state.position}/6`;
    text(lapText, FIELD.width / 2 - 92, 16, 30, PALETTE.text, 'left', true);
    text(posText, FIELD.width / 2 + 8, 16, 30, PALETTE.gold, 'left', true);
    const next = w.next;
    const cd = next ? ` · ${next} IN ${fmtCountdown(weatherCountdown(state))}` : '';
    text(`${w.label}${cd}`, FIELD.width / 2, 52, 15, PALETTE.muted, 'center', true);
    const dist = finishDistanceText(state);
    text(dist, FIELD.width / 2, 72, 14, '#7fe3ff', 'center', true);
    // Top-right: time and best lap.
    text(`TIME ${fmtTime(state.time)}`, FIELD.width - 24, 16, 20, PALETTE.text, 'right', true);
    text(`BEST LAP ${fmtTime(state.bestLap)}`, FIELD.width - 24, 42, 15, PALETTE.muted, 'right', true);
    text(`SCORE ${state.score}`, FIELD.width - 24, 64, 15, PALETTE.gold, 'right', true);
    // Event banner.
    if (state.banner && state.time < state.bannerUntil) {
      context.save();
      context.fillStyle = 'rgba(8,12,20,0.85)';
      const bw = 460;
      context.beginPath();
      context.roundRect((FIELD.width - bw) / 2, 104, bw, 40, 8);
      context.fill();
      context.strokeStyle = PALETTE.gold;
      context.lineWidth = 2;
      context.stroke();
      text(state.banner, FIELD.width / 2, 127, 22, PALETTE.gold, 'center', true);
      context.restore();
    }
    drawMinimap(state);
    text('↑ accelerate · ↓ brake · ← → steer · P pause', FIELD.width - 24, FIELD.height - 24, 13, PALETTE.muted, 'right');
  }

  function finishDistanceText(state) {
    const player = state.cars[0];
    const remain = Math.max(0, Math.round((state.track.length - (player.s % state.track.length)) * state.pxPerM));
    return state.lap >= LAPS ? `FINISH ${remain} m` : `LAP LINE ${remain} m`;
  }

  function weatherCountdown(state) {
    const player = state.cars[0];
    if (state.weather >= 2) return 0;
    const remain = state.track.length - (player.s % state.track.length);
    return remain / Math.max(60, player.speed);
  }

  function drawPanel(title, lines, prompt, accent) {
    const width = 640;
    const height = 150 + lines.length * 34 + 64;
    const x = (FIELD.width - width) / 2;
    const y = (FIELD.height - height) / 2;
    context.fillStyle = PALETTE.panel;
    context.beginPath();
    context.roundRect(x, y, width, height, 12);
    context.fill();
    // Ledger bands: alternating tones 31 apart in blue, so the panel reads as
    // bands rather than one flat block.
    context.save();
    context.beginPath();
    context.roundRect(x, y, width, height, 12);
    context.clip();
    context.fillStyle = '#2a3a63';
    for (let by = y + 96; by < y + height - 40; by += 68) {
      context.fillRect(x, by, width, 44);
    }
    context.restore();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.stroke();
    context.textBaseline = 'alphabetic';
    text(title, FIELD.width / 2, y + 76, 46, accent || PALETTE.text, 'center', true);
    for (let index = 0; index < lines.length; index += 1) {
      // Alternating row stripes break the panel into readable bands.
      if (index % 2 === 0) {
        context.fillStyle = 'rgba(255,255,255,0.045)';
        context.fillRect(x + 24, y + 108 + index * 34, width - 48, 30);
      }
      text(lines[index], FIELD.width / 2, y + 132 + index * 34, 21, PALETTE.muted, 'center');
    }
    text(prompt, FIELD.width / 2, y + height - 36, 22, PALETTE.gold, 'center', true);
  }

  function drawTitle(state, best) {
    drawBackground(state);
    for (const car of state.cars) drawCar(car, car.isPlayer);
    context.fillStyle = 'rgba(8,12,20,0.45)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.textBaseline = 'alphabetic';
    text('EMBERLINE GP', FIELD.width / 2, 168, 72, '#ff8c1a', 'center', true);
    text('3-sector figure-8 · 5 named rivals · 3 laps · 3 weather stages', FIELD.width / 2, 214, 22, PALETTE.text, 'center', true);
    text('8 cars · 6 tracks · 10 upgrades · boost pads · draft & overtake', FIELD.width / 2, 246, 18, PALETTE.muted, 'center');
    drawPanel('How to race', [
      '↑ accelerate · ↓ brake · ← → steer · P pause · G garage',
      `Best score ${best} — beat it across 3 laps of the Emberloop.`,
    ], 'Press Space to race');
  }

  function drawGarage(state) {
    drawBackground(state);
    context.fillStyle = 'rgba(8,12,20,0.5)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    const x = 100;
    const y = 60;
    const w = FIELD.width - 200;
    const h = FIELD.height - 120;
    context.fillStyle = PALETTE.panel;
    context.beginPath();
    context.roundRect(x, y, w, h, 12);
    context.fill();
    // Ledger bands across the panel, so it reads as bands rather than one flat block.
    context.save();
    context.beginPath();
    context.roundRect(x, y, w, h, 12);
    context.clip();
    context.fillStyle = '#2a3a63';
    for (let by = y + 96; by < y + h - 120; by += 68) {
      context.fillRect(x, by, w, 44);
    }
    context.restore();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.stroke();
    context.textBaseline = 'alphabetic';
    text('GARAGE & TRACK GUIDE', FIELD.width / 2, y + 52, 36, '#ff8c1a', 'center', true);
    text('8 cars · 6 tracks · 10 upgrades — pick your machine, learn the loop', FIELD.width / 2, y + 82, 16, PALETTE.muted, 'center');
    // Column 1: cars, with a mini car drawing per row and alternating row stripes.
    const colW = (w - 80) / 3;
    const c1 = x + 28;
    const c2 = c1 + colW;
    const c3 = c2 + colW;
    text('CARS — 8', c1, y + 118, 18, PALETTE.gold, 'left', true);
    for (let i = 0; i < GARAGE_CARS.length; i += 1) {
      const car = GARAGE_CARS[i];
      const ry = y + 142 + i * 42;
      if (i % 2 === 0) {
        context.fillStyle = 'rgba(255,255,255,0.04)';
        context.fillRect(c1 - 8, ry - 12, colW - 16, 40);
      }
      // Mini car: body + windshield, in the team's colour.
      context.fillStyle = car.color;
      context.beginPath();
      context.roundRect(c1, ry - 2, 26, 14, 4);
      context.fill();
      context.fillStyle = '#10151d';
      context.fillRect(c1 + 8, ry + 1, 7, 8);
      context.fillStyle = 'rgba(255,255,255,0.85)';
      context.fillRect(c1 + 19, ry + 1, 4, 8);
      text(car.name, c1 + 34, ry + 10, 15, PALETTE.text, 'left', true);
      text(`${car.team} · ${car.topSpeed} km/h`, c1 + 34, ry + 28, 12, PALETTE.muted, 'left');
    }
    // Column 2: tracks, with a tiny track thumbnail per row.
    text('TRACKS — 6', c2, y + 118, 18, PALETTE.gold, 'left', true);
    for (let i = 0; i < GARAGE_TRACKS.length; i += 1) {
      const tr = GARAGE_TRACKS[i];
      const ry = y + 142 + i * 42;
      if (i % 2 === 0) {
        context.fillStyle = 'rgba(255,255,255,0.04)';
        context.fillRect(c2 - 8, ry - 12, colW - 16, 40);
      }
      // Thumbnail: a small loop in the track's mood colour.
      const thumbColors = ['#ff8c1a', '#ff6a2a', '#7fe3ff', '#f2c94c', '#d9a05b', '#4ade80'];
      context.strokeStyle = thumbColors[i % thumbColors.length];
      context.lineWidth = 2.5;
      context.beginPath();
      if (i === 0) {
        // Figure-8.
        context.moveTo(c2 + 4, ry + 5);
        context.bezierCurveTo(c2 + 16, ry - 6, c2 + 28, ry + 16, c2 + 16, ry + 5);
        context.bezierCurveTo(c2 + 4, ry - 6, c2 - 8, ry + 16, c2 + 4, ry + 5);
      } else {
        context.ellipse(c2 + 8, ry + 5, 12, 7, 0, 0, Math.PI * 2);
      }
      context.stroke();
      text(tr.name, c2 + 30, ry + 10, 15, PALETTE.text, 'left', true);
      text(`${tr.kind} · ${tr.length}`, c2 + 30, ry + 28, 12, PALETTE.muted, 'left');
    }
    // Column 3: upgrades, with alternating row stripes.
    text('UPGRADES — 10', c3, y + 118, 18, PALETTE.gold, 'left', true);
    for (let i = 0; i < GARAGE_UPGRADES.length; i += 1) {
      const up = GARAGE_UPGRADES[i];
      const ry = y + 140 + i * 33;
      if (i % 2 === 0) {
        context.fillStyle = 'rgba(255,255,255,0.04)';
        context.fillRect(c3 - 8, ry - 10, colW - 16, 32);
      }
      text(`${i + 1}. ${up.name}`, c3, ry + 10, 14, PALETTE.text, 'left', true);
      text(up.effect, c3, ry + 26, 11, PALETTE.muted, 'left');
    }
    // Bottom strip: the 3 sectors and their weather per lap — the race's twist.
    const stripY = y + h - 108;
    text('SECTORS & WEATHER — one lap, one sky', FIELD.width / 2, stripY, 16, PALETTE.gold, 'center', true);
    const sectorBoxes = [
      { label: 'LAP 1 · CITY ASPHALT', weather: 'SUNNY', edge: '#e8d44f', bg: '#3d5a3a' },
      { label: 'LAP 2 · LAVA FIELDS', weather: 'RAIN', edge: '#ff6a2a', bg: '#4a2c22' },
      { label: 'LAP 3 · ICE NIGHT', weather: 'NIGHT', edge: '#7fe3ff', bg: '#2c3d52' },
    ];
    const boxW = 300;
    const boxH = 52;
    const gap = 24;
    const totalW = boxW * 3 + gap * 2;
    let bx = (FIELD.width - totalW) / 2;
    for (const sb of sectorBoxes) {
      context.fillStyle = sb.bg;
      context.beginPath();
      context.roundRect(bx, stripY + 14, boxW, boxH, 8);
      context.fill();
      context.strokeStyle = sb.edge;
      context.lineWidth = 2;
      context.stroke();
      text(sb.label, bx + boxW / 2, stripY + 36, 14, PALETTE.text, 'center', true);
      text(sb.weather, bx + boxW / 2, stripY + 56, 13, sb.edge, 'center', true);
      bx += boxW + gap;
    }
    text('Press Space to race · Esc back to title', FIELD.width / 2, y + h - 18, 16, PALETTE.gold, 'center', true);
  }

  function drawOver(state, best) {
    drawBackground(state);
    for (const car of state.cars) drawCar(car, car.isPlayer);
    context.fillStyle = 'rgba(8,12,20,0.25)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    const player = state.cars[0];
    const pos = state.position;
    const lines = [
      `FINAL POSITION  ${pos} / 6`,
      `TOTAL TIME  ${fmtTime(player.finishTime || state.time)}`,
      `BEST LAP  ${fmtTime(state.bestLap)}`,
      `TOP SPEED  ${Math.round(state.topSpeed)} km/h`,
      `OVERTAKES  ${state.overtakes}   ·   DRAFTS  ${state.drafts}   ·   BOOSTS  ${state.boosts}`,
      `SCORE  ${state.score}    (best ${best})`,
    ];
    drawPanel('RACE COMPLETE', lines, 'Press Space to race again', '#ff8c1a');
    // Podium strip below the panel: the top 3 by distance covered. finishOrder
    // only holds the player when this screen first draws (rivals are still
    // racing), so the podium is ranked live from total distance instead.
    const order = state.cars.slice().sort((a, b) => b.total - a.total).slice(0, 3).map((c) => c.name);
    const medals = ['1st', '2nd', '3rd'];
    const medalColors = ['#f2c94c', '#d7dce3', '#d08a4e'];
    const podiumY = FIELD.height - 52;
    const podiumW = 560;
    let px = (FIELD.width - podiumW) / 2;
    for (let i = 0; i < 3; i += 1) {
      const name = order[i] || '—';
      const car = state.cars.find((c) => c.name === name);
      const color = car ? car.color : '#9aa7b8';
      context.fillStyle = 'rgba(8,12,20,0.8)';
      context.beginPath();
      context.roundRect(px, podiumY, 176, 36, 8);
      context.fill();
      context.strokeStyle = medalColors[i];
      context.lineWidth = 2;
      context.stroke();
      context.fillStyle = color;
      context.beginPath();
      context.roundRect(px + 10, podiumY + 11, 22, 12, 3);
      context.fill();
      text(`${medals[i]}  ${name}`, px + 40, podiumY + 24, 15, PALETTE.text, 'left', true);
      px += 192;
    }
  }

  /** Paint one frame: the track, then the HUD or a panel for the screen the game is on. */
  function draw(state, screen, best) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    if (screen === SCREEN_TITLE) {
      drawTitle(state, best);
      return;
    }
    if (screen === SCREEN_GARAGE) {
      drawGarage(state);
      return;
    }
    if (screen === SCREEN_OVER) {
      drawOver(state, best);
      return;
    }
    drawBackground(state);
    // Cars, nearest first so labels sit on top.
    const player = state.cars[0];
    const sorted = state.cars.slice().sort((a, b) => {
      const da = Math.hypot(a.x - player.x, a.y - player.y);
      const db = Math.hypot(b.x - player.x, b.y - player.y);
      return db - da;
    });
    for (const car of sorted) drawCar(car, car.isPlayer);
    drawSparks(state);
    // Rival labels with distance, for rivals near the player.
    for (let i = 1; i < state.cars.length; i += 1) {
      const car = state.cars[i];
      const d = Math.hypot(car.x - player.x, car.y - player.y);
      if (d < 420) {
        const gapM = Math.max(1, Math.round(Math.abs(car.total - player.total) * state.pxPerM));
        drawCarLabel(car, player, gapM);
      }
    }
    drawFloaters(state);
    if (state.weather === 1) {
      context.save();
      context.fillStyle = 'rgba(30,50,80,0.18)';
      context.fillRect(0, 0, FIELD.width, FIELD.height);
      context.restore();
      drawRain(state);
    } else if (state.weather === 2) {
      drawNight(state);
    }
    drawHud(state);
    if (screen === SCREEN_PAUSED) drawPanel('Paused', ['The Emberloop will wait for you.'], 'Press P to resume');
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw };
}
