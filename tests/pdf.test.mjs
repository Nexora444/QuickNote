import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

test("Le moteur PDF local produit un PDF sans compilation dynamique et signale les glyphes absents", async () => {
  const built = await build({ entryPoints: ["src/pdf.mjs"], bundle: true, globalName: "quicknotePDF",
    platform: "browser", format: "iife", write: false });
  const globals = { Blob, TextEncoder, TextDecoder, URL, atob, btoa, queueMicrotask, setTimeout, clearTimeout, console };
  globals.self = globals;
  globals.navigator = { userAgent: "QuickNote test" };
  runInNewContext(built.outputFiles[0].text, globals, { contextCodeGeneration: { strings: false, wasm: false } });
  const { makePDF } = globals.quicknotePDF;
  const file = await makePDF([{ title: "L’été", body: "Demain à Chartres — éèê" }]);
  assert.equal(file.type, "application/pdf");
  assert.match(new TextDecoder().decode(await file.arrayBuffer()), /^%PDF-1\./);
  await assert.rejects(makePDF([{ title: "🌍", body: "" }]), /polices du navigateur/);
});
