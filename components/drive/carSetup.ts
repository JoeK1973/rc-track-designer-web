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
export const SETUP_CLASSES: Record<SpeedClass, string> = { beginner: "Beginner", club: "Club", modified: "Modified", frontie: "Frontie", mtc: "MTC", f1: "F1 Modern", classic: "Formula Classic", tc5: "1:5 Touring" };
/** Is this class's car one with no rear diff, and no spool? */
export const frontDrive = (cls: SpeedClass) => cls === "frontie" || cls === "mtc";
/** ... or one with settings that are a part of their own (the F1's "pan", the Classic's "classic", the 1:5 car's "tc5") and PAN_SHARED? */
export const ownPart = (cls: SpeedClass): "pan" | "classic" | "tc5" | null => (cls === "f1" ? "pan" : cls === "classic" || cls === "tc5" ? cls : null);
export const isPan = (cls: SpeedClass) => ownPart(cls) !== null;

/**
 * The F1 car's own settings. It isn't built like a touring car: flat chassis,
 * front wheels that slide on their kingpins, and a solid back axle in a pod on
 * one centre spring and two side springs (see derivePan).
 */
export type PanSettings = {
  frontRide: number;
  frontDroop: number;
  kingpinSpring: number;
  kingpinOil: number;
  frontCamber: number;
  frontToe: number;
  kingpinCaster: number;
  frontWidth: number;
  rearRide: number;
  rearDroop: number;
  centreSpring: number;
  centreOil: number;
  sideSpring: number;
  sidePreload: number;
  sideOil: number;
  podPivot: number;
  podAngle: number;
  rearWidth: number;
  axleDiff: number;
  wheelbase: number;
  balance: number;
  frontTyre: TyreCompound;
  rearTyre: TyreCompound;
  rearWing: "low" | "middle" | "high";
  ratio: number;
  timing: number;
  rearBrake: number;
  rearDrag: number;
};

export type Firmness = "soft" | "medium" | "hard";

/**
 * The Formula Classic's own settings. An older, simpler kind of car: moulded arms
 * (so no camber or caster to set), a motor pod on a springy T-shaped plate, one
 * shock, and discs that rub together to slow its roll (see deriveClassic).
 */
export type ClassicSettings = {
  coilSpring: Firmness;
  coilRide: number;
  coilToe: number;
  axleHeight: number;
  tPlate: "soft" | "standard" | "stiff";
  rollScrew: number;
  discNut: "loose" | "medium" | "tight";
  discGrease: Firmness;
  shockSpring: Firmness;
  shockPreload: number;
  shockOil: number;
  topDeck: "none" | "glass" | "carbon";
  ballDiff: number;
  pinion: number;
  tyreKind: "foam" | "rubber";
  frontFoam: TyreCompound;
  rearFoam: TyreCompound;
  classicBrake: number;
  classicDrag: number;
};

/**
 * The 1:5 touring car's own settings: wishbones and coil-over shocks, a petrol
 * engine with a clutch and two pairs of gears, a limited slip diff, and
 * hydraulic disc brakes on all four wheels (see deriveTc5).
 */
export type Tc5Settings = {
  longBase: number;
  ballastFront: number;
  ballastRear: number;
  rideFront: number;
  rideRear: number;
  droopFront: number;
  droopRear: number;
  springFront: number;
  springRear: number;
  oilFront: number;
  oilRear: number;
  shockFront: ShockPosition;
  shockRear: ShockPosition;
  barFront: number;
  barRear: number;
  camberFront: number;
  camberRear: number;
  toeFront: number;
  toeRear: number;
  casterFront: number;
  rollFront: number;
  rollRear: number;
  firstGear: number;
  secondGear: number;
  clutchSpring: "low" | "medium" | "high";
  clutchShoes: "mixed" | "aluminium";
  diffPads: "wet" | "low" | "medium" | "high";
  diffRamp: number;
  discBrake: number;
  brakeBias: number;
  tyreFront: TyreCompound;
  tyreRear: TyreCompound;
  wingAngle: "low" | "middle" | "high";
};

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
  pan: PanSettings;
  classic: ClassicSettings;
  tc5: Tc5Settings;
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
  pan: {
    frontRide: 4.5,
    frontDroop: 1,
    kingpinSpring: 1.2,
    kingpinOil: 30000,
    frontCamber: -2,
    frontToe: -0.5,
    kingpinCaster: 6,
    frontWidth: 190,
    rearRide: 5,
    rearDroop: 1,
    centreSpring: 1.7,
    centreOil: 30000,
    sideSpring: 0.8,
    sidePreload: 0,
    sideOil: 12000,
    podPivot: 1,
    podAngle: 0,
    rearWidth: 190,
    axleDiff: 1000,
    wheelbase: 260,
    balance: 43,
    frontTyre: "medium",
    rearTyre: "medium",
    rearWing: "middle",
    ratio: 2.7,
    timing: 40,
    rearBrake: 65,
    rearDrag: 10,
  },
  classic: {
    coilSpring: "medium",
    coilRide: 5,
    coilToe: -0.5,
    axleHeight: 0,
    tPlate: "standard",
    rollScrew: 0.5,
    discNut: "medium",
    discGrease: "medium",
    shockSpring: "medium",
    shockPreload: 1,
    shockOil: 400,
    topDeck: "none",
    ballDiff: 5,
    pinion: 23,
    tyreKind: "foam",
    frontFoam: "medium",
    rearFoam: "medium",
    classicBrake: 65,
    classicDrag: 10,
  },
  tc5: {
    longBase: 520,
    ballastFront: 0,
    ballastRear: 0,
    rideFront: 8,
    rideRear: 8,
    droopFront: 7,
    droopRear: 8,
    springFront: 8,
    springRear: 7.5,
    oilFront: 500,
    oilRear: 450,
    shockFront: "middle",
    shockRear: "middle",
    barFront: 6,
    barRear: 4,
    camberFront: -2,
    camberRear: -2,
    toeFront: 0,
    toeRear: 2,
    casterFront: 6,
    rollFront: 1,
    rollRear: 1,
    firstGear: 34,
    secondGear: 24,
    clutchSpring: "medium",
    clutchShoes: "mixed",
    diffPads: "medium",
    diffRamp: 2,
    discBrake: 60,
    brakeBias: 60,
    tyreFront: "medium",
    tyreRear: "medium",
    wingAngle: "middle",
  },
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
  /** The F1 car's own (in PanSettings). */
  pan?: boolean;
  /** The Formula Classic's own (in ClassicSettings). */
  classic?: boolean;
  /** The 1:5 car's own (in Tc5Settings). */
  tc5?: boolean;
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
  isPan(cls)
    ? field[ownPart(cls)!] === true || (PAN_SHARED.includes(field.key as never) && (cls !== "tc5" || field.key !== "punch"))
    : !field.pan && !field.classic && !field.tc5 && !(field.fourWheel && frontDrive(cls)) && (!field.onlyClass || field.onlyClass === cls) && (!field.onlyMotor || field.onlyMotor === setup.motor);

/** The settings those cars share with the rest (but an engine has no speed controller, so no punch). */
export const PAN_SHARED = ["name", "trackGrip", "punch", "steeringRate"] as const;

/** Where a setting is kept in a setup: null is the top. */
export type Part = "front" | "rear" | "pan" | "classic" | "tc5" | null;
export const partsOf = (field: FieldDef): Part[] => (field.axle ? ["front", "rear"] : field.pan ? ["pan"] : field.classic ? ["classic"] : field.tc5 ? ["tc5"] : [null]);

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

const oils = (...list: number[]): Option[] => list.map((v) => ({ value: v, label: v.toLocaleString("en-GB") }));

