// The hall requests on this computer only, with pretend storage, pretend
// Google keys and pretend players: nothing leaves it. By itself
// (npm run pretend) it stays up for the website to use, and writes down the tokens.
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { generateKeyPairSync, createSign } from "node:crypto";
import { rmSync, mkdtempSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = join(HERE, "node_modules/wrangler/bin/wrangler.js");
export const PROJECT = "rc-track-sim-2519";
export const PEOPLE = { ann: ["Ann", "user"], bob: ["Bob", "user"], cat: ["Cat", "user"], boss: ["Boss", "admin"] };

const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

export function token(uid, { claims = {}, head = {}, wrongKey = false } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const text = `${b64({ alg: "RS256", kid: "k1", typ: "JWT", ...head })}.${b64({
    iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, iat: now - 10, exp: now + 3600, ...claims })}`;
  return `${text}.${createSign("RSA-SHA256").update(text).sign((wrongKey ? other : pair).privateKey).toString("base64url")}`;
}

// vars: limits to use in place of wrangler.jsonc's.
export async function start(port, vars = {}) {
  const google = createServer((req, res) => {
    if (req.url === "/keys") {
      res.setHeader("Cache-Control", "public, max-age=3600");
      return res.end(JSON.stringify({ keys: [{ ...pair.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] }));
    }
    const uid = req.url.split("/").pop();
    const asked = JSON.parse(Buffer.from((req.headers.authorization || "").split(".")[1] || "e30", "base64url"));
    if (asked.sub !== uid || !PEOPLE[uid]) return res.writeHead(asked.sub === uid ? 404 : 403).end("{}");
    res.end(JSON.stringify({ fields: { username: { stringValue: PEOPLE[uid][0] }, role: { stringValue: PEOPLE[uid][1] } } }));
  });
  await new Promise((r) => google.listen(0, "127.0.0.1", r));
  const at = `http://127.0.0.1:${google.address().port}`;
  const store = mkdtempSync(join(tmpdir(), "hall-requests-"));
  const env = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" };
  execFileSync(process.execPath, [WRANGLER, "d1", "migrations", "apply", "rc-hall-requests", "--local", "--persist-to", store], { cwd: HERE, env, stdio: "pipe" });
  const all = { KEYS_URL: `${at}/keys`, PROFILES_URL: `${at}/profiles/`, ...vars };
  const child = spawn(process.execPath, [WRANGLER, "dev", "--local", "--ip", "127.0.0.1", "--port", String(port), "--persist-to", store,
    "--show-interactive-dev-session=false", ...Object.entries(all).flatMap(([k, v]) => ["--var", `${k}:${v}`])], { cwd: HERE, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    if (await fetch(url).then(() => true, () => false)) break;
    if (i > 150 || child.exitCode !== null) throw new Error("It didn't start:\n" + log);
    await new Promise((r) => setTimeout(r, 200));
  }
  return {
    url, store, log: () => log,
    sql: (text) => JSON.parse(execFileSync(process.execPath, [WRANGLER, "d1", "execute", "rc-hall-requests", "--local", "--json", "--persist-to", store, "--command", text],
      { cwd: HERE, env, stdio: "pipe" }))[0].results,
    async stop() {
      google.close();
      google.closeAllConnections();
      // (wrangler's own child as well; only ones started here)
      if (process.platform === "win32") try { execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "pipe" }); } catch {}
      else child.kill();
      await new Promise((r) => setTimeout(r, 500));
      try { rmSync(store, { recursive: true, force: true, maxRetries: 5 }); } catch {}
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  // node test/pretend.mjs [port] [file to write the tokens in] [seconds to stay up]
  const s = await start(+(process.argv[2] || 8798));
  const tokens = Object.fromEntries(Object.keys(PEOPLE).map((p) => [p, token(p)]));
  if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ url: s.url, tokens }));
  console.log("Up at", s.url);
  const end = async () => { await s.stop(); process.exit(0); };
  process.on("SIGINT", end);
  if (process.argv[4]) setTimeout(end, +process.argv[4] * 1000);
}
