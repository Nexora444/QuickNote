const destinations = new Set([
  "fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "listtable",
  "listoverridetable", "header", "footer", "fldinst", "generator"
]);
const special = {
  par: "\n", line: "\n", tab: "\t", emdash: "—", endash: "–", bullet: "•",
  lquote: "‘", rquote: "’", ldblquote: "“", rdblquote: "”"
};

export function plainRTF(source) {
  if (!/^\s*\{\\rtf\d+\b/.test(source)) throw new Error("Fichier RTF invalide.");
  const output = [];
  const stack = [];
  let group = { ignore: false, fallback: 1 };
  let skip = 0;
  let decoder = new TextDecoder("windows-1252");
  const append = value => {
    if (skip) skip--;
    else if (!group.ignore) output.push(value);
  };
  const tokens = /\\([a-z]+)(-?\d+)? ?|\\'([\da-f]{2})|\\([^\r\n])|[{}\r\n]|[^\\{}\r\n]+/gi;
  for (const [chunk, word, number, hex, symbol] of source.trimStart().matchAll(tokens)) {
    if (chunk === "{") {
      stack.push(group);
      if (stack.length > 200) throw new Error("Fichier RTF trop imbriqué.");
      group = { ...group };
    } else if (chunk === "}") {
      if (!stack.length) throw new Error("Fichier RTF invalide.");
      group = stack.pop();
    } else if (word) {
      if (destinations.has(word)) group.ignore = true;
      if (group.ignore) continue;
      if (word === "uc") group.fallback = Math.max(0, Math.min(20, Number(number) || 0));
      if (word === "u" && number != null) {
        output.push(String.fromCharCode(Number(number)));
        skip = group.fallback;
      }
      if (word === "ansicpg" && /^125[0-8]$/.test(number)) decoder = new TextDecoder("windows-" + number);
      if (Object.hasOwn(special, word)) append(special[word]);
    } else if (hex) {
      append(decoder.decode(Uint8Array.of(Number.parseInt(hex, 16))));
    } else if (symbol) {
      if (symbol === "*") group.ignore = true;
      else if ("{}\\".includes(symbol)) append(symbol);
      else if (symbol === "~") append("\u00a0");
    } else if (!/^[\r\n]$/.test(chunk) && !group.ignore) {
      output.push(chunk.slice(skip));
      skip = Math.max(0, skip - chunk.length);
    }
  }
  if (stack.length) throw new Error("Fichier RTF incomplet.");
  return output.join("");
}
