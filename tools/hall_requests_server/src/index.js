// Clubs' requests to have their hall made: the pictures are in R2, the rest in
// D1. Anyone can send one; only administrators can see or delete them.
//
//   POST   /requests                {details, photos: [{slot, name, type, bytes}]}: gives {id, secret}
//   PUT    /requests/:id/photos/:n  each picture in turn, with X-Secret
//   POST   /requests/:id/done       once they've all gone, with X-Secret
//
//   GET    /requests                (administrators) all of them, newest first, and the room used
//   GET    /requests/:id/photos/:n  (administrators) a picture
//   DELETE /requests/:id            (administrators)
//
// What's asked for is also in the website's lib/hallRequests.ts: keep the same.
const HOUR = 3600_000;
const UNFINISHED = 3 * HOUR;
const MOST_PHOTOS = 24;

// At least, at most, of each kind of picture.
const SLOTS = { rostrum: [1, 4], rostrumWall: [1, 4], walls: [2, 8], ceiling: [1, 4], floor: [0, 4], board: [0, 4] };
// Words: whether they're needed, and the most letters.
const WORDS = {
  name: [true, 80], club: [true, 120], email: [false, 200], carpet: [true, 300], loop: [true, 600], start: [true, 600], facebook: [false, 300],
};
// Metres.
const SIZES = { trackLength: true, trackWidth: true, hallLength: false, hallWidth: false };

class Refused extends Error {
  constructor(status, why) {
    super(why);
    this.status = status;
  }
}

const ANYWHERE = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Secret",
  "Access-Control-Max-Age": "86400",
};

export default {
  async fetch(request, env) {
    let r;
    try {
      r = request.method === "OPTIONS" ? new Response(null, { status: 204 }) : await answer(request, env);
    } catch (e) {
      if (!(e instanceof Refused)) console.error(e.stack || String(e));
      r = e instanceof Refused ? Response.json({ error: e.message }, { status: e.status })
        : Response.json({ error: "Something went wrong at our end. Please try again in a few minutes." }, { status: 500 });
    }
    // (nobody needs an account's cookies here, so any page may ask)
    for (const [k, v] of Object.entries(ANYWHERE)) r.headers.set(k, v);
    r.headers.set("X-Content-Type-Options", "nosniff");
    return r;
  },
};

async function answer(request, env) {
  const [first, id, what, n, more] = new URL(request.url).pathname.split("/").filter(Boolean);
  if (first !== "requests" || more !== undefined) throw new Refused(404, "There's nothing here.");
  const how = request.method;
  if (id === undefined) {
    if (how === "POST") return begin(request, env);
    if (how === "GET") {
      await onlyAdmin(request, env);
      return list(env);
    }
    throw new Refused(405, "That can't be done.");
  }
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Refused(404, "That request isn't here any more.");
  if (what === undefined && how === "DELETE") {
    await onlyAdmin(request, env);
    await drop(id, env);
    return Response.json({ id });
  }
  if (what === "done" && n === undefined && how === "POST") return finish(id, request, env);
  if (what === "photos" && /^\d{1,2}$/.test(n || "")) {
    if (how === "PUT") return takePhoto(id, +n, request, env);
    if (how === "GET") {
      await onlyAdmin(request, env);
      return givePhoto(id, +n, env);
    }
  }
  throw new Refused(404, "There's nothing here.");
}

// --- Sending one ------------------------------------------------------------

function tidy(v, most) {
  // (new lines are kept; no other control characters, nor ones that turn the writing round)
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, most) : "";
}

const mb = (bytes) => `${Math.round(bytes / 1e5) / 10} MB`;

function checked(d, env) {
  const bad = new Refused(400, "That request couldn't be read.");
  if (!d || typeof d !== "object" || !d.details || typeof d.details !== "object" || !Array.isArray(d.photos)) throw bad;
  const details = {};
  for (const [k, [needed, most]] of Object.entries(WORDS)) {
    details[k] = tidy(d.details[k], most);
    if (needed && !details[k]) throw new Refused(400, "Something that's needed hasn't been filled in.");
  }
  for (const [k, needed] of Object.entries(SIZES)) {
    const v = d.details[k] ?? null;
    if (v === null ? needed : !(typeof v === "number" && v >= 1 && v <= 200)) throw new Refused(400, "Sizes should be in metres, from 1 to 200.");
    details[k] = v;
  }
  if (d.details.tape !== "under" && d.details.tape !== "over") throw bad;
  details.tape = d.details.tape;

  if (d.photos.length > MOST_PHOTOS) throw new Refused(400, `Please send ${MOST_PHOTOS} pictures at most.`);
  const count = {};
  const photos = d.photos.map((p) => {
    if (!p || !Object.hasOwn(SLOTS, p.slot) || !Number.isInteger(p.bytes) || p.bytes < 1 || !["image/jpeg", "image/png", "image/webp"].includes(p.type)) throw bad;
    if (p.bytes > +env.MOST_ONE) throw new Refused(413, `One of the pictures is ${mb(p.bytes)}. The most for one is ${mb(+env.MOST_ONE)}.`);
    count[p.slot] = (count[p.slot] || 0) + 1;
    return { slot: p.slot, name: tidy(p.name, 120), type: p.type, bytes: p.bytes };
  });
  for (const [slot, [least, most]] of Object.entries(SLOTS)) {
    const n = count[slot] || 0;
    if (n < least) throw new Refused(400, "One of the pictures that's needed is missing.");
    if (n > most) throw new Refused(400, "There are too many of one kind of picture.");
  }
  const bytes = photos.reduce((sum, p) => sum + p.bytes, 0);
  if (bytes > +env.MOST_EACH) throw new Refused(413, `The pictures come to ${mb(bytes)}. The most is ${mb(+env.MOST_EACH)}: please leave some out.`);
  return { details, photos, bytes };
}

