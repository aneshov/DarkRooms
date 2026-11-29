// Gamepad polling for the standard mapping (Xbox / PlayStation / Switch Pro layouts in every major browser).
// Pure input bookkeeping: edge detection, radial dead zones, triggers as buttons and a repeating menu
// direction. What the buttons do is decided in main.js.

export const PAD = {
  A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7,
  SELECT: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
};
const DEAD = 0.2;         // radial stick dead zone
const TRIGGER = 0.45;     // analog trigger travel that counts as a press
const NAV_ON = 0.6;       // stick travel that counts as a menu direction
const NAV_DELAY = 0.38;   // seconds before a held direction repeats
const NAV_REPEAT = 0.13;

// Radial dead zone, rescaled so the response starts at 0 just outside it
export function stick(x, y, dead = DEAD) {
  const len = Math.hypot(x, y);
  if (!(len > dead)) return { x: 0, y: 0 };
  const k = Math.min(1, (len - dead) / (1 - dead)) / len;
  return { x: x * k, y: y * k };
}

export function createGamepad({ getPads = () => (typeof navigator !== 'undefined' && navigator.getGamepads?.()) || [] } = {}) {
  let index = -1;            // the pad last used
  let down = [], before = [];
  let navDir = null, navHeld = 0, navNext = 0;
  const state = {
    connected: false,
    id: '',
    lx: 0, ly: 0, rx: 0, ry: 0,
    /** A direction pulse this poll ('up' | 'down' | 'left' | 'right'), with key-like repeat while held */
    nav: null,
    /** True for one poll after any button or stick moved (to switch the on-screen prompts) */
    touched: false,
    held: i => !!down[i],
    pressed: i => !!down[i] && !before[i],
    released: i => !down[i] && !!before[i],
    anyPressed: () => down.some((d, i) => d && !before[i]),
    poll,
    reset() { down = []; before = []; navDir = null; },
  };
  function read(p) {
    return p.buttons.map((b, i) => (i === PAD.LT || i === PAD.RT) ? (b.value ?? (b.pressed ? 1 : 0)) > TRIGGER : !!b.pressed);
  }
  function active(p) {
    return p.buttons.some(b => b.pressed) || p.axes.some(a => Math.abs(a) > 0.5);
  }
  function poll(dt) {
    let pads = [];
    try { pads = Array.from(getPads() || []).filter(p => p && p.connected !== false); } catch { pads = []; }
    // Follow whichever pad is being used; keep the current one otherwise
    const used = pads.find(p => p.index !== index && active(p));
    if (used) { index = used.index; down = []; } // a fresh pad: its held buttons count as new presses
    const p = pads.find(q => q.index === index) || pads[0];
    before = down;
    state.nav = null;
    state.touched = false;
    if (!p) {
      state.connected = false;
      down = [];
      state.lx = state.ly = state.rx = state.ry = 0;
      navDir = null;
      return state;
    }
    index = p.index;
    state.connected = true;
    state.id = p.id || '';
    down = read(p);
    const l = stick(p.axes[0] || 0, p.axes[1] || 0), r = stick(p.axes[2] || 0, p.axes[3] || 0);
    state.lx = l.x; state.ly = l.y; state.rx = r.x; state.ry = r.y;
    state.touched = state.anyPressed() || Math.hypot(l.x, l.y) > 0.3 || Math.hypot(r.x, r.y) > 0.3;
    // Menu direction: the D-pad, or the left stick pushed well past its dead zone
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
    const dir = down[PAD.UP] ? 'up' : down[PAD.DOWN] ? 'down' : down[PAD.LEFT] ? 'left' : down[PAD.RIGHT] ? 'right'
      : Math.abs(ay) > NAV_ON && Math.abs(ay) >= Math.abs(ax) ? (ay < 0 ? 'up' : 'down')
      : Math.abs(ax) > NAV_ON ? (ax < 0 ? 'left' : 'right') : null;
    if (dir !== navDir) {
      navDir = dir;
      navHeld = 0;
      navNext = NAV_DELAY;
      state.nav = dir;
    } else if (dir) {
      navHeld += dt;
      if (navHeld >= navNext) { navNext += NAV_REPEAT; state.nav = dir; }
    }
    return state;
  }
  return state;
}