const TYRE_OPTIONS: Option[] = [
  { value: "soft", label: "Soft" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];

export const SETUP_SECTIONS: SectionDef[] = [
  {
    title: "Front end",
    fields: [
      {
        key: "frontRide",
        label: "Ride height",
        unit: "mm",
        axle: false,
        pan: true,
        min: 3.5,
        max: 6.5,
        step: 0.25,
        help: {
          up: "Higher front: slower reactions and less grip, but it clears bumps.",
          down: "Lower front: more steering and quicker reactions.",
          note: "Set with spacers under the front suspension. Run it as low as it goes without the chassis touching.",
        },
      },
      {
        key: "frontDroop",
        label: "Droop",
        unit: "mm",
        axle: false,
        pan: true,
        min: 0.25,
        max: 2.0,
        step: 0.25,
        help: {
          up: "More front droop: keeps more steering on the power, a little lazier.",
          down: "Less front droop: quicker reactions.",
          note: "How far the front wheels hang down when the car's lifted.",
        },
      },
      {
        key: "kingpinSpring",
        label: "Kingpin springs",
        axle: false,
        pan: true,
        options: [
          { value: 0.8, label: "Soft" },
          { value: 1.2, label: "Medium" },
          { value: 1.7, label: "Hard" },
          { value: 2.3, label: "Very hard" },
        ],
        help: {
          up: "Harder front springs: sharper when you first turn, then steadier in the middle of the corner. For high grip.",
          down: "Softer front springs: rides bumps better and steers more in the middle of the corner.",
          note: "Each front wheel slides up and down its kingpin on one of these.",
        },
      },
      {
        key: "kingpinOil",
        label: "Kingpin oil",
        unit: "cSt",
        axle: false,
        pan: true,
        options: oils(5000, 10000, 20000, 30000, 50000, 100000),
        help: {
          up: "Thicker oil on the kingpins: calmer and easier to drive; too thick feels lazy.",
          down: "Thinner oil: reacts sooner.",
          note: "This is the front end's only damping.",
        },
      },
      {
        key: "frontCamber",
        label: "Camber",
        unit: "°",
        axle: false,
        pan: true,
        min: -3,
        max: 0,
        step: 0.5,
        help: {
          up: "Less negative camber: less steering, and less likely to grip-roll.",
          down: "More negative camber: more steering, harder to drive.",
          note: "Fixed by the top plate on a real car, so it doesn't change as the wheel moves.",
        },
      },
      {
        key: "frontToe",
        label: "Toe (+ in / − out)",
        unit: "°",
        axle: false,
        pan: true,
        min: -2,
        max: 1,
        step: 0.25,
        help: {
          up: "Toe-in: calmer on the straight.",
          down: "Toe-out: more steering as you turn in, twitchier on the straight.",
          note: "Straight ahead to 1° out is usual.",
        },
      },
      {
        key: "kingpinCaster",
        label: "Caster",
        unit: "°",
        axle: false,
        pan: true,
        min: 2,
        max: 10,
        step: 1,
        help: {
          up: "More caster: smoother turn-in, more steering through the corner.",
          down: "Less caster: sharper turn-in, less steering after it.",
        },
      },
      {
        key: "frontWidth",
        label: "Track width",
        unit: "mm",
        axle: false,
        pan: true,
        min: 184,
        max: 190,
        step: 1,
        help: {
          up: "Wider front: easier to drive, less steering.",
          down: "Narrower front: more steering and a faster reaction.",
        },
      },
    ],
  },
  {
    title: "Rear pod",
    fields: [
      {
        key: "rearRide",
        label: "Ride height",
        unit: "mm",
        axle: false,
        pan: true,
        min: 3.5,
        max: 6.5,
        step: 0.25,
        help: {
          up: "Higher rear: tips weight forwards for more steering, less settled on power.",
          down: "Lower rear: steadier on power, less steering.",
          note: "Set by turning the axle's bearing holders. About 0.5 mm higher than the front is usual.",
        },
      },
      {
        key: "rearDroop",
        label: "Droop",
        unit: "mm",
        axle: false,
        pan: true,
        min: 0.25,
        max: 2.5,
        step: 0.25,
        help: {
          up: "More rear droop: easier to drive and steadier on the brakes, turns less.",
          down: "Less rear droop: more aggressive, and lets go sooner under braking.",
        },
      },
      {
        key: "centreSpring",
        label: "Centre spring",
        axle: false,
        pan: true,
        options: [0.6, 0.8, 1, 1.3, 1.7, 2.3].map((v) => ({ value: v, label: `${v.toFixed(1)} N/mm` })),
        help: {
          up: "Harder centre spring: less steering as you turn in.",
          down: "Softer centre spring: more aggressive turn-in, more rear grip and better over bumps.",
          note: "The one spring that holds the back of the car up, over the motor pod.",
        },
      },
      {
        key: "centreOil",
        label: "Centre damper oil",
        unit: "cSt",
        axle: false,
        pan: true,
        options: oils(10000, 15000, 20000, 30000, 50000, 100000),
        help: {
          up: "Thicker oil: weight moves off the back more slowly, so it's calmer when you lift off or brake.",
          down: "Thinner oil: reacts sooner when you lift off or brake.",
        },
      },
      {
        key: "sideSpring",
        label: "Side springs",
        axle: false,
        pan: true,
        options: [0.5, 0.65, 0.8, 1, 1.3, 1.7, 2.3].map((v) => ({ value: v, label: `${v.toFixed(2)} N/mm` })),
        help: {
          up: "Harder side springs: more steering, more aggressive.",
          down: "Softer side springs: more rear hold, easier to drive.",
          note: "They hold the chassis level against the pod as it leans, as anti-roll bars do on a touring car.",
        },
      },
      {
        key: "sidePreload",
        label: "Side spring preload",
        unit: "mm",
        axle: false,
        pan: true,
        min: -0.5,
        max: 1,
        step: 0.25,
        help: {
          up: "Screwed down: more steering.",
          down: "Backed off, so there's a gap: easier to drive.",
          note: "0 is both springs just touching with the car at rest.",
        },
      },
      {
        key: "sideOil",
        label: "Side damper oil",
        unit: "cSt",
        axle: false,
        pan: true,
        options: oils(5000, 8000, 12000, 20000, 30000, 50000),
        help: {
          up: "Thicker oil: leans more slowly, so it's easier as you turn in; a little less rear hold in the middle.",
          down: "Thinner oil: leans at once, livelier as you turn in.",
        },
      },
      {
        key: "podPivot",
        label: "Pivot height",
        unit: "mm",
        axle: false,
        pan: true,
        min: 0,
        max: 3,
        step: 0.5,
        help: {
          up: "Higher pivot (roll centre): more steering, the back comes round more.",
          down: "Lower pivot: more roll and more rear grip.",
          note: "Spacers under the ball the motor pod swings on.",
        },
      },
      {
        key: "podAngle",
        label: "Pod angle (anti-squat)",
        unit: "°",
        axle: false,
        pan: true,
        min: 0,
        max: 3,
        step: 0.5,
        help: {
          up: "More angle: squats less, with more steering on the power.",
          down: "Level pod: squats freely, better over bumps.",
        },
      },
      {
        key: "rearWidth",
        label: "Track width",
        unit: "mm",
        axle: false,
        pan: true,
        min: 184,
        max: 190,
        step: 1,
        help: {
          up: "Wider rear: more rear grip, easier to drive.",
          down: "Narrower rear: more steering, harder to drive.",
        },
      },
      {
        key: "axleDiff",
        label: "Diff oil",
        unit: "cSt",
        axle: false,
        pan: true,
        options: [...oils(500, 1000, 2000, 3000, 5000, 10000), { value: 1000000, label: "Locked axle" }],
        help: {
          up: "Thicker, or a locked axle: steadier off the power and on the brakes, less steering in slow corners.",
          down: "Thinner: turns more freely.",
        },
      },
      {
        key: "rearWing",
        label: "Rear wing",
        axle: false,
        pan: true,
        options: [
          { value: "low", label: "Low" },
          { value: "middle", label: "Middle" },
          { value: "high", label: "High" },
        ],
        help: {
          up: "Higher wing: more hold at the back.",
          down: "Lower wing: the car turns more freely.",
        },
      },
    ],
  },
  {
    title: "Front suspension",
    fields: [
      {
        key: "coilSpring",
        label: "Kingpin springs",
        axle: false,
        classic: true,
        options: [
          { value: "soft", label: "Soft" },
          { value: "medium", label: "Medium" },
          { value: "hard", label: "Hard" },
        ],
        help: {
          up: "Harder springs: the car leans less at the front and answers the steering sooner. For high grip.",
          down: "Softer springs: rides bumps better, with more steering in the middle of the corner. For slippery tracks.",
          note: "A little coil under each front wheel. The arms are moulded in one piece, so there's no camber or caster to set.",
        },
      },
      {
        key: "coilRide",
        label: "Ride height",
        unit: "mm",
        axle: false,
        classic: true,
        min: 4,
        max: 7,
        step: 0.5,
        help: {
          up: "Higher front: slower reactions and a little less grip, but it clears bumps.",
          down: "Lower front: more steering and quicker reactions.",
          note: "Set with spacers on the kingpins.",
        },
      },
      {
        key: "coilToe",
        label: "Toe (+ in / − out)",
        unit: "°",
        axle: false,
        classic: true,
        min: -2,
        max: 1,
        step: 0.5,
        help: {
          up: "Toe-in: calmer on the straight.",
          down: "Toe-out: more steering as you turn in, twitchier on the straight.",
          note: "Set with the two steering rods.",
        },
      },
    ],
  },
  {
    title: "T-plate & rubbing discs",
    fields: [
      {
        key: "tPlate",
        label: "T-plate",
        axle: false,
        classic: true,
        options: [
          { value: "soft", label: "Soft (glass fibre)" },
          { value: "standard", label: "Standard" },
          { value: "stiff", label: "Stiff (carbon)" },
        ],
        help: {
          up: "Stiffer plate: the back leans less, so it turns harder. For high grip.",
          down: "Softer plate: more rear hold and better over bumps. For low grip.",
          note: "The springy plate that joins the motor pod to the chassis. It twists as the car leans.",
        },
      },
      {
        key: "rollScrew",
        label: "T-plate screws, slackness",
        unit: "mm",
        axle: false,
        classic: true,
        min: 0,
        max: 1.5,
        step: 0.25,
        help: {
          up: "Slacker: the back leans more freely, for more rear grip.",
          down: "Tighter: leans less, for more steering and a sharper feel.",
          note: "How far the plate's end screws are backed off. 0.5 to 1 mm is usual.",
        },
      },
      {
        key: "discNut",
        label: "Disc spring nut",
        axle: false,
        classic: true,
        options: [
          { value: "loose", label: "Loose" },
          { value: "medium", label: "Medium" },
          { value: "tight", label: "Tight" },
        ],
        help: {
          up: "Tighter: the discs rub harder and the car leans over more slowly. For high grip.",
          down: "Looser: leans freely. For slippery tracks.",
          note: "Two plastic discs rubbing on the upper plate are what stops the car wallowing from side to side.",
        },
      },
      {
        key: "discGrease",
        label: "Disc grease",
        axle: false,
        classic: true,
        options: [
          { value: "soft", label: "Soft" },
          { value: "medium", label: "Medium" },
          { value: "hard", label: "Hard" },
        ],
        help: {
          up: "Stiffer grease: calmer as you change direction.",
          down: "Softer grease: leans sooner, livelier.",
        },
      },
      {
        key: "axleHeight",
        label: "Rear axle spacers",
        unit: "mm",
        axle: false,
        classic: true,
        min: -2,
        max: 2,
        step: 1,
        help: {
          up: "Raises the back: tips weight forwards for more steering, less settled on power.",
          down: "Lowers the back: steadier on power, less steering.",
          note: "Spacers over or under the back axle's bearings. 0 is level.",
        },
      },
      {
        key: "topDeck",
        label: "Upper deck",
        axle: false,
        classic: true,
        options: [
          { value: "none", label: "None" },
          { value: "glass", label: "Glass fibre" },
          { value: "carbon", label: "Carbon" },
        ],
        help: {
          up: "A stiffer deck: steadier and more exact, but pushes wide a little more.",
          down: "No deck: the chassis can flex, for more grip on slippery or bumpy tracks.",
          note: "An extra plate over the battery that stiffens the chassis.",
        },
      },
    ],
  },
  {
    title: "Rear shock",
    fields: [
      {
        key: "shockSpring",
        label: "Spring",
        axle: false,
        classic: true,
        options: [
          { value: "soft", label: "Soft" },
          { value: "medium", label: "Medium" },
          { value: "hard", label: "Hard" },
        ],
        help: {
          up: "Harder spring: squats less, turns in more lazily.",
          down: "Softer spring: more rear grip on power, and better over bumps.",
          note: "One shock along the middle of the car does all the work at the back.",
        },
      },
      {
        key: "shockPreload",
        label: "Spring spacers",
        unit: "mm",
        axle: false,
        classic: true,
        min: 0,
        max: 4,
        step: 1,
        help: {
          up: "More: holds the back up, with less droop. Reacts quicker, less forgiving.",
          down: "Fewer: more droop, so it's steadier when you lift off or brake.",
        },
      },
      {
        key: "shockOil",
        label: "Oil",
        unit: "cSt",
        axle: false,
        classic: true,
        options: oils(200, 300, 400, 500, 600, 800, 1000),
        help: {
          up: "Thicker oil: weight moves off the back more slowly, so it's calmer when you lift off or brake.",
          down: "Thinner oil: reacts sooner, and better over bumps.",
        },
      },
    ],
  },
  {
    title: "Engine, clutch & gears",
    fields: [
      {
        key: "firstGear",
        label: "First pinion",
        unit: "teeth",
        axle: false,
        tc5: true,
        min: 33,
        max: 35,
        step: 1,
        help: {
          up: "More teeth: taller gearing, so a higher top speed but slower away from corners.",
          down: "Fewer teeth: pulls harder out of corners, with a lower top speed. For tight tracks.",
          note: "Drives a 63 tooth gear.",
        },
      },
      {
        key: "secondGear",
        label: "Second pinion",
        axle: false,
        tc5: true,
        options: [
          { value: 24, label: "24 teeth" },
          { value: 25, label: "25 teeth" },
        ],
        help: {
          up: "The taller of the two: about 4% more top speed, for long straights.",
          down: "The usual one.",
          note: "Drives the 72 tooth gear on the diff.",
        },
      },
      {
        key: "clutchSpring",
        label: "Clutch setting",
        axle: false,
        tc5: true,
        options: [
          { value: "low", label: "Low" },
          { value: "medium", label: "Medium" },
          { value: "high", label: "High" },
        ],
        help: {
          up: "Takes up later, at about 13,500 rpm, where the engine pulls hardest: a hard launch, for high grip.",
          down: "Takes up sooner, at about 10,000 rpm: gentler and easier to control, for low grip.",
          note: "The springs hold the clutch's shoes in until the engine turns fast enough to throw them out.",
        },
      },
      {
        key: "clutchShoes",
        label: "Clutch shoes",
        axle: false,
        tc5: true,
        options: [
          { value: "mixed", label: "3 mixed" },
          { value: "aluminium", label: "1 mixed, 2 aluminium" },
        ],
        help: {
          up: "More bite: the drive arrives at once, and it's easier to spin the back wheels.",
          down: "Smoother: the drive builds up more gently.",
          note: "All three shoes of mixed material, or one mixed and two aluminium.",
        },
      },
    ],
  },
  {
    title: "Limited slip diff & disc brakes",
    fields: [
      {
        key: "diffPads",
        label: "Diff pads",
        axle: false,
        tc5: true,
        options: [
          { value: "wet", label: "Wet" },
          { value: "low", label: "Low grip" },
          { value: "medium", label: "Medium grip" },
          { value: "high", label: "High grip" },
        ],
        help: {
          up: "Towards high grip: tighter. Both back wheels drive together out of corners, and it's steadier, but it pushes wide more.",
          down: "Towards wet: more open. It turns more easily, but the inside wheel spins sooner on power.",
          note: "Different pads and discs inside the diff, from nearly open for the wet to tight for high grip.",
        },
      },
      {
        key: "diffRamp",
        label: "Diff ramp",
        axle: false,
        tc5: true,
        min: 1,
        max: 3,
        step: 1,
        help: {
          up: "Steeper squeeze: the diff tightens up more as you press the throttle.",
          down: "Gentler: it stays freer. Ramp 1 is the one for the wet.",
          note: "The ramps turn the engine's pull into pressure on the pads.",
        },
      },
      {
        key: "discBrake",
        label: "Brake strength",
        unit: "%",
        axle: false,
        tc5: true,
        min: 10,
        max: 100,
        step: 5,
        help: {
          up: "Stops harder. Too much locks the wheels, and locked wheels slide.",
          down: "Gentler, and harder to lock up.",
          note: "A hydraulic disc brake on every wheel.",
        },
      },
      {
        key: "brakeBias",
        label: "Brake bias to the front",
        unit: "%",
        axle: false,
        tc5: true,
        min: 35,
        max: 85,
        step: 1,
        help: {
          up: "More on the front: stable, but the front wheels lock first and it runs straight on.",
          down: "More on the back: it turns in under braking, but too much locks the back wheels and spins it.",
          note: "One master cylinder feeds the front and one the back; the bar between them shares out the push.",
        },
      },
    ],
  },
  {
    title: "Front arms & shocks",
    fields: [
      {
        key: "rideFront",
        label: "Ride height",
        unit: "mm",
        axle: false,
        tc5: true,
        min: 5,
        max: 14,
        step: 0.5,
        help: {
          up: "Higher: rides bumps and kerbs, with a little less steering.",
          down: "Lower: more steering, but it can touch down over bumps.",
        },
      },
      {
        key: "droopFront",
        label: "Droop",
        unit: "mm",
        axle: false,
        tc5: true,
        min: 2,
        max: 16,
        step: 0.5,
        help: {
          up: "The nose rises more on power: more steering on the way out, and gentler to drive.",
          down: "The nose stays down on power: sharper, with less steering on the way out.",
        },
      },
      {
        key: "springFront",
        label: "Springs",
        unit: "N/mm",
        axle: false,
        tc5: true,
        min: 5,
        max: 12,
        step: 0.5,
        help: {
          up: "Harder: quicker to answer, with less grip in long corners. For smooth, high grip tracks.",
          down: "Softer: more front grip over bumps, but it leans and dives more.",
        },
      },
      {
        key: "oilFront",
        label: "Shock oil",
        unit: "cSt",
        axle: false,
        tc5: true,
        min: 200,
        max: 1000,
        step: 50,
        help: {
          up: "Thicker: slower to lean and settle. For high grip.",
          down: "Thinner: follows bumps better. For low grip.",
        },
      },
      {
        key: "shockFront",
        label: "Shock position",
        axle: false,
        tc5: true,
        options: [
          { value: "upright", label: "Upright" },
          { value: "middle", label: "Middle" },
          { value: "inclined", label: "Inclined" },
        ],
        help: {
          up: "More upright: works like a harder spring.",
          down: "More inclined: works like a softer spring, with a gentler start to the turn.",
        },
      },
      {
        key: "barFront",
        label: "Anti-roll bar",
        axle: false,
        tc5: true,
        options: [
          { value: 0, label: "None" },
          { value: 5.5, label: "5.5 mm" },
          { value: 6, label: "6.0 mm" },
          { value: 6.4, label: "6.4 mm" },
        ],
        help: {
          up: "Thicker: leans less, with less steering in the middle of the corner.",
          down: "Thinner, or none: more front grip, slower to change direction.",
        },
      },
      {
        key: "camberFront",
        label: "Camber",
        unit: "°",
        axle: false,
        tc5: true,
        min: -4,
        max: 0,
        step: 0.5,
        help: {
          up: "Towards 0: the tyre sits flatter for braking, with less grip in corners.",
          down: "More negative: more front grip in corners, up to a point.",
        },
      },
      {
        key: "toeFront",
        label: "Toe",
        unit: "°",
        axle: false,
        tc5: true,
        min: -2,
        max: 2,
        step: 0.5,
        help: {
          up: "Toe-in: calmer on the straight, slower to turn in.",
          down: "Toe-out: turns in sooner, but it can wander.",
        },
      },
      {
        key: "casterFront",
        label: "Caster",
        unit: "°",
        axle: false,
        tc5: true,
        min: 2,
        max: 10,
        step: 1,
        help: {
          up: "More: steadier, with more steering on the power.",
          down: "Less: more steering as you turn in off the power.",
        },
      },
      {
        key: "rollFront",
        label: "Roll centre spacers",
        unit: "mm",
        axle: false,
        tc5: true,
        min: 0,
        max: 3,
        step: 0.5,
        help: {
          up: "More: higher, so the front leans less and reacts faster.",
          down: "Fewer: lower, so the front leans more and grips for longer.",
        },
      },
    ],
  },
  {
    title: "Rear arms & shocks",
    fields: [
      {
        key: "rideRear",
        label: "Ride height",
        unit: "mm",
        axle: false,
        tc5: true,
        min: 5,
        max: 14,
        step: 0.5,
        help: {
          up: "Higher: more weight goes forward, so it turns in more, but the back is looser.",
          down: "Lower: steadier, but it can touch down over bumps.",
        },
      },
      {
        key: "droopRear",
        label: "Droop",
        unit: "mm",
        axle: false,
        tc5: true,
        min: 2,
        max: 16,
        step: 0.5,
        help: {
          up: "The back rises more off the throttle: it turns in more, and is looser under braking.",
          down: "The back stays down: steadier under braking.",
        },
      },
      {
        key: "springRear",
        label: "Springs",
        unit: "N/mm",
        axle: false,
        tc5: true,
        min: 5,
        max: 12,
        step: 0.5,
        help: {
          up: "Harder: turns more, with less grip on power.",
          down: "Softer: more drive out of corners, and it squats more.",
        },
      },
      {
        key: "oilRear",
        label: "Shock oil",
        unit: "cSt",
        axle: false,
        tc5: true,
        min: 200,
        max: 1000,
        step: 50,
        help: {
          up: "Thicker: slower to lean and settle. For high grip.",
          down: "Thinner: more rear grip over bumps.",
        },
      },
      {
        key: "shockRear",
        label: "Shock position",
        axle: false,
        tc5: true,
        options: [
          { value: "upright", label: "Upright" },
          { value: "middle", label: "Middle" },
          { value: "inclined", label: "Inclined" },
        ],
        help: {
          up: "More upright: works like a harder spring.",
          down: "More inclined: works like a softer spring, with more rear grip.",
        },
      },
      {
        key: "barRear",
        label: "Anti-roll bar",
        axle: false,
        tc5: true,
        options: [
          { value: 0, label: "None" },
          { value: 4, label: "4.0 mm" },
          { value: 4.5, label: "4.5 mm" },
          { value: 5, label: "5.0 mm" },
        ],
        help: {
          up: "Thicker: leans less at the back, and turns more.",
          down: "Thinner, or none: more rear grip.",
        },
      },
      {
        key: "camberRear",
        label: "Camber",
        unit: "°",
        axle: false,
        tc5: true,
        min: -4,
        max: 0,
        step: 0.5,
        help: {
          up: "Towards 0: more drive in a straight line, less grip in corners.",
          down: "More negative: more rear grip in corners, up to a point.",
        },
      },
      {
        key: "toeRear",
        label: "Toe-in",
        unit: "°",
        axle: false,
        tc5: true,
        min: 0,
        max: 4,
        step: 0.5,
        help: {
          up: "More: steadier, with a little less top speed.",
          down: "Less: freer and faster on the straight, but looser.",
        },
      },
      {
        key: "rollRear",
        label: "Roll centre spacers",
        unit: "mm",
        axle: false,
        tc5: true,
        min: 0,
        max: 3,
        step: 0.5,
        help: {
          up: "More: higher, so the back leans less and turns more.",
          down: "Fewer: lower, so the back leans more and grips better.",
        },
      },
    ],
  },
  {
    title: "Wheelbase, weights & wing",
    fields: [
      {
        key: "longBase",
        label: "Wheelbase",
        axle: false,
        tc5: true,
        options: [
          { value: 500, label: "500 mm" },
          { value: 505, label: "505 mm" },
          { value: 510, label: "510 mm" },
          { value: 520, label: "520 mm" },
        ],
        help: {
          up: "Longer: steadier in fast corners.",
          down: "Shorter: turns tighter in slow ones.",
        },
      },
      {
        key: "ballastFront",
        label: "Weights at the front",
        unit: "g",
        axle: false,
        tc5: true,
        min: 0,
        max: 300,
        step: 50,
        help: {
          up: "More weight on the front tyres: more steering, and the car is heavier.",
          down: "Lighter.",
        },
      },
      {
        key: "ballastRear",
        label: "Weights at the back",
        unit: "g",
        axle: false,
        tc5: true,
        min: 0,
        max: 300,
        step: 50,
        help: {
          up: "More weight on the back tyres: more drive, and the car is heavier.",
          down: "Lighter.",
        },
      },
      {
        key: "wingAngle",
        label: "Rear wing",
        axle: false,
        tc5: true,
        options: [
          { value: "low", label: "Flat" },
          { value: "middle", label: "Middle" },
          { value: "high", label: "Steep" },
        ],
        help: {
          up: "Steeper: more rear grip in fast corners, with a little less top speed.",
          down: "Flatter: a little faster on the straight, and looser in fast corners.",
        },
      },
      {
        key: "tyreFront",
        label: "Front tyres",
        axle: false,
        tc5: true,
        options: [
          { value: "soft", label: "Soft" },
          { value: "medium", label: "Medium" },
          { value: "hard", label: "Hard" },
        ],
        help: {
          up: "Harder compound: less steering, and calmer.",
          down: "Softer compound: more steering.",
        },
      },
      {
        key: "tyreRear",
        label: "Rear tyres",
        axle: false,
        tc5: true,
        options: [
          { value: "soft", label: "Soft" },
          { value: "medium", label: "Medium" },
          { value: "hard", label: "Hard" },
        ],
        help: {
          up: "Harder compound: the back slides sooner.",
          down: "Softer compound: more rear grip.",
        },
      },
    ],
  },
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
        key: "wheelbase",
        label: "Wheelbase",
        unit: "mm",
        axle: false,
        pan: true,
        options: [
          { value: 260, label: "Short (260)" },
          { value: 267, label: "Long (267)" },
        ],
        help: {
          up: "Longer: steadier at speed, less steering in hairpins.",
          down: "Shorter: more steering, less steady at speed.",
        },
      },
      {
        key: "balance",
        label: "Weight on the front",
        unit: "%",
        axle: false,
        pan: true,
        min: 40,
        max: 47,
        step: 0.5,
        help: {
          up: "Battery forwards: steadier turn-in, but the back is lighter and lets go sooner on the brakes.",
          down: "Battery back: more grip for power and braking.",
        },
      },
      {
        key: "frontTyre",
        label: "Front tyres",
        axle: false,
        pan: true,
        options: TYRE_OPTIONS,
        help: {
          up: "Softer front tyres: more steering.",
          down: "Harder front tyres: less steering.",
        },
      },
      {
        key: "rearTyre",
        label: "Rear tyres",
        axle: false,
        pan: true,
        options: TYRE_OPTIONS,
        help: {
          up: "Softer rear tyres: more hold, and harder to lock up.",
          down: "Harder rear tyres: the back slides and locks up sooner.",
        },
      },
      {
        key: "tyreKind",
        label: "Tyres",
        axle: false,
        classic: true,
        options: [
          { value: "rubber", label: "Rubber" },
          { value: "foam", label: "Foam" },
        ],
        help: {
          up: "Foam: the usual choice, with more grip.",
          down: "Rubber: less grip, so slower laps, but a very direct feel.",
        },
      },
      {
        key: "frontFoam",
        label: "Front tyres",
        axle: false,
        classic: true,
        options: TYRE_OPTIONS,
        help: {
          up: "Softer front tyres: more steering.",
          down: "Harder front tyres: less steering.",
        },
      },
      {
        key: "rearFoam",
        label: "Rear tyres",
        axle: false,
        classic: true,
        options: TYRE_OPTIONS,
        help: {
          up: "Softer rear tyres: more hold, and harder to lock up.",
          down: "Harder rear tyres: the back slides and locks up sooner.",
        },
      },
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
        key: "ratio",
        label: "Final drive ratio",
        axle: false,
        pan: true,
        min: 2,
        max: 4,
        step: 0.05,
        help: {
          up: "Higher ratio: harder acceleration, lower top speed.",
          down: "Lower ratio: higher top speed, softer acceleration.",
          note: "The motor drives the axle directly, so the numbers are about half a touring car's.",
        },
      },
      {
        key: "timing",
        label: "Motor timing",
        unit: "°",
        axle: false,
        pan: true,
        min: 0,
        max: 60,
        step: 1,
        help: {
          up: "More timing: more revs and top speed, less pull out of slow corners.",
          down: "Less timing: more pull from low speed, lower top speed.",
        },
      },
      {
        key: "rearBrake",
        label: "Brake strength",
        unit: "%",
        axle: false,
        pan: true,
        min: 20,
        max: 100,
        step: 5,
        help: {
          up: "Stronger: stops harder, but the back wheels lock sooner and the car can spin.",
          down: "Weaker: safer; below about 55% full brake won't lock them in a straight line.",
          note: "Only the back wheels brake. Squeeze the trigger, and ease off as you turn in.",
        },
      },
      {
        key: "rearDrag",
        label: "Drag brake",
        unit: "%",
        axle: false,
        pan: true,
        min: 0,
        max: 40,
        step: 2,
        help: {
          up: "More drag brake: slows more when you lift off, and unsettles the back.",
          down: "Less drag brake: coasts more freely, steadier.",
        },
      },
      {
        key: "pinion",
        label: "Pinion",
        unit: "T",
        axle: false,
        classic: true,
        min: 20,
        max: 29,
        step: 1,
        help: {
          up: "Bigger pinion: higher top speed, softer out of corners.",
          down: "Smaller pinion: harder acceleration, lower top speed. For small, twisty tracks.",
          note: "The brushed motor drives a 93-tooth spur gear on the axle. Its can is sealed, so there's no timing to set.",
        },
      },
      {
        key: "ballDiff",
        label: "Ball diff",
        axle: false,
        classic: true,
        min: 1,
        max: 8,
        step: 1,
        help: {
          up: "Tighter: pulls harder and stays steadier, but turns less in slow corners.",
          down: "Looser: turns more freely. It slips a little on full power, which helps it off the line; too loose and it's slow.",
          note: "8 is as tight as it goes; 4 to 6 is usual.",
        },
      },
      {
        key: "classicBrake",
        label: "Brake strength",
        unit: "%",
        axle: false,
        classic: true,
        min: 20,
        max: 100,
        step: 5,
        help: {
          up: "Stronger: stops harder, but the back wheels lock sooner and the car can spin.",
          down: "Weaker: safer; below about 55% full brake won't lock them in a straight line.",
          note: "Only the back wheels brake. Squeeze the trigger, and ease off as you turn in.",
        },
      },
      {
        key: "classicDrag",
        label: "Drag brake",
        unit: "%",
        axle: false,
        classic: true,
        min: 0,
        max: 40,
        step: 2,
        help: {
          up: "More drag brake: slows more when you lift off, and unsettles the back.",
          down: "Less drag brake: coasts more freely, steadier.",
        },
      },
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