async function begin(request, env) {
  let sent;
  try {
    const text = await request.text();
    if (text.length > 30000) throw 0;
    sent = JSON.parse(text);
  } catch {
    throw new Refused(400, "That request couldn't be read.");
  }
  const { details, photos, bytes } = checked(sent, env);
  const now = Date.now();
  const day = Math.floor(now / (24 * HOUR));
  await clearUnfinished(now, env);

  const who = await placeOf(request, day);
  const id = crypto.randomUUID();
  const secret = crypto.randomUUID();
  const count = "INSERT INTO sent VALUES (?, ?, 1) ON CONFLICT (who, day) DO UPDATE SET n = n + 1 RETURNING n";
  // Its room is taken first, in one step, so that two at once can't both have the last of it.
  const [, mine, , put] = await env.DB.batch([
    env.DB.prepare("DELETE FROM sent WHERE day < ?").bind(day - 1),
    env.DB.prepare(count).bind(who, day),
    // (someone over their own number doesn't use up everyone's)
    env.DB.prepare(`INSERT INTO sent SELECT '*', ?1, 1 WHERE (SELECT n FROM sent WHERE who = ?2 AND day = ?1) <= ?3
      ON CONFLICT (who, day) DO UPDATE SET n = n + 1`).bind(day, who, +env.MOST_A_DAY),
    env.DB.prepare(`INSERT INTO requests (id, created, secret, bytes, details) SELECT ?1, ?2, ?3, ?4, ?5
      WHERE (SELECT n FROM sent WHERE who = ?6 AND day = ?7) <= ?8 AND (SELECT n FROM sent WHERE who = '*' AND day = ?7) <= ?9
        AND (SELECT coalesce(sum(bytes), 0) FROM requests) + ?4 <= ?10`)
      .bind(id, now, secret, bytes, JSON.stringify(details), who, day, +env.MOST_A_DAY, +env.MOST_A_DAY_IN_ALL, +env.MOST_IN_ALL),
    ...photos.map((p, n) => env.DB.prepare(`INSERT INTO photos (request, n, slot, name, type, bytes) SELECT ?1, ?2, ?3, ?4, ?5, ?6
      WHERE EXISTS (SELECT 1 FROM requests WHERE id = ?1)`).bind(id, n, p.slot, p.name, p.type, p.bytes)),
  ]);
  if (!put.meta.changes) {
    if (mine.results[0].n > +env.MOST_A_DAY) throw new Refused(429, "Several requests have come from you today already. Please try again tomorrow.");
    throw new Refused(507, "We can't take any more requests just now. Please try again in a day or two.");
  }
  return Response.json({ id, secret });
}

// Where it came from, scrambled afresh each day, only to count them.
async function placeOf(request, day) {
  const ip = request.headers.get("CF-Connecting-IP") || "";
  // (a home has a whole block of the newer, longer addresses)
  const place = ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`hall requests ${day} ${place}`));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function theirs(id, request, env) {
  const r = await env.DB.prepare("SELECT secret, ready FROM requests WHERE id = ?").bind(id).first();
  if (!r || r.secret !== request.headers.get("X-Secret")) throw new Refused(404, "That took too long, so it needs sending again from the start.");
  return r;
}

const fileOf = (id, n) => `${id}/${n}`;

