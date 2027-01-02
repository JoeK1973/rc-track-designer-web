"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./TrackDriveSim.module.css";
import {
  ButtonDetector,
  MovementDetector,
  THROTTLE_DEADZONE,
  channelLabel,
  deviceName,
  listens,
  oneWayValue,
  readChannels,
  steerValue,
  widenOneWay,
  widenSteer,
  type BindingMap,
  type ControllerBinding,
  type OneWayCalibration,
  type SteerCalibration,
} from "./controllerConfig";

type Step = "pick" | "left" | "right" | "throttle" | "brake" | "reset" | "camera" | "test";

type Draft = {
  id: string;
  /** Every channel's value with all controls at rest, taken when setup starts. */
  rest?: number[];
  left?: { channel: number; rest: number; full: number };
  steer?: SteerCalibration;
  throttle?: OneWayCalibration;
  brake?: OneWayCalibration | null;
  resetButton?: number | null;
  cameraButton?: number | null;
};

const STEP_TEXT: Record<Exclude<Step, "pick" | "test">, { title: string; body: string; skippable: boolean }> = {
  left: {
    title: "Steering: full left",
    body: "Turn the steering fully LEFT, then let it go back to centre. The furthest it goes counts as full. (Keep your hands off the controls until you've read each step.)",
    skippable: false,
  },
  right: {
    title: "Steering: full right",
    body: "Now turn the steering fully RIGHT, then let it go back to centre.",
    skippable: false,
  },
  throttle: {
    title: "Throttle",
    body: "Pull the throttle (or press the accelerator) fully, then let go.",
    skippable: false,
  },
  brake: {
    title: "Brake",
    body: "Push the trigger forward for brake (or press the brake pedal) fully, then let go. Skip if your controller has no brake.",
    skippable: true,
  },
  reset: {
    title: "Reset button (optional)",
    body: "Press and release the button you want for resetting the car.",
    skippable: true,
  },
  camera: {
    title: "Camera button (optional)",
    body: "Press and release the button you want for changing camera.",
    skippable: true,
  },
};

const ORDER: Step[] = ["left", "right", "throttle", "brake", "reset", "camera", "test"];

function connectedPads(): Gamepad[] {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return [];
  return Array.from(navigator.getGamepads()).filter((pad): pad is Gamepad => !!pad && pad.connected);
}

