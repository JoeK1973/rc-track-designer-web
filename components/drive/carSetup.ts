// The car's setup sheet: every adjustable setting, its range, what it does
// (paraphrasing the HUDY set-up book and common 1/10 touring car practice),
// and how it maps onto the physics model in carPhysics.ts.
//
// The physics has two parts:
//  1. A physical core: load transfer from CG height, track width, wheelbase,
//     roll centres, roll stiffness (springs + anti-roll bars), dampers and
//     pitch travel limits, with load-sensitive tyres and camber/caster grip.
//  2. "Handling modifiers": small per-axle grip/response changes for the
//     corner phase (off-power entry, mid-corner, on-power exit) where an
//     effect described in the set-up book is not produced by the simple
//     top-down model on its own (e.g. droop, toe, shock position, diffs).
// Both are relative to DEFAULT_SETUP, so the default setup is the baseline.

export type ShockPosition = "upright" | "middle" | "inclined";
export type TyreCompound = "soft" | "medium" | "hard";
export type TrackGrip = "low" | "medium" | "high";
export type FrontAxleType = "gearDiff" | "spool";

/** The MTC's motors (see MOTORS). */
export type Motor = "21.5T" | "17.5T";

export type AxleSettings = {
  /** Chassis height at rest, mm. */
  rideHeight: number;
  /** Downstop (HUDY droop gauge), mm. Higher = less droop. */
  downstop: number;
  /** Degrees, negative = top of wheel leans in. */
  camber: number;
  /** Degrees, positive = toe-in, negative = toe-out. */
  toe: number;
  /** Outside-to-outside wheel width, mm. */
  trackWidth: number;
  /** Roll centre height, 1 (low, flatter arms) … 5 (high). */
  rollCentre: number;
  /** Spring rate (C rating). */
  spring: number;
  /** Shock oil, cSt. */
  shockOil: number;
  /** Piston holes. Fewer = harder damping. */
  pistonHoles: number;
  shockPosition: ShockPosition;
  /** Anti-roll bar wire diameter, mm (0 = none). */
  antiRollBar: number;
  /** Wheelbase shims, mm. Positive = axle moved away from the centre (longer). */
  axleShim: number;
  /** Front: anti-dive, rear: anti-squat, degrees. */
  antiGeometry: number;
};

/** The classes (SPEED_CLASSES in carPhysics.ts), which each have their own setup. */
export const SETUP_CLASSES: Record<SpeedClass, string> = { beginner: "Beginner", club: "Club", modified: "Modified", frontie: "Frontie", mtc: "MTC", f1: "F1 Modern" };
/** Is this class's car one with no rear diff, and no spool? */
export const frontDrive = (cls: SpeedClass) => cls === "frontie" || cls === "mtc";
/** ... or one with nothing driving its front wheels, so no front diff (or spool)? */
export const rearDrive = (cls: SpeedClass) => cls === "f1";

export type CarSetup = {
  name: string;
  /** Which class it's for. Setups saved before each class had its own don't say. */
  car?: SpeedClass;
  front: AxleSettings;
  rear: AxleSettings;
  caster: number;
  frontAxle: FrontAxleType;
  frontDiffOil: number;
  rearDiffOil: number;
  /** Front weight distribution, %. */
  frontWeight: number;
  tyre: TyreCompound;
  trackGrip: TrackGrip;
  /** Final drive ratio. */
  fdr: number;
  /** The MTC's motor, and its timing in degrees (the 17.5T's is fixed). Other classes keep the baseline's. */
  motor: Motor;
  motorTiming: number;
  /** ESC punch, 1 (soft) … 10 (aggressive). */
  punch: number;
  /** ESC brake strength, %. */
  brakeStrength: number;
  /** ESC drag brake, %. */
  dragBrake: number;
  /** Steering dual rate, %. */
  steeringRate: number;
};

export const DEFAULT_SETUP: CarSetup = {
  name: "Baseline carpet",
  front: {
    rideHeight: 5.0,
    downstop: 5.5,
    camber: -1.5,
    toe: 0,
    trackWidth: 188,
    rollCentre: 3,
    spring: 2.6,
    shockOil: 450,
    pistonHoles: 4,
    shockPosition: "middle",
    antiRollBar: 1.2,
    axleShim: 0,
    antiGeometry: 0,
  },
  rear: {
    rideHeight: 5.5,
    downstop: 4.5,
    camber: -2.0,
    toe: 2.5,
    trackWidth: 188,
    rollCentre: 3,
    spring: 2.4,
    shockOil: 400,
    pistonHoles: 4,
    shockPosition: "middle",
    antiRollBar: 1.1,
    axleShim: 0,
    antiGeometry: 2,
  },
  caster: 4,
  frontAxle: "gearDiff",
  frontDiffOil: 10000,
  rearDiffOil: 2000,
  frontWeight: 50,
  tyre: "medium",
  trackGrip: "medium",
  fdr: 5.5,
  motor: "21.5T",
  motorTiming: 40,
  punch: 6,
  brakeStrength: 85,
  dragBrake: 18,
  steeringRate: 100,
};

export function cloneSetup(setup: CarSetup): CarSetup {
  return JSON.parse(JSON.stringify(setup)) as CarSetup;
}

/* ------------------------------------------------------------------ */
/* Sheet layout and descriptions                                       */
/* ------------------------------------------------------------------ */

type Option = { value: string | number; label: string };

