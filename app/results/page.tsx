"use client";

// Race events: results saved by each event's host, from the website's online
// rooms and the Godot game (raceEvents in Firestore).

import { useEffect, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { listEvents, type StoredEvent } from "@/lib/online/raceEventStore";
import { classNameOf, overall, people } from "@/lib/online/raceEvent";
import { EventTables } from "@/components/drive/EventPanel";
import styles from "./results.module.css";

const dateText = (d: Date | null) =>
  d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

export default function ResultsPage() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [events, setEvents] = useState<StoredEvent[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<StoredEvent | null>(null);

  useEffect(
    () =>
      onAuthStateChanged(auth, (next) => {
        setUser(next);
        setReady(true);
      }),
    []
  );

  useEffect(() => {
    if (!user) return;
    listEvents()
      .then((list) => {
        setEvents(list);
        const wanted = new URLSearchParams(window.location.search).get("event");
        if (wanted) setOpen(list.find((e) => e.id === wanted) ?? null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [user]);

  const show = (ev: StoredEvent | null) => {
    setOpen(ev);
    const url = ev ? `/results?event=${ev.id}` : "/results";
    window.history.replaceState(null, "", url);
  };

  return (
    <main className="public-tracks-page">
      <div className="public-tracks-header">
        <div>
          <p className="eyebrow">RESULTS</p>
          <h1>Race events</h1>
          <p>Heats, qualifying and finals from online race events, run in a room on the website or in the game.</p>
        </div>
      </div>

      {!ready ? (
        <section className="public-tracks-empty">Loading…</section>
      ) : !user ? (
        <section className="public-tracks-login">
          <p>
            <Link href="/login?next=/results">Sign in</Link> to see results.
          </p>
        </section>
      ) : error ? (
        <section className="public-tracks-empty">Couldn&apos;t load results: {error}</section>
      ) : events === null ? (
        <section className="public-tracks-empty">Loading results…</section>
      ) : open ? (
        <>
          <button type="button" className={styles.back} onClick={() => show(null)}>
            ← All events
          </button>
          <section className={styles.card}>
            <h2>{open.trackName || "Unnamed track"}</h2>
            <p className={styles.meta} style={{ color: "#aeb9c2" }}>
              {dateText(open.updatedAt)} · hosted by {open.hostName || "?"} · {people(open).length} drivers ·{" "}
              {open.stage === "done" ? "Finished" : "Qualifying done"}
            </p>
            <EventTables ev={open} selfId={user.uid} />
          </section>
        </>
      ) : events.length === 0 ? (
        <section className="public-tracks-empty">No race events yet. Host a room in the sim and set one up from the online panel.</section>
      ) : (
        <div className={styles.list}>
          {events.map((ev) => {
            const won = ev.stage !== "done" ? [] : ev.config.classes.flatMap((cls) => {
              const first = overall(ev, cls)[0];
              return first ? [first.name + (ev.config.classes.length > 1 ? ` (${classNameOf(cls)})` : "")] : [];
            });
            return (
              <button key={ev.id} type="button" className={styles.item} onClick={() => show(ev)}>
                <span>
                  <strong>{ev.trackName || "Unnamed track"}</strong>
                  <br />
                  <span className={styles.meta}>
                    {dateText(ev.updatedAt)} · hosted by {ev.hostName || "?"} · {people(ev).length} drivers
                  </span>
                </span>
                <span className={styles.meta}>{ev.stage === "done" ? (won.length > 0 ? `Winner${won.length === 1 ? "" : "s"}: ${won.join(", ")}` : "Finished") : "Qualifying done"}</span>
              </button>
            );
          })}
        </div>
      )}
    </main>
  );
}
