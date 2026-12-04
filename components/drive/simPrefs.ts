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

export type SimPrefs = { camera?: string; sound?: boolean; speedClass?: string; timed?: boolean; timedMinutes?: number };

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