export type FieldDef = {
  /** Key in AxleSettings (axle rows) or CarSetup (single rows). */
  key: string;
  label: string;
  unit?: string;
  axle: boolean;
  /** Only on the 4WD car: the front-wheel drive ones have no rear diff, and their rules don't allow a spool. */
  fourWheel?: boolean;
  /** Part of what drives the front wheels: the rear-wheel drive F1 car has none. */
  frontDiff?: boolean;
  /** Only in this class, and only with this motor. */
  onlyClass?: SpeedClass;
  onlyMotor?: Motor;
  min?: number;
  max?: number;
  step?: number;
  options?: Option[];
  /** Effect of increasing / decreasing the value (front, rear or both). */
  help: { up: string; down: string; upRear?: string; downRear?: string; note?: string };
};

/** Whether a class's sheet has this setting, as it's set now (keep the same as the game's setup_sheet.gd). */
export const hasField = (field: FieldDef, setup: CarSetup, cls: SpeedClass) =>
  !(field.fourWheel && frontDrive(cls)) && !(field.frontDiff && rearDrive(cls)) && (!field.onlyClass || field.onlyClass === cls) && (!field.onlyMotor || field.onlyMotor === setup.motor);

export type SectionDef = { title: string; fields: FieldDef[] };

const ARB_OPTIONS: Option[] = [
  { value: 0, label: "None" },
  { value: 1.0, label: "1.0 mm" },
  { value: 1.1, label: "1.1 mm" },
  { value: 1.2, label: "1.2 mm" },
  { value: 1.3, label: "1.3 mm" },
  { value: 1.4, label: "1.4 mm" },
  { value: 1.6, label: "1.6 mm" },
];

