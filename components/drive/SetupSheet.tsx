"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { deleteSetup, saveSetup, syncSetups } from "@/lib/setupSync";
import styles from "./TrackDriveSim.module.css";
import {
  CAR_KINDS,
  CAR_NAMES,
  DEFAULT_SETUP,
  HANDLING_HELP,
  SETUP_SECTIONS,
  cloneSetup,
  forCar,
  loadSavedSetups,
  nameFor,
  suits,
  type AxleSettings,
  type CarKind,
  type CarSetup,
  type CarSetups,
  type FieldDef,
} from "./carSetup";

type Props = {
  /** Each car's own setup, and the car to show first. */
  setups: CarSetups;
  car: CarKind;
  /** A changed setup (its `car` says whose). */
  onChange: (setup: CarSetup) => void;
  onClose: () => void;
};

type Axle = "front" | "rear";
type Selection = { field: FieldDef; axle: Axle | null };
type LastChange = { field: FieldDef; axle: Axle | null; direction: "up" | "down" };

const decimals = (step: number) => (step.toString().split(".")[1] ?? "").length;

function readValue(setup: CarSetup, field: FieldDef, axle: Axle | null): string | number {
  if (axle) return setup[axle][field.key as keyof AxleSettings] as string | number;
  return setup[field.key as keyof CarSetup] as string | number;
}

function writeValue(setup: CarSetup, field: FieldDef, axle: Axle | null, value: string | number): CarSetup {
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
    if (field.key === "tyre") return value === "soft" ? 2 : value === "medium" ? 1 : 0;
    return field.options.findIndex((option) => option.value === value);
  }
  return Number(value);
}

function effectText(field: FieldDef, axle: Axle | null, direction: "up" | "down") {
  if (axle === "rear") {
    return direction === "up" ? field.help.upRear ?? field.help.up : field.help.downRear ?? field.help.down;
  }
  return direction === "up" ? field.help.up : field.help.down;
}

/** Advice for that car: none about the rear diff or spool a frontie hasn't got. */
const fixesFor = (fixes: string[], car: CarKind) =>
  car === "tc" ? fixes : fixes.filter((fix) => !fix.includes("rear diff")).map((fix) => fix.replace(", or a gear diff instead of a solid axle", ""));

