import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { JSDOM, VirtualConsole } from "jsdom";
import { IDBFactory } from "fake-indexeddb";
import { openRepository } from "../extension/repository.mjs";

async function waitFor(predicate) {
  for (let attempts = 0; attempts < 120; attempts++) {
    const value = await predicate();
    if (value) return value;
    await sleep(10);
  }
  assert.fail("La condition de l’interface n’a pas été atteinte.");
}

test("Le popup, le gestionnaire et le tableau de bord utilisent la même bibliothèque", async t => {
  const indexedDB = new IDBFactory();
  const views = new Set();
  const errors = [];
  let receive;
  const service = await build({ entryPoints: ["extension/background.js"], bundle: true,
    write: false, format: "iife", platform: "browser" });
  runInNewContext(service.outputFiles[0].text, {
    indexedDB, TextEncoder, structuredClone, chrome: {
      storage: { local: { get: async () => ({}) } },
      runtime: { id: "local", onMessage: { addListener: listener => { receive = listener; } },
        sendMessage: async message => { for (const listener of views) listener(message); } }
    }
  });
  const repo = openRepository(indexedDB, () => ({}));
  async function open(view) {
    const html = await readFile(new URL(`../extension/${view}.html`, import.meta.url), "utf8");
    const virtualConsole = new VirtualConsole();
    virtualConsole.on("jsdomError", error => errors.push(error));
    virtualConsole.on("error", (...messages) => errors.push(messages));
    const { window } = new JSDOM(html, {
      url: `https://quicknote.test/${view}.html`, runScripts: "outside-only", virtualConsole
    });
    t.after(() => window.close());
    const sheets = [...window.document.querySelectorAll('link[rel="stylesheet"]')];
    const css = await Promise.all(sheets.map(link => readFile(
      new URL(`../extension/${link.getAttribute("href")}`, import.meta.url), "utf8")));
    for (const stylesheet of css) {
      const style = window.document.createElement("style");
      style.textContent = stylesheet;
      window.document.head.append(style);
    }
    window.structuredClone = structuredClone;
    window.chrome = {
      runtime: {
        getManifest: () => ({ version: "6.0.4" }),
        onMessage: { addListener: listener => views.add(listener) },
        sendMessage: message => new Promise(resolve => {
          assert.equal(receive(structuredClone(message), { id: "local" }, resolve), true);
        })
      }
    };
    const compiled = await build({ entryPoints: [`extension/${view}.js`], bundle: true,
      write: false, format: "iife", platform: "browser", external: ["./pdf-bundle.mjs"] });
    window.eval(compiled.outputFiles[0].text);
    await waitFor(() => window.NotesLocal?.state.ready);
    return window;
  }

  const $ = (view, id) => view.document.getElementById(id);
  const clickModal = (view, label) => {
    const button = [...view.document.querySelectorAll(".modal-foot button")].find(b => b.textContent === label);
    assert.ok(button, label);
    button.click();
  };
  const change = (view, element, value) => {
    element.value = value;
    element.dispatchEvent(new view.Event("change", { bubbles: true }));
  };
  const input = (view, element, value) => {
    element.value = value;
    element.dispatchEvent(new view.Event("input", { bubbles: true }));
  };

  const popup = await open("popup");
  const language = await waitFor(() => $(popup, "welcome-language"));
  assert.equal(language.value, "en");
  assert.deepEqual([...language.options].map(option => [option.value, option.textContent]),
    [["en", "English"], ["fr", "Français"], ["es", "Español"]]);
  assert.match(popup.document.querySelector(".qn-welcome").textContent, /Thanks for installing QuickNote/);
  assert.equal($(popup, "draft").placeholder, "Write here…");
  change(popup, language, "es");
  assert.equal(popup.document.documentElement.lang, "es");
  assert.match(popup.document.querySelector(".qn-welcome").textContent, /Gracias por instalar QuickNote/);
  assert.match(popup.document.querySelector(".qn-welcome").textContent, /Gestor de notas/);
  clickModal(popup, "Continuar");
  await waitFor(async () => (await repo.read()).onboarded === true);
  assert.equal((await repo.read()).settings.language, "es");

  const manager = await open("manager");
  const dashboard = await open("dashboard");
  assert.equal($(manager, "newNoteBtn").textContent.trim(), "Nota");
  assert.equal($(dashboard, "globalSearch").placeholder, "Buscar en todas las notas…");
  assert.equal($(dashboard, "listTitle").textContent, "Todas las notas");
  assert.equal($(dashboard, "welcome-language"), null);

  $(popup, "mSettings").click();
  assert.equal($(popup, "st-language").value, "es");
  change(popup, $(popup, "st-language"), "fr");
  clickModal(popup, "Guardar");
  await waitFor(() => [manager, dashboard, popup].every(view => view.document.documentElement.lang === "fr"));
  assert.equal($(dashboard, "newNoteBtn").textContent.trim(), "Nouvelle note");
  assert.equal($(manager, "searchInput").placeholder, "Rechercher…");

  const picker = $(popup, "quickCategory");
  assert.equal(picker.parentElement.hidden, true);
  assert.equal(popup.NotesLocal.state.categories.length, 0);
  for (const view of [popup, manager, dashboard]) {
    assert.doesNotMatch(view.document.body.textContent, /sauvegarde automatique|100\s*%\s*local|cet appareil/i);
  }

  const initialAccent = popup.document.body.style.getPropertyValue("--accent");
  $(popup, "mSettings").click();
  assert.equal($(popup, "st-defcat"), null);
  change(popup, $(popup, "st-font"), "small");
  popup.document.querySelector('input[name="accent"][value="vert"]').click();
  assert.equal(popup.document.documentElement.dataset.fontSize, "small");
  const actualFontSize = view => view.getComputedStyle(view.document.documentElement).fontSize;
  assert.equal(actualFontSize(popup), "53.125%");
  const declaredSize = (view, selector) => view.getComputedStyle(view.document.querySelector(selector)).fontSize;
  assert.equal(declaredSize(popup, "#saveBtn"), "1.15rem");
  assert.equal(declaredSize(popup, "#draft"), "1.5rem");
  assert.equal(declaredSize(popup, ".modal-head h2"), "1.4rem");
  assert.notEqual(popup.document.body.style.getPropertyValue("--accent"), initialAccent);
  assert.equal((await repo.read()).settings.accent, "violet");
  assert.equal((await repo.read()).settings.fontSize, "medium");
  clickModal(popup, "Annuler");
  await waitFor(() => popup.document.documentElement.dataset.fontSize === "medium");
  assert.equal(popup.document.body.style.getPropertyValue("--accent"), initialAccent);
  assert.equal(actualFontSize(popup), "62.5%");

  $(popup, "mSettings").click();
  change(popup, $(popup, "st-font"), "large");
  popup.document.querySelector('input[name="accent"][value="bleu"]').click();
  $(popup, "st-spelling").click();
  $(popup, "st-counts").click();
  clickModal(popup, "Enregistrer");
  await waitFor(() => [popup, manager, dashboard].every(view => view.document.documentElement.dataset.fontSize === "large"));
  assert.equal(popup.document.body.dataset.counts, "off");
  for (const view of [popup, dashboard, manager]) assert.equal(actualFontSize(view), "75%");
  assert.equal((await repo.read()).settings.accent, "bleu");
  assert.equal($(popup, "draft").spellcheck, false);
  $(popup, "mAbout").click();
  assert.match(popup.document.querySelector(".modal-body").textContent, /6\.0\.4.*Nexora444/);
  clickModal(popup, "Fermer");

  const draft = $(popup, "draft");
  input(popup, draft, "L’été");
  await waitFor(async () => (await repo.read()).draft.body === "L’été");
  $(popup, "saveBtn").click();
  assert.equal($(popup, "dlg-cat"), null);
  $(popup, "dlg-title").value = "Note de test";
  clickModal(popup, "Enregistrer");
  await waitFor(() => dashboard.NotesLocal.state.notes.length === 1 && manager.NotesLocal.state.notes.length === 1);
  assert.equal((await repo.read()).draft.body, "");
  const selected = (await repo.read()).notes[0];
  assert.equal(selected.body, "L’été");
  assert.equal(selected.categoryId, null);

  $(manager, "addCatBtn").click();
  $(manager, "nc-name").value = "Projet";
  clickModal(manager, "Créer");
  await waitFor(() => !picker.parentElement.hidden);
  assert.deepEqual([...picker.options].map(option => option.textContent), ["Sans catégorie", "Projet"]);
  picker.selectedIndex = 1;
  picker.dispatchEvent(new popup.Event("change"));
  input(popup, draft, "Brouillon catégorisé");
  await waitFor(async () => (await repo.read()).draft.body === "Brouillon catégorisé");
  $(popup, "saveBtn").click();
  assert.equal($(popup, "dlg-cat").selectedOptions[0].textContent, "Projet");
  clickModal(popup, "Annuler");

  dashboard.document.querySelector("button[data-open]").click();
  assert.equal($(dashboard, "richEnable"), null);
  assert.equal($(dashboard, "richToolbar").hidden, false);
  assert.equal(dashboard.document.querySelector(".ProseMirror").getAttribute("spellcheck"), "false");
  assert.equal(dashboard.document.querySelector(".ProseMirror").lang, "fr");
  const tool = (view, label) => view.document.querySelector(`#richToolbar button[aria-label="${label}"]`);
  assert.equal(dashboard.document.querySelector(".ProseMirror").textContent, "L’été");
  tool(dashboard, "Titre").click();
  await waitFor(async () => (await repo.read()).notes[0].rich?.content[0].type === "heading");
  assert.match(dashboard.document.querySelector(".ProseMirror h1").textContent, /L’été/);
  tool(dashboard, "Insérer un emoji").click();
  dashboard.document.querySelector(".qn-emojis button").click();
  await waitFor(async () => (await repo.read()).notes[0].body.includes("😀"));
  tool(dashboard, "Retirer la mise en forme").click();
  await waitFor(async () => (await repo.read()).notes[0].rich === null);
  const cleared = (await repo.read()).notes[0];
  assert.match(cleared.body, /L’été/);
  assert.match(cleared.body, /😀/);
  assert.equal(dashboard.document.querySelector(".ProseMirror h1"), null);

  manager.document.querySelector('.mg-cat[data-id=""]').click();
  manager.document.querySelector("button.mg-note").click();
  assert.equal($(manager, "richToolbar").hidden, false);
  assert.match(manager.document.querySelector(".ProseMirror").textContent, /L’été/);

  $(dashboard, "delBtn").click();
  clickModal(dashboard, "Supprimer");
  await waitFor(() => manager.NotesLocal.state.notes.length === 0);
  $(dashboard, "mTrash").click();
  dashboard.document.querySelector(".qn-dialog-list input").click();
  clickModal(dashboard, "Restaurer la sélection");
  await waitFor(() => popup.NotesLocal.state.notes.length === 1);
  $(dashboard, "settingsBtn").click();
  change(dashboard, $(dashboard, "st-language"), "en");
  $(dashboard, "st-spelling").click();
  clickModal(dashboard, "Enregistrer");
  await waitFor(() => dashboard.document.querySelector(".ProseMirror")?.lang === "en");
  assert.equal(dashboard.document.querySelector(".ProseMirror").getAttribute("spellcheck"), "true");
  assert.ok(tool(dashboard, "Insert an emoji"));
  assert.match(dashboard.document.querySelector(".ProseMirror").textContent, /L’été/);

  const dashboardSearch = $(dashboard, "globalSearch");
  input(dashboard, dashboardSearch, "unmatched filter");
  $(dashboard, "pinFilterBtn").click();
  $(dashboard, "newNoteBtn").click();
  const dashboardNote = await waitFor(async () => (await repo.read()).notes.find(note => note.title === ""));
  const newDashboardRow = () => dashboard.document.querySelector(`.db-note.active[data-id="${dashboardNote.id}"]`);
  await waitFor(newDashboardRow);
  assert.match(newDashboardRow().textContent, /Untitled/);
  assert.match(newDashboardRow().textContent, /Empty note/);
  assert.equal(declaredSize(dashboard, ".db-note .t"), "1.2rem");
  assert.equal(declaredSize(dashboard, ".ProseMirror"), "1.5rem");
  assert.equal(dashboardSearch.value, "");
  assert.equal(dashboard.document.activeElement, $(dashboard, "edTitle"));
  input(dashboard, $(dashboard, "edTitle"), "Note from dashboard");
  await waitFor(async () => (await repo.read()).notes.find(note => note.id === dashboardNote.id)?.title === "Note from dashboard");

  input(manager, $(manager, "searchInput"), "unmatched filter");
  $(manager, "newNoteBtn").click();
  const managerNote = await waitFor(async () => (await repo.read()).notes.find(note => note.title === ""));
  const newManagerRow = () => manager.document.querySelector(`.mg-note.active[data-id="${managerNote.id}"]`);
  await waitFor(newManagerRow);
  assert.match(newManagerRow().textContent, /Untitled/);
  assert.equal(declaredSize(manager, ".mg-note .t"), "1.15rem");
  assert.equal($(manager, "searchInput").value, "");
  assert.equal(manager.document.activeElement, $(manager, "edTitle"));
  input(manager, $(manager, "edTitle"), "Note from manager");
  await waitFor(async () => (await repo.read()).notes.find(note => note.id === managerNote.id)?.title === "Note from manager");

  const reopened = await open("popup");
  assert.equal($(reopened, "welcome-language"), null);
  assert.equal(reopened.document.documentElement.lang, "en");
  assert.equal(actualFontSize(reopened), "75%");

  $(reopened, "moreBtn").click();
  await waitFor(() => !$(reopened, "managerView").classList.contains("hidden"));
  $(reopened, "newNoteBtn").click();
  const popupNote = await waitFor(async () => (await repo.read()).notes.find(note => note.title === ""));
  const activePopupRow = () => reopened.document.querySelector(`.mg-note.active[data-id="${popupNote.id}"]`);
  await waitFor(activePopupRow);
  assert.match(activePopupRow().textContent, /Untitled/);
  const reopenedDashboard = await open("dashboard");
  assert.ok(reopenedDashboard.document.querySelector(`.db-note[data-id="${popupNote.id}"]`));
  assert.deepEqual(errors, []);
});
