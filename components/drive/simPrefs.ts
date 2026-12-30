// Sim preferences kept in the browser, shared by the sim (TrackDriveSim.tsx)
// and its menu (components/sim/SimHome.tsx) without loading the 3D code.

import type { SpeedClass } from "./carPhysics";

/** Is the page running in a headset's own browser? */
export const inHeadsetBrowser = () => typeof navigator !== "undefined" && /OculusBrowser|Quest|Pico/i.test(navigator.userAgent);

/** Where the headset draws the edges of the view more coarsely to save work
 * (three's own choice is the most it can, which looks out of focus). */
export const EDGE_CHOICES: Array<[number, string]> = [
  [1, "Soft"],
  [0.66, "Medium"],
  [0.33, "Sharp"],
  [0, "Sharpest"],
];
export const EDGE_USUAL = 1;

/** The types of car, and each one's classes (keys and labels of carPhysics.ts's SPEED_CLASSES). Keep the same as TYPES in the game's single_player_page.gd. */
export const CAR_TYPES: Array<{ name: string; classes: SpeedClass[] }> = [
  { name: "Touring car", classes: ["beginner", "club", "pro", "modified"] },
  { name: "Frontie", classes: ["frontie"] },
  { name: "MTC", classes: ["mtc"] },
  { name: "Formula", classes: ["f1", "classic"] },
];
export const typeOf = (cls: SpeedClass) => CAR_TYPES.find((t) => t.classes.includes(cls)) ?? CAR_TYPES[0];

export const LIVERY_KEY = "rc-sim-livery";
export const SIM_PREFS_KEY = "rc-sim-prefs";

export type SimCamera = "rostrum" | "chase" | "onboard";
export const CAMERA_CHOICES: Array<[SimCamera, string]> = [
  ["rostrum", "Rostrum"],
  ["chase", "Chase"],
  ["onboard", "Onboard"],
];
/** Keys and labels of carModel.ts's LIVERIES. */
export const LIVERY_CHOICES: Array<[string, string]> = [
  ["blaze", "Blue blaze"],
  ["venom", "Green venom"],
  ["silver", "Silver arrow"],
  ["scarlet", "Scarlet"],
  ["sunburst", "Sunburst"],
];
/** And the frontie's own. */
export const FRONTIE_LIVERY_CHOICES: Array<[string, string]> = [["penlines", "Pen lines"]];
/** And the F1 car's own. */
export const F1_LIVERY_CHOICES: Array<[string, string]> = [
  ["speckle", "Speckle"],
  ["dart", "Dart"],
  ["pinstripe", "Pinstripe"],
  ["aurora", "Aurora"],
  ["retro", "Retro"],
];
/** And the Formula Classic's. */
export const CLASSIC_LIVERY_CHOICES: Array<[string, string]> = [
  ["ember", "Ember"],
  ["greenwood", "Greenwood"],
  ["chequer", "Chequer"],
  ["nineties", "Nineties"],
  ["cobalt", "Cobalt"],
];
/** And the MTC's own. */
export const MTC_LIVERY_CHOICES: Array<[string, string]> = [
  ["orange", "Orange"],
  ["lime", "Lime"],
  ["teal", "Teal"],
  ["sky", "Sky blue"],
  ["purple", "Purple"],
  ["pink", "Pink"],
  ["white", "White"],
  ["riptide", "Riptide"],
  ["magma", "Magma"],
  ["venom_pro", "Venom"],
  ["nebula", "Nebula"],
  ["tiki", "Tiki"],
  ["glacier", "Glacier"],
  ["sunset", "Sunset"],
  ["midas", "Midas"],
  ["b_splash", "Shell 2: Splash"],
  ["b_blaze", "Shell 2: Blue blaze"],
  ["b_venom", "Shell 2: Venom green"],
  ["b_scarlet", "Shell 2: Scarlet"],
  ["b_sunburst", "Shell 2: Sunburst"],
  ["b_silver", "Shell 2: Silver"],
];

/** Single player: drive as you like, against the clock, or against the computer. */
export type DriveMode = "open" | "timed" | "race";
/** How good the computer's drivers are (aiDriver.ts). */
export type Skill = "easy" | "medium" | "hard";
export const SKILL_CHOICES: Array<[Skill, string]> = [
  ["easy", "Easy"],
  ["medium", "Medium"],
  ["hard", "Hard"],
];
export type RaceSetup = { laps: number; opponents: number; skill: Skill };

