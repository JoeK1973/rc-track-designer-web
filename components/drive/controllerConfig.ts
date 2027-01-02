// Mapping and calibration for USB controllers (RC transmitter dongles, wheels,
// pedals, joysticks, gamepads). Any control is addressed as an index into a
// single "channel" list: the gamepad's axes first, then its buttons' analogue
// values. That way a throttle can be an axis on one device and an analogue
// trigger button on another.

export type SteerCalibration = {
  channel: number;
  centre: number;
  left: number;
  right: number;
};

/** A one-way control: 0 at rest, 1 at full travel. */
export type OneWayCalibration = {
  channel: number;
  rest: number;
  full: number;
};

export type ControllerBinding = {
  /** The browser's id string for the device, used as the storage key. */
  id: string;
  name: string;
  steer: SteerCalibration;
  throttle: OneWayCalibration;
  brake: OneWayCalibration | null;
  /** Button indices (into gamepad.buttons). */
  resetButton: number | null;
  cameraButton: number | null;
  steerDeadzone: number;
  /** ... and the throttle and brake's (missing: THROTTLE_DEADZONE). */
  throttleDeadzone?: number;
  invertSteer: boolean;
};

export type BindingMap = Record<string, ControllerBinding>;

const STORAGE_KEY = "rc-sim-controller-bindings";

export function loadBindings(): BindingMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as BindingMap) : {};
  } catch {
    return {};
  }
}

export function saveBindings(bindings: BindingMap) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings));
  } catch {
    /* storage unavailable (private mode) – mapping lasts for this visit only */
  }
}

/** All analogue channels of a gamepad: axes, then button values. */
export function readChannels(pad: Gamepad): number[] {
  return [...pad.axes, ...pad.buttons.map((button) => button.value)];
}

export function channelLabel(pad: Pick<Gamepad, "axes">, channel: number) {
  return channel < pad.axes.length ? `Axis ${channel}` : `Button ${channel - pad.axes.length}`;
}

/** Friendly device name from the browser's id string. */
export function deviceName(id: string) {
  const cleaned = id
    .replace(/\(.*?Vendor:.*?\)/i, "")
    .replace(/\(STANDARD GAMEPAD.*?\)/i, "")
    .replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, "")
    .trim();
  return cleaned || id;
}

const clamp = (value: number, lo: number, hi: number) => (value < lo ? lo : value > hi ? hi : value);

function applyDeadzone(value: number, deadzone: number) {
  const magnitude = Math.abs(value);
  if (magnitude <= deadzone) return 0;
  return Math.sign(value) * ((magnitude - deadzone) / (1 - deadzone));
}

export function steerValue(channels: number[], cal: SteerCalibration, deadzone: number, invert: boolean) {
  const v = channels[cal.channel] ?? cal.centre;
  const toRight = cal.right - cal.centre;
  const toLeft = cal.left - cal.centre;
  const offset = v - cal.centre;
  let s = 0;
  if (Math.abs(toRight) > 1e-3 && Math.sign(offset) === Math.sign(toRight)) {
    s = offset / toRight;
  } else if (Math.abs(toLeft) > 1e-3) {
    s = -offset / toLeft;
  }
  s = applyDeadzone(clamp(s, -1, 1), deadzone);
  return invert ? -s : s;
}

/** How far the throttle and brake move before they do anything, unless it's been set. */
export const THROTTLE_DEADZONE = 0.04;

export function oneWayValue(channels: number[], cal: OneWayCalibration | null, deadzone = THROTTLE_DEADZONE) {
  if (!cal) return 0;
  const v = channels[cal.channel] ?? cal.rest;
  const span = cal.full - cal.rest;
  if (Math.abs(span) < 1e-3) return 0;
  return applyDeadzone(clamp((v - cal.rest) / span, 0, 1), deadzone);
}

export type BoundInput = {
  steer: number;
  throttle: number;
  brake: number;
  reset: boolean;
  camera: boolean;
};

export function readBoundInput(pad: Gamepad, binding: ControllerBinding): BoundInput {
  const channels = readChannels(pad);
  return {
    steer: steerValue(channels, binding.steer, binding.steerDeadzone, binding.invertSteer),
    throttle: oneWayValue(channels, binding.throttle, binding.throttleDeadzone),
    brake: oneWayValue(channels, binding.brake, binding.throttleDeadzone),
    reset: binding.resetButton !== null && !!pad.buttons[binding.resetButton]?.pressed,
    camera: binding.cameraButton !== null && !!pad.buttons[binding.cameraButton]?.pressed,
  };
}

/**
 * Moves the ends of a calibration out to a reading beyond them (the test page
 * does this), so the furthest a control ever goes is its full travel.
 */
export function widenSteer(channels: number[], cal: SteerCalibration): SteerCalibration {
  const v = channels[cal.channel] ?? cal.centre;
  const offset = v - cal.centre;
  const beyond = (end: number) =>
    Math.sign(offset) === Math.sign(end - cal.centre) && Math.abs(offset) > Math.abs(end - cal.centre);
  if (beyond(cal.left)) return { ...cal, left: v };
  if (beyond(cal.right)) return { ...cal, right: v };
  return cal;
}

