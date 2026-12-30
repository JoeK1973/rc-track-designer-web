// Tries the requests with pretend storage and people: npm test
import { start, token } from "./pretend.mjs";

let failures = 0;
function check(what, ok, got) {
  console.log(ok ? "  ok  " : "FAILED", what, ok ? "" : JSON.stringify(got) ?? "");
  if (!ok) failures++;
}

const jpeg = (n, fill = 7) => { const b = Buffer.alloc(n, fill); b.set([0xff, 0xd8, 0xff, 0xe0]); return b; };
const good = {
  name: "Ann", club: "Pretend RC", email: "", trackLength: 20, trackWidth: 12.5, hallLength: null, hallWidth: null, carpet: "Black ETS", tape: "over",
  loop: "3 m from the left", start: "Behind the loop\nby the door", facebook: "",
};
const photosOf = (bytes = 1000) => ["rostrum", "rostrumWall", "walls", "walls", "ceiling"].map((slot, i) => ({ slot, name: `p${i}.jpg`, type: "image/jpeg", bytes }));

const s = await start(8797, { MOST_IN_ALL: 30000, MOST_EACH: 12000, MOST_ONE: 5000, MOST_A_DAY: 9, MOST_A_DAY_IN_ALL: 1000 });
const ask = async (method, path, { body, secret, who } = {}) => {
  const headers = { ...(secret && { "X-Secret": secret }), ...(who && { Authorization: `Bearer ${who.includes(".") ? who : token(who)}` }) };
  const r = await fetch(s.url + path, { method, headers, body: body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body });
  const raw = Buffer.from(await r.arrayBuffer());
  let data = null;
  try { data = JSON.parse(raw); } catch {}
  return { code: r.status, data, raw, headers: r.headers };
};
const begin = (details = {}, photos = photosOf()) => ask("POST", "/requests", { body: { details: { ...good, ...details }, photos } });
const clearDay = () => s.sql("DELETE FROM sent");

