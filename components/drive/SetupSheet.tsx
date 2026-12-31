"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { deleteSetup, saveSetup, syncSetups } from "@/lib/setupSync";
import styles from "./TrackDriveSim.module.css";
import {
  CARS,
  FDRS,
  FDR_CLOSE,
  geared,
  plainRatio,
  rolloutOf,
  baselineFor,
  SETUP_SECTIONS,
  cloneSetup,
  forClass,
  frontDrive,
  helpFor,
  partsOf,
  hasField,
  leastFdr,
  ownField,
  loadSavedSetups,
  nameFor,
  suits,
  type CarSetup,
  type FieldDef,
  type Part,
  heldTo,
} from "./carSetup";
import { limitsText, type Limits } from "@/lib/online/raceEvent";
import { SPEED_CLASSES, carOf, type SpeedClass } from "./carPhysics";

type Props = {
  /** The setup of the class selected: the sheet is only ever for that one. */
  setup: CarSetup;
  speedClass: SpeedClass;
  /** The race meeting's rules for the class, while we're in one. */
  limits?: Limits;
  onChange: (setup: CarSetup) => void;
  onClose: () => void;
};

type Selection = { field: FieldDef; axle: Part };
type LastChange = { field: FieldDef; axle: Part; direction: "up" | "down" };

const decimals = (step: number) => (step.toString().split(".")[1] ?? "").length;

function readValue(setup: CarSetup, field: FieldDef, axle: Part): string | number {
  if (axle) return (setup[axle] as Record<string, unknown>)[field.key] as string | number;
  return setup[field.key as keyof CarSetup] as string | number;
}

function writeValue(setup: CarSetup, field: FieldDef, axle: Part, value: string | number): CarSetup {
  const next = cloneSetup(setup);
  if (axle) (next[axle] as Record<string, unknown>)[field.key] = value;
  else (next as unknown as Record<string, unknown>)[field.key] = value;
  return next;
}

/** Position of a value in the field's options/range, for "up"/"down" wording. */
function rank(field: FieldDef, value: string | number) {
  if (field.options) {
    if (field.key === "shockPosition") return value === "upright" ? 2 : value === "middle" ? 1 : 0;
    if (field.key === "frontAxle") return value === "spool" ? 1 : 0;
    if (["tyre", "frontTyre", "rearTyre", "frontFoam", "rearFoam"].includes(field.key)) return value === "soft" ? 2 : value === "medium" ? 1 : 0;
    return field.options.findIndex((option) => option.value === value);
  }
  return Number(value);
}

function effectText(field: FieldDef, axle: Part, direction: "up" | "down") {
  if (axle === "rear") {
    return direction === "up" ? field.help.upRear ?? field.help.up : field.help.downRear ?? field.help.down;
  }
  return direction === "up" ? field.help.up : field.help.down;
}

/** Advice for that class's car: none about the rear diff or spool a front-wheel drive car hasn't got. */
const fixesFor = (fixes: string[], cls: SpeedClass) =>
  !frontDrive(cls) ? fixes : fixes.filter((fix) => !fix.includes("rear diff")).map((fix) => fix.replace(", or a gear diff instead of a solid axle", ""));

