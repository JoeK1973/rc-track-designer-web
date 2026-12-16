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

  const stepper = (label: string, key: keyof RE.EventConfig, lo: number, hi: number, unit = "") => (
    <div className={styles.eventRow} key={key}>
      <span>{label}</span>
      {editable && (
        <button type="button" className={styles.button} disabled={Number(cfg[key]) <= lo} onClick={() => set({ [key]: Number(cfg[key]) - 1 })}>
          −
        </button>
      )}
      <span className={styles.eventValue}>
        {String(cfg[key])}
        {unit}
      </span>
      {editable && (
        <button type="button" className={styles.button} disabled={Number(cfg[key]) >= hi} onClick={() => set({ [key]: Number(cfg[key]) + 1 })}>
          +
        </button>
      )}
    </div>
  );
  const choice = (label: string, key: keyof RE.EventConfig, options: Array<[string | boolean, string]>) => (
    <div className={styles.eventRow} key={key}>
      <span>{label}</span>
      {options.map(([value, text]) => (
        <button
          key={String(value)}
          type="button"
          className={`${styles.button} ${styles.eventChoice}`}
          aria-pressed={cfg[key] === value}
          disabled={!editable}
          onClick={() => set({ [key]: value })}
        >
          {text}
        </button>
      ))}
    </div>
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
          <h3 className={styles.onlineHeading}>Qualifying</h3>
          {stepper("Rounds", "rounds", 1, 10)}
          {stepper("Heat length", "heatMinutes", 1, 30, " min")}
          {choice("Ranking", "ranking", [
            ["split", "Split (laps + time)"],
            ["rounds", "Round by round"],
          ])}
          {cfg.ranking === "rounds" && stepper("Rounds that count", "countBest", 1, cfg.rounds)}
          {choice("Seeding run", "seeding", [
            [false, "Off"],
            [true, "On"],
          ])}
          {cfg.seeding && stepper("Seeding run length", "seedMinutes", 1, 10, " min")}
          {cfg.seeding && <p className={styles.modalHint}>A seeding run in random heats comes first; its results set the qualifying heats.</p>}
          <h3 className={styles.onlineHeading}>Finals</h3>
          {stepper("Drivers per final", "finalSize", 2, 6)}
          {stepper("Final length", "finalMinutes", 1, 30, " min")}
          {choice("Bump-ups", "bumpUps", [
            [false, "Off"],
            [true, "On"],
          ])}
          {cfg.bumpUps && stepper("Drivers bumped up", "bumpCount", 1, cfg.finalSize - 1)}
          {stepper("A final legs", "aLegs", 1, 5)}
          {cfg.aLegs > 1 && stepper("A final legs that count", "aCountBest", 1, cfg.aLegs)}
          <p className={styles.modalHint}>Finals run from the lowest letter up; the A final is last. Other finals are one leg.</p>
          <h3 className={styles.onlineHeading}>Between races</h3>
          <div className={styles.eventRow}>
            <span>Gap to next heat</span>
            {editable && (
              <button type="button" className={styles.button} disabled={cfg.gapSeconds <= 30} onClick={() => set({ gapSeconds: cfg.gapSeconds - 30 })}>
                −
              </button>
            )}
            <span className={styles.eventValue}>{clock(cfg.gapSeconds ?? 120)} min</span>
            {editable && (
              <button type="button" className={styles.button} disabled={cfg.gapSeconds >= 600} onClick={() => set({ gapSeconds: cfg.gapSeconds + 30 })}>
                +
              </button>
            )}
          </div>
          <p className={styles.modalHint}>
            Each race starts by itself this long after the last one ends. The drivers in it can practise until 30 seconds
            before, when their cars are put in their starting places.
          </p>
          <h3 className={styles.onlineHeading}>Comfort break before the finals</h3>
          {choice("Break", "breakOn", [
            [false, "Host starts the finals"],
            [true, "Timed"],
          ])}
          {cfg.breakOn && stepper("Break length", "breakMinutes", 1, 60, " min")}
          <h3 className={styles.onlineHeading}>Qualifying heats{cfg.seeding ? " (set by the seeding run)" : ""}</h3>
          {!cfg.seeding && heats()}
          {host ? (
            <div className={styles.onlineActions}>
              {!cfg.seeding && (
                <button type="button" className={styles.button} onClick={() => race.eventAllocateRandom()}>
                  Random heats
                </button>
              )}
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