/** The same for the F1 car. */
export const PAN_HELP: typeof HANDLING_HELP = [
  {
    problem: "The back locks up or spins under braking",
    fixes: ["Brake earlier and more gently, and ease off as you turn in", "Less brake strength", "Softer rear tyres", "More rear droop", "Thicker diff oil, or a locked axle", "Less weight on the front"],
  },
  {
    problem: "Won't turn in",
    fixes: ["Softer centre spring", "Harder kingpin springs", "Front toe-out", "Narrower front track", "Thinner kingpin oil", "Lower front ride height"],
  },
  {
    problem: "Pushes wide in the middle of the corner",
    fixes: ["Harder side springs", "Softer kingpin springs", "Side springs screwed down", "Softer front tyres", "Higher pivot", "More negative camber"],
  },
  {
    problem: "Pushes wide on the power",
    fixes: ["More pod angle (anti-squat)", "More front droop", "Lower rear wing", "Less ESC punch"],
  },
  {
    problem: "The back steps out as you turn in",
    fixes: ["Thicker side damper oil", "Thicker centre damper oil", "Less drag brake", "Softer side springs", "Harder centre spring", "More rear droop"],
  },
  {
    problem: "The back slides in the middle or on the way out",
    fixes: ["Softer side springs", "Lower pivot", "Wider rear track", "Higher rear wing", "Softer rear tyres", "Less ESC punch"],
  },
  {
    problem: "Nervous on the straight",
    fixes: ["Longer wheelbase", "Less front toe-out", "Thicker kingpin oil", "More caster"],
  },
];

