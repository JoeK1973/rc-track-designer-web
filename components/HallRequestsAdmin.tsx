"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteRequest, detailRows, fetchPhoto, listRequests, megabytes, photoFileName, SLOTS, zipRequest, type HallRequest,
} from "@/lib/hallRequests";
import styles from "./HallRequests.module.css";

type Token = () => Promise<string>;
type Shown = { file: Blob; url: string };

const when = (time: number) => new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const why = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

/** The Admin page's list of clubs' halls to make. */
export default function HallRequestsAdmin({ getToken }: { getToken: Token }) {
  const [found, setFound] = useState<{ requests: HallRequest[]; used: number; most: number } | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setFound(await listRequests(await getToken()));
    } catch (e) {
      setError(why(e));
    }
  }, [getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="admin-card">
      <div className="admin-card-toolbar">
        <div>
          <h2>Indoor environment requests</h2>
          <p>
            Halls that clubs have asked for, the newest first.
            {found && ` ${megabytes(found.used)} of ${megabytes(found.most)} used by their pictures.`}
          </p>
        </div>
        <button type="button" className="secondary-button" onClick={() => void load()}>Refresh</button>
      </div>

      {error && <div className="admin-alert admin-alert-error" role="alert">{error}</div>}
      {!found && !error && <p className={styles.note}>Loading requests…</p>}
      {found?.requests.length === 0 && <p className={styles.note}>No requests yet. Clubs send them from the page “Request your club&apos;s hall”.</p>}

      <ul className={styles.requests}>
        {found?.requests.map((r) => (
          <li key={r.id}>
            <button type="button" className={styles.request} aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? "" : r.id)}>
              <strong>{r.details.club}</strong>
              <span>{r.details.name}</span>
              <span>{r.photos.length} pictures, {megabytes(r.bytes)}</span>
              <span>{when(r.created)}</span>
              <span aria-hidden="true">{open === r.id ? "▴" : "▾"}</span>
            </button>
            {open === r.id && <OneRequest request={r} getToken={getToken} onDeleted={() => void load()} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function OneRequest({ request, getToken, onDeleted }: { request: HallRequest; getToken: Token; onDeleted: () => void }) {
  const [shown, setShown] = useState<Record<number, Shown>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  // Each picture is only asked for once, for the page and the download alike.
  const asked = useRef(new Map<number, Promise<Shown>>());

  const picture = useCallback((n: number) => {
    const mine = asked.current;
    const before = mine.get(n);
    if (before) return before;
    const one = (async () => {
      const file = await fetchPhoto(await getToken(), request.id, n);
      // (closed since it was asked for: there's nowhere to show it)
      const closed = asked.current !== mine;
      const got = { file, url: closed ? "" : URL.createObjectURL(file) };
      if (!closed) setShown((s) => ({ ...s, [n]: got }));
      return got;
    })();
    mine.set(n, one);
    // (so that one that didn't come can be asked for again)
    one.catch(() => mine.delete(n));
    return one;
  }, [getToken, request.id]);

  // A few at a time.
  const all = useCallback(async () => {
    const got: Blob[] = [];
    let next = 0;
    await Promise.all([1, 2, 3].map(async () => {
      while (next < request.photos.length) {
        const i = next++;
        got[i] = (await picture(request.photos[i].n)).file;
      }
    }));
    return got;
  }, [picture, request.photos]);

  useEffect(() => {
    const pictures = asked.current;
    all().catch((e) => asked.current === pictures && setError(why(e)));
    return () => {
      asked.current = new Map();
      pictures.forEach((p) => p.then((s) => s.url && URL.revokeObjectURL(s.url), () => {}));
    };
  }, [all]);

  async function download() {
    setBusy("download");
    setError("");
    try {
      const { name, file } = await zipRequest(request, await all());
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError(why(e));
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    if (!window.confirm(`Delete the request from ${request.details.club}, with its pictures? This can't be undone.`)) return;
    setBusy("delete");
    setError("");
    try {
      await deleteRequest(await getToken(), request.id);
      onDeleted();
    } catch (e) {
      setError(why(e));
      setBusy("");
    }
  }

  return (
    <div className={styles.opened}>
      <div className={styles.actions}>
        <button type="button" className="admin-primary-button" onClick={() => void download()} disabled={busy !== ""}>
          {busy === "download" ? "Getting them ready…" : "Download all pictures"}
        </button>
        <button type="button" className={`danger-action ${styles.delete}`} onClick={() => void remove()} disabled={busy !== ""}>
          {busy === "delete" ? "Deleting…" : "Delete request"}
        </button>
      </div>
      {error && <div className="admin-alert admin-alert-error" role="alert">{error}</div>}

      <dl className={styles.details}>
        {detailRows(request.details).map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{k === "Facebook page" ? <FacebookLink text={v} /> : v}</dd></div>
        ))}
      </dl>

      {SLOTS.map((slot) => {
        const photos = request.photos.filter((p) => p.slot === slot.id);
        return photos.length > 0 && (
          <div key={slot.id}>
            <h3>{slot.title}</h3>
            <div className={styles.photos}>
              {photos.map((p) => {
                const got = shown[p.n];
                const name = photoFileName(request, p);
                return got
                  ? <a key={p.n} href={got.url} target="_blank" rel="noreferrer" title="Open it full size"><img src={got.url} alt={name} /></a>
                  : <span key={p.n} className={styles.waiting}>Loading…</span>;
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A link only if it really goes to Facebook: anyone can send one of these. */
function FacebookLink({ text }: { text: string }) {
  let url: URL | null = null;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    /* only words */
  }
  if (!url || !/(^|\.)(facebook|fb)\.com$/.test(url.hostname)) return <>{text}</>;
  return <a href={url.href} target="_blank" rel="noreferrer">{text}</a>;
}