export default function ControllerSetup({
  bindings,
  onChange,
  onClose,
}: {
  bindings: BindingMap;
  onChange: (next: BindingMap) => void;
  onClose: () => void;
}) {
  const [pads, setPads] = useState<Array<{ id: string; standard: boolean }>>([]);
  const [step, setStep] = useState<Step>("pick");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [live, setLive] = useState({ steer: 0, throttle: 0, brake: 0 });
  const [invertSteer, setInvertSteer] = useState(false);
  const [deadzone, setDeadzone] = useState(0.03);
  const [throttleDeadzone, setThrottleDeadzone] = useState(THROTTLE_DEADZONE);

  const draftRef = useRef<Draft | null>(null);
  const stepRef = useRef<Step>("pick");
  const detectorRef = useRef<MovementDetector | ButtonDetector | null>(null);
  const settingsRef = useRef({ invertSteer, deadzone, throttleDeadzone });
  settingsRef.current = { invertSteer, deadzone, throttleDeadzone };

  const beginStep = (next: Step, nextDraft: Draft) => {
    draftRef.current = nextDraft;
    setDraft(nextDraft);
    stepRef.current = next;
    setStep(next);
    setProgress(0);
    detectorRef.current = null; // created on the next frame from a fresh baseline
  };

  const advance = (current: Step, nextDraft: Draft) => {
    const index = ORDER.indexOf(current);
    beginStep(ORDER[index + 1] ?? "test", nextDraft);
  };

  // Poll the controllers every frame while this panel is open.
  useEffect(() => {
    let frame = 0;
    let lastPadsKey = "";
    let last = performance.now();

    const tick = () => {
      const now = performance.now();
      const delta = Math.min((now - last) / 1000, 0.1);
      last = now;
      frame = requestAnimationFrame(tick);
      const all = connectedPads();
      const key = all.map((pad) => pad.id).join("|");
      if (key !== lastPadsKey) {
        lastPadsKey = key;
        setPads(all.map((pad) => ({ id: pad.id, standard: pad.mapping === "standard" })));
      }

      const current = stepRef.current;
      const working = draftRef.current;
      if (current === "pick" || !working) return;
      const pad = all.find((candidate) => candidate.id === working.id);
      if (!pad) return;
      const channels = readChannels(pad);

      if (!working.rest) {
        // Snapshot taken the moment "Set up" is clicked, with hands off the controls.
        const withRest = { ...working, rest: channels };
        draftRef.current = withRest;
        setDraft(withRest);
        return;
      }

      if (current === "test") {
        const { invertSteer: invert, deadzone: dz, throttleDeadzone: tdz } = settingsRef.current;
        if (working.steer) working.steer = widenSteer(channels, working.steer);
        working.throttle = widenOneWay(channels, working.throttle);
        working.brake = widenOneWay(channels, working.brake);
        setLive({
          steer: working.steer ? steerValue(channels, working.steer, dz, invert) : 0,
          throttle: oneWayValue(channels, working.throttle ?? null, tdz),
          brake: oneWayValue(channels, working.brake ?? null, tdz),
        });
        return;
      }

      if (current === "reset" || current === "camera") {
        if (!detectorRef.current) {
          const used = new Set<number>();
          for (const channel of [working.throttle?.channel, working.brake?.channel]) {
            if (channel !== undefined && channel >= pad.axes.length) used.add(channel - pad.axes.length);
          }
          if (current === "camera" && working.resetButton != null) used.add(working.resetButton);
          detectorRef.current = new ButtonDetector(
            pad.buttons.map((button) => button.pressed),
            used
          );
        }
        const pressed = (detectorRef.current as ButtonDetector).update(pad);
        if (pressed !== null) {
          setMessage("");
          advance(current, { ...working, [current === "reset" ? "resetButton" : "cameraButton"]: pressed });
        }
        return;
      }

      if (!detectorRef.current) {
        detectorRef.current = new MovementDetector(working.rest, (channel, offset) =>
          listens(current, working, channel, offset)
        );
      }

      const detector = detectorRef.current as MovementDetector;
      const result = detector.update(channels, delta);
      setProgress(detector.progress);
      if (!result) return;

      setMessage(`Detected ${channelLabel(pad, result.channel)}`);
      if (current === "left") {
        advance(current, { ...working, left: result });
      } else if (current === "right") {
        const left = working.left!;
        if (Math.sign(result.full - result.rest) === Math.sign(left.full - left.rest)) {
          setMessage("That moved the same way as left. Try turning fully right.");
          detectorRef.current = null;
          return;
        }
        advance(current, {
          ...working,
          steer: { channel: left.channel, centre: working.rest[left.channel], left: left.full, right: result.full },
        });
      } else if (current === "throttle") {
        advance(current, { ...working, throttle: result });
      } else if (current === "brake") {
        advance(current, { ...working, brake: result });
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startSetup = (id: string) => {
    const existing = bindings[id];
    setInvertSteer(existing?.invertSteer ?? false);
    setDeadzone(existing?.steerDeadzone ?? 0.03);
    setThrottleDeadzone(existing?.throttleDeadzone ?? THROTTLE_DEADZONE);
    setMessage("");
    beginStep("left", { id });
  };

  const skip = () => {
    const working = draftRef.current;
    if (!working) return;
    const current = stepRef.current;
    const patch =
      current === "brake"
        ? { brake: null }
        : current === "reset"
          ? { resetButton: null }
          : current === "camera"
            ? { cameraButton: null }
            : {};
    setMessage("");
    advance(current, { ...working, ...patch });
  };

  const save = () => {
    const working = draftRef.current;
    if (!working?.steer || !working.throttle) return;
    const binding: ControllerBinding = {
      id: working.id,
      name: deviceName(working.id),
      steer: working.steer,
      throttle: working.throttle,
      brake: working.brake ?? null,
      resetButton: working.resetButton ?? null,
      cameraButton: working.cameraButton ?? null,
      steerDeadzone: deadzone,
      throttleDeadzone,
      invertSteer,
    };
    onChange({ ...bindings, [working.id]: binding });
    beginStep("pick", { id: "" });
    draftRef.current = null;
    setDraft(null);
  };

  const remove = (id: string) => {
    const next = { ...bindings };
    delete next[id];
    onChange(next);
  };

  const testTrack = (value: number, centred: boolean) => {
    const pct = Math.round(Math.abs(value) * 100);
    const style = centred
      ? value >= 0
        ? { left: "50%", width: `${pct / 2}%` }
        : { left: `${50 - pct / 2}%`, width: `${pct / 2}%` }
      : { left: 0, width: `${pct}%` };
    return (
      <div className={styles.meter}>
        {centred && <div className={styles.meterCentre} />}
        <div className={styles.meterFill} style={style} />
      </div>
    );
  };

  return (
    <div className={styles.modalBackdrop}>
      <div className={styles.modal} role="dialog" aria-label="Controller setup">
        <div className={styles.modalHeader}>
          <h2>🎮 Controllers</h2>
          <button type="button" className={styles.button} onClick={onClose}>
            Done
          </button>
        </div>

        {step === "pick" && (
          <>
            <p className={styles.modalText}>
              Plug in your transmitter dongle, wheel, pedals or gamepad, then <strong>move a stick or press a
              button</strong> so the browser can see it.
            </p>
            {pads.length === 0 ? (
              <p className={styles.modalEmpty}>No controllers detected yet.</p>
            ) : (
              <ul className={styles.deviceList}>
                {pads.map((pad) => {
                  const configured = !!bindings[pad.id];
                  return (
                    <li key={pad.id}>
                      <div>
                        <strong>{deviceName(pad.id)}</strong>
                        <span>
                          {configured
                            ? "✓ Set up"
                            : pad.standard
                              ? "Works automatically as a standard gamepad, or set it up your way"
                              : "Not set up yet"}
                        </span>
                      </div>
                      <div className={styles.deviceActions}>
                        <button type="button" className={`${styles.button} ${styles.vrButton}`} onClick={() => startSetup(pad.id)}>
                          {configured ? "Redo setup" : "Set up"}
                        </button>
                        {configured && (
                          <button type="button" className={styles.button} onClick={() => remove(pad.id)}>
                            Remove
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className={styles.modalHint}>Setups are saved in this browser, per device.</p>
          </>
        )}

        {step !== "pick" && step !== "test" && draft && (
          <>
            <p className={styles.stepCount}>
              {deviceName(draft.id)} · Step {ORDER.indexOf(step) + 1} of {ORDER.length - 1}
            </p>
            <h3 className={styles.stepTitle}>{STEP_TEXT[step].title}</h3>
            <p className={styles.modalText}>{STEP_TEXT[step].body}</p>
            {step !== "reset" && step !== "camera" && testTrack(progress, false)}
            {message && <p className={styles.modalHint}>{message}</p>}
            <div className={styles.deviceActions}>
              {STEP_TEXT[step].skippable && (
                <button type="button" className={styles.button} onClick={skip}>
                  Skip
                </button>
              )}
              <button type="button" className={styles.button} onClick={() => startSetup(draft.id)}>
                Start again
              </button>
              <button type="button" className={styles.button} onClick={() => beginStep("pick", { id: "" })}>
                Cancel
              </button>
            </div>
          </>
        )}

        {step === "test" && draft && (
          <>
            <p className={styles.stepCount}>{deviceName(draft.id)} · Test</p>
            <h3 className={styles.stepTitle}>Check it feels right</h3>
            <p className={styles.modalText}>Move each control all the way: the bars should reach their ends.</p>
            <div className={styles.testGrid}>
              <span>Steering</span>
              {testTrack(live.steer, true)}
              <span>Throttle</span>
              {testTrack(live.throttle, false)}
              <span>Brake</span>
              {draft.brake ? testTrack(live.brake, false) : <em>None</em>}
            </div>
            <label className={styles.checkRow}>
              <input type="checkbox" checked={invertSteer} onChange={(event) => setInvertSteer(event.target.checked)} />
              Reverse steering direction
            </label>
            <label className={styles.checkRow}>
              Steering deadband
              <input
                type="range"
                min={0}
                max={0.2}
                step={0.01}
                value={deadzone}
                onChange={(event) => setDeadzone(Number(event.target.value))}
              />
              {Math.round(deadzone * 100)}%
            </label>
            <label className={styles.checkRow}>
              Throttle and brake deadband
              <input
                type="range"
                min={0}
                max={0.2}
                step={0.01}
                value={throttleDeadzone}
                onChange={(event) => setThrottleDeadzone(Number(event.target.value))}
              />
              {Math.round(throttleDeadzone * 100)}%
            </label>
            <p className={styles.modalHint}>
              Reset: {draft.resetButton != null ? `Button ${draft.resetButton}` : "none"} · Camera:{" "}
              {draft.cameraButton != null ? `Button ${draft.cameraButton}` : "none"}
            </p>
            <div className={styles.deviceActions}>
              <button type="button" className={`${styles.button} ${styles.vrButton}`} onClick={save}>
                Save
              </button>
              <button type="button" className={styles.button} onClick={() => startSetup(draft.id)}>
                Start again
              </button>
              <button type="button" className={styles.button} onClick={() => beginStep("pick", { id: "" })}>
                Cancel
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