/** And for the Formula Classic. */
export const CLASSIC_HELP: typeof HANDLING_HELP = [
  {
    problem: "The back locks up or spins under braking",
    fixes: ["Brake earlier and more gently, and ease off as you turn in", "Less brake strength", "Softer rear tyres", "Fewer spring spacers on the shock", "Tighter ball diff"],
  },
  {
    problem: "Won't turn in",
    fixes: ["Lower front ride height", "Front toe-out", "Harder kingpin springs", "Softer disc grease", "Raise the rear axle"],
  },
  {
    problem: "Pushes wide in the middle of the corner",
    fixes: ["Softer kingpin springs", "Softer front tyres", "Tighten the T-plate screws", "Stiffer T-plate", "Take the upper deck off"],
  },
  {
    problem: "The back slides as you turn in",
    fixes: ["Tighter disc spring nut", "Stiffer disc grease", "Less drag brake", "Thicker shock oil", "Lower the rear axle"],
  },
  {
    problem: "The back slides in the middle or on the way out",
    fixes: ["Slacken the T-plate screws", "Softer T-plate", "Softer rear tyres", "Softer shock spring", "Looser ball diff", "Less ESC punch"],
  },
  {
    problem: "Wallows from side to side",
    fixes: ["Tighter disc spring nut", "Stiffer disc grease", "Stiffer T-plate"],
  },
  {
    problem: "Bounces, or skips over bumps",
    fixes: ["Softer kingpin springs", "Softer shock spring", "Thinner shock oil", "Softer T-plate", "Raise the ride height"],
  },
];

