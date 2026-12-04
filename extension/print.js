import { extensionApi } from "./webextension.mjs";
import { t, setLanguage, applyPageLanguage, translatedError } from "./i18n.mjs";
import { renderRichHTML } from "./export-rich.mjs";

const params = new URLSearchParams(location.search);
setLanguage(params.get("lang"));
document.documentElement.dataset.fontSize = params.get("size") ?? "medium";
applyPageLanguage(document)();

const output = document.getElementById("notes");
const print = document.getElementById("print");
try {
  const id = params.get("id");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Aucune note à imprimer.");
  const key = "quicknote-print:" + id;
  const notes = (await extensionApi.storage.session.get(key))[key];
  if (!Array.isArray(notes)) throw new Error("Aucune note à imprimer.");
  await extensionApi.storage.session.remove(key);
  for (const note of notes) {
    const article = document.createElement("article");
    const title = document.createElement("h1");
    title.textContent = note.title || t("Sans titre");
    article.append(title);
    if (note.rich) {
      const content = document.createElement("div");
      content.innerHTML = renderRichHTML(note.rich);
      article.append(content);
    } else {
      const content = document.createElement("pre");
      content.textContent = note.body;
      article.append(content);
    }
    output.append(article);
  }
  print.disabled = false;
  print.addEventListener("click", () => window.print());
} catch (error) {
  output.textContent = translatedError(error);
}
