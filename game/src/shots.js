// The screenshot scenes behind ?shot=cover|escalation|garage|over. Each one plays the real
// rules forward from a fresh world, steered by a simple autopilot (hold the racing line, use
// boost pads, slip past slower rivals), so the frame is what a short race really looks like
// and the same seed always gives the same frame. The cover waits for a real overtake so its
// floating numbers and event banner are gameplay, not decoration.
import { LAPS, STEP } from './config.js';
import { EVENT_OVER } from './world.js';
import { SCREEN_GARAGE, SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const COVER_MAX_SECONDS = 27;
const ESCALATION_MAX_SECONDS = 58;
const OVER_LIMIT_SECONDS = 400;

/** Steer the player: full throttle, hold the racing line, dodge slower cars ahead. */
function autopilot(world) {
  const player = world.state.cars[0];
  let steer = 0;
  // Avoid a slower car directly ahead: slip to the emptier side.
  for (let i = 1; i < world.state.cars.length; i += 1) {
    const c = world.state.cars[i];
    const gap = c.total - player.total;
    if (gap > 0 && gap < 110 && Math.abs(c.lat - player.lat) < 0.5) {
      steer = c.lat > player.lat ? -1 : 1;
      break;
    }
  }
  if (steer === 0) {
    // Ease back to the racing line.
    if (player.lat > 0.12) steer = -1;
    else if (player.lat < -0.12) steer = 1;
  }
  return { accel: 1, brake: 0, steer };
}

/** Run the world forward for `seconds` with the autopilot. */
function playFor(world, seconds) {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const events = world.step(STEP, autopilot(world));
    if (events & EVENT_OVER) break;
  }
}

/** Run forward in 0.25 s bursts until `ready(state)` is true or `maxSeconds` passes.
 * The short burst catches a 1.7 s floater while it is still up. */
function playUntil(world, ready, maxSeconds) {
  const burst = 0.25;
  let played = 0;
  while (played < maxSeconds) {
    if (ready(world.state)) return;
    playFor(world, burst);
    played += burst;
  }
}

/** A big floater is an overtake (+250) or a draft (+100) — the racing action.
 * A +BOOST floater is small and does not count. */
function hasBigFloater(state) {
  return state.floaters.some((f) => f.big);
}

/**
 * Set `world` to the named scene (cover, escalation, garage or over; any other name is
 * the title) and return the screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  world.reset();
  if (name === 'garage') {
    return { screen: SCREEN_GARAGE, best: 0 };
  }
  if (name === 'over') {
    playFor(world, OVER_LIMIT_SECONDS);
    return { screen: SCREEN_OVER, best: world.state.score };
  }
  if (name === 'escalation') {
    // Lap 2, rain: play until the weather turns, then 1 s more so the pack settles
    // — the LAP 2 — RAIN FALLS banner is still up (2.5 s), the rain is falling,
    // and the rivals are close enough to label. Waiting for a floater instead
    // would run past lap 2 into night, because the player can run alone in lap 2.
    playUntil(world, (s) => s.lap === 2, ESCALATION_MAX_SECONDS);
    playFor(world, 1.0);
    return { screen: SCREEN_PLAY, best: world.state.score };
  }
  // Cover: lap 1, sunny. Wait from the start for a real overtake — the floating
  // +250 and the OVERTAKE banner are gameplay, and the player sits mid-pack with
  // named rivals ahead to label. Checking from t=0 (not after a blind warm-up)
  // catches the floater while it is still up; a lap is ~28 s, so the window is lap 1.
  playUntil(
    world,
    (s) => s.time >= 6 && hasBigFloater(s) && s.position >= 2 && s.position <= 4 && s.lap === 1,
    COVER_MAX_SECONDS,
  );
  return { screen: SCREEN_PLAY, best: world.state.score };
}