/** And for the 1:5 car. */
export const TC5_HELP: typeof HANDLING_HELP = [
  {
    problem: "The back comes round under braking",
    fixes: ["Brake bias further to the front", "Less brake strength", "Brake in a straight line, and ease off as you turn in", "Less rear droop", "Softer rear tyres"],
  },
  {
    problem: "It runs straight on under braking",
    fixes: ["Ease off: the front wheels have locked", "Less brake strength", "Brake bias further to the back", "Softer front tyres"],
  },
  {
    problem: "Won't turn in",
    fixes: ["Front toe-out", "Lower front ride height", "Looser diff (pads towards wet, or a lower ramp)", "Harder front springs", "Shorter wheelbase"],
  },
  {
    problem: "Pushes wide in the middle of the corner",
    fixes: ["Thinner front anti-roll bar", "Softer front springs", "More negative front camber", "Thicker rear anti-roll bar", "Looser diff pads"],
  },
  {
    problem: "The back slides on the power",
    fixes: ["Clutch setting to medium or low", "Three mixed clutch shoes", "Tighter diff pads", "Softer rear springs", "Thinner rear anti-roll bar", "More rear toe-in"],
  },
  {
    problem: "The inside back wheel spins out of corners",
    fixes: ["Tighter diff pads", "A higher diff ramp", "Thinner rear anti-roll bar", "Softer rear springs"],
  },
  {
    problem: "Loose in fast corners",
    fixes: ["Steeper rear wing", "Longer wheelbase", "Softer rear tyres", "Weights at the back"],
  },
  {
    problem: "Slow out of corners",
    fixes: ["Fewer teeth on the first pinion", "Clutch setting to high", "Aluminium clutch shoes"],
  },
];

/** The help for a class's car. */
export const helpFor = (cls: SpeedClass) => ({ pan: PAN_HELP, classic: CLASSIC_HELP, tc5: TC5_HELP, none: HANDLING_HELP })[ownPart(cls) ?? "none"];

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
  const merged = { ...base, ...v, front: { ...base.front, ...(v.front ?? {}) }, rear: { ...base.rear, ...(v.rear ?? {}) }, pan: { ...base.pan, ...(v.pan ?? {}) }, classic: { ...base.classic, ...(v.classic ?? {}) }, tc5: { ...base.tc5, ...(v.tc5 ?? {}) } };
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
function motorOf(name: Motor, timing: number) {
  const motor = MOTORS[name] ?? MOTORS["21.5T"];
  const more = motor.fixed ? 0 : (timing - DEFAULT_SETUP.motorTiming) / 10;
  return { revs: motor.revs * (1 + 0.08 * more), pull: motor.pull * (1 - 0.02 * more - 0.015 * Math.max(0, more) ** 2) };
}

/** A setup as that class can have it (keep the same as the game's car_setup.gd). */
export function forClass(value: unknown, cls: SpeedClass): CarSetup {
  const given = normaliseSetup(value);
  const base = cloneSetup(DEFAULT_SETUP);
  const { name, trackGrip, punch, steeringRate } = given; // (PAN_SHARED)
  const part = ownPart(cls);
  const s: CarSetup = part
    ? { ...base, name, trackGrip, punch: cls === "tc5" ? base.punch : punch, steeringRate, [part]: given[part], car: cls }
    : { ...given, pan: base.pan, classic: base.classic, tc5: base.tc5, car: cls };
  if (frontDrive(cls)) {
    s.frontAxle = "gearDiff";
    s.rearDiffOil = DEFAULT_SETUP.rearDiffOil;
  }
  if (cls !== "mtc" || !(s.motor in MOTORS)) s.motor = DEFAULT_SETUP.motor;
  const timing = Number(s.motorTiming);
  s.motorTiming = cls === "mtc" && !MOTORS[s.motor].fixed && Number.isFinite(timing) ? Math.min(60, Math.max(0, timing)) : DEFAULT_SETUP.motorTiming;
  return s;
}

/**
 * What a new touring car starts with, against DEFAULT_SETUP (Joe's, 26 Dec
 * 2026). The physics' numbers are measured from DEFAULT_SETUP, so that stays as
 * it is. Keep the same as TOURING_BASELINE in the game's car_setup.gd.
 */
const TOURING_BASELINE = {
  name: "Touring baseline",
  rear: { downstop: 5.5, rollCentre: 2 },
  frontAxle: "spool",
  fdr: 4.8,
  punch: 10,
  brakeStrength: 60,
  dragBrake: 0,
};

/** The setup a class starts with, and goes back to with the sheet's Baseline button. */
export const baselineFor = (cls: SpeedClass): CarSetup => forClass(frontDrive(cls) || isPan(cls) ? null : TOURING_BASELINE, cls);

/**
 * Whether a saved setup can be for that class. Those from before each class had
 * its own don't say, so they can be for any (with a spool, only the 4WD ones;
 * never the formula cars or the 1:5 one, whose settings are their own).
 */
