import pdfMake from "pdfmake/build/pdfmake.js";
import fonts from "pdfmake/build/vfs_fonts.js";
import coverage from "./pdf-coverage.json";
import { pdfDocument } from "../extension/export-rich.mjs";

pdfMake.addVirtualFileSystem(fonts);
pdfMake.addFonts({ Roboto: {
  normal: "Roboto-Regular.ttf", bold: "Roboto-Medium.ttf",
  italics: "Roboto-Italic.ttf", bolditalics: "Roboto-MediumItalic.ttf"
} });

export async function makePDF(notes, labels) {
  const unsupported = new Set();
  for (const note of notes) {
    for (const char of (note.title + "\n" + note.body)) {
      const code = char.codePointAt(0);
      if (/[\r\n\t]/.test(char) || coverage.some(([min, max]) => code >= min && code <= max)) continue;
      unsupported.add(char);
    }
  }
  if (unsupported.size) throw new Error("Certains caractères nécessitent les polices du navigateur : " +
    [...unsupported].slice(0, 8).join(" "));
  return pdfMake.createPdf(pdfDocument(notes, labels)).getBlob();
}
