import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import { openRepository } from "../extension/repository.mjs";
import { backupOf, emptyDraft, sanitizeBackup, serializeBackup } from "../extension/model.mjs";
import { renderRichHTML } from "../extension/export-rich.mjs";

const date = "2024-12-01T22:00:00.000Z";
const v5 = {
  schemaVersion: 4, notes: [
    { id: "ancien", title: "L’été", body: "e\u0301\r\n🌍\n\ud800", categoryId: "perso", pinned: true, color: "#5b8def",
      createdAt: date, updatedAt: date },
    { id: "second", title: "Deuxième", body: "Pour demain", categoryId: "perso", createdAt: date, updatedAt: date }
  ],
  categories: [{ id: "perso", name: "Perso", color: "#9a7bec" }],
  draft: { title: "", body: "Brouillon", updatedAt: date },
  theme: "light", settings: { confirmDelete: false, defaultCategoryId: "perso", fontSize: "large" },
  unknown: { value: null }
};
const act = (type, options = {}) => ({ id: crypto.randomUUID(), at: date, type, ...options });

test("La migration V5 garde les chaînes, l’ordre, les paramètres et la source brute après réouverture", async () => {
  const db = new IDBFactory();
  let reads = 0;
  const readLegacy = () => { reads++; return structuredClone(v5); };
  const repo = openRepository(db, readLegacy);
  const state = await repo.read();
  assert.deepEqual(state.notes.map(n => [n.id, n.body]), v5.notes.map(n => [n.id, n.body]));
  assert.equal(state.notes[0].rich, null);
  assert.deepEqual(state.categories, v5.categories);
  assert.deepEqual(state.draft, v5.draft);
  assert.equal(state.theme, "light");
  assert.equal(state.settings.defaultCategoryId, "perso");
  assert.equal(state.settings.confirmDelete, false);
  assert.deepEqual(await repo.legacy(), v5);
  assert.deepEqual(await openRepository(db, readLegacy).read(), state);
  assert.equal(reads, 1);
});

test("Une migration ambiguë donne accès à toutes les données d’origine", async () => {
  const source = structuredClone(v5);
  source.notes.push(source.notes[0]);
  const repo = openRepository(new IDBFactory(), () => source);
  assert.match((await repo.read()).migrationIssue, /double/);
  assert.deepEqual(await repo.legacy(), source);
});

test("Un brouillon est converti en note et effacé dans la même transaction", async () => {
  const repo = openRepository(new IDBFactory(), () => v5);
  await assert.rejects(repo.write(act("saveDraft", { data: { body: "ancien" } })), /changé/);
  assert.equal((await repo.read()).draft.body, "Brouillon");
  assert.equal((await repo.read()).revision, 0);
  const result = await repo.write(act("saveDraft", { data: { title: "Confirmé", body: "Brouillon" } }));
  assert.equal(result.value.title, "Confirmé");
  assert.deepEqual(result.state.draft, emptyDraft());
  assert.equal((await repo.read()).notes.length, 3);
});

test("Deux fenêtres peuvent modifier des champs indépendants, un conflit ne perd pas le premier texte", async () => {
  const repo = openRepository(new IDBFactory(), () => v5);
  const { id, title, body } = v5.notes[0];
  const updates = await Promise.allSettled([
    repo.write(act("patch", { target: id, expected: { body }, data: { body: "nouveau texte" } })),
    repo.write(act("patch", { target: id, expected: { title }, data: { title: "nouveau titre" } })),
    repo.write(act("patch", { target: id, expected: { body }, data: { body: "conflit" } }))
  ]);
  assert.deepEqual(updates.map(item => item.status), ["fulfilled", "fulfilled", "rejected"]);
  const state = await repo.read();
  assert.equal(state.revision, 2);
  assert.equal(state.notes[0].title, "nouveau titre");
  assert.equal(state.notes[0].body, "nouveau texte");
  assert.equal((await repo.legacy()).notes[0].body, body);
});

test("Une sauvegarde complète restaure les notes, la corbeille et les préférences", async () => {
  const repo = openRepository(new IDBFactory(), () => v5);
  await repo.write(act("trash", { targets: ["ancien"] }));
  const saved = await repo.read();
  const data = JSON.parse(serializeBackup(backupOf(saved)));
  const target = openRepository(new IDBFactory(), () => ({}));
  await target.write(act("import", { data, mode: "replace", expectedRevision: 0 }));
  const actual = await target.read();
  for (const key of ["notes", "categories", "draft", "theme", "settings"]) assert.deepEqual(actual[key], saved[key]);
  await target.write(act("restore", { target: "ancien" }));
  assert.equal((await target.read()).notes[0].deletedAt, undefined);
});

test("Un import invalide ou une restauration périmée laisse la bibliothèque inchangée", async () => {
  const repo = openRepository(new IDBFactory(), () => v5);
  const state = await repo.read();
  await assert.rejects(repo.write(act("import", { data: { ...backupOf(state), version: 33 }, mode: "skip" })), /version/);
  await assert.rejects(repo.write(act("import", { data: backupOf(state), mode: "replace", expectedRevision: -1 })), /changé/);
  await assert.rejects(repo.write(act("import", { data: backupOf(state, [], false), mode: "replace", expectedRevision: 0 })), /complète/);
  assert.deepEqual(await repo.read(), state);
});

