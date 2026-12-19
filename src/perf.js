// Adaptive detail: watches the frame time and raises or lowers the detail level
// so the game holds the display's refresh rate.

export const LEVELS = [
  { pr: 0.6, shadow: 0, snow: 400, trees: 2, rabbits: 0, deer: 0, people: 1, aurora: 2 },
  { pr: 0.8, shadow: 0, snow: 900, trees: 3, rabbits: 1, deer: 0, people: 1, aurora: 2 },
  { pr: 1.0, shadow: 1024, snow: 1500, trees: 4, rabbits: 1, deer: 1, people: 2, aurora: 3 },
  { pr: 1.25, shadow: 2048, snow: 2500, trees: 6, rabbits: 2, deer: 1, people: 2, aurora: 4 },
  { pr: 1.6, shadow: 2048, snow: 3500, trees: 8, rabbits: 3, deer: 1, people: 3, aurora: 4 },
  { pr: 2.0, shadow: 4096, snow: 5000, trees: 10, rabbits: 4, deer: 2, people: 4, aurora: 5 },
];

export function createPerf(apply, startLevel = 3) {
  const p = {
    level: startLevel,
    ema: 1 / 60,       // smoothed frame time
    refresh: 1 / 60,   // best sustained frame time seen ≈ display refresh interval
    bad: 0, good: 0,
    grace: 2,          // ignore frames right after a change (shader compiles etc.)
    upBlock: 0, upBlockLen: 6,
  };
  const set = (lvl) => {
    p.level = lvl;
    p.grace = 1.5;
    p.bad = p.good = 0;
    apply(LEVELS[lvl], lvl);
  };
  set(startLevel);

  return {
    get level() { return p.level; },
    get fps() { return 1 / p.ema; },
    update(dt) {
      if (dt <= 0 || dt > 0.25) return; // tab switches, debugger pauses
      p.ema += (dt - p.ema) * 0.06;
      // Track the fastest sustained frame time, slowly forgetting it.
      p.refresh = Math.min(p.refresh * (1 + 0.02 * dt), Math.max(p.ema, 1 / 240));
      p.upBlock -= dt;
      if (p.grace > 0) { p.grace -= dt; return; }

      if (p.ema > p.refresh * 1.18) { p.bad += dt; p.good = 0; }
      else if (p.ema < p.refresh * 1.06) { p.good += dt; p.bad = Math.max(0, p.bad - dt); }

      if (p.bad > 0.5 && p.level > 0) {
        set(p.level - 1);
        p.upBlock = p.upBlockLen;           // wait before trying higher again…
        p.upBlockLen = Math.min(p.upBlockLen * 2, 60); // …longer each time it fails
      } else if (p.good > 3 && p.upBlock <= 0 && p.level < LEVELS.length - 1) {
        set(p.level + 1);
      }
    },
  };
}
