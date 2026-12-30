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
const TABS = ["Classes", "Qualifying", "Finals", "Breaks", "Heats"] as const;

const LEVEL_NAMES: Record<RE.Level, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };

/** What a class's name goes in front of (only with more than one class). */
const tagged = (ev: RE.RaceEvent, cls: string, text: string) => (ev.config.classes.length > 1 ? `${RE.classNameOf(cls)} · ${text}` : text);

/** "3 drivers and 5 computer drivers" */
export function driversText(ev: RE.RaceEvent) {
  const people = RE.people(ev).length;
  const bots = ev.entries.length - people;
  return `${people} driver${people === 1 ? "" : "s"}${bots > 0 ? ` and ${bots} computer driver${bots === 1 ? "" : "s"}` : ""}`;
}

/** The whole set-up in a line (the game's summary() has the same words). */
function setupSummary(cfg: RE.EventConfig) {
  const parts: string[] = [];
  if (!cfg.classes.includes(""))
    parts.push(cfg.classes.map((c) => RE.classNameOf(c) + (cfg.limits[c] ? ` (${RE.limitsText(cfg.limits[c])})` : "")).join(" + "));
  if (cfg.seeding) parts.push(`${cfg.seedMinutes} min seeding run`);
  parts.push(`${cfg.rounds} round${cfg.rounds === 1 ? "" : "s"} of ${cfg.heatMinutes} min`);
  if (cfg.fill) parts.push(`heats made up to ${cfg.heatSize} with computer drivers`);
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
  const [tab, setTab] = useState<(typeof TABS)[number]>("Classes");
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
          anyone who joins during setup is added, and you can put latecomers in any heat.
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

  /** A driver's name; a computer driver's has its level, and for the host changes it when pressed. */
  const driver = (id: string) => {
    const e = RE.entryOf(ev, id);
    if (!e?.ai) return <span>{name(id)}</span>;
    const text = `${e.name} · ${LEVEL_NAMES[e.ai]}`;
    if (!host || !race.canSetLevel(id)) return <span className={styles.eventComputer}>{text}</span>;
    const next = RE.LEVELS[(RE.LEVELS.indexOf(e.ai) + 1) % RE.LEVELS.length];
    return (
      <button type="button" className={`${styles.button} ${styles.eventComputer}`} title="Press to change how good this driver is" onClick={() => race.eventLevel(id, next)}>
        {text}
      </button>
    );
  };

  const heats = () => {
    const edit = host && RE.canEditHeats(ev);
    return (
      <>
        {ev.heats.map((heat, h) => {
          const before = ev.heats[h - 1]?.cls === heat.cls;
          const after = ev.heats[h + 1]?.cls === heat.cls;
          return (
            <div className={styles.eventRow} key={h}>
              <span>
                Heat {h + 1}
                {cfg.classes.length > 1 && <small> {RE.classNameOf(heat.cls)}</small>}
              </span>
              {heat.drivers.map((id) => {
                const person = !RE.isComputer(ev, id);
                return (
                  <span className={styles.eventChip} key={id}>
                    {edit && person && before && (
                      <button type="button" className={styles.button} aria-label={`${name(id)}: to the heat before`} onClick={() => race.eventMove(id, h - 1, h)}>
                        ◀
                      </button>
                    )}
                    {driver(id)}
                    {edit && person && (
                      <button
                        type="button"
                        className={styles.button}
                        aria-label={`${name(id)}: to the heat after`}
                        onClick={() => race.eventMove(id, after ? h + 1 : ev.heats.length, h)}
                      >
                        ▶
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          );
        })}
        {edit && <p className={styles.modalHint}>◀ ▶ move a driver to the heat before or after (past the last heat makes a new one). Up to {cfg.heatSize} a heat.</p>}
      </>
    );
  };

  /** A button that's on or off. */
  const tick = (key: string, text: string, on: boolean, able: boolean, press: () => void) => (
    <button key={key} type="button" className={`${styles.button} ${styles.eventChoice}`} aria-pressed={on} disabled={!able} onClick={press}>
      {on ? "✓ " : ""}
      {text}
    </button>
  );
  const setLimit = (cls: string, limit: RE.Limits) => set({ limits: { ...cfg.limits, [cls]: limit } });

  /** The classes in the meeting, the host's rules for their cars, and who's in what. */
  const classes = () => {
    const mine = RE.entryOf(ev, selfId)?.classes ?? [];
    const people = ev.entries.filter((e) => !e.ai).sort((a, b) => Number(b.id === selfId) - Number(a.id === selfId));
    const driving = race.meetingClass();
    return (
      <>
        <p className={styles.modalHint}>Each class has its own heats, table and finals. A driver can be in more than one.</p>
        {row(
          "Car classes",
          "",
          (editable ? race.classChoices() : cfg.classes).map((cls) => {
            const on = cfg.classes.includes(cls);
            return tick(cls, RE.classNameOf(cls), on, editable && !(on && cfg.classes.length === 1), () =>
              set({ classes: on ? cfg.classes.filter((c) => c !== cls) : [...cfg.classes, cls] })
            );
          })
        )}
        {cfg.classes.map((cls) => {
          const rule = RE.limitsFor(ev, cls);
          if (RE.GEARED.includes(cls)) {
            const least = rule.minFdr ?? RE.FDR_LEAST;
            const by = (d: number) => {
              const to = Math.min(RE.FDR_MOST, Math.max(RE.FDR_LEAST, Math.round((least + d) * 10) / 10));
              return (
                editable && (
                  <button key={d} type="button" className={styles.button} disabled={to === least} aria-label={`${RE.classNameOf(cls)} lowest FDR: ${Math.abs(d)} ${d < 0 ? "lower" : "higher"}`} onClick={() => setLimit(cls, { minFdr: to })}>
                    {d < 0 ? "−" : "+"}
                    {Math.abs(d)}
                  </button>
                )
              );
            };
            return row(
              `${RE.classNameOf(cls)}: lowest FDR`,
              "A car geared lower than this on its setup sheet races at this",
              <>
                {by(-0.5)}
                {by(-0.1)}
                <span className={styles.eventValue}>{rule.minFdr === undefined ? "Any" : least.toFixed(1)}</span>
                {by(0.1)}
                {by(0.5)}
              </>
            );
          }
          if (!RE.TYRED.includes(cls)) return null;
          const kinds: Array<[RE.Limits["tyres"], string]> = [
            [undefined, "Any"],
            ["foam", "Foam only"],
            ["rubber", "Rubber only"],
          ];
          return row(
            `${RE.classNameOf(cls)}: tyres`,
            "Everyone in the class races on these",
            editable ? (
              kinds.map(([kind, text]) => tick(text, text, rule.tyres === kind, true, () => setLimit(cls, kind ? { tyres: kind } : {})))
            ) : (
              <span className={styles.eventValue}>{kinds.find(([kind]) => rule.tyres === kind)?.[1]}</span>
            )
          );
        })}
        <h3 className={styles.onlineHeading}>Who&apos;s in what</h3>
        {people.map((e) => (
          <div className={styles.setupRow} key={e.id}>
            <div>
              <strong>
                {e.name}
                {e.id === selfId ? " (you)" : ""}
              </strong>
            </div>
            <div className={styles.setupControl}>
              {cfg.classes.map((cls) => {
                const on = e.classes.includes(cls);
                return tick(cls, RE.classNameOf(cls), on, e.id === selfId || host, () => (e.id === selfId ? race.eventEnter(cls, !on) : race.eventEnterFor(e.id, cls, !on)));
              })}
            </div>
          </div>
        ))}
        {mine.length > 1 &&
          row(
            "Your car now",
            "To try, or set up, before the start. In the meeting it changes by itself for each race",
            mine.map((cls) => tick(cls, RE.classNameOf(cls), driving === cls, true, () => race.tryClass(cls)))
          )}
        {host &&
          race.sortedPlayers().filter((p) => !race.knowsMeetings(p.id)).map((p) => (
            <p className={styles.modalHint} key={p.id}>
              {p.name} can only watch: they need the latest version.
            </p>
          ))}
      </>
    );
  };

  /** The settings for the computer drivers. */
  const computers = () => {
    const bots = ev.entries.filter((e) => e.ai);
    const level = bots.every((e) => e.ai === bots[0].ai) ? bots[0]?.ai : undefined;
    return (
      <>
        {choice("Fill empty places with computer drivers", `Every heat is made up to ${cfg.heatSize}. When someone joins, they take a computer driver's place`, "fill", [
          [false, "Off"],
          [true, "On"],
        ])}
        {cfg.fill &&
          bots.length > 0 &&
          row(
            "How good they all are",
            host ? "Or press one of them in a heat below to change just that one" : "",
            editable ? (
              RE.LEVELS.map((l) => tick(l, LEVEL_NAMES[l], level === l, true, () => race.eventAllLevels(l)))
            ) : (
              <span className={styles.eventValue}>{level ? LEVEL_NAMES[level] : "Mixed"}</span>
            )
          )}
      </>
    );
  };

  /**
   * The people in the room, for the host to put in any heat or final still to
   * come. outside: those who aren't in the meeting (they came in late, or are back
   * again); otherwise the ones who are, who may want to move.
   */
  const lateDrivers = (outside: boolean) => {
    if (!host)
      return outside && !RE.entryOf(ev, selfId) ? (
        <p className={styles.eventNext}>You&apos;ve come in during the meeting, so you&apos;re watching for now. The host can put you in a heat.</p>
      ) : null;
    const people = race.sortedPlayers().filter((p) => !RE.entryOf(ev, p.id) === outside);
    if (people.length === 0) return null;
    return (
      <>
        <h3 className={styles.onlineHeading}>{outside ? "In the room, but not in the meeting" : "Move a driver, or add a race"}</h3>
        {people.map((p) => {
          const all = race.eventPlaces(p.id);
          const there = all.filter((x) => x.in).map((x) => x.title);
          const free = all.filter((x) => !x.in && !x.full);
          const note = !race.knowsMeetings(p.id)
            ? "Can only watch: they need the latest version"
            : there.length > 0
              ? `Next in: ${there.join(", ")}`
              : outside && free.length > 0
                ? "They can still race: pick a heat"
                : "No more races as it stands";
          return (
            <div className={styles.setupRow} key={p.id}>
              <div>
                <strong>
                  {p.name}
                  {p.id === selfId ? " (you)" : ""}
                </strong>
                <small>{note}</small>
              </div>
              {free.length > 0 && (
                <div className={styles.setupControl}>
                  <select className={styles.placeSelect} value="" aria-label={`Put ${p.name} in a race`} onChange={(e) => race.eventPlace(p.id, free[Number(e.target.value)])}>
                    <option value="" disabled>
                      {there.length > 0 ? "Move, or add…" : "Put them in…"}
                    </option>
                    {free.map((x, i) => (
                      <option key={x.title} value={i}>
                        {x.title}
                        {x.count > 0 ? ` · ${x.count} in it` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          );
        })}
      </>
    );
  };

  return (
    <>
      <h3 className={styles.onlineHeading}>
        Race event · {STAGES[ev.stage]} · {driversText(ev)}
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
            {tab === "Classes" && classes()}
            {tab === "Qualifying" && (
              <>
                {stepper("Rounds", "How many times each heat runs", "rounds", 1, 10)}
                {stepper("Heat length", "", "heatMinutes", 1, 30, " min")}
                {stepper("Drivers in a heat", "At most", "heatSize", 2, RE.MAX_HEAT)}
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
                {stepper("Drivers per final", "Finals run from the lowest letter up; the A final is last", "finalSize", 2, RE.MAX_HEAT)}
                {stepper("Final length", "", "finalMinutes", 1, 60, " min")}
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
            {tab === "Heats" && computers()}
            {tab === "Heats" &&
              (cfg.seeding ? (
                <>
                  {cfg.classes.map((cls) => (
                    <div className={styles.eventRow} key={cls}>
                      <span>{tagged(ev, cls, "Drivers")}</span>
                      {ev.entries.filter((e) => e.classes.includes(cls)).map((e) => (
                        <span className={styles.eventChip} key={e.id}>
                          {driver(e.id)}
                        </span>
                      ))}
                    </div>
                  ))}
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
              <button type="button" className={`${styles.button} ${styles.vrButton}`} disabled={busy || ev.heats.length === 0} onClick={() => race.eventStart()}>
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
          {lateDrivers(true)}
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
                {RE.limitsText(RE.limitsFor(ev, next.cls)) && ` · ${RE.limitsText(RE.limitsFor(ev, next.cls))}`}
              </p>
              {(snapshot.nextAt > 0 || held) && (
                <p className={styles.eventNext}>
                  Starts in {clock(Math.min(cfg.gapSeconds ?? Infinity, (held ? snapshot.nextHeld : snapshot.nextAt - now) / 1000))}
                  {held ? " · on hold" : ""}
                </p>
              )}
              {cfg.gapSeconds !== undefined && <ReadyPanel race={race} snapshot={snapshot} selfId={selfId} />}
              {next.drivers.some((id) => RE.isComputer(ev, id)) && (
                <div className={styles.eventRow}>
                  <span>Computer drivers in it{host ? " (press one to change its level)" : ""}</span>
                  {next.drivers.filter((id) => RE.isComputer(ev, id)).map((id) => (
                    <span className={styles.eventChip} key={id}>
                      {driver(id)}
                    </span>
                  ))}
                </div>
              )}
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
              <h3 className={styles.onlineHeading}>Qualifying heats{cfg.seeding ? " (from the seeding run)" : ""}</h3>
              {heats()}
            </>
          )}
          {lateDrivers(false)}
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
  return (
    <>
      {ev.config.classes.map((cls) => (
        <ClassTables key={cls} ev={ev} cls={cls} selfId={selfId} />
      ))}
    </>
  );
}

function ClassTables({ ev, cls, selfId }: { ev: RE.RaceEvent; cls: string; selfId: string }) {
  const finals = ev.finals.filter((f) => f.cls === cls);
  const parts: React.ReactNode[] = [];
  if (ev.stage === "done") {
    const all = RE.overall(ev, cls);
    parts.push(
      <div key="overall">
        <h3 className={styles.onlineHeading}>{tagged(ev, cls, "Overall")}</h3>
        <Table head={["Pos", "Driver", "Final"]} rows={all.map((r) => [String(r.position), r.name, r.letter])} selfIndex={all.findIndex((r) => r.id === selfId)} />
      </div>
    );
  }
  if (ev.stage === "finals" || ev.stage === "done") {
    for (const f of finals) {
      if (!ev.races.some((r) => r.kind === "final" && r.cls === cls && r.letter === f.letter && r.results)) continue;
      const legs = f.letter === "A" ? ev.config.aLegs : 1;
      const table = RE.finalTable(ev, f.letter, cls);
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
            {tagged(ev, cls, `${f.letter} Final`)}{legs > 1 ? ` · ${legs} legs, best ${ev.config.aCountBest} count` : ""}
          </h3>
          <Table head={head} rows={rows} selfIndex={table.findIndex((r) => r.id === selfId)} />
        </div>
      );
    }
  }
  if (finals.length > 0 && (ev.stage === "break" || ev.stage === "finals" || ev.stage === "done")) {
    parts.push(
      <div key="finals">
        <h3 className={styles.onlineHeading}>{tagged(ev, cls, "Finals")}</h3>
        {finals.map((f) => (
          <p className={styles.modalHint} key={f.letter}>
            {f.letter} Final: {f.drivers.map((id) => RE.entryName(ev, id)).join(", ")}
          </p>
        ))}
      </div>
    );
  }
  if (ev.races.some((r) => r.kind === "qual" && r.cls === cls && r.results)) {
    const rounds = ev.config.ranking === "rounds";
    const table = RE.qualifyingTable(ev, cls);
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
          {tagged(ev, cls, "Qualifying")} · {rounds ? `round by round, best ${ev.config.countBest} of ${ev.config.rounds} count` : "split (best result)"}
        </h3>
        <Table head={head} rows={rows} selfIndex={table.findIndex((r) => r.id === selfId)} />
      </div>
    );
  }
  if (ev.races.some((r) => r.kind === "seed" && r.cls === cls && r.results)) {
    const order = RE.seedingOrder(ev, cls);
    const resultOf = (id: string) => {
      for (const r of ev.races) if (r.kind === "seed" && r.cls === cls) {
        const found = r.results?.find((x) => x.id === id);
        if (found) return found;
      }
      return null;
    };
    parts.push(
      <div key="seed">
        <h3 className={styles.onlineHeading}>{tagged(ev, cls, "Seeding run")}</h3>
        <Table head={["Pos", "Driver", "Result"]} rows={order.map((id, i) => [String(i + 1), RE.entryName(ev, id), RE.shortResult(resultOf(id))])} selfIndex={order.indexOf(selfId)} />
      </div>
    );
  }
  return <>{parts}</>;
}