export const suits = (saved: CarSetup, cls: SpeedClass) =>
  saved.car && saved.car in SETUP_CLASSES ? saved.car === cls : !isPan(cls) && (!frontDrive(cls) || saved.frontAxle !== "spool");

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
      const raw = store.getItem(`${CURRENT_KEY}-${cls}`) ?? (frontDrive(cls) || isPan(cls) ? null : store.getItem(CURRENT_KEY));
      return raw ? forClass(JSON.parse(raw), cls) : baselineFor(cls);
    } catch {
      return baselineFor(cls);
    }
  };
  return { beginner: load("beginner"), club: load("club"), modified: load("modified"), frontie: load("frontie"), mtc: load("mtc"), f1: load("f1"), classic: load("classic"), tc5: load("tc5") };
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
  classic?: DerivedSetup;
  tc5?: DerivedSetup;
  /**
   * The 1:5 car's. heavy: its weight against the touring car's, for how hard the
   * ground pushes back; high: its body's height, against the same; reach: how far
   * any of it is from its middle (m). engage: the revs (rpm) its clutch takes up
   * at, and grab, how hard. lsdOn, lsdOff: its limited slip diff, 0 open … 1
   * locked, pulling and slowing. brakeF, brakeR: its discs (m/s² each end).
   * downF, downR: what the air presses on each end (N at 1 m/s), and wingDrag.
   */
  petrol?: { heavy: number; high: number; reach: number; engage: number; grab: number; lsdOn: number; lsdOff: number; brakeF: number; brakeR: number; downF: number; downR: number; wingDrag: number };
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
  /** How much of the body's roll tips the tyres (degrees a degree). */
  rollCamberF: number;
  rollCamberR: number;
  /**
   * The F1 car's back axle: solid, in a pod that heaves on the centre spring
   * (kWheelR, cWheelR and droopR, half of it a wheel) and rolls against two side
   * springs, sideArm (m) out and sideGap (m) off touching (+ squeezed at rest).
   */
  pan: boolean;
  kSide: number;
  cSide: number;
  sideArm: number;
  sideGap: number;
  /** The Formula Classic's rubbing discs: how hard they hold it against rolling (N·m), whatever the speed of it. */
  rub: number;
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
 * bite and yaw: its tyres and how it settles, against the touring car's. For the
 * computer drivers, brake: the hardest they plan to (m/s²); pedal: and press.
 * Keep the same as CARS in the game's car_setup.gd.
 */
export const CARS: Record<CarId, { length: number; nose: number; narrower: number; wheel: number; tyre: number; long: number; wide: number; ahead: number; grip: number; bite: number; yaw: number; brake?: number; pedal?: number }> = {
  tc: { length: NOMINAL_LENGTH, nose: 0, narrower: 0, wheel: 0.032, tyre: TYRE_WIDTH, long: 1, wide: 1, ahead: 0, grip: 1, bite: 1, yaw: 1 },
  // The front-wheel drive cars carry the motor and gearbox in the nose.
  fwd: { length: NOMINAL_LENGTH, nose: 11, narrower: 0, wheel: 0.032, tyre: TYRE_WIDTH, long: 1, wide: 1, ahead: 0, grip: 1, bite: 1, yaw: 1 },
  mtc: { length: 0.225, nose: 11, narrower: 25, wheel: 0.0273, tyre: 0.0242, long: 0.88, wide: 0.91, ahead: 0.0215, grip: 0.94, bite: 0.92, yaw: 0.75 },
  // The F1 car: long and light, more weight over its fat driven rear tyres.
  f1: { length: 0.26, nose: -7, narrower: -2, wheel: 0.0315, tyre: 0.036, long: 1.08, wide: 1, ahead: 0.018, grip: 0.96, bite: 0.95, yaw: 1.1, brake: 5.5, pedal: 0.5 },
  // The Formula Classic: narrower tyres in front than behind, on a car a little heavier.
  classic: { length: NOMINAL_LENGTH, nose: -7, narrower: -4, wheel: 0.0303, tyre: 0.035, long: 1.06, wide: 1, ahead: 0.012, grip: 0.93, bite: 0.9, yaw: 1.05, brake: 5, pedal: 0.48 },
  // The 1:5 touring car: twice the size.
  tc5: { length: 0.52, nose: -3, narrower: 0, wheel: 0.0635, tyre: 0.064, long: 2.15, wide: 2.1, ahead: 0, grip: 0.78, bite: 0.9, yaw: 1, brake: 7, pedal: 0.7 },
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
// The F1 car. The kingpin springs hold nearly all its roll, so its front tyres
// lose most to leaning: they're the grippier for it. Its one brake is the
// motor, on the back wheels: full strength is more than they can hold.
const F1_GRIP = { front: 0.06, frontOn: -0.08, frontOff: -0.08, rear: 0.06, rearOn: 0.05, rearOff: 0.08 };
const F1_MASS = 1.1; // kg (BODIES in carPhysics.ts)
const SPRINGS = { soft: 0, medium: 1, hard: 2 } as const;
const F1_BRAKES = 20; // m/s², at 100%
// The Formula Classic: the same kind of car, a little looser and lazier.
const CLASSIC_GRIP = { front: 0.05, frontOn: -0.1, frontOff: -0.07, rear: 0.06, rearOn: 0.03, rearOff: 0.07 };
const CLASSIC_MASS = 1.2; // kg (BODIES in carPhysics.ts)

export function deriveSetup(setup: CarSetup): DerivedSetup {
  return { ...derive(setup, "tc"), fwd: derive(setup, "fwd"), mtc: derive(setup, "mtc"), f1: derivePan(setup), classic: deriveClassic(setup), tc5: deriveTc5(setup) };
}

function derive(setup: CarSetup, car: CarId): DerivedSetup {
  const fwd = car === "fwd" || car === "mtc";
  const own = fwd ? FWD_GRIP : null;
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
  const frontLock = s.frontAxle === "spool" && !fwd ? 1 : diffLock(s.frontDiffOil);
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
  const motor = car === "mtc" ? motorOf(s.motor, s.motorTiming) : { revs: 1, pull: 1 };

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
    brakeDecel: 12 * (s.brakeStrength / 100),
    dragDecel: 12 * (s.dragBrake / 100),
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
    rollCamberF: 0.7,
    rollCamberR: 0.7,
    pan: false,
    kSide: 0,
    cSide: 0,
    sideArm: 0.05,
    sideGap: 0,
    rub: 0,
  };
}

/** Damper oil against the baseline's: 1 is twice as thick. */
const thicker = (oil: number, base: number) => Math.log(Math.max(100, oil) / base) / Math.log(2);

/**
 * The F1 car: a flat chassis with no wishbones. Each front wheel slides up its
 * kingpin on a small spring. The back axle is solid, in a pod with the motor: a
 * centre spring and damper tube hold it as the car squats and dives, and two
 * side springs and tubes as it rolls. So its rear tyres stay flat on the ground,
 * with no camber or toe to set, and there are no anti-roll bars.
 * Keep the same as _derive_pan in the game's car_setup.gd.
 */