export const SETUP_SECTIONS: SectionDef[] = [
  {
    title: "Ride height & droop",
    fields: [
      {
        key: "rideHeight",
        label: "Ride height",
        unit: "mm",
        axle: true,
        min: 3.5,
        max: 8,
        step: 0.1,
        help: {
          up: "Raising the car: slower reactions, more chassis roll, less overall grip; better on bumpy tracks.",
          down: "Lowering the car: faster reactions and more overall grip; best on smooth tracks.",
          note: "Front slightly lower than rear (about 0.5 mm) adds steering into corners and on-power oversteer. Raising ride height also reduces droop.",
        },
      },
      {
        key: "downstop",
        label: "Downstop",
        unit: "mm",
        axle: true,
        min: 2,
        max: 8,
        step: 0.1,
        help: {
          up: "Higher front downstop (less droop): more off-power steering and quicker steering response; easier in chicanes.",
          down: "Lower front downstop (more droop): less steering response but better on-power steering and cornering speed.",
          upRear: "Higher rear downstop (less droop): more stable, more on-power push.",
          downRear: "Lower rear downstop (more droop): better on-power steering and cornering speed, less stable.",
          note: "Downstops limit how far the chassis can rise, so they control weight transfer under throttle and brakes.",
        },
      },
    ],
  },
  {
    title: "Geometry",
    fields: [
      {
        key: "camber",
        label: "Camber",
        unit: "°",
        axle: true,
        min: -4,
        max: 1,
        step: 0.25,
        help: {
          up: "Less negative camber: smaller contact patch when the car rolls, less side grip.",
          down: "More negative camber: more side grip as the car rolls, up to a point; too much loses grip.",
          note: "Aim for front tyres wearing flat and rears slightly conical. More caster needs less front camber.",
        },
      },
      {
        key: "toe",
        label: "Toe (+ in / − out)",
        unit: "°",
        axle: true,
        min: -3,
        max: 4,
        step: 0.5,
        help: {
          up: "Front toe-in: more stable on power and on the straight.",
          down: "Front toe-out: less understeer, more turn-in and faster response, but less stable under acceleration and harder to drive.",
          upRear: "More rear toe-in: more traction and stability, more push, less cornering speed.",
          downRear: "Less rear toe-in: less traction, more cornering speed and on-power steering. Never run rear toe-out.",
        },
      },
      {
        key: "trackWidth",
        label: "Track width",
        unit: "mm",
        axle: true,
        min: 184,
        max: 190,
        step: 0.5,
        help: {
          up: "Wider front: less front grip and steering response, easier to drive, reduces traction rolling.",
          down: "Narrower front: more front grip and steering response; for low–medium grip tracks.",
          upRear: "Wider rear: more stable, less rotation, more on-power push.",
          downRear: "Narrower rear: better rotation and cornering speed, less stable.",
        },
      },
      {
        key: "rollCentre",
        label: "Roll centre (1 low – 5 high)",
        axle: true,
        min: 1,
        max: 5,
        step: 1,
        help: {
          up: "Higher front roll centre: less roll, less forward traction, easier and less responsive; suits high-grip carpet.",
          down: "Lower front roll centre: more roll and grip, better steering response and forward traction.",
          upRear: "Higher rear roll centre: more rotation and on-power steering; suits high-grip tracks.",
          downRear: "Lower rear roll centre: more rear traction, more on-power push, lower cornering speed.",
          note: "Set with the angle of the camber links and arms: flatter = lower. Acts instantly, before springs and bars.",
        },
      },
      {
        key: "axleShim",
        label: "Wheelbase shims",
        unit: "mm",
        axle: true,
        min: -2,
        max: 2,
        step: 0.5,
        help: {
          up: "Longer wheelbase: more stable and easier to drive, less steering response; good for big, fast tracks.",
          down: "Shorter wheelbase: sharper steering, more aggressive, less stable; good for small, tight tracks.",
          note: "Moving one axle changes the weight on that axle: shortening the rear puts more weight on the rear tyres.",
        },
      },
      {
        key: "antiGeometry",
        label: "Anti-dive (F) / anti-squat (R)",
        unit: "°",
        axle: true,
        min: 0,
        max: 4,
        step: 0.5,
        help: {
          up: "More front anti-dive: less weight onto the front off-throttle and under brakes; smoother, for smooth tracks.",
          down: "No front anti-dive: more weight onto the front off-throttle and under brakes; better on bumpy tracks.",
          upRear: "More rear anti-squat: less squat and weight transfer on power, more rear traction, less steering response.",
          downRear: "Less rear anti-squat: the rear squats more on power, more steering response; better on bumpy tracks.",
        },
      },
    ],
  },
  {
    title: "Shocks & anti-roll bars",
    fields: [
      {
        key: "spring",
        label: "Spring (C rate)",
        axle: true,
        min: 2.0,
        max: 3.4,
        step: 0.1,
        help: {
          up: "Stiffer front springs: quicker steering response and on-power steering, less mid-corner steering, less overall grip.",
          down: "Softer front springs: smoother steering, more mid-corner and off-power steering, more grip.",
          upRear: "Stiffer rear springs: more mid-corner steering, better initial acceleration, less overall grip.",
          downRear: "Softer rear springs: more rear grip, smoother, less mid-corner rotation.",
        },
      },
      {
        key: "shockOil",
        label: "Shock oil",
        unit: "cSt",
        axle: true,
        min: 150,
        max: 900,
        step: 25,
        help: {
          up: "Thicker oil: slower shock action and weight transfer, steadier at speed and in quick direction changes, a bit less grip.",
          down: "Thinner oil: faster weight transfer and more grip, better on bumpy tracks, but can be unsettled in chicanes.",
        },
      },
      {
        key: "pistonHoles",
        label: "Piston holes",
        axle: true,
        min: 2,
        max: 6,
        step: 1,
        help: {
          up: "More/bigger holes: softer damping, like thinner oil.",
          down: "Fewer/smaller holes: harder damping, like thicker oil.",
        },
      },
      {
        key: "shockPosition",
        label: "Shock position",
        axle: true,
        options: [
          { value: "upright", label: "Upright" },
          { value: "middle", label: "Middle" },
          { value: "inclined", label: "Inclined" },
        ],
        help: {
          up: "Front shocks more upright: better on-power steering, less mid-corner steering (stiffer).",
          down: "Front shocks more inclined: more mid-corner steering (softer).",
          upRear: "Rear shocks more upright: more rear stability.",
          downRear: "Rear shocks more inclined: more steering in the corner.",
        },
      },
      {
        key: "antiRollBar",
        label: "Anti-roll bar",
        axle: true,
        options: ARB_OPTIONS,
        help: {
          up: "Stiffer front bar: less roll, less off-power steering at corner entry (more understeer), more rear grip.",
          down: "Softer front bar: more front grip and off-power steering; may oversteer.",
          upRear: "Stiffer rear bar: more on-power steering and quicker response in fast chicanes; less rear grip.",
          downRear: "Softer rear bar: more rear grip, less on-power steering.",
          note: "A stiffer bar moves grip away from that end of the car to the other end.",
        },
      },
    ],
  },
  {
    title: "Steering & drivetrain",
    fields: [
      {
        key: "caster",
        label: "Caster",
        unit: "°",
        axle: false,
        min: 0,
        max: 8,
        step: 1,
        help: {
          up: "More caster (laid back): more straight-line stability, less off-power turn-in, more on-power steering mid-corner and on exit.",
          down: "Less caster (upright): more off-power turn-in, less straight-line stability, less on-power steering on exit.",
        },
      },
      {
        key: "frontAxle",
        label: "Front axle",
        axle: false,
        fourWheel: true,
        frontDiff: true,
        options: [
          { value: "gearDiff", label: "Gear diff" },
          { value: "spool", label: "Solid axle (spool)" },
        ],
        help: {
          up: "Solid axle: lots of on-power steering and strong four-wheel braking, but less off-power steering.",
          down: "Gear diff: more off-power steering, smoother, easier to drive.",
        },
      },
      {
        key: "frontDiffOil",
        label: "Front diff oil",
        unit: "cSt",
        axle: false,
        frontDiff: true,
        options: [1000, 3000, 5000, 10000, 20000, 30000, 50000, 100000].map((v) => ({
          value: v,
          label: v.toLocaleString("en-GB"),
        })),
        help: {
          up: "Thicker front diff: more on-power steering and forward traction, less off-power steering, less stable under braking.",
          down: "Thinner front diff: more off-power steering, more stable under braking, less on-power steering.",
          note: "Ignored with a solid front axle.",
        },
      },
      {
        key: "rearDiffOil",
        label: "Rear diff oil",
        unit: "cSt",
        axle: false,
        fourWheel: true,
        options: [500, 1000, 1500, 2000, 3000, 5000, 7000, 10000, 20000].map((v) => ({
          value: v,
          label: v.toLocaleString("en-GB"),
        })),
        help: {
          up: "Thicker rear diff: more forward traction and stability, less off-power rotation.",
          down: "Thinner rear diff: more off-power rotation and steering, less traction and stability.",
        },
      },
      {
        key: "steeringRate",
        label: "Steering dual rate",
        unit: "%",
        axle: false,
        min: 50,
        max: 100,
        step: 5,
        help: {
          up: "More steering throw: tighter turning at low speed.",
          down: "Less steering throw: smoother, less twitchy.",
        },
      },
    ],
  },
  {
    title: "Weight, tyres & track",
    fields: [
      {
        key: "frontWeight",
        label: "Front weight",
        unit: "%",
        axle: false,
        min: 46,
        max: 54,
        step: 0.5,
        help: {
          up: "More weight on the front: steadier and better on the brakes, but more mid-corner understeer.",
          down: "More weight on the rear: more rear traction on power and more rotation mid-corner.",
          note: "The book recommends an evenly balanced car (50%) as the starting point.",
        },
      },
      {
        key: "tyre",
        label: "Tyre compound",
        axle: false,
        options: [
          { value: "soft", label: "Soft" },
          { value: "medium", label: "Medium" },
          { value: "hard", label: "Hard" },
        ],
        help: { up: "Softer tyres: more grip.", down: "Harder tyres: less grip, more sliding." },
      },
      {
        key: "trackGrip",
        label: "Carpet grip",
        axle: false,
        options: [
          { value: "low", label: "Low (dusty)" },
          { value: "medium", label: "Medium" },
          { value: "high", label: "High (rubbered in)" },
        ],
        help: {
          up: "Higher-grip carpet: more grip; stiffer settings and higher roll centres work better.",
          down: "Lower-grip carpet: less grip; softer settings, lower roll centres and narrower track help.",
        },
      },
    ],
  },
  {
    title: "Electronics",
    fields: [
      {
        key: "motor",
        label: "Motor",
        axle: false,
        onlyClass: "mtc",
        options: [
          { value: "21.5T", label: "21.5T" },
          { value: "17.5T", label: "17.5T (45°)" },
        ],
        help: {
          up: "17.5T: a little more power and top speed, with its timing fixed at 45°.",
          down: "21.5T: pulls well from low speed, and you set its timing yourself.",
          note: "Both race in the same class. Suit the final drive ratio to the motor and the track.",
        },
      },
      {
        key: "motorTiming",
        label: "Motor timing",
        unit: "°",
        axle: false,
        onlyClass: "mtc",
        onlyMotor: "21.5T",
        min: 0,
        max: 60,
        step: 1,
        help: {
          up: "More timing: more revs and top speed, less pull out of slow corners.",
          down: "Less timing: more pull from low speed, lower top speed.",
          note: "Most power is at about 55°. With more timing, try a slightly higher final drive ratio.",
        },
      },
      {
        key: "fdr",
        label: "Final drive ratio",
        axle: false,
        min: 3.5,
        max: 9,
        step: 0.1,
        help: {
          up: "Higher FDR: harder acceleration, lower top speed.",
          down: "Lower FDR: higher top speed, softer acceleration.",
        },
      },
      {
        key: "punch",
        label: "ESC punch",
        axle: false,
        min: 1,
        max: 10,
        step: 1,
        help: {
          up: "More punch: throttle bites instantly; harder on the rear tyres out of corners.",
          down: "Less punch: smoother power delivery, easier traction on corner exit.",
        },
      },
      {
        key: "brakeStrength",
        label: "Brake strength",
        unit: "%",
        axle: false,
        min: 30,
        max: 100,
        step: 5,
        help: { up: "Stronger brakes: shorter stopping, easier to lock up.", down: "Weaker brakes: gentler, more stable braking." },
      },
      {
        key: "dragBrake",
        label: "Drag brake",
        unit: "%",
        axle: false,
        min: 0,
        max: 40,
        step: 2,
        help: {
          up: "More drag brake: the car slows more off-throttle and turns in more easily.",
          down: "Less drag brake: the car coasts more freely off-throttle.",
        },
      },
    ],
  },
];

