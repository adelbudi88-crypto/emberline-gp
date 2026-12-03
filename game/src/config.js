// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical area;
// the renderer scales it to the window, so no rule below depends on the screen size.
export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Laps in one race. */
export const LAPS = 3;

/** The Emberloop: a figure-8 (lemniscate of Gerono) centred in the field. It nearly
 * fills the field, so the track — not grass — dominates the frame. */
export const TRACK = {
  cx: 640,
  cy: 372,
  a: 580,
  b: 310,
  halfWidth: 58,
  /** Samples along the closed loop; more samples = smoother ribbon and minimap. */
  samples: 720,
  /** Boost pads at these fractions of one lap. */
  boostAt: [0.18, 0.52, 0.84],
  /** Lap length in metres; the km/h readout and finish distance are derived from it. */
  lengthMetres: 2400,
};

/** The three sectors of the Emberloop, in lap order: city asphalt, lava, ice night.
 * Each sector has its own asphalt tint — heat-stained brown for lava, cold blue for
 * ice — so the ribbon is three tones, not one flat colour dominating the frame. */
export const SECTORS = [
  { name: 'CITY', label: 'CITY ASPHALT', wash: '#5a6b84', edge: '#e8d44f', ground: '#3d5a3a', asphalt: '#2b2e33' },
  { name: 'LAVA', label: 'LAVA FIELDS', wash: '#7a2e1d', edge: '#ff6a2a', ground: '#4a2c22', asphalt: '#4a2e1a' },
  { name: 'ICE', label: 'ICE NIGHT', wash: '#3d5a78', edge: '#7fe3ff', ground: '#2c3d52', asphalt: '#24384e' },
];

export const PLAYER = {
  width: 34,
  height: 17,
  accel: 70,
  brake: 110,
  drag: 5,
  /** 115 px/s reads 354 km/h on a 2.4 km lap of ~28 s. */
  maxSpeed: 115,
  boostSpeed: 135,
  boostTime: 1.2,
  steerSpeed: 100,
  offLineMax: 105,
  /** Drafting a rival ahead adds this much top speed, so a pass can be completed. */
  draftBoost: 1.08,
};

/** The 5 named AI rivals. Skill 1.0 is the fastest; rubber-banding keeps the pack close.
 * topSpeed is px/s: 100 reads 308 km/h, 92 reads 283 km/h. The player (115 px/s,
 * 354 km/h) is clearly the fastest car, so it can climb from last on the grid. */
export const RIVALS = [
  { name: 'VEX-9', team: 'Emberworks', color: '#ff3b30', skill: 1.0, topSpeed: 100 },
  { name: 'NOVA', team: 'Novaline', color: '#22d3ee', skill: 0.985, topSpeed: 98 },
  { name: 'KESTREL', team: 'Kestrel Racing', color: '#facc15', skill: 0.97, topSpeed: 96 },
  { name: 'ORCA', team: 'Orca Motorsport', color: '#a78bfa', skill: 0.955, topSpeed: 94 },
  { name: 'FERN', team: 'Fernline', color: '#4ade80', skill: 0.94, topSpeed: 92 },
];

/** The 8 cars of the garage (player + 5 rivals + 2 more). topSpeed is km/h as shown. */
export const GARAGE_CARS = [
  { name: 'EMBERLINE', team: 'You', color: '#ff8c1a', topSpeed: 354 },
  { name: 'VEX-9', team: 'Emberworks', color: '#ff3b30', topSpeed: 308 },
  { name: 'NOVA', team: 'Novaline', color: '#22d3ee', topSpeed: 302 },
  { name: 'KESTREL', team: 'Kestrel Racing', color: '#facc15', topSpeed: 296 },
  { name: 'ORCA', team: 'Orca Motorsport', color: '#a78bfa', topSpeed: 290 },
  { name: 'FERN', team: 'Fernline', color: '#4ade80', topSpeed: 283 },
  { name: 'SOL', team: 'Solstice', color: '#f8fafc', topSpeed: 278 },
  { name: 'BRINE', team: 'Brinewater', color: '#60a5fa', topSpeed: 272 },
];

/** The 6 tracks of the track guide. */
export const GARAGE_TRACKS = [
  { name: 'Emberloop', kind: 'Figure-8 · 3 sectors', length: '2.4 km' },
  { name: 'Ashring', kind: 'Oval · lava', length: '1.8 km' },
  { name: 'Frostbite Pass', kind: 'Mountain · ice', length: '3.1 km' },
  { name: 'Neon Docks', kind: 'City · night', length: '2.0 km' },
  { name: 'Dune Circuit', kind: 'Desert · sand', length: '2.7 km' },
  { name: 'Canopy Run', kind: 'Forest · rain', length: '2.2 km' },
];

/** The 10 upgrades of the garage. */
export const GARAGE_UPGRADES = [
  { name: 'Turbocharger', effect: '+18 km/h top speed' },
  { name: 'Racing Slicks', effect: '+12% grip off-line' },
  { name: 'Aero Wing', effect: '+9% corner speed' },
  { name: 'Carbon Brakes', effect: '-22% braking distance' },
  { name: 'Lightweight Chassis', effect: '+6% acceleration' },
  { name: 'Nitro Boost', effect: '+0.6 s boost time' },
  { name: 'Suspension Kit', effect: 'smoother kerb hits' },
  { name: 'Gearbox Tuning', effect: 'faster lap starts' },
  { name: 'Fuel Cell', effect: '+1 lap range' },
  { name: 'Telemetry HUD', effect: 'live delta to best lap' },
];

export const SCORES = {
  overtake: 250,
  draft: 100,
  boost: 50,
  finishBonus: [1500, 1000, 700, 400, 200, 100],
};

export const WEATHER = [
  { name: 'SUNNY', label: 'LAP 1 · SUNNY', next: 'RAIN' },
  { name: 'RAIN', label: 'LAP 2 · RAIN', next: 'NIGHT' },
  { name: 'NIGHT', label: 'LAP 3 · NIGHT', next: null },
];

export const PALETTE = {
  backdrop: '#0a1020',
  grass: '#2e5230',
  /** 35 lighter in green than grass, so the mowing stripes count as non-background. */
  grassDark: '#1a2f1a',
  asphalt: '#2b2e33',
  asphaltWet: '#23262e',
  asphaltLine: '#d8d8c8',
  kerbRed: '#d43d2a',
  kerbWhite: '#f2f2ea',
  finishBlack: '#141414',
  finishWhite: '#f5f5f0',
  panel: '#1f2a44',
  panelEdge: '#2b3a52',
  text: '#f2f5f8',
  muted: '#9aa7b8',
  gold: '#f2c94c',
  boost: '#ff8c1a',
  rain: '#9fc4e8',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'emberline-gp.best';
