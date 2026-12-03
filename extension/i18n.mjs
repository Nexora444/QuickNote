import { messages } from "./messages.mjs";

export const languages = Object.freeze({ en: "English", fr: "Français", es: "Español" });
export const validLanguage = value => Object.hasOwn(languages, value) ? value : "en";
let language = "en";

export function translate(lang, source, values = {}) {
  const key = source.trim();
  const entry = Object.hasOwn(messages, key) ? messages[key] : undefined;
  if (!entry) return source;
  const message = (entry[lang] ?? key).replace(/\{(\w+)\}/g,
    (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match);
  return source.replace(key, () => message);
}

export const t = (source, values) => translate(language, source, values);
export const locale = () => language;
export function setLanguage(value) {
  language = validLanguage(value);
}
export function counted(key, n) {
  return t(key + (n === 1 ? "One" : "Other"), { n: new Intl.NumberFormat(language).format(n) });
}
export const noteStats = (words, characters) => `${counted("words", words)} · ${counted("characters", characters)}`;

export function applyPageLanguage(document) {
  const entries = [];
  const walker = document.createTreeWalker(document.documentElement, 4);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const source = node.nodeValue;
    if (Object.hasOwn(messages, source.trim())) entries.push(() => { node.nodeValue = t(source); });
  }
  for (const element of document.querySelectorAll("[placeholder], [title], [aria-label]")) {
    for (const attr of ["placeholder", "title", "aria-label"]) {
      const source = element.getAttribute(attr);
      if (source !== null && Object.hasOwn(messages, source.trim())) {
        entries.push(() => element.setAttribute(attr, t(source)));
      }
    }
  }
  return () => {
    document.documentElement.lang = language;
    for (const translateEntry of entries) translateEntry();
  };
}

export function translatedError(error) {
  const message = error?.message ?? "";
  const glyphs = "Certains caractères nécessitent les polices du navigateur :";
  if (message.startsWith(glyphs)) return t(glyphs) + message.slice(glyphs.length);
  const invalid = message.match(/^(.+) invalide ou trop long\.$/);
  if (invalid) return t("invalidField", { field: t(invalid[1]) });
  if (Object.hasOwn(messages, message.trim())) return t(message);
  return t("Détail indisponible.");
}