export function widenOneWay<T extends OneWayCalibration | null | undefined>(channels: number[], cal: T): T {
  if (!cal) return cal;
  const v = channels[cal.channel] ?? cal.rest;
  const offset = v - cal.rest;
  const span = cal.full - cal.rest;
  return Math.sign(offset) === Math.sign(span) && Math.abs(offset) > Math.abs(span) ? { ...cal, full: v } : cal;
}

/**
 * The other way on a control already measured must be at least this part of
 * it, not just the spring swinging past the middle.
 */
const OTHER_WAY = 0.2;

/** Whether the detector may listen to a channel on this step. */
export function listens(
  step: "left" | "right" | "throttle" | "brake",
  draft: { left?: OneWayCalibration; throttle?: OneWayCalibration },
  channel: number,
  offset: number
): boolean {
  const { left, throttle } = draft;
  if (step === "left" || !left) return true;
  if (step === "right") {
    return channel === left.channel && Math.abs(offset) > OTHER_WAY * Math.abs(left.full - left.rest);
  }
  if (channel === left.channel) return false;
  if (step === "brake" && throttle && channel === throttle.channel) {
    // Same channel as throttle is fine (RC trigger), but only the other direction.
    const span = throttle.full - throttle.rest;
    return Math.sign(offset) !== Math.sign(span) && Math.abs(offset) > OTHER_WAY * Math.abs(span);
  }
  return true;
}

/** Less movement than this is only a reading's jitter. */
const LEAST = 0.06;
/** A movement this big is certainly meant. */
const PLAIN = 0.35;
/** Seconds back at rest before a movement counts; a small one waits, in case it was only a knock. */
const REST_PLAIN = 0.2;
const REST_SMALL = 0.8;

/**
 * Watches for "move a control fully, then let go". Feed it channel readings
 * each frame; it returns the result once the control has returned to rest.
 * However little the control moves, the most it reaches counts as full: some
 * transmitters only use a small part of the range. The game's twin is in
 * controller_config.gd (keep the same).
 */
export class MovementDetector {
  private readonly baseline: number[];
  private peakChannel = -1;
  private peakOffset = 0;
  private rested = 0;

  constructor(
    baseline: number[],
    private readonly allowed: (channel: number, offset: number) => boolean
  ) {
    this.baseline = [...baseline];
  }

  /** Where the control is now, as a part (0..1) of the most seen. */
  progress = 0;

  /** delta: seconds since the last reading. */
  update(channels: number[], delta: number): { channel: number; rest: number; full: number } | null {
    let bestChannel = -1;
    let bestOffset = 0;
    for (let i = 0; i < channels.length; i += 1) {
      const offset = channels[i] - (this.baseline[i] ?? 0);
      if (Math.abs(offset) > Math.abs(bestOffset) && this.allowed(i, offset)) {
        bestChannel = i;
        bestOffset = offset;
      }
    }

    if (bestChannel >= 0 && Math.abs(bestOffset) > Math.abs(this.peakOffset)) {
      // Another control, or this one the other way, must go clearly further.
      const same = bestChannel === this.peakChannel && Math.sign(bestOffset) === Math.sign(this.peakOffset);
      if (this.peakChannel === -1 || same || Math.abs(bestOffset) > Math.abs(this.peakOffset) * 1.5) {
        this.peakChannel = bestChannel;
        this.peakOffset = bestOffset;
      }
    }
    if (this.peakChannel >= 0) {
      const offset = channels[this.peakChannel] - (this.baseline[this.peakChannel] ?? 0);
      if (Math.sign(offset) === Math.sign(this.peakOffset) && Math.abs(offset) > Math.abs(this.peakOffset)) {
        this.peakOffset = offset;
      }
    }

    if (this.peakChannel < 0 || Math.abs(this.peakOffset) < LEAST) {
      this.progress = 0;
      return null;
    }
    const rest = this.baseline[this.peakChannel] ?? 0;
    const current = channels[this.peakChannel] - rest;
    this.progress = clamp(current / this.peakOffset, 0, 1);
    if (Math.abs(current) > Math.abs(this.peakOffset) * 0.3) {
      this.rested = 0;
      return null; // still held
    }
    this.rested += delta;
    if (this.rested < (Math.abs(this.peakOffset) >= PLAIN ? REST_PLAIN : REST_SMALL)) return null;

    return { channel: this.peakChannel, rest, full: rest + this.peakOffset };
  }
}

/** Watches for a button press-and-release. */
export class ButtonDetector {
  private pressed = -1;
  constructor(private readonly initiallyPressed: boolean[], private readonly excluded: Set<number>) {}

  update(pad: Gamepad): number | null {
    if (this.pressed === -1) {
      pad.buttons.forEach((button, i) => {
        if (this.pressed === -1 && button.pressed && !this.initiallyPressed[i] && !this.excluded.has(i)) {
          this.pressed = i;
        }
      });
      return null;
    }
    return pad.buttons[this.pressed]?.pressed ? null : this.pressed;
  }
}
