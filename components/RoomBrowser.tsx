"use client";

// The rooms open now, to join one: kept up to date while it's on the screen.
// The game's Multiplayer page has the same (scripts/multiplayer_page.gd).

import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { fetchRooms, MOST_PASSWORD, roomLine, roomName, type OpenRoom } from "@/lib/online/roomList";
import styles from "./RoomBrowser.module.css";

const LOOK_MS = 10000;

export default function RoomBrowser({ user, busy = false, onJoin }: { user: User; busy?: boolean; onJoin: (code: string) => void }) {
  const [rooms, setRooms] = useState<OpenRoom[] | null>(null);
  const [error, setError] = useState("");
  const looking = useRef(false);

  const look = useCallback(async () => {
    if (looking.current || document.hidden) return;
    looking.current = true;
    try {
      setRooms(await fetchRooms(user.uid, await user.getIdToken()));
      setError("");
    } catch (reason) {
      setError(reason instanceof TypeError ? "Couldn't load the rooms (no connection)." : reason instanceof Error ? reason.message : String(reason));
    } finally {
      looking.current = false;
    }
  }, [user]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void look();
    const id = window.setInterval(() => void look(), LOOK_MS);
    const back = () => void look();
    document.addEventListener("visibilitychange", back);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", back);
    };
  }, [look]);

  return (
    <section className={styles.browser} aria-label="Rooms open now">
      <div className={styles.top}>
        <h3>Rooms open now</h3>
        <button type="button" className={styles.button} onClick={() => void look()}>
          Refresh
        </button>
      </div>
      {error ? (
        <p className={styles.note}>{error}</p>
      ) : !rooms ? (
        <p className={styles.note}>Looking…</p>
      ) : rooms.length === 0 ? (
        <p className={styles.note}>Nobody has a room open just now. Host one and it&apos;s listed here for everyone else.</p>
      ) : null}
      {rooms && rooms.length > 0 && (
        <ul className={styles.list}>
          {rooms.map((room) => (
            <li key={room.code}>
              <div className={styles.what}>
                <strong>{roomName(room.host)}</strong>
                <small>{roomLine(room)}</small>
              </div>
              <span className={styles.count}>
                {room.locked && (
                  <span role="img" aria-label="Needs a password" title="Needs a password">
                    🔒{" "}
                  </span>
                )}
                {room.players} driver{room.players === 1 ? "" : "s"}
              </span>
              <button
                type="button"
                className={styles.button}
                disabled={busy || room.mine || room.outdoor}
                title={room.outdoor ? "Outdoor tracks need the RC Track Designer game" : undefined}
                onClick={() => onJoin(room.code)}
              >
                {room.mine ? "Yours" : room.outdoor ? "Game only" : "Join"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** For the room we're about to host. */
export function HostPassword({ value, onChange }: { value: string; onChange: (to: string) => void }) {
  return (
    <input
      className={styles.password}
      value={value}
      maxLength={MOST_PASSWORD}
      autoComplete="off"
      placeholder="Password for the room you host (leave empty to let anyone in)"
      aria-label="Password for the room you host"
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