test("Un import répété fusionne sans écraser une note locale modifiée", async () => {
  const repo = openRepository(new IDBFactory(), () => v5);
  const alternate = structuredClone(v5);
  alternate.categories[0].color = "#777777";
  alternate.notes[0].body = "Autre version";
  const data = sanitizeBackup(alternate);
  assert.equal((await repo.write(act("import", { data, mode: "duplicate" }))).value, 2);
  assert.equal((await repo.write(act("import", { data, mode: "duplicate" }))).value, 0);
  const state = await repo.read();
  assert.equal(state.categories.length, 2);
  assert.equal(state.notes.find(n => n.id === "ancien").body, v5.notes[0].body);
});

test("Le schéma riche refuse les contenus actifs et l’export HTML échappe le texte", () => {
  const rich = { type: "doc", content: [{ type: "paragraph",
    content: [{ type: "text", text: "<img onerror=alert(1)>", marks: [{ type: "strong" }] }] }] };
  const data = sanitizeBackup({ notes: [{ title: "X", rich }] });
  assert.equal(renderRichHTML(data.notes[0].rich), "<p><strong>&lt;img onerror=alert(1)&gt;</strong></p>");
  rich.content[0].content[0].marks = [{ type: "link", attrs: { href: "javascript:alert(1)" } }];
  assert.throws(() => sanitizeBackup({ notes: [{ title: "X", rich }] }), /Lien invalide/);
});

test("L’import RTF conserve les accents, les paires UTF-16 et les accolades littérales", async () => {
  const { plainRTF } = await import("../extension/rtf.mjs");
  const input = String.raw`{\rtf1\ansi\uc1{\fonttbl{\f0 Arial;}}L\'e9t\u233?\par \u-10180?\u-8443? \{note\}}`;
  assert.equal(plainRTF(input), "Lété\n🌅 {note}");
});

test("Une V5 sans catégories conserve ses notes sans en créer", async () => {
  const source = { ...v5, categories: [] };
  const repo = openRepository(new IDBFactory(), () => source);
  const state = await repo.read();
  assert.deepEqual(state.categories, []);
  assert.ok(state.notes.every(note => note.categoryId === null));
  assert.deepEqual(await repo.legacy(), source);
});

test("La mise à jour supprime les anciennes catégories automatiques et conserve les données", async () => {
  const source = { ...v5, categories: [{ id: "autre", name: "Autre", color: "#959cab" }] };
  const db = new IDBFactory();
  const repo = openRepository(db, () => source);
  const initial = await repo.read();
  const before = { ...initial, removedFormerPresets: undefined, categories: [
    { id: "youtube", name: "YouTube", color: "#df5b5b" },
    { id: "important", name: "Prioritaire", color: "#d9c24e" },
    ...initial.categories
  ] };
  before.notes[0].categoryId = "youtube";
  delete before.settings.spellcheck;
  delete before.settings.showCounts;
  await new Promise((resolve, reject) => {
    const request = db.open("quicknote", 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const connection = request.result;
      const tx = connection.transaction("local", "readwrite");
      tx.oncomplete = () => { connection.close(); resolve(); };
      tx.onabort = () => { connection.close(); reject(tx.error); };
      tx.objectStore("local").put(before, "library");
    };
  });
  const updated = await openRepository(db, () => assert.fail("La migration V5 n’est pas rejouée")).read();
  assert.deepEqual(updated.categories.map(category => category.name), ["Prioritaire", "Autre"]);
  assert.deepEqual(updated.notes, [{ ...before.notes[0], categoryId: null }, ...before.notes.slice(1)]);
  assert.deepEqual(updated.draft, before.draft);
  assert.equal(updated.settings.spellcheck, true);
  assert.equal(updated.settings.showCounts, true);
  assert.deepEqual(await openRepository(db, () => ({})).read(), updated);
});

test("Une note reste récupérable après la suppression de la dernière catégorie et la restauration .qnbak", async () => {
  const repo = openRepository(new IDBFactory(), () => ({}));
  const created = await repo.write(act("create", { data: { title: "Sans catégorie", body: "Contenu" } }));
  assert.equal(created.value.categoryId, null);
  const { value: category } = await repo.write(act("categoryCreate", { data: { name: "Mon projet" } }));
  await repo.write(act("patch", { target: created.value.id, data: { categoryId: category.id } }));
  await repo.write(act("categoryDelete", { target: category.id, destination: null }));
  const state = await repo.read();
  assert.deepEqual(state.categories, []);
  assert.equal(state.notes[0].categoryId, null);
  const target = openRepository(new IDBFactory(), () => ({}));
  await target.write(act("import", { data: backupOf(state), mode: "replace", expectedRevision: 0 }));
  assert.deepEqual((await target.read()).notes, state.notes);
});