export default function SetupSheet({ setup, speedClass, limits = {}, onChange: changed, onClose }: Props) {
  const onChange = (next: CarSetup) => changed(forClass(next, speedClass));
  const has = (field: FieldDef) => hasField(field, setup, speedClass);
  const sections = useMemo(() => SETUP_SECTIONS.map((section) => ({ ...section, fields: section.fields.map((field) => ownField(field, speedClass)) })), [speedClass]);
  const baseline = useMemo(() => baselineFor(speedClass), [speedClass]);
  const [everySaved, setSaved] = useState<CarSetup[]>(() => loadSavedSetups());
  const saved = everySaved.filter((item) => suits(item, speedClass));
  const [selection, setSelection] = useState<Selection | null>(null);
  const [lastChange, setLastChange] = useState<LastChange | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [message, setMessage] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Signed in, saved setups are kept with the account, shared with the game.
  const [uid, setUid] = useState<string | null>(null);
  useEffect(() => {
    let closed = false;
    const stop = onAuthStateChanged(auth, (user) => {
      setUid(user?.uid ?? null);
      if (!user) return;
      syncSetups(user.uid)
        .then((list) => !closed && setSaved(list))
        .catch((error) => console.warn("Couldn't fetch your saved setups", error));
    });
    return () => {
      closed = true;
      stop();
    };
  }, []);

  const changedCount = useMemo(() => {
    let count = 0;
    for (const section of SETUP_SECTIONS) {
      for (const field of section.fields.filter((f) => hasField(f, setup, speedClass))) {
        for (const axle of partsOf(field)) {
          if (!field.worked && readValue(setup, field, axle) !== readValue(baseline, field, axle)) count += 1;
        }
      }
    }
    return count;
  }, [setup, speedClass, baseline]);

  const flash = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(""), 2500);
  };

  const update = (field: FieldDef, axle: Part, value: string | number) => {
    const before = readValue(setup, field, axle);
    if (before === value) return;
    let next = writeValue(setup, field, axle, value);
    if (field.key === "gearPinion" || field.key === "gearSpur") {
      const makes = geared(next.gearPinion, next.gearSpur, speedClass);
      if (makes < leastFdr(speedClass) - FDR_CLOSE || makes > FDRS[1] + FDR_CLOSE) {
        flash(`Those gears would make it ${makes.toFixed(2)}: the final drive ratio can be from ${leastFdr(speedClass)} to ${FDRS[1]}`);
        return;
      }
      next = { ...next, fdr: makes };
    } else if (field.key === "panPinion" || field.key === "panSpur") {
      next = { ...next, pan: { ...next.pan, ratio: next.pan.panSpur / next.pan.panPinion } };
    }
    setLastChange({ field, axle, direction: rank(field, value) > rank(field, before) ? "up" : "down" });
    setSelection({ field, axle });
    onChange(next);
  };

  const stepValue = (field: FieldDef, axle: Part, delta: number) => {
    const current = Number(readValue(setup, field, axle));
    const step = field.step ?? 1;
    const next = Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, current + delta * step));
    update(field, axle, Number(next.toFixed(decimals(step))));
  };

  /** Shows the saved list straight away, then as the account has it. */
  const stored = (work: Promise<CarSetup[]>, failed: string) => {
    setSaved(loadSavedSetups());
    work.then(setSaved).catch((error) => {
      console.warn(error);
      flash(failed);
    });
  };

  const saveCurrent = () => {
    const name = nameFor(everySaved, setup.name.trim() || "My setup", speedClass);
    const entry = { ...cloneSetup(setup), name };
    if (name !== setup.name) onChange(entry);
    flash(`Saved "${name}"`);
    stored(saveSetup(uid, entry), `Saved "${name}" in this browser only: couldn't reach your account`);
  };

  const loadNamed = (name: string) => {
    const entry = saved.find((item) => item.name === name);
    if (entry) {
      onChange(cloneSetup(entry));
      setLastChange(null);
      flash(`Loaded "${name}"`);
    }
  };

  const deleteNamed = () => {
    flash(`Deleted "${setup.name}" from saved setups`);
    stored(deleteSetup(uid, setup.name), `Deleted "${setup.name}" in this browser only: couldn't reach your account`);
  };

  const exportFile = () => {
    const blob = new Blob([JSON.stringify(setup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(setup.name || "setup").replace(/[^\w\- ]+/g, "").trim() || "setup"}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importFile = async (file: File) => {
    try {
      const parsed = forClass(JSON.parse(await file.text()), speedClass);
      onChange(parsed);
      setLastChange(null);
      flash(`Imported "${parsed.name}"`);
    } catch {
      flash("That file isn't a setup sheet.");
    }
  };

  /** A figure other settings make. */
  const shown = (text: string, differs: boolean) => <output className={`${styles.sheetShown} ${differs ? styles.sheetChanged : ""}`}>{text}</output>;
  /** ... and a row for one that isn't a setting: how far a car with no belts goes for a turn of its motor, and its ratio. */
  const shownRow = (label: string, unit: string, title: string, figure: (of: CarSetup) => string) => (
    <div className={styles.sheetRow} title={title}>
      <span className={styles.sheetLabel}>
        {label}
        {unit && <small> {unit}</small>}
      </span>
      <span className={styles.sheetSingle}>{shown(figure(setup), figure(setup) !== figure(baseline))}</span>
    </div>
  );
  const extraRows = (field: FieldDef) => (
    <>
      {field.classic && field.key === "pinion" &&
        shownRow("Final Drive Ratio", "", "How many times the motor turns for each turn of the back wheels: the spur gear's teeth over the pinion's.", (of) => plainRatio(of, speedClass).toFixed(2))}
      {((field.pan && field.key === "ratio") || (field.classic && field.key === "pinion")) &&
        shownRow("Rollout", "mm", "How far the car goes for each turn of the motor.", (of) => rolloutOf(of, speedClass).toFixed(1))}
    </>
  );

  const renderInput = (field: FieldDef, axle: Part) => {
    const value = readValue(setup, field, axle);
    const differs = value !== readValue(baseline, field, axle);
    const label = `${field.label}${field.axle ? ` (${axle})` : ""}`;
    const focus = () => setSelection({ field, axle });
    if (field.worked) return shown(Number(value).toFixed(2), Math.abs(Number(value) - Number(readValue(baseline, field, axle))) > FDR_CLOSE);
    if (field.fixed) return shown(String(value), false);
    if (field.options) {
      return (
        <select
          className={`${styles.sheetInput} ${differs ? styles.sheetChanged : ""}`}
          value={String(value)}
          aria-label={label}
          onFocus={focus}
          onChange={(event) => {
            const option = field.options!.find((o) => String(o.value) === event.target.value);
            if (option) update(field, axle, option.value);
          }}
        >
          {field.options.map((option) => (
            <option key={String(option.value)} value={String(option.value)}>
              {option.label}
            </option>
          ))}
        </select>
      );
    }
    // (kept as the touring car's: the MTC is this much narrower)
    const less = field.key === "trackWidth" ? CARS[carOf(speedClass)].narrower : 0;
    return (
      <div className={styles.stepper}>
        <button type="button" aria-label={`Decrease ${label}`} onClick={() => stepValue(field, axle, -1)} onFocus={focus}>
          −
        </button>
        <input
          type="number"
          className={`${styles.sheetInput} ${differs ? styles.sheetChanged : ""}`}
          value={Number(value) - less}
          min={field.min === undefined ? undefined : field.min - less}
          max={field.max === undefined ? undefined : field.max - less}
          step={field.step}
          aria-label={label}
          onFocus={focus}
          onChange={(event) => {
            const n = Number(event.target.value) + less;
            if (event.target.value !== "" && Number.isFinite(n)) {
              update(field, axle, Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, n)));
            }
          }}
        />
        <button type="button" aria-label={`Increase ${label}`} onClick={() => stepValue(field, axle, 1)} onFocus={focus}>
          +
        </button>
      </div>
    );
  };

  const held = heldTo(setup, speedClass, limits);
  const info = selection ?? (lastChange ? { field: lastChange.field, axle: lastChange.axle } : null);

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={`${styles.modal} ${styles.sheet}`} onClick={(event) => event.stopPropagation()} role="dialog" aria-label="Setup sheet">
        <div className={styles.modalHeader}>
          <h2>
            🔧 Setup Sheet <span className={styles.sheetClass}>{SPEED_CLASSES[speedClass].label}</span>
          </h2>
          <button type="button" className={styles.button} onClick={onClose}>
            Done
          </button>
        </div>

        {limitsText(limits) && (
          <p className={styles.modalHint} role="status">
            This race meeting: {limitsText(limits)}.{" "}
            {held.fdr !== setup.fdr
              ? `Your sheet says ${setup.fdr.toFixed(2)}, so your car runs at ${held.fdr.toFixed(2)}.`
              : held.classic.tyreKind !== setup.classic.tyreKind
                ? `Your sheet says ${setup.classic.tyreKind}, so your car runs on ${held.classic.tyreKind}.`
                : "Your setup is within it."}
          </p>
        )}

        <div className={styles.sheetToolbar}>
          <label className={styles.sheetName}>
            Name
            <input
              value={setup.name}
              onChange={(event) => onChange({ ...cloneSetup(setup), name: event.target.value })}
              maxLength={60}
            />
          </label>
          <button type="button" className={styles.button} onClick={saveCurrent}>
            💾 Save
          </button>
          <select
            className={styles.select}
            value=""
            onChange={(event) => loadNamed(event.target.value)}
            aria-label="Load a saved setup"
            disabled={saved.length === 0}
          >
            <option value="">{saved.length ? "📂 Load saved…" : "No saved setups"}</option>
            {saved.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name}
              </option>
            ))}
          </select>
          {saved.some((item) => item.name === setup.name) && (
            <button type="button" className={styles.button} onClick={deleteNamed}>
              🗑 Delete
            </button>
          )}
          <button
            type="button"
            className={styles.button}
            onClick={() => {
              onChange(cloneSetup(baseline));
              setLastChange(null);
              flash("Back to the baseline setup");
            }}
          >
            ↺ Baseline
          </button>
          <button type="button" className={styles.button} onClick={exportFile}>
            ⬇ Export
          </button>
          <button type="button" className={styles.button} onClick={() => fileRef.current?.click()}>
            ⬆ Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importFile(file);
              event.target.value = "";
            }}
          />
          <button type="button" className={styles.button} onClick={() => setShowHelp((on) => !on)}>
            {showHelp ? "Hide" : "❓"} Handling Help
          </button>
        </div>
        <p className={styles.modalHint}>
          Changes apply to the car straight away. {changedCount === 0 ? "This is the baseline setup." : `${changedCount} setting${changedCount === 1 ? "" : "s"} changed from baseline (highlighted).`}{" "}
          {uid ? "Saved setups are kept with your account, on the website and in the game. " : "Saved setups stay in this browser unless you sign in. "}
          {message && <strong className={styles.sheetMessage}>{message}</strong>}
        </p>

        {showHelp && (
          <div className={styles.sheetHelp}>
            {helpFor(speedClass).map((item) => (
              <div key={item.problem}>
                <strong>{item.problem}</strong>
                <ol>
                  {fixesFor(item.fixes, speedClass).map((fix) => (
                    <li key={fix}>{fix}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}

        <div className={styles.sheetBody}>
          <div className={styles.sheetTable}>
            {sections.filter((section) => section.fields.some(has)).map((section) => (
              <section key={section.title}>
                <h3>{section.title}</h3>
                {section.fields.some((field) => field.axle && has(field)) && (
                  <div className={`${styles.sheetRow} ${styles.sheetHead}`}>
                    <span />
                    <span>Front</span>
                    <span>Rear</span>
                  </div>
                )}
                {section.fields.filter(has).map((field) => (
                  <Fragment key={field.key}>
                  <div
                    className={`${styles.sheetRow} ${info?.field.key === field.key ? styles.sheetRowActive : ""}`}
                    onMouseEnter={() => setSelection({ field, axle: field.axle ? (selection?.axle === "rear" ? "rear" : "front") : partsOf(field)[0] })}
                  >
                    <span className={styles.sheetLabel}>
                      {field.label}
                      {field.unit && <small> {field.unit}</small>}
                    </span>
                    {field.axle ? (
                      <>
                        {renderInput(field, "front")}
                        {renderInput(field, "rear")}
                      </>
                    ) : (
                      <span className={styles.sheetSingle}>{renderInput(field, partsOf(field)[0])}</span>
                    )}
                  </div>
                  {extraRows(field)}
                  </Fragment>
                ))}
              </section>
            ))}
          </div>

          <aside className={styles.sheetInfo}>
            {lastChange && (
              <div className={styles.sheetEffect}>
                <span>Effect of your last change</span>
                <strong>
                  {lastChange.field.label}
                  {lastChange.field.axle ? ` (${lastChange.axle})` : ""} {lastChange.direction === "up" ? "▲" : "▼"}
                </strong>
                <p>{effectText(lastChange.field, lastChange.axle, lastChange.direction)}</p>
              </div>
            )}
            {info ? (
              <div>
                <strong>{info.field.label}</strong>
                {info.field.axle ? (
                  <>
                    <p>
                      <b>Front ▲</b> {effectText(info.field, "front", "up")}
                    </p>
                    <p>
                      <b>Front ▼</b> {effectText(info.field, "front", "down")}
                    </p>
                    {(info.field.help.upRear || info.field.help.downRear) && (
                      <>
                        <p>
                          <b>Rear ▲</b> {effectText(info.field, "rear", "up")}
                        </p>
                        <p>
                          <b>Rear ▼</b> {effectText(info.field, "rear", "down")}
                        </p>
                      </>
                    )}
                  </>
                ) : info.field.fixed ? null : (
                  <>
                    <p>
                      <b>▲</b> {effectText(info.field, null, "up")}
                    </p>
                    <p>
                      <b>▼</b> {effectText(info.field, null, "down")}
                    </p>
                  </>
                )}
                {info.field.help.note && !(frontDrive(speedClass) && info.field.key === "frontDiffOil") && <p className={styles.sheetNote}>{info.field.help.note}</p>}
              </div>
            ) : (
              <p className={styles.sheetNote}>
                Hover over or select a setting to see what it does. Make one change at a time and drive a few laps to
                feel the difference.
              </p>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
