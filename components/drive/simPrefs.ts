// Sim preferences kept in the browser, shared by the sim (TrackDriveSim.tsx)
// and its menu (components/sim/SimHome.tsx) without loading the 3D code.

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
/** Keys the sim already uses (KeyboardEvent.key, lower case): the racing line key can't be one of these. */
export const RESERVED_KEYS = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "r", "c", " ", "escape", "tab", "enter"];
/** How a racing line key reads on screen ("l" → "L", " " → "Space"). */
export function keyLabel(key: string): string {
  if (key === " ") return "Space";
  return key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1);
}

export type SimPrefs = {
  camera?: string;
  sound?: boolean;
  speedClass?: string;
  timed?: boolean;
  timedMinutes?: number;
  /** The racing line on the carpet: shown, its key (KeyboardEvent.key, lower case; default "l") and colour style. */
  lineOn?: boolean;
  lineKey?: string;
  lineStyle?: string;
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