/** Handling problems and the changes the set-up book suggests, most useful first. */
export const HANDLING_HELP: Array<{ problem: string; fixes: string[] }> = [
  {
    problem: "Understeer on corner entry (off-throttle)",
    fixes: [
      "Softer front anti-roll bar",
      "Less caster",
      "Higher front downstop (less front droop)",
      "Front toe-out",
      "Thinner front diff oil, or a gear diff instead of a solid axle",
      "Narrower front track",
    ],
  },
  {
    problem: "Understeer mid-corner",
    fixes: ["Softer front springs", "Stiffer rear springs", "Front shocks more inclined", "Less rear toe-in", "Lower front roll centre"],
  },
  {
    problem: "Understeer on exit (on-throttle)",
    fixes: [
      "Stiffer rear anti-roll bar",
      "More caster",
      "Lower front downstop (more front droop)",
      "Thicker front diff oil",
      "Higher rear roll centre",
      "Less rear anti-squat",
    ],
  },
  {
    problem: "Oversteer on entry (off-throttle)",
    fixes: ["Stiffer front anti-roll bar", "More caster", "Thicker rear diff oil", "Higher rear downstop (less rear droop)", "More rear toe-in"],
  },
  {
    problem: "Oversteer mid-corner",
    fixes: ["Softer rear springs", "Stiffer front springs", "Wider rear track", "Lower rear roll centre", "More rear toe-in"],
  },
  {
    problem: "Oversteer on exit (on-throttle)",
    fixes: ["Softer rear anti-roll bar", "More rear anti-squat", "Less ESC punch", "Higher rear downstop", "Thicker rear diff oil", "Rear shocks more upright"],
  },
  {
    problem: "Unstable on the straight",
    fixes: ["More caster", "Front toe-in", "More rear toe-in", "Longer wheelbase"],
  },
  {
    problem: "Slow steering response",
    fixes: ["Front toe-out", "Shorter wheelbase", "Lower ride height", "Stiffer front springs", "Narrower front track"],
  },
];

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

/** Each class's; before that there was one for all, under the plain key. */
const CURRENT_KEY = "rc-sim-setup-current";
const SAVED_KEY = "rc-sim-setups-saved";