// What the file really is, from how it starts.
function kindOf(file) {
  const b = new Uint8Array(file, 0, Math.min(12, file.byteLength));
  const text = String.fromCharCode(...b);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (text.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (text.startsWith("RIFF") && text.slice(8) === "WEBP") return "image/webp";
  return "";
}

async function takePhoto(id, n, request, env) {
  const r = await theirs(id, request, env);
  if (r.ready) throw new Refused(409, "That request has already been sent.");
  const p = await env.DB.prepare("SELECT bytes FROM photos WHERE request = ? AND n = ?").bind(id, n).first();
  if (!p) throw new Refused(404, "That picture isn't one of them.");
  if (Number(request.headers.get("Content-Length")) !== p.bytes) throw new Refused(400, "That picture didn't arrive whole.");
  const file = await request.arrayBuffer();
  if (file.byteLength !== p.bytes) throw new Refused(400, "That picture didn't arrive whole.");
  const type = kindOf(file);
  if (!type) throw new Refused(415, "One of the files isn't a JPEG, PNG or WebP picture.");
  await env.FILES.put(fileOf(id, n), file, { httpMetadata: { contentType: type } });
  await env.DB.prepare("UPDATE photos SET arrived = 1, type = ? WHERE request = ? AND n = ?").bind(type, id, n).run();
  return Response.json({ n });
}

async function finish(id, request, env) {
  await theirs(id, request, env);
  const left = await env.DB.prepare("SELECT count(*) AS n FROM photos WHERE request = ? AND arrived = 0").bind(id).first("n");
  if (left) throw new Refused(409, "Some of the pictures haven't arrived.");
  await env.DB.prepare("UPDATE requests SET ready = 1 WHERE id = ?").bind(id).run();
  return Response.json({ id });
}

// Ones whose pictures never all came (they closed the page, say).
async function clearUnfinished(now, env) {
  const old = await env.DB.prepare("SELECT id FROM requests WHERE ready = 0 AND created < ? LIMIT 5").bind(now - UNFINISHED).all();
  for (const r of old.results) await drop(r.id, env);
}

// The files first: if that fails it's still on the list, and still counted.
async function drop(id, env) {
  await env.FILES.delete(Array.from({ length: MOST_PHOTOS }, (_, n) => fileOf(id, n)));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM photos WHERE request = ?").bind(id),
    env.DB.prepare("DELETE FROM requests WHERE id = ?").bind(id),
  ]);
}

// --- For administrators -----------------------------------------------------

async function list(env) {
  const [found, photos, used] = await env.DB.batch([
    env.DB.prepare("SELECT id, created, bytes, details FROM requests WHERE ready = 1 ORDER BY created DESC, id"),
    env.DB.prepare("SELECT request, n, slot, name, type, bytes FROM photos WHERE request IN (SELECT id FROM requests WHERE ready = 1) ORDER BY request, n"),
    env.DB.prepare("SELECT coalesce(sum(bytes), 0) AS bytes FROM requests"),
  ]);
  const of = Map.groupBy(photos.results, (p) => p.request);
  return Response.json({
    requests: found.results.map((r) => ({
      id: r.id, created: r.created, bytes: r.bytes, details: JSON.parse(r.details),
      photos: (of.get(r.id) || []).map(({ request, ...p }) => p),
    })),
    used: used.results[0].bytes, most: +env.MOST_IN_ALL,
  });
}

async function givePhoto(id, n, env) {
  const file = await env.FILES.get(fileOf(id, n));
  if (!file) throw new Refused(404, "That picture isn't here any more.");
  return new Response(file.body, {
    headers: { "Content-Type": file.httpMetadata.contentType, "Content-Length": String(file.size), "Cache-Control": "private, no-store" },
  });
}

// Who's asking: the same as the shared replays' (tools/replay_server in the game's repo).

const bytesOf = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const readJson = (text) => JSON.parse(new TextDecoder().decode(bytesOf(text)));

let keys = {}; // Google's public keys, by their ids
let keysUntil = 0;
let keysAsked = 0;

async function keyFor(kid, env) {
  const now = Date.now();
  // (one that isn't there may be new: but a made-up one mustn't have us ask every time)
  if (now > keysUntil || (!keys[kid] && now > keysAsked + 60_000)) {
    keysAsked = now;
    const r = await fetch(env.KEYS_URL);
    if (!r.ok) throw new Error(`Google's keys: ${r.status}`);
    const got = {};
    for (const k of (await r.json()).keys) {
      got[k.kid] = await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    }
    keys = got;
    const age = /max-age=(\d+)/.exec(r.headers.get("Cache-Control") || "");
    keysUntil = now + (age ? Math.min(+age[1], 86400) : 3600) * 1000;
  }
  return Object.hasOwn(keys, kid) ? keys[kid] : null;
}

// The player's id, from a token Firebase signed for this project.
// https://firebase.google.com/docs/auth/admin/verify-id-tokens
async function whoIs(token, env) {
  const no = new Refused(401, "Sign in as an administrator to see requests.");
  const parts = token.split(".");
  if (parts.length !== 3 || token.length > 4096) throw no;
  let head, body, signature;
  try {
    [head, body, signature] = [readJson(parts[0]), readJson(parts[1]), bytesOf(parts[2])];
  } catch {
    throw no;
  }
  if (head?.alg !== "RS256" || typeof head.kid !== "string") throw no;
  const key = await keyFor(head.kid, env);
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  if (!key || !(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signed))) throw no;
  const now = Date.now() / 1000;
  const good = body.aud === env.PROJECT && body.iss === `https://securetoken.google.com/${env.PROJECT}` && body.exp > now && body.iat < now + 300 &&
    typeof body.sub === "string" && body.sub !== "" && body.sub !== "*" && body.sub.length <= 128;
  if (!good) throw no;
  return body.sub;
}

async function onlyAdmin(request, env) {
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const uid = await whoIs(token, env);
  // Their profile, read as they would (the database's own rules apply).
  const r = await fetch(env.PROFILES_URL + encodeURIComponent(uid), { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok && r.status !== 404) throw new Error(`Profile: ${r.status}`);
  if (!r.ok || (await r.json()).fields?.role?.stringValue !== "admin") throw new Refused(403, "Only administrators can see requests.");
}