function derivePan(setup: CarSetup): DerivedSetup {
  const clampGrip = (v: number) => Math.min(1.25, Math.max(0.75, 1 + v));
  const size = CARS.f1;
  const d = DEFAULT_SETUP.pan;
  const s = { ...d, ...(setup.pan ?? {}) };

  // --- Physical core -------------------------------------------------------
  const nominal = size.length;
  const longer = s.wheelbase / 1000 - nominal; // (the front end moves)
  const ride = (s.frontRide + s.rearRide) / 2;
  const pan = true;
  const a = nominal * (1 - s.balance / 100) + longer;
  const b = nominal * s.balance / 100;
  const L = a + b;
  const h = 0.0165 + ride / 1000;
  const tf = s.frontWidth / 1000 - size.tyre;
  const tr = s.rearWidth / 1000 - size.tyre;
  const hrf = 0.002; // (wheels that slide straight up and down: near the ground)
  const hrr = 0.005 + s.podPivot / 1000 + (s.rearRide - 5) / 1000;
  const shift = nominal * (50 - s.balance) / 100;
  const wheel = size.wheel;
  const tyre = size.tyre;
  const long = size.long;
  const wide = size.wide;
  const ahead = size.ahead;
  const rideF = s.frontRide / 1000;
  const rideR = s.rearRide / 1000;
  const kWheelF = 1000 * s.kingpinSpring;
  const kWheelR = 360 * s.centreSpring; // (it's a little ahead of the axle; half each)
  const cWheelF = 14 * Math.sqrt(s.kingpinOil / 30000);
  const cWheelR = 13 * Math.sqrt(s.centreOil / 30000);
  const kSide = 1000 * s.sideSpring;
  const cSide = 0.05 * Math.sqrt(s.sideOil / 12000);
  const sideGap = s.sidePreload / 1000;
  // The springs only push: past where they go slack there's no more droop.
  const weight = F1_MASS * 9.81 / L / 2;
  const droopF = Math.min(Math.max(0.2, s.frontDroop) / 1000, 0.98 * weight * b / kWheelF);
  const droopR = Math.min(Math.max(0.2, s.rearDroop) / 1000, 0.98 * weight * a / kWheelR);
  const rollCamberF = 1;
  const rollCamberR = 0;
  const antiDiveFactor = 1 - 0.1 * s.podAngle;
  const camberF = s.frontCamber;
  const camberR = 0;
  const caster = s.kingpinCaster;

  // --- Handling modifiers (fractions, relative to the default setup) ------
  let fMid = 0;
  let fOn = 0;
  let fOff = 0;
  let rMid = 0;
  let rOn = 0;
  let rOff = 0;
  let response = 0;
  let yaw = 0;
  const dRide = ride - (d.frontRide + d.rearRide) / 2;
  response -= 0.04 * dRide;
  fMid -= 0.02 * dRide;
  rMid -= 0.02 * dRide;
  const dRake = s.rearRide - s.frontRide - (d.rearRide - d.frontRide);
  fMid += 0.02 * dRake;
  rOn -= 0.02 * dRake;
  const dDroopF = s.frontDroop - d.frontDroop;
  fOn += 0.02 * dDroopF;
  response -= 0.03 * dDroopF;
  const dDroopR = s.rearDroop - d.rearDroop;
  rMid += 0.01 * dDroopR;
  rOff += 0.025 * dDroopR;
  response += 0.12 * (s.kingpinSpring - d.kingpinSpring);
  const dKingpin = thicker(s.kingpinOil, d.kingpinOil);
  response -= 0.06 * dKingpin;
  yaw += 0.08 * dKingpin;
  const dCentre = s.centreSpring - d.centreSpring;
  response -= 0.08 * dCentre;
  rMid -= 0.015 * dCentre;
  rOff += 0.015 * thicker(s.centreOil, d.centreOil);
  const dSide = thicker(s.sideOil, d.sideOil);
  rOff += 0.025 * dSide;
  rMid -= 0.01 * dSide;
  fMid -= 0.03 * (s.frontCamber - d.frontCamber);
  const dCaster = s.kingpinCaster - d.kingpinCaster;
  fMid += 0.006 * dCaster;
  fOff -= 0.01 * dCaster;
  yaw += 0.03 * dCaster;
  const dToe = s.frontToe - d.frontToe;
  fOff -= 0.03 * dToe;
  response -= 0.06 * dToe;
  yaw += 0.08 * dToe;
  const dFront = s.frontWidth - d.frontWidth;
  fMid -= 0.012 * dFront;
  response -= 0.02 * dFront;
  rMid += 0.01 * (s.rearWidth - d.rearWidth);
  rMid -= 0.012 * (s.podPivot - d.podPivot);
  fOn += 0.02 * s.podAngle;
  rOn -= 0.01 * s.podAngle;
  rMid += 0.012 * (s.rearWing === "low" ? -1 : s.rearWing === "high" ? 1 : 0);
  response -= 0.03 * (s.wheelbase - d.wheelbase);
  yaw += 0.04 * (s.wheelbase - d.wheelbase);
  const locked = s.axleDiff >= 1000000;
  const rearLock = locked ? 1 : diffLock(s.axleDiff);
  const dLock = rearLock - diffLock(d.axleDiff);
  rOff += 0.08 * dLock;
  rOn += 0.04 * dLock;
  fMid -= 0.05 * dLock;
  yaw += 0.3 * dLock;

  const mu = 2.5 * TRACK_GRIP[setup.trackGrip] * size.grip;
  const gripF = { mid: clampGrip(F1_GRIP.front + fMid) * TYRE_GRIP[s.frontTyre], on: F1_GRIP.frontOn + fOn, off: F1_GRIP.frontOff + fOff };
  const gripR = { mid: clampGrip(F1_GRIP.rear + rMid) * TYRE_GRIP[s.rearTyre], on: F1_GRIP.rearOn + rOn, off: F1_GRIP.rearOff + rOff };
  const cornerF = 112 * Math.min(1.4, Math.max(0.65, 1 + response)) * size.bite;
  const cornerR = 100 * size.bite;
  const yawDamping = 0.012 * Math.min(3, Math.max(0.2, 1 + yaw)) * size.yaw;
  const speedFactor = d.ratio / s.ratio;
  const motor = motorOf("21.5T", s.timing);
  const maxSpeedFactor = speedFactor * motor.revs;
  const driveFactor = motor.pull / speedFactor;
  const punchRate = 2 + setup.punch * 1.6;
  const brakeDecel = F1_BRAKES * s.rearBrake / 100;
  const dragDecel = 12 * s.rearDrag / 100;
  const steerRate = setup.steeringRate / 100;
  return {
    pan, a, b, L, h, tf, tr, hrf, hrr, shift, wheel, tyre, long, wide, ahead, rideF, rideR, kWheelF, kWheelR, cWheelF, cWheelR, kSide, cSide, sideGap, droopF, droopR, rollCamberF, rollCamberR, antiDiveFactor, camberF, camberR, caster, rearLock, mu, gripF, gripR, cornerF, cornerR, yawDamping, maxSpeedFactor, driveFactor, punchRate, brakeDecel, dragDecel, steerRate,
    sideArm: 0.05,
    // What it hasn't got.
    rub: 0,
    kRollF: 0, kRollR: 0, cRollF: 0, cRollR: 0, kPitch: 0, cPitch: 0, pitchUpMax: 0, pitchDownMax: 0, frontLock: 0, rearBrakeGrip: 0, toeDrag: 0, kBarF: 0, kBarR: 0,
  };
}

const TC5_GRIP = { front: 0, frontOn: -0.08, frontOff: -0.03, rear: 0.05, rearOn: 0.04, rearOff: 0.06 };
const TC5_BRAKES = 22; // m/s², both ends together, at 100%
const TC5_MASS = 10.5; // kg (BODIES in carPhysics.ts)
/** The 1:5 car's two pairs of gears, engine to wheels. */
const tc5Ratio = (s: Tc5Settings) => ((63 / s.firstGear) * 72) / s.secondGear;

/**
 * The 1:5 touring car: wishbones all round like the 1:10 one, but about 10.5 kg,
 * with a petrol engine and centrifugal clutch, two pairs of gears and a limited
 * slip diff driving the back wheels, and a hydraulic disc brake on every wheel.
 * Keep the same as _derive_tc5 in the game's car_setup.gd.
 */
function deriveTc5(setup: CarSetup): DerivedSetup {
  const clampGrip = (v: number) => Math.min(1.25, Math.max(0.75, 1 + v));
  const size = CARS.tc5;
  const d = DEFAULT_SETUP.tc5;
  const s = { ...d, ...(setup.tc5 ?? {}) };

  // --- Physical core -------------------------------------------------------
  const mass = TC5_MASS;
  const ride = (s.rideFront + s.rideRear) / 2;
  const heavy = mass / 1.3;
  const L = s.longBase / 1000; // (each end moves half of it)
  // Brass weights (g) go on the plate just behind the front wheels and just ahead of the back ones.
  const front = 50 + size.nose + ((s.ballastFront - s.ballastRear) / 1000 / mass) * 35;
  const placeF = SHOCK_POSITION_RATE[s.shockFront];
  const placeR = SHOCK_POSITION_RATE[s.shockRear];
  // The air: the body's lip at the front, the wing at the back.
  const wing = s.wingAngle === "low" ? 0.55 : s.wingAngle === "high" ? 1.5 : 1;

  // --- Handling modifiers (fractions, relative to the default setup) ------
  const dRide = ride - 8;
  const dRake = s.rideRear - s.rideFront;
  const dDroopF = s.droopFront - d.droopFront;
  const dDroopR = s.droopRear - d.droopRear;
  const dSpringF = s.springFront - d.springFront;
  const dSpringR = s.springRear - d.springRear;
  const dOilF = thicker(s.oilFront, d.oilFront);
  const dOilR = thicker(s.oilRear, d.oilRear);
  const dToeF = s.toeFront - d.toeFront;
  const dToeR = s.toeRear - d.toeRear;
  const dCaster = s.casterFront - d.casterFront;
  const dLong = (s.longBase - d.longBase) / 10;
  const fMid = -0.008 * dRide + 0.008 * dRake - 0.012 * dOilF + 0.004 * dCaster;
  const fOn = 0.008 * dDroopF + 0.015 * dSpringF;
  const fOff = -0.008 * dDroopF - 0.02 * dToeF - 0.008 * dCaster;
  const rMid = -0.008 * dRide - 0.012 * dOilR + 0.02 * dToeR;
  const rOn = -0.01 * dRake - 0.008 * dDroopR - 0.01 * dSpringR;
  const rOff = -0.008 * dDroopR;
  const response = -0.02 * dRide + 0.04 * dSpringF + 0.01 * dSpringR - 0.01 * dDroopF + 0.04 * dOilF - 0.05 * dToeF - 0.03 * dLong;
  const yaw = 0.08 * (dOilF + dOilR) + 0.06 * dToeF + 0.05 * dToeR + 0.03 * dCaster + 0.06 * dLong;

  // --- Engine, clutch, diff and brakes ------------------------------------
  const speedFactor = tc5Ratio(d) / tc5Ratio(s);
  const aluminium = s.clutchShoes === "aluminium";
  const pads = s.diffPads === "wet" ? 0.12 : s.diffPads === "low" ? 0.35 : s.diffPads === "high" ? 0.8 : 0.55;
  // (the ramp decides how hard the pads are squeezed; the wet ones are for the gentlest)
  const lsdOn = Math.min(0.95, pads * (0.7 + 0.15 * s.diffRamp));
  const stop = (TC5_BRAKES * s.discBrake) / 100;
  const brakeF = (stop * s.brakeBias) / 100;
  return {
    petrol: { heavy, high: 2.2, reach: 0.55, engage: s.clutchSpring === "low" ? 10000 : s.clutchSpring === "high" ? 13500 : 12000, grab: aluminium ? 1 : 0.86,
      lsdOn, lsdOff: 0.6 * lsdOn, brakeF, brakeR: stop - brakeF, downF: 0.011, downR: 0.022 * wing, wingDrag: 0.006 * (wing - 1) },
    L, a: L * (1 - front / 100), b: (L * front) / 100, shift: (L * (50 - front)) / 100,
    h: 0.037 + ride / 1000 - ((s.ballastFront + s.ballastRear) / 1000 / mass) * 0.03,
    tf: 0.33, tr: 0.322,
    hrf: 0.01 + 0.004 * s.rollFront + (s.rideFront - 8) / 1000,
    hrr: 0.014 + 0.004 * s.rollRear + (s.rideRear - 8) / 1000,
    wheel: size.wheel, tyre: size.tyre, long: size.long, wide: size.wide, ahead: size.ahead,
    rideF: s.rideFront / 1000, rideR: s.rideRear / 1000, droopF: s.droopFront / 1000, droopR: s.droopRear / 1000,
    kWheelF: 265 * s.springFront * placeF, kWheelR: 265 * s.springRear * placeR,
    cWheelF: ((75 * s.oilFront) / 500) * placeF, cWheelR: ((75 * s.oilRear) / 450) * placeR,
    kBarF: 0.045 * Math.pow(s.barFront, 4), kBarR: 0.045 * Math.pow(s.barRear, 4),
    rollCamberF: 0.7, rollCamberR: 0.6, camberF: s.camberFront, camberR: s.camberRear, caster: s.casterFront,
    mu: 2.5 * TRACK_GRIP[setup.trackGrip] * size.grip,
    gripF: { mid: clampGrip(TC5_GRIP.front + fMid) * TYRE_GRIP[s.tyreFront], on: TC5_GRIP.frontOn + fOn, off: TC5_GRIP.frontOff + fOff },
    gripR: { mid: clampGrip(TC5_GRIP.rear + rMid) * TYRE_GRIP[s.tyreRear], on: TC5_GRIP.rearOn + rOn, off: TC5_GRIP.rearOff + rOff },
    cornerF: 112 * heavy * Math.min(1.4, Math.max(0.65, 1 + response)) * size.bite,
    cornerR: 112 * heavy * size.bite,
    yawDamping: 0.4 * Math.min(3, Math.max(0.2, 1 + yaw)) * size.yaw,
    toeDrag: 0.15 * Math.max(0, s.toeRear),
    maxSpeedFactor: speedFactor,
    driveFactor: 1 / speedFactor,
    punchRate: aluminium ? 14 : 7,
    rearLock: lsdOn,
    brakeDecel: stop,
    dragDecel: 0,
    steerRate: setup.steeringRate / 100,
    // What it hasn't got.
    pan: false, kSide: 0, cSide: 0, sideArm: 0.05, sideGap: 0, rub: 0, antiDiveFactor: 1,
    kRollF: 0, kRollR: 0, cRollF: 0, cRollR: 0, kPitch: 0, cPitch: 0, pitchUpMax: 0, pitchDownMax: 0, frontLock: 0, rearBrakeGrip: 0,
  };
}