try {
  let r = await begin();
  check("one is begun, without signing in", r.code === 200 && r.data.id && r.data.secret, r.data);
  const { id, secret } = r.data;
  check("a page elsewhere may ask", r.headers.get("access-control-allow-origin") === "*" && (await ask("OPTIONS", "/requests")).code === 204);
  check("not listed until it's finished", (await ask("GET", "/requests", { who: "boss" })).data.requests.length === 0);
  check("not finished without its pictures", (await ask("POST", `/requests/${id}/done`, { secret })).code === 409);
  check("a picture needs the secret", (await ask("PUT", `/requests/${id}/photos/0`, { body: jpeg(1000), secret: "x" })).code === 404);
  check("something that isn't a picture", (await ask("PUT", `/requests/${id}/photos/0`, { body: Buffer.alloc(1000, 60), secret })).code === 415);
  check("one of another size", (await ask("PUT", `/requests/${id}/photos/0`, { body: jpeg(1001), secret })).code === 400);
  check("one too many", (await ask("PUT", `/requests/${id}/photos/5`, { body: jpeg(1000), secret })).code === 404);
  for (let n = 0; n < 5; n++) r = await ask("PUT", `/requests/${id}/photos/${n}`, { body: jpeg(1000, n), secret });
  check("they arrive", r.code === 200, r.data);
  check("sent again is fine", (await ask("PUT", `/requests/${id}/photos/4`, { body: jpeg(1000, 4), secret })).code === 200);
  check("finished", (await ask("POST", `/requests/${id}/done`, { secret })).code === 200);
  check("then it can't be changed", (await ask("PUT", `/requests/${id}/photos/4`, { body: jpeg(1000, 9), secret })).code === 409);

  for (const [who, code] of [[undefined, 401], ["ann", 403], [token("boss", { wrongKey: true }), 401], [token("boss", { claims: { exp: 1000 } }), 401], [token("boss", { claims: { aud: "other" } }), 401]]) {
    const codes = [await ask("GET", "/requests", { who }), await ask("GET", `/requests/${id}/photos/0`, { who }), await ask("DELETE", `/requests/${id}`, { who })].map((x) => x.code);
    check(`${who?.slice(0, 12) ?? "nobody"} can't see or delete it`, codes.every((c) => c === code), codes);
  }
  check("nor its sender see it", (await ask("GET", `/requests/${id}/photos/0`, { secret })).code === 401);
  r = await ask("GET", "/requests", { who: "boss" });
  const one = r.data.requests[0];
  check("an administrator sees it", r.data.requests.length === 1 && one.id === id && r.data.used === 5000, r.data);
  check("all of what was said", Object.entries(good).every(([k, v]) => one.details[k] === v), one.details);
  check("its pictures in order", one.photos.map((p) => p.slot).join() === "rostrum,rostrumWall,walls,walls,ceiling", one.photos);
  check("no secret in the list", !JSON.stringify(r.data).includes(secret));
  r = await ask("GET", `/requests/${id}/photos/3`, { who: "boss" });
  check("a picture comes back the same", r.raw.equals(jpeg(1000, 3)) && r.headers.get("content-type") === "image/jpeg" && r.headers.get("x-content-type-options") === "nosniff");

  clearDay();
  for (const k of ["name", "club", "carpet", "loop", "start"]) check(`${k} is needed`, (await begin({ [k]: "  " })).code === 400);
  for (const [k, v] of [["trackLength", null], ["trackWidth", 0], ["hallLength", "20"], ["hallWidth", 1000], ["tape", "beside"]]) check(`${k} can't be ${v}`, (await begin({ [k]: v })).code === 400);
  for (const slot of ["rostrum", "rostrumWall", "ceiling"]) check(`a picture for ${slot} is needed`, (await begin({}, photosOf().filter((p) => p.slot !== slot))).code === 400);
  check("two of the other walls", (await begin({}, photosOf().slice(1).concat(photosOf()[0]).filter((p, i) => i !== 1))).code === 400);
  check("only pictures", (await begin({}, photosOf().map((p) => ({ ...p, type: "text/html" })))).code === 400);
  check("one that's too big", (await begin({}, photosOf(5001))).code === 413);
  check("too much in all", (await begin({}, photosOf(3000))).code === 413);
  check("nonsense", (await ask("POST", "/requests", { body: Buffer.from("{") })).code === 400 && (await ask("POST", "/requests", { body: [] })).code === 400);
  check("odd addresses", (await ask("GET", "/")).code === 404 && (await ask("PUT", "/requests")).code === 405 && (await ask("GET", "/requests/..%2f..", { who: "boss" })).code === 404);
  check("none of those were kept or counted", s.sql("SELECT (SELECT count(*) FROM requests) AS a, (SELECT count(*) FROM sent) AS b")[0].a === 1 && s.sql("SELECT count(*) AS b FROM sent")[0].b === 0);

  // The limits: 25,000 left.
  const two = await Promise.all([begin({}, photosOf(2400)), begin({}, photosOf(2400)), begin({}, photosOf(2400))]);
  check("three at once for the room of two", two.map((x) => x.code).sort().join() === "200,200,507", two.map((x) => x.code));
  const old = two.find((x) => x.code === 200).data;
  await ask("PUT", `/requests/${old.id}/photos/0`, { body: jpeg(2400), secret: old.secret });
  s.sql(`UPDATE requests SET created = created - 4 * 3600000 WHERE id = '${old.id}'`);
  check("an unfinished one makes way", (await begin({}, photosOf(2400))).code === 200);
  check("and is gone", (await ask("PUT", `/requests/${old.id}/photos/0`, { body: jpeg(2400), secret: old.secret })).code === 404);
  s.sql("UPDATE sent SET n = 9 WHERE who != '*'");
  r = await begin();
  check("too many in a day", r.code === 429, r);

  check("an administrator deletes it", (await ask("DELETE", `/requests/${id}`, { who: "boss" })).code === 200);
  check("its pictures too", (await ask("GET", `/requests/${id}/photos/0`, { who: "boss" })).code === 404 && s.sql(`SELECT count(*) AS n FROM photos WHERE request = '${id}'`)[0].n === 0);
} catch (e) {
  failures++;
  console.error(e, s.log().slice(-3000));
} finally {
  await s.stop();
}
console.log(failures ? `${failures} FAILED` : "All ok");
process.exit(failures ? 1 : 0);
