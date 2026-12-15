// Your saved car setups, kept with your account (setups/{uid}, see
// firestore.rules) as well as in this browser, and shared with the Godot game
// (scripts/setup_sheet.gd). One read when the setup sheet opens, one write
// when a setup is saved or deleted.

import { doc, getDoc, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firestore";
import { loadSavedSetups, normaliseSetup, storeSavedSetups, type CarSetup } from "@/components/drive/carSetup";

const NOTES_KEY = "rc-sim-setups-synced";

/**
 * names: the setups an account had last time, so that one deleted somewhere
 * else isn't taken for a new one here. unsaved: those saved here since that
 * the account doesn't have yet.
 */
type Notes = { names: string[]; unsaved: string[] };

function loadNotes(): Notes {
  try {
    const notes = JSON.parse(window.localStorage.getItem(NOTES_KEY) ?? "{}");
    return { names: Array.isArray(notes.names) ? notes.names : [], unsaved: Array.isArray(notes.unsaved) ? notes.unsaved : [] };
  } catch {
    return { names: [], unsaved: [] };
  }
}

function saveNotes(notes: Notes) {
  try {
    window.localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
  } catch {
    /* storage unavailable */
  }
}

const fromDoc = (data: Record<string, unknown> | undefined): CarSetup[] => (Array.isArray(data?.setups) ? data.setups.map(normaliseSetup) : []);
const inOrder = (list: CarSetup[]) => [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

/** The account's setups are these now: keep the same here. */
function keep(list: CarSetup[]) {
  storeSavedSetups(list);
  saveNotes({ names: list.map((s) => s.name), unsaved: [] });
  return list;
}

/** Changes the account's list, whatever it has become since we last looked. */
async function change(uid: string, edit: (list: CarSetup[]) => CarSetup[]) {
  const ref = doc(db, "setups", uid);
  const list = await runTransaction(db, async (t) => {
    const next = inOrder(edit(fromDoc((await t.get(ref)).data())));
    t.set(ref, { setups: JSON.parse(JSON.stringify(next)), updatedAt: serverTimestamp() });
    return next;
  });
  return keep(list);
}

const withSetups = (list: CarSetup[], more: CarSetup[]) => [...list.filter((s) => !more.some((m) => m.name === s.name)), ...more];

/** The setups saved here that the account hasn't got. */
function onlyHere(account: CarSetup[]) {
  const { names, unsaved } = loadNotes();
  return loadSavedSetups().filter((s) => unsaved.includes(s.name) || (!names.includes(s.name) && !account.some((a) => a.name === s.name)));
}

/** Signed in: the account's setups, plus any that are only here (which it's then given). */
export async function syncSetups(uid: string): Promise<CarSetup[]> {
  const account = fromDoc((await getDoc(doc(db, "setups", uid))).data());
  const extra = onlyHere(account);
  return extra.length ? change(uid, (list) => withSetups(list, extra)) : keep(inOrder(account));
}

/** Saves a setup here, and with the account if there is one. Resolves to the list as it then is. */
export async function saveSetup(uid: string | null, setup: CarSetup): Promise<CarSetup[]> {
  storeSavedSetups(inOrder(withSetups(loadSavedSetups(), [setup])));
  const notes = loadNotes();
  saveNotes({ ...notes, unsaved: [...new Set([...notes.unsaved, setup.name])] });
  if (!uid) return loadSavedSetups();
  return change(uid, (list) => withSetups(list, onlyHere(list)));
}

export async function deleteSetup(uid: string | null, name: string): Promise<CarSetup[]> {
  storeSavedSetups(loadSavedSetups().filter((s) => s.name !== name));
  const notes = loadNotes();
  saveNotes({ ...notes, unsaved: notes.unsaved.filter((n) => n !== name) });
  if (!uid) return loadSavedSetups();
  return change(uid, (list) => withSetups(list.filter((s) => s.name !== name), onlyHere(list)));
}