/** Fills in anything missing (e.g. from an older saved setup) with defaults. */
export function normaliseSetup(value: unknown): CarSetup {
  const base = cloneSetup(DEFAULT_SETUP);
  if (!value || typeof value !== "object") return base;
  const v = value as Partial<CarSetup>;
  const merged = { ...base, ...v, front: { ...base.front, ...(v.front ?? {}) }, rear: { ...base.rear, ...(v.rear ?? {}) } };
  merged.name = typeof merged.name === "string" && merged.name.trim() ? merged.name : base.name;
  return merged as CarSetup;
}

/**
 * The MTC's motors: revs and pull against the 21.5T at 40° (which the class's
 * numbers in carPhysics.ts are for). The 21.5T at its best timing is meant to
 * be very nearly as quick as the 17.5T, never quicker, as they share a class.
 * Keep the same as MOTORS in the game's car_setup.gd.
 */
const MOTORS: Record<Motor, { revs: number; pull: number; fixed: boolean }> = {
  "21.5T": { revs: 1, pull: 1, fixed: false },
  "17.5T": { revs: 1.14, pull: 0.93, fixed: true },
};

/** Timing gives revs for pull, and past about 55° costs more than it gives. */
function motorOf(setup: CarSetup) {
  const motor = MOTORS[setup.motor] ?? MOTORS["21.5T"];
  const more = motor.fixed ? 0 : (setup.motorTiming - DEFAULT_SETUP.motorTiming) / 10;
  return { revs: motor.revs * (1 + 0.08 * more), pull: motor.pull * (1 - 0.02 * more - 0.015 * Math.max(0, more) ** 2) };
}

/** A setup as that class can have it (keep the same as the game's car_setup.gd). */
export function forClass(value: unknown, cls: SpeedClass): CarSetup {
  const s: CarSetup = { ...normaliseSetup(value), car: cls };
  if (frontDrive(cls)) {
    s.frontAxle = "gearDiff";
    s.rearDiffOil = DEFAULT_SETUP.rearDiffOil;
  }
  if (rearDrive(cls)) {
    s.frontAxle = "gearDiff";
    s.frontDiffOil = DEFAULT_SETUP.frontDiffOil;
  }
  if (cls !== "mtc" || !(s.motor in MOTORS)) s.motor = DEFAULT_SETUP.motor;
  const timing = Number(s.motorTiming);
  s.motorTiming = cls === "mtc" && !MOTORS[s.motor].fixed && Number.isFinite(timing) ? Math.min(60, Math.max(0, timing)) : DEFAULT_SETUP.motorTiming;
  return s;
}

/**
 * Whether a saved setup can be for that class. Those from before each class had
 * its own don't say, so they can be for any (with a spool, only the 4WD ones).
 */
export const suits = (saved: CarSetup, cls: SpeedClass) =>
  saved.car && saved.car in SETUP_CLASSES ? saved.car === cls : !(frontDrive(cls) || rearDrive(cls)) || saved.frontAxle !== "spool";

/**
 * The name a class's setup is saved under: with the class added if that name is
 * another class's, so none replaces another's. Accounts and older versions tell
 * setups apart by name.
 */
export function nameFor(list: CarSetup[], wanted: string, cls: SpeedClass) {
  const wide = `${wanted.slice(0, 45).trim()} (${SETUP_CLASSES[cls]})`;
  let name = wanted;
  for (let n = 1; list.some((s) => s.name === name && !suits(s, cls)); n += 1) name = n === 1 ? wide : `${wide} ${n}`;
  return name;
}

export type CarSetups = Record<SpeedClass, CarSetup>;

export function loadCurrentSetups(): CarSetups {
  const load = (cls: SpeedClass) => {
    try {
      const store = window.localStorage;
      const raw = store.getItem(`${CURRENT_KEY}-${cls}`) ?? (frontDrive(cls) ? null : store.getItem(CURRENT_KEY));
      return forClass(raw ? JSON.parse(raw) : null, cls);
    } catch {
      return forClass(null, cls);
    }
  };
  return { beginner: load("beginner"), club: load("club"), modified: load("modified"), frontie: load("frontie"), mtc: load("mtc"), f1: load("f1") };
}

export function saveCurrentSetup(setup: CarSetup) {
  try {
    window.localStorage.setItem(`${CURRENT_KEY}-${setup.car ?? "club"}`, JSON.stringify(setup));
  } catch {
    /* storage unavailable */
  }
}

export function loadSavedSetups(): CarSetup[] {
  try {
    const raw = window.localStorage.getItem(SAVED_KEY);
    const list = raw ? (JSON.parse(raw) as unknown[]) : [];
    return Array.isArray(list) ? list.map(normaliseSetup) : [];
  } catch {
    return [];
  }
}

