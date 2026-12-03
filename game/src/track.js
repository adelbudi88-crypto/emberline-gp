// The Emberloop's geometry: a figure-8 (lemniscate of Gerono) sampled into a closed
// polyline with arc lengths, tangents and sector membership. No drawing and no browser
// in here: the renderer asks for points, the world asks for positions.
import { SECTORS, TRACK } from './config.js';

/** Build the sampled centerline once: points, cumulative arc length, sector per sample. */
export function buildTrack() {
  const n = TRACK.samples;
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    // t runs from PI/2 so sample 0 is the rightmost point of the loop — the start/finish
    // straight — and the loop is traced once, counter-clockwise on screen.
    const t = Math.PI / 2 + (i / n) * Math.PI * 2;
    const s = Math.sin(t);
    pts.push({
      x: TRACK.cx + TRACK.a * s,
      y: TRACK.cy + TRACK.b * s * Math.cos(t),
    });
  }
  const cum = [0];
  for (let i = 1; i <= n; i += 1) {
    const a = pts[i - 1];
    const b = pts[i % n];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const length = cum[n];
  const sectorOf = (s) => {
    const f = ((s % length) + length) % length / length;
    return Math.min(2, Math.floor(f * 3));
  };
  return { pts, cum, length, sectorOf };
}

/** The point, tangent angle and sector at arc length `s` (wraps around the loop). */
export function pointAt(track, s) {
  const { pts, cum, length } = track;
  const n = pts.length;
  let x = ((s % length) + length) % length;
  // Binary search the segment holding x.
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  const i = Math.max(0, lo - 1);
  const j = (i + 1) % n;
  const segLen = cum[i + 1] - cum[i] || 1;
  const f = Math.min(1, Math.max(0, (x - cum[i]) / segLen));
  const a = pts[i];
  const b = pts[j];
  const px = a.x + (b.x - a.x) * f;
  const py = a.y + (b.y - a.y) * f;
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  return { x: px, y: py, angle, sector: track.sectorOf(x) };
}

/** World position of a car at arc length `s` and lateral offset `lat` (-1..1 across the track). */
export function carPosition(track, s, lat) {
  const p = pointAt(track, s);
  const off = lat * (TRACK.halfWidth - 12);
  const nx = Math.cos(p.angle + Math.PI / 2);
  const ny = Math.sin(p.angle + Math.PI / 2);
  return { x: p.x + nx * off, y: p.y + ny * off, angle: p.angle, sector: p.sector };
}

/** The sector (0, 1 or 2) at arc length `s`. */
export function sectorAt(track, s) {
  return track.sectorOf(s);
}

/** The sector's display data. */
export function sectorInfo(index) {
  return SECTORS[index];
}

/** Boost pad arc lengths, one per sector. */
export function boostPads(track) {
  return TRACK.boostAt.map((f) => f * track.length);
}