/** Racing line colours: brake / coast / power, or one colour. */
export type LineStyle = "multi" | "white" | "yellow" | "cyan" | "magenta" | "orange";
export const LINE_STYLES: Array<[LineStyle, string]> = [
  ["multi", "Brake / coast / power"],
  ["white", "White"],
  ["yellow", "Yellow"],
  ["cyan", "Cyan"],
  ["magenta", "Magenta"],
  ["orange", "Orange"],
];
/** What keys do while driving, in the order Options shows them. Each has up to two keys (KeyboardEvent.key, lower case; "" for none). */
export const KEY_ACTIONS = [
  ["throttle", "Throttle"],
  ["brake", "Brake / reverse"],
  ["left", "Steer left"],
  ["right", "Steer right"],
  ["marshal", "Marshal"],
  ["reset", "Reset car"],
  ["camera", "Change camera"],
  ["line", "Racing line"],
  ["sound", "Mute sound"],
  ["pause", "Pause"],
  ["ready", "Ready to race (in a room)"],
  ["standLeft", "Move left on the rostrum"],
  ["standRight", "Move right on the rostrum"],
] as const;
export type KeyAction = (typeof KEY_ACTIONS)[number][0];
export type KeyMap = Record<KeyAction, [string, string]>;
const DEFAULT_KEYS: KeyMap = {
  throttle: ["w", "arrowup"],
  brake: ["s", "arrowdown"],
  left: ["a", ""],
  right: ["d", ""],
  marshal: [" ", ""],
  reset: ["r", ""],
  camera: ["c", ""],
  line: ["l", ""],
  sound: ["m", ""],
  pause: ["p", ""],
  ready: ["enter", ""],
  standLeft: ["arrowleft", ""],
  standRight: ["arrowright", ""],
};
export function loadKeys(prefs: SimPrefs = loadSimPrefs()): KeyMap {
  const keys = structuredClone(DEFAULT_KEYS);
  for (const [action] of KEY_ACTIONS) {
    const own = prefs.keys?.[action];
    if (Array.isArray(own)) keys[action] = [0, 1].map((slot) => (typeof own[slot] === "string" ? own[slot] : "")) as [string, string];
  }
  // (the racing line's was the only one you could choose before)
  if (!prefs.keys && prefs.lineKey) return bindKey(keys, "line", 0, prefs.lineKey.toLowerCase()).keys;
  return keys;
}
/** Gives an action a key, taking it off whatever had it ("from": that action's name). */
export function bindKey(keys: KeyMap, action: KeyAction, slot: number, key: string): { keys: KeyMap; from: string } {
  const next = structuredClone(keys);
  let from = "";
  if (key) {
    for (const [other, label] of KEY_ACTIONS) {
      next[other].forEach((k, i) => {
        if (k !== key || (other === action && i === slot)) return;
        next[other][i] = "";
        if (other !== action) from = label;
      });
    }
  }
  next[action][slot] = key;
  return { keys: next, from };
}
/** Keys that can't be chosen: Esc is always the menu, and the browser has uses for the others. */
export const fixedKey = (key: string) => /^(escape|f\d+|shift|control|alt|altgraph|meta|os|capslock|contextmenu|dead|process|unidentified)$/.test(key);

/** Anti-aliasing in the headset: samples a pixel (4 is the browser's own). */
export const VR_AA_CHOICES: Array<[number, string]> = [
  [0, "Off"],
  [2, "2×"],
  [4, "4×"],
  [8, "8×"],
];
export const VR_SCALES = [1, 1.25, 1.5, 1.75];
export const PICTURE_CHOICES: Array<[Picture, string]> = [
  ["fast", "Fast"],
  ["normal", "Normal"],
  ["sharp", "Sharp"],
];
export type Picture = "fast" | "normal" | "sharp";
/** The saved choices, with anything missing or odd filled in.
 * (A headset on its own always has the browser's own 4×: any other needs a second
 * picture and a copy, which costs it far more, and gets nothing from soft edges.) */
export const vrAa = (prefs: SimPrefs) => (inHeadsetBrowser() ? undefined : VR_AA_CHOICES.find(([n]) => n === prefs.vrAa))?.[0] ?? 4;
/** (a headset on its own: Joe's pick on a Quest 2, with soft edges) */
export const vrScale = (prefs: SimPrefs) => VR_SCALES.find((n) => n === prefs.vrScale) ?? (inHeadsetBrowser() ? 1.25 : 1);
export const vrEdges = (prefs: SimPrefs) => EDGE_CHOICES.find(([n]) => n === prefs.vrEdges)?.[0] ?? EDGE_USUAL;
export const picture = (prefs: SimPrefs): Picture => PICTURE_CHOICES.find(([p]) => p === prefs.picture)?.[0] ?? "normal";
export const volume = (prefs: SimPrefs) => (typeof prefs.volume === "number" ? Math.min(1, Math.max(0, prefs.volume)) : 1);

/** How a key reads on screen ("l" → "L", " " → "Space"). */
export function keyLabel(key: string): string {
  if (key === " ") return "Space";
  const arrows: Record<string, string> = { arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→" };
  if (arrows[key]) return arrows[key];
  return key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1);
}

export type SimPrefs = {
  camera?: string;
  /** How far each camera's view is zoomed in, in steps: see viewZoom.ts. */
  zoom?: Record<string, number>;
  sound?: boolean;
  /** 0 to 1: the car, the beeps and the announcer. */
  volume?: number;
  /** The race announcer: a voice's id, "off", or "" for the first British man's voice. */
  voice?: string;
  /** In practice, say each lap's time, and say so when it's the fastest yet. */
  sayLaps?: boolean;
  sayBest?: boolean;
  speedClass?: string;
  mode?: string;
  /** (what mode was before there were races) */
  timed?: boolean;
  timedMinutes?: number;
  race?: Partial<RaceSetup>;
  /** Practice: a see-through replay of your best lap (on unless it's false). */
  ghost?: boolean;
  /** The racing line on the carpet: shown, and its colour style. */
  lineOn?: boolean;
  /** (its key, before every key could be chosen) */
  lineKey?: string;
  lineStyle?: string;
  keys?: Partial<KeyMap>;
  /** Samples a pixel in the headset, its resolution (1 is the headset's own choice), and how finely the page is drawn. */
  vrAa?: number;
  vrScale?: number;
  /** The headset shows its frames a second. */
  vrRate?: boolean;
  /** How coarsely a headset's own browser draws the edges of the view: see EDGE_CHOICES. */
  vrEdges?: number;
  /** There, a smaller picture while frames are late (on unless it's false). */
  vrSmooth?: boolean;
  picture?: string;
};

export function loadSimPrefs(): SimPrefs {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(SIM_PREFS_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

export function saveSimPrefs(patch: SimPrefs) {
  try {
    window.localStorage.setItem(SIM_PREFS_KEY, JSON.stringify({ ...loadSimPrefs(), ...patch }));
  } catch {
    /* storage unavailable */
  }
}
