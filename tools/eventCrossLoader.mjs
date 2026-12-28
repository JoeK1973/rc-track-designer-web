// Module hooks for tools/eventCrossCheck.mjs: resolves "@/..." to the project
// and stands in for the browser-only modules onlineRace.ts imports.
import { pathToFileURL } from "node:url";
import { existsSync, readFileSync } from "node:fs";
import ts from "typescript";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const STUBS = {
  "@/lib/online/room": "export class RoomConnection {}",
  "./carModel": 'export const LIVERIES = { blaze: {}, venom: {}, silver: {}, scarlet: {}, sunburst: {} };\nexport const liveriesFor = () => Object.keys(LIVERIES);',
};

export async function resolve(specifier, context, next) {
  if (STUBS[specifier]) return { url: "stub:" + specifier, shortCircuit: true };
  if (specifier.startsWith("@/")) {
    const base = path.join(root, specifier.slice(2));
    for (const file of [base + ".ts", base + ".tsx", base]) {
      if (existsSync(file)) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
  }
  if (specifier.startsWith("./") && context.parentURL?.startsWith("file:")) {
    const file = new URL(specifier + ".ts", context.parentURL);
    if (existsSync(file)) return { url: file.href, shortCircuit: true };
  }
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url.startsWith("stub:")) return { format: "module", source: STUBS[url.slice(5)], shortCircuit: true };
  if (url.startsWith("file:") && /\.tsx?$/.test(url)) {
    const source = readFileSync(new URL(url), "utf8");
    const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
    return { format: "module", source: out.outputText, shortCircuit: true };
  }
  return next(url, context);
}
