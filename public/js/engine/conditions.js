// Preset IDs are the entire wire format. Never accept numerical overrides
// from a client. Each rally keeps its own immutable rule pair.
const surfaces = {
  //                   bounce offset, friction coefficient, shoe traction
  club:   { floorDelta:  0,    floorMu: .50, grip: 1    },
  neon:   { floorDelta:  .025, floorMu: .42, grip: 1.03 },
  beach:  { floorDelta: -.035, floorMu: .57, grip: .90  },
  roof:   { floorDelta:  .012, floorMu: .46, grip: .97  },
  forest: { floorDelta: -.018, floorMu: .54, grip: 1.06 },
};
const modifiers = {
  normal: {},
  double: { bounceLimit: 3 },
  turbo:  { pace: 1.15 },
  wind:   { windX: 1.6 },
  low:    { netScale: .8 },
};

const pairs = new Map(), settings = new Map();
for (const [surface, floor] of Object.entries(surfaces)) {
  const row = new Map();
  for (const [mod, change] of Object.entries(modifiers)) {
    const rules = Object.freeze({surface, mod});
    row.set(mod, rules);
    settings.set(rules, Object.freeze({...rules, ...floor,
      bounceLimit: 2, pace: 1, windX: 0, netScale: 1, ...change}));
  }
  pairs.set(surface, row);
}
const standard = pairs.get('club').get('normal');
export function normalizeRules(raw) {
  if (!raw) return standard;
  const row = pairs.get(raw.surface) || pairs.get('club');
  return row.get(raw.mod) || row.get('normal');
}
export function courtSettings(rules) {
  return settings.get(normalizeRules(rules));
}
