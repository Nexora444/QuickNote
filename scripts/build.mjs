import { build } from "esbuild";

await build({
  entryPoints: { "editor-bundle": "src/editor.mjs", "pdf-bundle": "src/pdf.mjs" },
  outdir: "extension", outExtension: { ".js": ".mjs" },
  bundle: true, minify: true, platform: "browser", format: "esm",
  target: "chrome109", legalComments: "linked"
});