export const DEFAULT_DERIVED = deriveSetup(DEFAULT_SETUP);

import type { CarId, SpeedClass } from "./carPhysics";

/**
 * The Formula Classic: like the F1 car, each front wheel slides on its kingpin on
 * a small spring, and the motor and solid back axle share a pod. But the pod is on
 * a springy plate, which twists as the car leans; one shock takes the squat and
 * dive; and two discs rubbing together, not oil, slow the roll.
 * Keep the same as _derive_classic in the game's car_setup.gd.
 */
function deriveClassic(setup: CarSetup): DerivedSetup {
  const clampGrip = (v: number) => Math.min(1.25, Math.max(0.75, 1 + v));
  const size = CARS.classic;
  const d = DEFAULT_SETUP.classic;
  const s = { ...d, ...(setup.classic ?? {}) };
  const coil = SPRINGS[s.coilSpring] ?? 1;
  const shock = SPRINGS[s.shockSpring] ?? 1;
  const grease = SPRINGS[s.discGrease] ?? 1;
  const nut = s.discNut === "loose" ? 0 : s.discNut === "tight" ? 2 : 1;
  const plate = s.tPlate === "soft" ? 0 : s.tPlate === "stiff" ? 2 : 1;
  const deck = s.topDeck === "glass" ? 1 : s.topDeck === "carbon" ? 2 : 0;
  const rubber = s.tyreKind === "rubber";

  // --- Physical core -------------------------------------------------------
  const front = 50 + size.nose; // % of the weight
  const L = size.length;
  const a = L * (1 - front / 100);
  const b = L * front / 100;
  const rearRide = 5.5 + s.axleHeight;
  const ride = (s.coilRide + rearRide) / 2;
  const h = 0.0175 + ride / 1000;
  const tf = 0.161; // (190 mm wide on 29 mm tyres)
  const tr = 0.154; // (194 mm wide on 40 mm ones)
  const hrf = 0.002;
  const hrr = 0.006 + s.axleHeight / 1000;
  const shift = L * (50 - front) / 100;
  const rideF = s.coilRide / 1000;
  const rideR = rearRide / 1000;
  const kWheelF = [900, 1200, 1600][coil];
  const kWheelR = [420, 540, 690][shock] + [30, 70, 130][plate]; // (the plate bends too; half each)
  const cWheelF = 11;
  const cWheelR = 12 * Math.sqrt(s.shockOil / 400);
  // The plate's twist, both ways: slacker screws let it lean further.
  const kSide = [260, 380, 540][plate] * (1.5 / (1 + s.rollScrew)) * [1, 1.12, 1.25][deck];
  const cSide = 0.012;
  const sideGap = 0.05; // (always touching)
  const rub = [0.012, 0.03, 0.05][nut] * [0.7, 1, 1.35][grease];
  const weight = CLASSIC_MASS * 9.81 / L / 2;
  const droopF = Math.min(0.001, 0.98 * weight * b / kWheelF);
  const droopR = Math.min((1.6 - 0.3 * s.shockPreload) / 1000, 0.98 * weight * a / kWheelR);

  // --- Handling modifiers (fractions, relative to the default setup) ------
  const dCoil = coil - 1;
  const dRide = ride - 5.25;
  const dRake = rearRide - s.coilRide - 0.5;
  const dScrew = s.rollScrew - d.rollScrew;
  const dPlate = plate - 1;
  const dRub = nut - 1 + (grease - 1) * 0.6;
  const dShock = shock - 1;
  const dLoad = s.shockPreload - d.shockPreload;
  const dOil = thicker(s.shockOil, d.shockOil);
  const dToe = s.coilToe - d.coilToe;
  const dDiff = s.ballDiff - d.ballDiff;
  const slip = Math.max(0, 3 - s.ballDiff); // (too loose)
  const fMid = -0.015 * dRide + 0.012 * dRake - 0.015 * dCoil - 0.012 * deck - 0.006 * dDiff;
  const fOn = -0.006 * deck;
  const fOff = -0.03 * dToe;
  const rMid = -0.015 * dRide + 0.012 * dScrew - 0.012 * dPlate - 0.008 * dRub + 0.004 * deck - 0.01 * dShock;
  const rOn = -0.012 * dRake - 0.012 * dShock - 0.004 * dDiff;
  const rOff = 0.02 * dRub + 0.02 * dOil - 0.012 * dLoad + 0.01 * dDiff;
  const response = -0.04 * dRide + 0.06 * dCoil - 0.05 * dRub - 0.04 * dShock + 0.02 * dLoad - 0.06 * dToe + 0.04 * dPlate - 0.04 * dScrew + 0.03 * deck + (rubber ? 0.1 : 0);
  const yaw = 0.1 * dRub + 0.08 * dToe + 0.05 * dDiff + 0.05 * deck;
  const rearLock = Math.min(0.9, 0.1 + 0.09 * s.ballDiff);

  const mu = 2.5 * TRACK_GRIP[setup.trackGrip] * size.grip * (rubber ? 0.91 : 1);
  const speedFactor = s.pinion / d.pinion;
  return {
    pan: true, a, b, L, h, tf, tr, hrf, hrr, shift, wheel: size.wheel, tyre: size.tyre, long: size.long, wide: size.wide, ahead: size.ahead, rideF, rideR,
    kWheelF, kWheelR, cWheelF, cWheelR, kSide, cSide, sideArm: 0.05, sideGap, rub, droopF, droopR, rollCamberF: 1, rollCamberR: 0, antiDiveFactor: 1,
    camberF: -1.5, camberR: 0, caster: 4, rearLock, mu,
    gripF: { mid: clampGrip(CLASSIC_GRIP.front + fMid) * TYRE_GRIP[s.frontFoam], on: CLASSIC_GRIP.frontOn + fOn, off: CLASSIC_GRIP.frontOff + fOff },
    gripR: { mid: clampGrip(CLASSIC_GRIP.rear + rMid) * TYRE_GRIP[s.rearFoam], on: CLASSIC_GRIP.rearOn + rOn, off: CLASSIC_GRIP.rearOff + rOff },
    cornerF: 108 * Math.min(1.4, Math.max(0.65, 1 + response)) * size.bite,
    cornerR: 100 * size.bite,
    yawDamping: 0.012 * Math.min(3, Math.max(0.2, 1 + yaw)) * size.yaw,
    maxSpeedFactor: speedFactor,
    driveFactor: (1 - 0.06 * slip) / speedFactor,
    punchRate: 2 + setup.punch * 1.6,
    brakeDecel: F1_BRAKES * s.classicBrake / 100,
    dragDecel: 12 * s.classicDrag / 100,
    steerRate: setup.steeringRate / 100,
    // What it hasn't got.
    kRollF: 0, kRollR: 0, cRollF: 0, cRollR: 0, kPitch: 0, cPitch: 0, pitchUpMax: 0, pitchDownMax: 0, frontLock: 0, rearBrakeGrip: 0, toeDrag: 0, kBarF: 0, kBarR: 0,
  };
}
