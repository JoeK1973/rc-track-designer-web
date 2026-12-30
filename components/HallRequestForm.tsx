"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  beginRequest, finishRequest, megabytes, MOST_EACH, MOST_ONE, PICTURE_TYPES, sendPhoto, SLOTS,
  type HallDetails, type Sending, type Slot, type SlotId,
} from "@/lib/hallRequests";
import styles from "./HallRequests.module.css";

type Picked = { file: File; url: string };
type Pictures = Record<SlotId, Picked[]>;

const NONE: Pictures = { rostrum: [], rostrumWall: [], walls: [], ceiling: [], floor: [], board: [] };

const Optional = () => <span className={styles.optional}>Optional</span>;

export default function HallRequestForm() {
  const [pictures, setPictures] = useState<Pictures>(NONE);
  const [wrong, setWrong] = useState<Partial<Record<SlotId, string>>>({});
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<{ sent: number; of: number } | null>(null);
  const [sentFor, setSentFor] = useState("");
  // A try that stopped part way, and what it was of: the same again carries on from there.
  const unfinished = useRef<{ what: string; files: File[]; to: Sending } | null>(null);
  const shown = useRef<Pictures>(NONE);

  useEffect(() => {
    shown.current = pictures;
  }, [pictures]);
  useEffect(() => () => Object.values(shown.current).flat().forEach((p) => URL.revokeObjectURL(p.url)), []);

  const sending = progress !== null;

  // Leaving now would lose it.
  useEffect(() => {
    if (!sending) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [sending]);

  function add(slot: Slot, files: File[]) {
    const have = pictures[slot.id];
    const good: Picked[] = [];
    let why = "";
    for (const file of files) {
      if (!PICTURE_TYPES.includes(file.type)) why = `“${file.name}” can't be used: it needs to be a JPEG, PNG or WebP picture.`;
      else if (file.size > MOST_ONE) why = `“${file.name}” is ${megabytes(file.size)}. The most for one picture is ${megabytes(MOST_ONE)}.`;
      else if (have.length + good.length >= slot.most) why = `${slot.most} pictures is the most here.`;
      else good.push({ file, url: URL.createObjectURL(file) });
    }
    setPictures({ ...pictures, [slot.id]: [...have, ...good] });
    setWrong({ ...wrong, [slot.id]: why });
  }

  function takeOut(slot: SlotId, picked: Picked) {
    URL.revokeObjectURL(picked.url);
    setPictures({ ...pictures, [slot]: pictures[slot].filter((p) => p !== picked) });
    setWrong({ ...wrong, [slot]: "" });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    setError("");

    const form = new FormData(event.currentTarget);
    const text = (k: string) => String(form.get(k) ?? "").trim();
    const metres = (k: string) => (text(k) === "" ? null : Number(text(k)));

    const missing: Partial<Record<SlotId, string>> = {};
    for (const slot of SLOTS) {
      const short = slot.least - pictures[slot.id].length;
      if (short > 0) missing[slot.id] = slot.least === 1 ? "Please add a picture." : `Please add ${short} more picture${short > 1 ? "s" : ""}.`;
    }
    setWrong(missing);
    const first = SLOTS.find((slot) => missing[slot.id]);
    if (first) {
      setError("Some pictures that are needed are missing. They're marked above.");
      document.getElementById(`pick-${first.id}`)?.focus();
      return;
    }

    const details: HallDetails = {
      name: text("name"), club: text("club"), email: text("email"),
      trackLength: metres("trackLength") ?? 0, trackWidth: metres("trackWidth") ?? 0,
      hallLength: metres("hallLength"), hallWidth: metres("hallWidth"),
      carpet: text("carpet"), tape: text("tape") === "under" ? "under" : "over",
      loop: text("loop"), start: text("start"), facebook: text("facebook"),
    };
    const photos = SLOTS.flatMap((slot) => pictures[slot.id].map(({ file }) => ({ slot: slot.id, file })));
    const files = photos.map((p) => p.file);
    const bytes = files.reduce((sum, f) => sum + f.size, 0);
    if (bytes > MOST_EACH) {
      setError(`The pictures come to ${megabytes(bytes)}, and the most is ${megabytes(MOST_EACH)}. Please leave some out.`);
      return;
    }

    const what = JSON.stringify([details, photos.map((p) => p.slot)]);
    const before = unfinished.current;
    const same = before !== null && before.what === what && before.files.length === files.length && before.files.every((f, i) => f === files[i]);
    setProgress({ sent: same ? before.to.sent : 0, of: files.length });
    try {
      const to = same ? before.to : await beginRequest(details, photos);
      unfinished.current = { what, files, to };
      while (to.sent < files.length) {
        await sendPhoto(to, to.sent, files[to.sent]);
        to.sent += 1;
        setProgress({ sent: to.sent, of: files.length });
      }
      await finishRequest(to);
      unfinished.current = null;
      setSentFor(details.club);
      window.scrollTo(0, 0);
    } catch (e) {
      // (the server has let go of it: the next try starts afresh)
      if (e instanceof Error && /from the start/.test(e.message)) unfinished.current = null;
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setProgress(null);
    }
  }

  if (sentFor) {
    return (
      <main className={styles.page}>
        <section className={styles.card} role="status">
          <p className="eyebrow">REQUEST SENT</p>
          <h1>Thank you</h1>
          <p className={styles.lead}>The details and pictures for {sentFor} have arrived safely.</p>
        </section>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <p className="eyebrow">INDOOR ENVIRONMENT REQUEST</p>
      <h1>Request your club&apos;s hall</h1>
      <p className={styles.lead}>
        Send us the sizes and some pictures of your indoor track, so its hall can be made for the game and the website.
        Everything is needed unless it&apos;s marked optional. Only the site&apos;s administrators see what you send.
      </p>

      <form onSubmit={submit}>
        <fieldset className={styles.plain} disabled={sending}>
          <section className={styles.card}>
            <h2>About you</h2>
            <div className={styles.pair}>
              <label>Your name<input name="name" required maxLength={80} autoComplete="name" /></label>
              <label>Club name<input name="club" required maxLength={120} autoComplete="organization" /></label>
              <label><span>Email <Optional /></span><input name="email" type="email" maxLength={200} autoComplete="email" /><small>Only so we can ask you about the hall.</small></label>
              <label><span>Club&apos;s Facebook page <Optional /></span><input name="facebook" maxLength={300} placeholder="facebook.com/yourclub" /><small>This helps a lot.</small></label>
            </div>
          </section>

          <section className={styles.card}>
            <h2>Sizes</h2>
            <div className={styles.pair}>
              <label>Track length (metres)<input name="trackLength" type="number" inputMode="decimal" min={1} max={200} step="any" required /></label>
              <label>Track width (metres)<input name="trackWidth" type="number" inputMode="decimal" min={1} max={200} step="any" required /></label>
              <label><span>Hall length (metres) <Optional /></span><input name="hallLength" type="number" inputMode="decimal" min={1} max={200} step="any" /></label>
              <label><span>Hall width (metres) <Optional /></span><input name="hallWidth" type="number" inputMode="decimal" min={1} max={200} step="any" /></label>
            </div>
          </section>

          <section className={styles.card}>
            <h2>Carpet</h2>
            <label>Colour and type<input name="carpet" required maxLength={300} placeholder="For example: black ETS carpet, in 2 m strips" /></label>
            <div className={styles.choice} role="radiogroup" aria-labelledby="tape-title">
              <span id="tape-title">Where is the carpet tape?</span>
              <label><input type="radio" name="tape" value="under" required /> Underneath the carpet</label>
              <label><input type="radio" name="tape" value="over" required /> On top of the carpet</label>
            </div>
          </section>

          <section className={styles.card}>
            <h2>Timing and start</h2>
            <label>Where is the timing loop?<textarea name="loop" required maxLength={600} rows={3} placeholder="For example: on the straight in front of the rostrum, 8 m from its left-hand end" /></label>
            <label>Where do heats start?<textarea name="start" required maxLength={600} rows={3} placeholder="For example: 2 m before the timing loop, going left to right as the drivers see it" /></label>
          </section>

          <section className={styles.card}>
            <h2>Pictures</h2>
            <p className={styles.note}>
              Ordinary phone pictures are fine: JPEG, PNG or WebP, up to {megabytes(MOST_ONE)} each. Turned sideways (landscape) is best, with as much in as you can.
            </p>
            {SLOTS.map((slot) => {
              const have = pictures[slot.id];
              return (
                <div className={styles.slot} key={slot.id}>
                  <div>
                    <h3>{slot.title} {slot.least === 0 && <Optional />}</h3>
                    <p className={styles.note} id={`hint-${slot.id}`}>{slot.hint}</p>
                    {wrong[slot.id] && <p className={styles.wrong} id={`wrong-${slot.id}`}>{wrong[slot.id]}</p>}
                  </div>
                  <label className={`secondary-button ${styles.pick}`} aria-disabled={have.length >= slot.most}>
                    {have.length ? "Add another" : "Choose"}
                    <input
                      id={`pick-${slot.id}`} type="file" multiple accept={PICTURE_TYPES.join(",")} disabled={have.length >= slot.most}
                      aria-label={`${have.length ? "Add another picture" : "Choose pictures"}: ${slot.title}`} aria-describedby={`hint-${slot.id}${wrong[slot.id] ? ` wrong-${slot.id}` : ""}`}
                      onChange={(event) => {
                        add(slot, Array.from(event.target.files ?? []));
                        event.target.value = "";
                      }}
                    />
                  </label>
                  {have.length > 0 && (
                    <ul className={styles.thumbs}>
                      {have.map((p) => (
                        <li key={p.url}>
                          <img src={p.url} alt={p.file.name} />
                          <button type="button" onClick={() => takeOut(slot.id, p)} aria-label={`Take out ${p.file.name}`}>×</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </section>
        </fieldset>

        {error && <div className="auth-error" role="alert">{error}</div>}
        <div className={styles.send}>
          <button type="submit" className="primary-button" disabled={sending}>{sending ? "Sending…" : "Send request"}</button>
          {progress && (
            <div role="status">
              <progress value={progress.sent} max={progress.of} aria-label="Pictures sent" />
              <span>{progress.sent} of {progress.of} pictures sent. Please keep this page open.</span>
            </div>
          )}
        </div>
      </form>
    </main>
  );
}