export function storeSavedSetups(list: CarSetup[]) {
  try {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

/* ------------------------------------------------------------------ */
/* Setup → physics parameters                                          */
/* ------------------------------------------------------------------ */

export type PhaseGrip = { mid: number; on: number; off: number };

export type DerivedSetup = {
  /** CG → front axle, CG → rear axle, wheelbase (m). */
  a: number;
  b: number;
  L: number;
  /** CG height (m). */
  h: number;
  /** Track (tyre contact centres) front / rear (m). */
  tf: number;
  tr: number;
  /** Roll centre heights (m). */
  hrf: number;
  hrr: number;
  /** Roll stiffness (Nm/rad) and damping (Nms/rad) per axle. */
  kRollF: number;
  kRollR: number;
  cRollF: number;
  cRollR: number;
  /** Pitch stiffness and damping. */
  kPitch: number;
  cPitch: number;
  /** Fraction of elastic forward transfer under braking kept after anti-dive. */
  antiDiveFactor: number;
  /** Pitch travel limits (rad): nose-up (on power), nose-down (braking). */
  pitchUpMax: number;
  pitchDownMax: number;
  /** Tyre peak friction coefficient at nominal load. */
  mu: number;
  camberF: number;
  camberR: number;
  caster: number;
  /** Cornering stiffness per wheel at nominal load (N/rad). */
  cornerF: number;
  cornerR: number;
  /** 0 (open) … 1 (locked). */
  frontLock: number;
  rearLock: number;
  maxSpeedFactor: number;
  driveFactor: number;
  /** Throttle rise rate (1/s). */
  punchRate: number;
  brakeDecel: number;
  dragDecel: number;
  steerRate: number;
  gripF: PhaseGrip;
  gripR: PhaseGrip;
  /** Extra rear grip change while braking (front diff effect). */
  rearBrakeGrip: number;
  yawDamping: number;
  /** The same setup on the other cars (missing on those themselves): see partOf. */
  fwd?: DerivedSetup;
  mtc?: DerivedSetup;
  f1?: DerivedSetup;
  /** Its wheels (m), and its body's size against the touring car's, which sits this far ahead of half way between its axles (m). */
  wheel: number;
  tyre: number;
  long: number;
  wide: number;
  ahead: number;
  /** How far the body sits ahead of where the 4WD car's does, from the centre of mass (m). */
  shift: number;
  /** Rolling drag from rear toe scrub (N per m/s). */
  toeDrag: number;
  /** The sprung wheels (3D model): per-wheel spring rate (N/m) and damping (N s/m), anti-roll bar (N m/rad per axle), droop and ride height (m). */
  kWheelF: number;
  kWheelR: number;
  cWheelF: number;
  cWheelR: number;
  kBarF: number;
  kBarR: number;
  droopF: number;
  droopR: number;
  rideF: number;
  rideR: number;
};

const NOMINAL_LENGTH = 0.257;
const TYRE_WIDTH = 0.026;

const SHOCK_POSITION_RATE: Record<ShockPosition, number> = { upright: 1.12, middle: 1, inclined: 0.88 };
const TYRE_GRIP: Record<TyreCompound, number> = { soft: 1.06, medium: 1, hard: 0.93 };
const TRACK_GRIP: Record<TrackGrip, number> = { low: 0.84, medium: 1, high: 1.14 };

const barRoll = (axle: AxleSettings) => (axle.antiRollBar > 0 ? 1.3 * Math.pow(axle.antiRollBar / 1.2, 4) : 0);
const wheelRate = (axle: AxleSettings) => 450 * (axle.spring / 2.6) * SHOCK_POSITION_RATE[axle.shockPosition];

/** Diff oil → locking (0 open … 1 locked), log scale. */
export function diffLock(cSt: number) {
  return Math.min(0.9, Math.max(0.02, (Math.log10(Math.max(100, cSt)) - 2.7) / 2.6));
}

const droopOf = (axle: AxleSettings) => Math.max(0.2, 12 - axle.rideHeight - axle.downstop);
const damping = (axle: AxleSettings) =>
  (axle.shockOil / 450) * Math.pow(4 / axle.pistonHoles, 1.5) * SHOCK_POSITION_RATE[axle.shockPosition];

/**
 * How the cars differ. length: wheelbase (m); nose: extra weight on the front
 * (%); narrower: than the setup sheet's touring car (mm); wheel and tyre: the
 * wheels' radius and width (m); long, wide and ahead: see DerivedSetup; grip,
 * bite and yaw: its tyres and how it settles, against the touring car's.
 * Keep the same as CARS in the game's car_setup.gd.
 */
export const CARS: Record<CarId, { length: number; nose: number; narrower: number; wheel: number; tyre: number; long: number; wide: number; ahead: number; grip: number; bite: number; yaw: number }> = {
  tc: { length: NOMINAL_LENGTH, nose: 0, narrower: 0, wheel: 0.032, tyre: TYRE_WIDTH, long: 1, wide: 1, ahead: 0, grip: 1, bite: 1, yaw: 1 },
  // The front-wheel drive cars carry the motor and gearbox in the nose.
  fwd: { length: NOMINAL_LENGTH, nose: 11, narrower: 0, wheel: 0.032, tyre: TYRE_WIDTH, long: 1, wide: 1, ahead: 0, grip: 1, bite: 1, yaw: 1 },
  mtc: { length: 0.225, nose: 11, narrower: 25, wheel: 0.0273, tyre: 0.0242, long: 0.88, wide: 0.91, ahead: 0.0215, grip: 0.94, bite: 0.92, yaw: 0.75 },
  // The F1 car: long and light, more weight over its fat driven rear tyres.
  f1: { length: 0.26, nose: -7, narrower: -2, wheel: 0.0315, tyre: 0.036, long: 1.08, wide: 1, ahead: 0.018, grip: 0.96, bite: 0.95, yaw: 1.1 },
};

/** The setup as one of the cars drives it. */
export const partOf = (setup: DerivedSetup, car: CarId = "tc"): DerivedSetup => (car === "tc" ? setup : setup[car] ?? setup);

function physical(setup: CarSetup, car: CarId) {
  const size = CARS[car];
  const { wheel, tyre, long, wide, ahead } = size;
  const L = size.length + (setup.front.axleShim + setup.rear.axleShim) / 1000;
  // The CG stays put in the chassis; ballast sets where it is.
  const frontWeight = setup.frontWeight + size.nose;
  const shift = car === "tc" ? 0 : (-size.length * size.nose) / 100;
  const a = size.length * (1 - frontWeight / 100) + setup.front.axleShim / 1000;
  const b = L - a;
  const rideAvg = (setup.front.rideHeight + setup.rear.rideHeight) / 2;
  const h = 0.0165 + rideAvg / 1000;
  const tf = (setup.front.trackWidth - size.narrower) / 1000 - tyre;
  const tr = (setup.rear.trackWidth - size.narrower) / 1000 - tyre;
  const rc = (axle: AxleSettings, base: number) => base + (axle.rollCentre - 1) * 0.0025 + (axle.rideHeight - 5) / 1000;
  const hrf = rc(setup.front, 0.004);
  const hrr = rc(setup.rear, 0.006);
  const springRoll = (axle: AxleSettings, t: number) =>
    1.7 * (axle.spring / 2.6) * SHOCK_POSITION_RATE[axle.shockPosition] * Math.pow(t / 0.162, 2);
  const kRollF = springRoll(setup.front, tf) + barRoll(setup.front);
  const kRollR = springRoll(setup.rear, tr) + barRoll(setup.rear);
  const cRollF = 0.07 * damping(setup.front);
  const cRollR = 0.07 * damping(setup.rear);
  const springAvg = (setup.front.spring * SHOCK_POSITION_RATE[setup.front.shockPosition] + setup.rear.spring * SHOCK_POSITION_RATE[setup.rear.shockPosition]) / 2;
  const kPitch = 13 * (springAvg / 2.5);
  const cPitch = 0.4 * ((damping(setup.front) + damping(setup.rear)) / 2);
  const droopF = droopOf(setup.front);
  const droopR = droopOf(setup.rear);
  // Nose-up travel is limited by front droop and rear bottoming; nose-down by
  // rear droop and front bottoming.
  const pitchUpMax = Math.min(droopF / 1000 / a, Math.max(0.5, setup.rear.rideHeight - 1.5) / 1000 / b);
  const pitchDownMax = Math.min(droopR / 1000 / b, Math.max(0.5, setup.front.rideHeight - 1.5) / 1000 / a);
  return { wheel, tyre, long, wide, ahead, shift, L, a, b, h, tf, tr, hrf, hrr, kRollF, kRollR, cRollF, cRollR, kPitch, cPitch, pitchUpMax, pitchDownMax, droopF, droopR };
}

const FWD_GRIP = { front: 0, frontOn: -0.2, frontOff: 0.08, rear: 0.03, rearOn: 0.04, rearOff: 0.0 };
// The F1 car: its fat rear tyres hold on as they push it along; the light nose
// steers a little less on power. Its one brake is the motor, on the back wheels.
const F1_GRIP = { front: -0.01, frontOn: -0.08, frontOff: -0.08, rear: 0.06, rearOn: 0.05, rearOff: 0.08 };
const F1_BRAKES = 0.6;

export function deriveSetup(setup: CarSetup): DerivedSetup {
  return { ...derive(setup, "tc"), fwd: derive(setup, "fwd"), mtc: derive(setup, "mtc"), f1: derive(setup, "f1") };
}

function derive(setup: CarSetup, car: CarId): DerivedSetup {
  const fwd = car === "fwd" || car === "mtc";
  const rwd = car === "f1";
  const own = fwd ? FWD_GRIP : rwd ? F1_GRIP : null;
  const size = CARS[car];
  const s = setup;
  const d = DEFAULT_SETUP;
  const phys = physical(s, car);

  // --- Handling modifiers (fractions, relative to the default setup) ---------
  const fMid: number[] = [];
  const fOn: number[] = [];
  const fOff: number[] = [];
  const rMid: number[] = [];
  const rOn: number[] = [];
  const rOff: number[] = [];
  let response = 0;
  let yaw = 0;

  // Droop (downstops and ride height).
  const dDroopF = droopOf(s.front) - droopOf(d.front);
  const dDroopR = droopOf(s.rear) - droopOf(d.rear);
  fOn.push(0.035 * dDroopF);
  fOff.push(-0.035 * dDroopF);
  response -= 0.03 * dDroopF;
  rOn.push(-0.03 * dDroopR);
  rOff.push(-0.03 * dDroopR);

  // Ride height: lower = quicker; rake (front lower than rear) = more turn-in.
  const dRide = (s.front.rideHeight + s.rear.rideHeight - d.front.rideHeight - d.rear.rideHeight) / 2;
  response -= 0.04 * dRide;
  fMid.push(-0.02 * dRide);
  rMid.push(-0.02 * dRide);
  const dRake = s.rear.rideHeight - s.front.rideHeight - (d.rear.rideHeight - d.front.rideHeight);
  fMid.push(0.02 * dRake);
  rOn.push(-0.025 * dRake);

  // Springs (the roll stiffness split itself is physical).
  const dSpringF = s.front.spring - d.front.spring;
  const dSpringR = s.rear.spring - d.rear.spring;
  fOn.push(0.08 * dSpringF);
  response += 0.15 * dSpringF;
  rOn.push(0.05 * dSpringR);
  response += 0.05 * dSpringR;

  // Damping: harder = less grip, quicker; softer = more grip.
  const dDampF = damping(s.front) - damping(d.front);
  const dDampR = damping(s.rear) - damping(d.rear);
  fMid.push(-0.04 * dDampF);
  rMid.push(-0.04 * dDampR);
  response += 0.05 * (dDampF + dDampR);
  yaw += 0.15 * (dDampF + dDampR);

  // Shock position.
  const pos = (p: ShockPosition) => (p === "upright" ? 1 : p === "inclined" ? -1 : 0);
  const dPosF = pos(s.front.shockPosition) - pos(d.front.shockPosition);
  const dPosR = pos(s.rear.shockPosition) - pos(d.rear.shockPosition);
  fOn.push(0.07 * dPosF);
  fMid.push(-0.02 * dPosF);
  rMid.push(0.025 * dPosR);

  // Track width: wider front = less steering (scrub); wider rear = more stable.
  const dTrackF = s.front.trackWidth - d.front.trackWidth;
  const dTrackR = s.rear.trackWidth - d.rear.trackWidth;
  fMid.push(-0.012 * dTrackF);
  response -= 0.02 * dTrackF;
  rMid.push(0.01 * dTrackR);

  // Caster.
  const dCaster = s.caster - d.caster;
  fOff.push(-0.02 * dCaster);
  fOn.push(0.015 * dCaster);
  yaw += 0.06 * dCaster;

  // Toe.
  const dToeF = s.front.toe - d.front.toe;
  const dToeR = s.rear.toe - d.rear.toe;
  fOff.push(-0.03 * dToeF);
  response -= 0.06 * dToeF;
  yaw += 0.08 * dToeF;
  rMid.push(0.03 * dToeR);
  yaw += 0.05 * dToeR;

  // Anti-dive / anti-squat.
  const dAntiDive = s.front.antiGeometry - d.front.antiGeometry;
  const dAntiSquat = s.rear.antiGeometry - d.rear.antiGeometry;
  fOff.push(-0.015 * dAntiDive);
  response += 0.02 * dAntiDive;
  rOn.push(0.03 * dAntiSquat);
  response -= 0.02 * dAntiSquat;

  // Diffs.
  const frontLock = s.frontAxle === "spool" && !fwd && !rwd ? 1 : diffLock(rwd ? d.frontDiffOil : s.frontDiffOil);
  const defaultFrontLock = d.frontAxle === "spool" ? 1 : diffLock(d.frontDiffOil);
  const rearLock = diffLock(fwd ? d.rearDiffOil : s.rearDiffOil); // (front-wheel drive cars haven't got one)
  const dLockF = frontLock - defaultFrontLock;
  const dLockR = rearLock - diffLock(d.rearDiffOil);
  fOn.push(0.1 * dLockF);
  fOff.push(-0.1 * dLockF);
  const rearBrakeGrip = -0.04 * dLockF;
  rOff.push(0.08 * dLockR);
  rOn.push(0.04 * dLockR);
  yaw += 0.3 * dLockR;

  const sum = (list: number[]) => list.reduce((acc, v) => acc + v, 0);
  const clampGrip = (v: number) => Math.min(1.25, Math.max(0.75, 1 + v));

  // Club carpet grip: a touring car corners at about 2.1 g (with club
  // punch, an expert's 8.7 s on Frome Track 4 needs about that).
  const mu = 2.5 * TYRE_GRIP[s.tyre] * TRACK_GRIP[s.trackGrip] * size.grip;
  const speedFactor = d.fdr / s.fdr;
  const motor = car === "mtc" ? motorOf(s) : { revs: 1, pull: 1 };

  return {
    ...phys,
    antiDiveFactor: Math.max(0.5, 1 - 0.08 * s.front.antiGeometry),
    mu,
    camberF: s.front.camber,
    camberR: s.rear.camber,
    caster: s.caster,
    cornerF: 112 * Math.min(1.4, Math.max(0.65, 1 + response)) * size.bite,
    cornerR: 100 * size.bite,
    frontLock,
    rearLock,
    maxSpeedFactor: speedFactor * motor.revs,
    driveFactor: motor.pull / speedFactor,
    punchRate: 2 + s.punch * 1.6,
    brakeDecel: 12 * (s.brakeStrength / 100) * (rwd ? F1_BRAKES : 1),
    dragDecel: 12 * (s.dragBrake / 100) * (rwd ? F1_BRAKES : 1),
    steerRate: s.steeringRate / 100,
    // Off-power (lifting or braking) the car stays settled: at carpet grip a
    // front that bit harder here snapped the car round on a lift.
    // On power the front pulls the car wide, as a real one does on exit.
    // A front-wheel drive car's front tyres pull as well as steer, so it
    // pushes wide on power by itself; off it, the nose bites and it tucks in,
    // the rear following.
    gripF: own
      ? { mid: clampGrip(own.front + sum(fMid)), on: own.frontOn + sum(fOn), off: own.frontOff + sum(fOff) }
      : { mid: clampGrip(sum(fMid)), on: -0.12 + sum(fOn), off: -0.03 + sum(fOff) },
    // The rear carries a little extra grip so the baseline car is stable.
    gripR: own
      ? { mid: clampGrip(own.rear + sum(rMid)), on: own.rearOn + sum(rOn), off: own.rearOff + sum(rOff) }
      : { mid: clampGrip(0.025 + sum(rMid)), on: 0.04 + sum(rOn), off: 0.025 + sum(rOff) },
    rearBrakeGrip,
    yawDamping: 0.012 * Math.min(3, Math.max(0.2, 1 + yaw)) * size.yaw,
    toeDrag: 0.035 * Math.max(0, s.rear.toe),
    kWheelF: wheelRate(s.front),
    kWheelR: wheelRate(s.rear),
    cWheelF: 13 * damping(s.front),
    cWheelR: 13 * damping(s.rear),
    kBarF: barRoll(s.front),
    kBarR: barRoll(s.rear),
    droopF: droopOf(s.front) / 1000,
    droopR: droopOf(s.rear) / 1000,
    rideF: s.front.rideHeight / 1000,
    rideR: s.rear.rideHeight / 1000,
  };
}

export const DEFAULT_DERIVED = deriveSetup(DEFAULT_SETUP);

import type { CarId, SpeedClass } from "./carPhysics";