export default function SetupSheet({ setups, car: first, onChange: changed, onClose }: Props) {
  const [car, setCar] = useState<CarKind>(first);
  const setup = setups[car];
  const onChange = (next: CarSetup) => changed(forCar(next, car));
  const has = (field: FieldDef) => car === "tc" || !field.fourWheel;
  const [everySaved, setSaved] = useState<CarSetup[]>(() => loadSavedSetups());
  const saved = everySaved.filter((item) => suits(item, car));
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
      for (const field of section.fields) {
        for (const axle of field.axle ? (["front", "rear"] as Axle[]) : [null]) {
          if (readValue(setup, field, axle) !== readValue(DEFAULT_SETUP, field, axle)) count += 1;
        }
      }
    }
    return count;
  }, [setup]);

  const flash = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(""), 2500);
  };

  const update = (field: FieldDef, axle: Axle | null, value: string | number) => {
    const before = readValue(setup, field, axle);
    if (before === value) return;
    setLastChange({ field, axle, direction: rank(field, value) > rank(field, before) ? "up" : "down" });
    setSelection({ field, axle });
    onChange(writeValue(setup, field, axle, value));
  };

  const stepValue = (field: FieldDef, axle: Axle | null, delta: number) => {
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
    const name = nameFor(everySaved, setup.name.trim() || "My setup", car);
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
      const parsed = forCar(JSON.parse(await file.text()), car);
      onChange(parsed);
      setLastChange(null);
      flash(`Imported "${parsed.name}"`);
    } catch {
      flash("That file isn't a setup sheet.");
    }
  };

  const renderInput = (field: FieldDef, axle: Axle | null) => {
    const value = readValue(setup, field, axle);
    const differs = value !== readValue(DEFAULT_SETUP, field, axle);
    const label = `${field.label}${axle ? ` (${axle})` : ""}`;
    const focus = () => setSelection({ field, axle });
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
    return (
      <div className={styles.stepper}>
        <button type="button" aria-label={`Decrease ${label}`} onClick={() => stepValue(field, axle, -1)} onFocus={focus}>
          −
        </button>
        <input
          type="number"
          className={`${styles.sheetInput} ${differs ? styles.sheetChanged : ""}`}
          value={Number(value)}
          min={field.min}
          max={field.max}
          step={field.step}
          aria-label={label}
          onFocus={focus}
          onChange={(event) => {
            const n = Number(event.target.value);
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

  const info = selection ?? (lastChange ? { field: lastChange.field, axle: lastChange.axle } : null);

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={`${styles.modal} ${styles.sheet}`} onClick={(event) => event.stopPropagation()} role="dialog" aria-label="Setup sheet">
        <div className={styles.modalHeader}>
          <h2>🔧 Setup sheet</h2>
          <button type="button" className={styles.button} onClick={onClose}>
            Done
          </button>
        </div>

        <div className={styles.sheetToolbar}>
          <div className={styles.sheetCars} role="group" aria-label="Car">
            {CAR_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={kind === car}
                className={`${styles.button} ${kind === car ? styles.sheetCarOn : ""}`}
                onClick={() => {
                  if (kind === car) return;
                  setCar(kind);
                  setSelection(null);
                  setLastChange(null);
                }}
              >
                {CAR_NAMES[kind]}
              </button>
            ))}
          </div>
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
              onChange(cloneSetup(DEFAULT_SETUP));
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
            {showHelp ? "Hide" : "❓"} Handling help
          </button>
        </div>
        <p className={styles.modalHint}>
          Changes apply to the car straight away. {changedCount === 0 ? "This is the baseline setup." : `${changedCount} setting${changedCount === 1 ? "" : "s"} changed from baseline (highlighted).`}{" "}
          {uid ? "Saved setups are kept with your account, on the website and in the game. " : "Saved setups stay in this browser unless you sign in. "}
          {message && <strong className={styles.sheetMessage}>{message}</strong>}
        </p>

        {showHelp && (
          <div className={styles.sheetHelp}>
            {HANDLING_HELP.map((item) => (
              <div key={item.problem}>
                <strong>{item.problem}</strong>
                <ol>
                  {fixesFor(item.fixes, car).map((fix) => (
                    <li key={fix}>{fix}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}

        <div className={styles.sheetBody}>
          <div className={styles.sheetTable}>
            {SETUP_SECTIONS.map((section) => (
              <section key={section.title}>
                <h3>{section.title}</h3>
                {section.fields.some((field) => field.axle) && (
                  <div className={`${styles.sheetRow} ${styles.sheetHead}`}>
                    <span />
                    <span>Front</span>
                    <span>Rear</span>
                  </div>
                )}
                {section.fields.filter(has).map((field) => (
                  <div
                    key={field.key}
                    className={`${styles.sheetRow} ${info?.field.key === field.key ? styles.sheetRowActive : ""}`}
                    onMouseEnter={() => setSelection({ field, axle: field.axle ? selection?.axle ?? "front" : null })}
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
                      <span className={styles.sheetSingle}>{renderInput(field, null)}</span>
                    )}
                  </div>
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
                  {lastChange.axle ? ` (${lastChange.axle})` : ""} {lastChange.direction === "up" ? "▲" : "▼"}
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
                ) : (
                  <>
                    <p>
                      <b>▲</b> {effectText(info.field, null, "up")}
                    </p>
                    <p>
                      <b>▼</b> {effectText(info.field, null, "down")}
                    </p>
                  </>
                )}
                {info.field.help.note && !(car === "fwd" && info.field.key === "frontDiffOil") && <p className={styles.sheetNote}>{info.field.help.note}</p>}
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
