// Makes the website's models and pictures smaller, in place. Vercel keeps a full
// copy of public/ for every deployment, and visitors download them, so run it
// after adding or changing anything there:  node tools/shrink.mjs
//
// Models (.glb): packed with meshopt, every number exactly as it was (nothing is
// rounded, as the sim's code reads and joins the shapes). Pictures (.jpg, .png)
// become .webp, which is what the code loads. What's already done is left alone,
// and so are the carpet and tape: nearly black, they lost their grain and took on
// a tint, for hardly any saving.

import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO, VertexLayout } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { reorder } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const PUBLIC = process.argv[2] ?? join(fileURLToPath(new URL("..", import.meta.url)), "public");

// Lettering and fine lines, and bumps and shine (where colour stands for shape), need more care.
const quality = (path) => (/livery|banner|timing_board/.test(path) ? 93 : /_nor|_arm|_ao/.test(path) ? 94 : 90);

const LEFT = /[\\/](carpet|tape)[\\/]/;

const files = (folder) =>
  readdirSync(folder, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(folder, e.name)) : [join(folder, e.name)]));

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder })
  .setVertexLayout(VertexLayout.SEPARATE);

async function model(path) {
  const document = await io.read(path);
  if (document.getRoot().listExtensionsUsed().some((e) => e.extensionName === EXTMeshoptCompression.EXTENSION_NAME)) return null;
  await document.transform(reorder({ encoder: MeshoptEncoder, target: "size" }));
  document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  return { to: path, data: Buffer.from(await io.writeBinary(document)) };
}

async function picture(path) {
  const options = { quality: quality(path), effort: 6, smartSubsample: true };
  return { to: path.replace(/\.(jpg|png)$/, ".webp"), data: await sharp(path).webp(options).toBuffer() };
}

let before = 0;
let after = 0;
const list = files(PUBLIC).filter((f) => /\.(glb|jpg|png)$/.test(f) && !LEFT.test(f));
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let path = list.shift(); path; path = list.shift()) {
      const done = await (path.endsWith(".glb") ? model(path) : picture(path));
      if (!done) continue;
      const size = statSync(path).size;
      if (done.data.length >= size && done.to === path) continue;
      writeFileSync(done.to, done.data);
      if (done.to !== path) unlinkSync(path);
      before += size;
      after += done.data.length;
      console.log(`${relative(PUBLIC, done.to)}: ${(size / 1024).toFixed(0)} to ${(done.data.length / 1024).toFixed(0)} KB`);
    }
  })
);
console.log(`In all: ${(before / 1048576).toFixed(1)} to ${(after / 1048576).toFixed(1)} MB`);
