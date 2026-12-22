"use client";

// A race event in a room (heats, qualifying, finals): the host sets it up and
// runs it race by race; everyone else follows along. The same screens as the
// Godot game's scripts/event_page.gd. EventTables also shows saved events
// (the Results page).

import { useEffect, useState } from "react";
import styles from "./TrackDriveSim.module.css";
import * as RE from "@/lib/online/raceEvent";
import ReadyPanel from "./ReadyPanel";
import type { OnlineRace, OnlineSnapshot } from "./onlineRace";

const STAGES: Record<RE.EventStage, string> = {
  setup: "Setting up",
  seeding: "Seeding run",
  qualifying: "Qualifying",
  break: "Comfort break",
  finals: "Finals",
  done: "Finished",
};

/** m:ss */
const clock = (seconds: number) => {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** The set-up's tabs (the game's event_page.gd has the same). */
const TABS = ["Qualifying", "Finals", "Breaks", "Heats"] as const;

/** The whole set-up in a line (the game's summary() has the same words). */
function setupSummary(cfg: RE.EventConfig) {
  const parts: string[] = [];
  if (cfg.seeding) parts.push(`${cfg.seedMinutes} min seeding run`);
  parts.push(`${cfg.rounds} round${cfg.rounds === 1 ? "" : "s"} of ${cfg.heatMinutes} min`);
  parts.push(`${cfg.finalMinutes} min finals of up to ${cfg.finalSize}${cfg.bumpUps ? `, ${cfg.bumpCount} bumped up` : ""}`);
  if (cfg.aLegs > 1) parts.push(`A final of ${cfg.aLegs} legs`);
  if (cfg.gapSeconds !== undefined) parts.push(`${clock(cfg.gapSeconds)} between races`);
  if (cfg.breakOn) parts.push(`${cfg.breakMinutes} min break`);
  // (a line breaks between the parts, not inside one)
  return parts.map((p) => p.replaceAll(" ", "\u00a0")).join(" · ");
}

