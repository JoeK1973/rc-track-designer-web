// Checks components/drive/carStream.ts (other players' cars, smoothed) against
// the game's: the same packets, arriving unevenly, have to put the car in the
// same places, frame by frame. netcodeCases.json is written by the game's
// tools/netcode_test.gd (give it that file's name).
//   node tools/netcodeCheck.mjs
import { readFileSync } from "node:fs";
import { CarStream } from "../components/drive/carStream.ts";

let failures = 0;
for (const { net, packets, frames } of JSON.parse(readFileSync(new URL("./netcodeCases.json", import.meta.url), "utf8"))) {
  const stream = new CarStream();
  let i = 0;
  let worst = 0;
  for (const [now, x, y, heading] of frames) {
    while (i < packets.length && packets[i][0] <= now) {
      stream.add(packets[i][2], packets[i][1], now);
      i += 1;
    }
    const p = stream.pose(now);
    worst = Math.max(worst, Math.hypot(p.x - x, p.y - y), Math.abs(p.heading - heading));
  }
  const ok = worst < 0.002 && frames.length > 200;
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"}  ${net}: ${frames.length} frames, ${(worst * 1000).toFixed(3)} mm apart at most`);
}
console.log(`${failures} failure${failures === 1 ? "" : "s"}`);
process.exit(failures ? 1 : 0);
