"use client";

// The replays saved in this browser: every session driven is here, the last
// few and the ones kept.

import { useEffect, useState } from "react";
import type { Replay } from "@/components/drive/replay";
import { deleteReplay, keepReplay, listReplays, loadReplay, RECENT_REPLAYS, type ReplayEntry } from "@/components/drive/replayStore";
import styles from "./SimHome.module.css";

const length = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export default function Replays({ onBack, onWatch }: { onBack: () => void; onWatch: (replay: Replay, kept: boolean) => void }) {
  const [list, setList] = useState<ReplayEntry[] | null>(null);
  const [error, setError] = useState("");
  const [sure, setSure] = useState(""); // the one about to be deleted
  const failed = (e: unknown) => setError(`Replays couldn't be read in this browser: ${e instanceof Error ? e.message : String(e)}`);
  const refresh = () => listReplays().then(setList).catch(failed);
  useEffect(() => {
    listReplays().then(setList).catch(failed);
  }, []);
  const watch = (entry: ReplayEntry) =>
    loadReplay(entry.id)
      .then((replay) => (replay ? onWatch(replay, entry.kept) : setError("That replay is no longer there.")))
      .catch(failed);
  return (
    <>
      <div className={styles.top}>
        <h2>Replays</h2>
        <button type="button" className={styles.button} onClick={onBack}>
          Back
        </button>
      </div>
      <p className={styles.hint}>
        Every session you drive, and every race you drive or watch in a room, is saved here by itself. The last {RECENT_REPLAYS} stay, and any you
        keep stay until you delete them. They&apos;re in this browser only.
      </p>
      {error && <p className={styles.error}>{error}</p>}
      <div className={styles.list}>
        {list === null && !error && <p className={styles.hint}>Loading replays…</p>}
        {list?.length === 0 && <p className={styles.hint}>No replays yet: drive a session and it will be here.</p>}
        {list?.map((r) => (
          <div key={r.id} className={styles.replay}>
            <button type="button" className={styles.track} onClick={() => void watch(r)} title="Watch it">
              <span>
                ▶ {r.what} · {r.track || "Untitled track"}
              </span>
              <small>
                {new Date(r.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {length(r.seconds)}
                {r.cars > 1 ? ` · ${r.cars} cars` : ""}
              </small>
            </button>
            <button type="button" className={`${styles.button} ${r.kept ? styles.on : ""}`} aria-pressed={r.kept} onClick={() => void keepReplay(r.id, !r.kept).then(refresh).catch(failed)}>
              {r.kept ? "★ Kept" : "☆ Keep"}
            </button>
            <button
              type="button"
              className={styles.button}
              onBlur={() => setSure("")}
              onClick={() => {
                if (sure !== r.id) setSure(r.id);
                else void deleteReplay(r.id).then(refresh).catch(failed);
              }}
            >
              {sure === r.id ? "Really delete?" : "Delete"}
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