export default function EventPanel({
  race,
  snapshot,
  selfId,
  onDrive,
}: {
  race: OnlineRace;
  snapshot: OnlineSnapshot;
  selfId: string;
  onDrive: () => void;
}) {
  const ev = snapshot.event;
  const host = snapshot.role === "host";
  const busy = snapshot.phase === "countdown" || snapshot.phase === "racing";
  const [tab, setTab] = useState<(typeof TABS)[number]>("Qualifying");
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!snapshot.breakEndsAt && !snapshot.nextAt) return;
    const tick = () => setNow(performance.now());
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [snapshot.breakEndsAt, snapshot.nextAt]);

  if (!ev) {
    if (!host) return null;
    return (
      <>
        <h3 className={styles.onlineHeading}>Race event</h3>
        <p className={styles.modalHint}>
          Run a race meeting in this room: heats, qualifying rounds and A to Z finals. Everyone in the room is entered;
          anyone who joins during setup is added.
        </p>
        <button type="button" className={styles.button} onClick={() => race.createEvent()}>
          Set up a race event
        </button>
      </>
    );
  }

  const name = (id: string) => RE.entryName(ev, id);
  const next = RE.nextRace(ev);
  const editable = host && ev.stage === "setup";
  const held = snapshot.nextHeld >= 0;
  const cfg = ev.config;
  const set = (patch: Partial<RE.EventConfig>) => race.setEventConfig(patch);

  /** One setting: its name (and a note underneath) on the left, its control on the right. */
  const row = (label: string, note: string, control: React.ReactNode) => (
    <div className={styles.setupRow} key={label}>
      <div>
        <strong>{label}</strong>
        {note && <small>{note}</small>}
      </div>
      <div className={styles.setupControl}>{control}</div>
    </div>
  );
  const stepper = (label: string, note: string, key: keyof RE.EventConfig, lo: number, hi: number, unit = "", step = 1, text = "") => {
    const value = Number(cfg[key]);
    return row(
      label,
      note,
      <>
        {editable && (
          <button type="button" className={styles.button} aria-label={`${label}: less`} disabled={value <= lo} onClick={() => set({ [key]: Math.max(lo, value - step) })}>
            −
          </button>
        )}
        <span className={styles.eventValue}>{text || `${value}${unit}`}</span>
        {editable && (
          <button type="button" className={styles.button} aria-label={`${label}: more`} disabled={value >= hi} onClick={() => set({ [key]: Math.min(hi, value + step) })}>
            +
          </button>
        )}
      </>
    );
  };
  const choice = (label: string, note: string, key: keyof RE.EventConfig, options: Array<[string | boolean, string]>) =>
    row(
      label,
      note,
      editable ? (
        options.map(([value, text]) => (
          <button
            key={String(value)}
            type="button"
            className={`${styles.button} ${styles.eventChoice}`}
            aria-pressed={cfg[key] === value}
            onClick={() => set({ [key]: value })}
          >
            {text}
          </button>
        ))
      ) : (
        <span className={styles.eventValue}>{options.find(([value]) => cfg[key] === value)?.[1]}</span>
      )
    );

  const heats = () => {
    const edit = host && RE.canEditHeats(ev);
    return (
      <>
        {ev.heats.map((heat, h) => (
          <div className={styles.eventRow} key={h}>
            <span>Heat {h + 1}</span>
            {heat.map((id) => (
              <span className={styles.eventChip} key={id}>
                {edit && h > 0 && (
                  <button type="button" className={styles.button} onClick={() => race.eventMove(id, h - 1)}>
                    ◀
                  </button>
                )}
                {name(id)}
                {edit && (
                  <button type="button" className={styles.button} onClick={() => race.eventMove(id, h + 1)}>
                    ▶
                  </button>
                )}
              </span>
            ))}
          </div>
        ))}
        {edit && <p className={styles.modalHint}>◀ ▶ move a driver to the heat before or after (past the last heat makes a new one). Up to 6 a heat.</p>}
      </>
    );
  };

  return (
    <>
      <h3 className={styles.onlineHeading}>
        Race event · {STAGES[ev.stage]} · {ev.entries.length} driver{ev.entries.length === 1 ? "" : "s"}
      </h3>
      {ev.stage === "setup" && (
        <>
          <div className={styles.setupTabs} role="tablist" aria-label="Event set-up">
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" id={`event-tab-${t}`} aria-selected={tab === t} aria-controls="event-setup" onClick={() => setTab(t)}>
                {t}
              </button>
            ))}
          </div>
          <div className={styles.setupPanel} role="tabpanel" id="event-setup" aria-labelledby={`event-tab-${tab}`}>
            {tab === "Qualifying" && (
              <>
                {stepper("Rounds", "How many times each heat runs", "rounds", 1, 10)}
                {stepper("Heat length", "", "heatMinutes", 1, 30, " min")}
                {choice("Ranking", "Split: your best single run counts. Round by round: points for your place in each round", "ranking", [
                  ["split", "Split (laps + time)"],
                  ["rounds", "Round by round"],
                ])}
                {cfg.ranking === "rounds" && stepper("Rounds that count", "Each driver's best ones", "countBest", 1, cfg.rounds)}
                {choice("Seeding run", "A run in random heats comes first; its results set the qualifying heats", "seeding", [
                  [false, "Off"],
                  [true, "On"],
                ])}
                {cfg.seeding && stepper("Seeding run length", "", "seedMinutes", 1, 10, " min")}
              </>
            )}
            {tab === "Finals" && (
              <>
                {stepper("Drivers per final", "Finals run from the lowest letter up; the A final is last", "finalSize", 2, 6)}
                {stepper("Final length", "", "finalMinutes", 1, 30, " min")}
                {choice("Bump-ups", "The first home in each final also race in the next one up", "bumpUps", [
                  [false, "Off"],
                  [true, "On"],
                ])}
                {cfg.bumpUps && stepper("Drivers bumped up", "", "bumpCount", 1, cfg.finalSize - 1)}
                {stepper("A final legs", "How many times the A final runs. Other finals are one leg", "aLegs", 1, 5)}
                {cfg.aLegs > 1 && stepper("Legs that count", "Each driver's best ones", "aCountBest", 1, cfg.aLegs)}
              </>
            )}
            {tab === "Breaks" && (
              <>
                {cfg.gapSeconds !== undefined &&
                  stepper(
                    "Gap to next race",
                    "Each race starts by itself this long after the last one ends. Its drivers can practise until 30 seconds before, when their cars are put in their starting places",
                    "gapSeconds",
                    30,
                    600,
                    "",
                    30,
                    `${clock(cfg.gapSeconds)} min`
                  )}
                {choice("Finals start", "There's a comfort break before them", "breakOn", [
                  [false, "When the host says"],
                  [true, "After a timed break"],
                ])}
                {cfg.breakOn && stepper("Break length", "The host can still start them sooner", "breakMinutes", 1, 60, " min")}
              </>
            )}
            {tab === "Heats" &&
              (cfg.seeding ? (
                <>
                  <p className={styles.modalText}>{ev.entries.map((e) => e.name).join(", ")}</p>
                  <p className={styles.modalHint}>
                    The seeding run sets the qualifying heats, so there&apos;s nothing to do here. Turn it off under Qualifying to
                    set them yourself.
                  </p>
                </>
              ) : (
                <>
                  {heats()}
                  {host && (
                    <button type="button" className={styles.button} onClick={() => race.eventAllocateRandom()}>
                      Random heats
                    </button>
                  )}
                </>
              ))}
          </div>
          <p className={styles.setupSummary}>{setupSummary(cfg)}</p>
          {host ? (
            <div className={styles.onlineActions}>
              <button type="button" className={`${styles.button} ${styles.vrButton}`} disabled={busy || ev.entries.length === 0} onClick={() => race.eventStart()}>
                Start the event
              </button>
              <button type="button" className={styles.button} onClick={() => race.endEvent()}>
                Cancel event
              </button>
            </div>
          ) : (
            <p className={styles.modalHint}>Waiting for the host to start the event.</p>
          )}
        </>
      )}

      {ev.stage !== "setup" && ev.stage !== "done" && (
        <>
          {busy ? (
            <p className={styles.eventNext}>On track: {snapshot.raceTitle || "a race"}</p>
          ) : ev.stage === "break" ? (
            <>
              <p className={styles.eventNext}>Comfort break. The finals are next.</p>
              {snapshot.breakEndsAt > 0 && (
                <p className={styles.modalText}>
                  Finals start in {clock((snapshot.breakEndsAt - now) / 1000)}
                </p>
              )}
              {host ? (
                <button type="button" className={`${styles.button} ${styles.vrButton}`} onClick={() => race.eventStartFinals()}>
                  Start the finals now
                </button>
              ) : (
                <p className={styles.modalHint}>Waiting for the host to start the finals.</p>
              )}
            </>
          ) : next ? (
            <>
              <p className={styles.eventNext}>
                Next: {RE.raceTitle(next)}
                {next.drivers.includes(selfId) ? " (you're in it)" : ""}
              </p>
              <p className={styles.modalHint}>
                {next.drivers.map(name).join(", ")} · {next.minutes} min
              </p>
              {(snapshot.nextAt > 0 || held) && (
                <p className={styles.eventNext}>
                  Starts in {clock(Math.min(cfg.gapSeconds ?? Infinity, (held ? snapshot.nextHeld : snapshot.nextAt - now) / 1000))}
                  {held ? " · on hold" : ""}
                </p>
              )}
              {cfg.gapSeconds !== undefined && <ReadyPanel race={race} snapshot={snapshot} selfId={selfId} />}
              <div className={styles.onlineActions}>
                <button type="button" className={`${styles.button} ${styles.vrButton}`} onClick={onDrive}>
                  {race.canDrive() ? "Practise" : "Watch"}
                </button>
                {host && !snapshot.waiting && (
                  <>
                    <button type="button" className={styles.button} onClick={() => race.eventHold(!held)}>
                      {held ? "Carry on" : "Hold the countdown"}
                    </button>
                    <button type="button" className={styles.button} onClick={() => race.eventSkip()}>
                      Start in 30 seconds
                    </button>
                  </>
                )}
              </div>
            </>
          ) : null}
          {ev.stage === "qualifying" && RE.canEditHeats(ev) && (
            <>
              <h3 className={styles.onlineHeading}>Qualifying heats (from the seeding run)</h3>
              {heats()}
            </>
          )}
        </>
      )}

      <EventTables ev={ev} selfId={selfId} />

      {host && ev.stage !== "setup" && (
        <div className={styles.onlineActions}>
          <button type="button" className={styles.button} onClick={() => race.endEvent()}>
            {ev.stage === "done" ? "End event" : "Abandon event"}
          </button>
        </div>
      )}
    </>
  );
}

function Table({ head, rows, selfIndex }: { head: string[]; rows: string[][]; selfIndex: number }) {
  return (
    <div className={styles.eventTableWrap}>
      <table className={styles.eventTable}>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, i) => (
            <tr key={i} className={i === selfIndex ? styles.selfRow : undefined}>
              {cells.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Overall, finals, qualifying and seeding tables for an event (as far as it has got). */
export function EventTables({ ev, selfId }: { ev: RE.RaceEvent; selfId: string }) {
  const parts: React.ReactNode[] = [];
  if (ev.stage === "done") {
    const all = RE.overall(ev);
    parts.push(
      <div key="overall">
        <h3 className={styles.onlineHeading}>Overall</h3>
        <Table head={["Pos", "Driver", "Final"]} rows={all.map((r) => [String(r.position), r.name, r.letter])} selfIndex={all.findIndex((r) => r.id === selfId)} />
      </div>
    );
  }
  if (ev.stage === "finals" || ev.stage === "done") {
    for (const f of ev.finals) {
      if (!ev.races.some((r) => r.kind === "final" && r.letter === f.letter && r.results)) continue;
      const legs = f.letter === "A" ? ev.config.aLegs : 1;
      const table = RE.finalTable(ev, f.letter);
      const head = ["Pos", "Driver", ...(legs > 1 ? [...Array(legs).keys()].map((i) => `Leg ${i + 1}`).concat("Points") : ["Result"])];
      const rows = table.map((row, i) => {
        const cells = [String(i + 1), row.name];
        if (legs > 1) {
          for (let l = 0; l < legs; l++) {
            const p = row.positions[l] ?? 0;
            cells.push(RE.shortResult(row.results[l]) + (p > 0 ? ` (${p})` : ""));
          }
          cells.push(String(row.points));
        } else cells.push(RE.shortResult(row.results[0]));
        return cells;
      });
      parts.push(
        <div key={`final-${f.letter}`}>
          <h3 className={styles.onlineHeading}>
            {f.letter} Final{legs > 1 ? ` · ${legs} legs, best ${ev.config.aCountBest} count` : ""}
          </h3>
          <Table head={head} rows={rows} selfIndex={table.findIndex((r) => r.id === selfId)} />
        </div>
      );
    }
  }
  if (ev.stage === "break" || ev.stage === "finals" || ev.stage === "done") {
    parts.push(
      <div key="finals">
        <h3 className={styles.onlineHeading}>Finals</h3>
        {ev.finals.map((f) => (
          <p className={styles.modalHint} key={f.letter}>
            {f.letter} Final: {f.drivers.map((id) => RE.entryName(ev, id)).join(", ")}
          </p>
        ))}
      </div>
    );
  }
  if (ev.races.some((r) => r.kind === "qual" && r.results)) {
    const rounds = ev.config.ranking === "rounds";
    const table = RE.qualifyingTable(ev);
    const head = ["Pos", "Driver", ...[...Array(ev.config.rounds).keys()].map((i) => `R${i + 1}`), rounds ? "Points" : "Best"];
    const rows = table.map((row, i) => [
      String(i + 1),
      row.name,
      ...row.results.map((r, k) => RE.shortResult(r) + (rounds && row.positions[k] > 0 ? ` (${row.positions[k]})` : "")),
      rounds ? String(row.points) : RE.shortResult(row.best),
    ]);
    parts.push(
      <div key="qual">
        <h3 className={styles.onlineHeading}>
          Qualifying · {rounds ? `round by round, best ${ev.config.countBest} of ${ev.config.rounds} count` : "split (best result)"}
        </h3>
        <Table head={head} rows={rows} selfIndex={table.findIndex((r) => r.id === selfId)} />
      </div>
    );
  }
  if (ev.races.some((r) => r.kind === "seed" && r.results)) {
    const order = RE.seedingOrder(ev);
    const resultOf = (id: string) => {
      for (const r of ev.races) if (r.kind === "seed") {
        const found = r.results?.find((x) => x.id === id);
        if (found) return found;
      }
      return null;
    };
    parts.push(
      <div key="seed">
        <h3 className={styles.onlineHeading}>Seeding run</h3>
        <Table head={["Pos", "Driver", "Result"]} rows={order.map((id, i) => [String(i + 1), RE.entryName(ev, id), RE.shortResult(resultOf(id))])} selfIndex={order.indexOf(selfId)} />
      </div>
    );
  }
  return <>{parts}</>;
}
