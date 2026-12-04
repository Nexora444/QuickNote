import { extensionApi } from "./webextension.mjs";
import { t, noteStats, counted, translatedError } from "./i18n.mjs";
import { mountNoteEditor } from "./note-editor.mjs";
import "./core.js";
import { MAX_BACKUP_BYTES } from "./model.mjs";
/* ============ QuickNote — Niveau 3 : dashboard complet ============ */
(() => {
  "use strict";
  const NL = window.NotesLocal;
  const $ = NL.$;

  const ui = { catId: "", noteId: new URLSearchParams(location.search).get("note"), search: "", color: "", pinnedOnly: false, selected: new Set() };

  async function boot() {
    await NL.init();

    const catList = $("catList"), noteList = $("noteList");
    const globalSearch = $("globalSearch"), sortSelect = $("sortSelect");
    const colorFilter = $("colorFilter"), pinFilterBtn = $("pinFilterBtn");
    const bulkBar = $("bulkBar"), bulkCount = $("bulkCount");
    const edTitle = $("edTitle"), edCat = $("edCat"), edColor = $("edColor");
    const pinBtn = $("pinBtn"), crumbs = $("crumbs"), edDates = $("edDates"), edStats = $("edStats");
    const menu = $("menu"), fileInput = $("fileInput");

    /* --- Options : intitulés de tri courts et lisibles, partagés avec
       la gestion intermédiaire (NL.SORT_LABELS). Le filtre couleurs affiche
       « Couleur » au repos et propose « Toutes » + une entrée par couleur. --- */
    sortSelect.innerHTML = Object.entries(NL.SORT_LABELS).map(([v, l]) => `<option value="${v}">${t(l)}</option>`).join("");
    sortSelect.value = NL.state.settings.sort || "updated-desc";
    colorFilter.innerHTML = `<option value="">${t("Couleur")}</option>` +
      NL.NOTE_COLORS.filter(c => c.value).map(c => `<option value="${NL.esc(c.value)}">${NL.esc(c.name)}</option>`).join("");
    edColor.innerHTML = NL.NOTE_COLORS.map(c => `<option value="${NL.esc(c.value)}">${NL.esc(c.name)}</option>`).join("");

    const richEditor = mountNoteEditor(NL);

    const selectedNote = () => NL.getNote(ui.noteId);
    function visibleNotes() {
      let ns = ui.catId ? NL.notesInCategory(ui.catId) : NL.state.notes.slice();
      if (ui.color) ns = ns.filter(n => n.color === ui.color);
      if (ui.pinnedOnly) ns = ns.filter(n => n.pinned);
      ns = NL.searchNotes(ns, ui.search);
      return NL.sortNotes(ns, sortSelect.value);
    }

    function ensureSelection() {
      if (ui.catId && !NL.getCategory(ui.catId)) ui.catId = "";
      if (ui.noteId && !NL.getNote(ui.noteId)) ui.noteId = null;
      if (ui.noteId && !visibleNotes().some(n => n.id === ui.noteId)) ui.noteId = null;
      for (const id of [...ui.selected]) if (!NL.getNote(id)) ui.selected.delete(id);
    }

    /* --- Rendus --- */
    function renderCats() {
      const all = [{ id: "", name: t("Toutes les notes"), color: "", n: NL.state.notes.length }];
      const cats = NL.state.categories.map(c => ({ ...c, n: NL.notesInCategory(c.id).length }));
      catList.innerHTML = [...all, ...cats].map(c => `
        <button class="db-cat ${ui.catId === c.id ? "active" : ""}" data-id="${NL.esc(c.id)}">
          <span class="dot" style="background:${NL.esc(c.color || "var(--muted)")}"></span>
          <span class="nm">${NL.esc(c.name)}</span>
          <span class="ct">${c.n}</span>
          ${c.id ? `<span class="edit" data-edit="${NL.esc(c.id)}" title="${t("Modifier la catégorie")}">
            ${NL.icon("edit")}</span>` : ""}
        </button>`).join("");
      catList.querySelectorAll(".db-cat").forEach(b => b.addEventListener("click", e => {
        const editId = e.target.closest("[data-edit]")?.dataset.edit;
        if (editId) { e.stopPropagation(); categoryDialog(editId); return; }
        ui.catId = b.dataset.id;
        ui.noteId = null;
        renderAll();
      }));
      $("footStats").textContent =
        `${counted("noteCount", NL.state.notes.length)} · ${counted("categoryCount", NL.state.categories.length)}`;
    }

    function renderList() {
      const ns = visibleNotes();
      if (!ui.noteId && ns.length) ui.noteId = ns[0].id;
      $("listTitle").textContent = ui.catId ? (NL.getCategory(ui.catId)?.name || t("Catégorie")) : t("Toutes les notes");
      $("listCount").textContent = counted("noteCount", ns.length);
      noteList.innerHTML = ns.map(n => `
        <div class="db-note ${n.id === ui.noteId ? "active" : ""}" data-id="${NL.esc(n.id)}"
             style="--note-color:${NL.esc(n.color || "transparent")}">
          <input type="checkbox" data-check="${NL.esc(n.id)}" ${ui.selected.has(n.id) ? "checked" : ""} title="${t("Sélectionner")}">
          <button class="tx" data-open="${NL.esc(n.id)}" style="border:0;background:transparent;color:inherit;text-align:left;padding:0;cursor:pointer;min-width:0;">
            <span class="t">${n.pinned ? `<span class="pin" title="${t("Épinglée")}">${NL.icon("pin")}</span>` : ""}<span>${NL.esc(n.title || t("Sans titre"))}</span></span>
            <span class="p">${NL.esc(NL.previewOf(n, 96))}</span>
            <span class="m"><span>${NL.esc(NL.getCategory(n.categoryId)?.name || "")}</span><span>${NL.fmtDate(n.updatedAt)}</span></span>
          </button>
        </div>`).join("") ||
        `<div class="empty-state">${ui.search || ui.color || ui.pinnedOnly
          ? t("Aucune note ne correspond aux filtres.")
          : `${t("Aucune note ici.")}<br><b>${t("Nouvelle note")}</b> ${t("pour commencer.")}`}</div>`;

      noteList.querySelectorAll("[data-open]").forEach(b => b.addEventListener("click", () => {
        ui.noteId = b.dataset.open; renderList(); renderEditor();
      }));
      noteList.querySelectorAll("[data-check]").forEach(cb => cb.addEventListener("change", () => {
        const id = cb.dataset.check;
        cb.checked ? ui.selected.add(id) : ui.selected.delete(id);
        renderBulk();
      }));
      renderBulk();
    }

    function renderBulk() {
      const n = ui.selected.size;
      bulkBar.classList.toggle("show", n > 0);
      bulkCount.textContent = t("selectedCount", { n });
    }

    let renderedNoteId;
    let renderedTitle = "";
    function renderEditor() {
      const n = selectedNote();
      $("editorPane").style.opacity = n ? "1" : ".55";
      [edTitle, edCat, edColor, pinBtn, $("exportOneBtn"), $("dupBtn"), $("delBtn")].forEach(el => el.disabled = !n);
      if (renderedNoteId !== n?.id) {
        edTitle.value = n?.title ?? "";
        renderedNoteId = n?.id;
      } else {
        NL.setIfNotFocused(edTitle, n?.title);
      }
      richEditor.render(n, NL.state.settings.spellcheck);
      if (edTitle.value === (n?.title ?? "")) renderedTitle = edTitle.value;
      edCat.innerHTML = NL.categoryOptions();
      edCat.value = n?.categoryId ?? "";
      edCat.parentElement.hidden = !NL.state.categories.length;
      if (edColor.value !== (n?.color || "")) edColor.value = n?.color || "";
      pinBtn.classList.toggle("on", !!n?.pinned);
      pinBtn.innerHTML = NL.icon("pin") + (n?.pinned ? t(" Épinglée") : t(" Épingler"));
      pinBtn.setAttribute("aria-pressed", String(!!n?.pinned));
      crumbs.innerHTML = n
        ? `${NL.getCategory(n.categoryId) ? `${NL.esc(NL.getCategory(n.categoryId).name)} / ` : ""}<b>${NL.esc(n.title || t("Sans titre"))}</b>`
        : t("Sélectionne une note pour l'afficher ici");
      edDates.textContent = n
        ? t("dates", { created: NL.fmtDate(n.createdAt), updated: NL.fmtDate(n.updatedAt) })
        : "";
      const w = NL.wordsOf(n?.body), c = (n?.body || "").length;
      edStats.textContent = noteStats(w, c);
    }

    function renderAll() { ensureSelection(); renderCats(); renderList(); renderEditor(); }

    /* --- Édition --- */
    edTitle.addEventListener("input", () => {
      if (selectedNote()) void NL.updateNote(ui.noteId, { title: edTitle.value }, { title: renderedTitle });
    });
    edCat.addEventListener("change", () => {
      const n = selectedNote(); if (!n) return;
      NL.updateNote(ui.noteId, { categoryId: edCat.value || null });
      renderAll();
    });
    edColor.addEventListener("change", () => selectedNote() && NL.updateNote(ui.noteId, { color: edColor.value }));
    pinBtn.addEventListener("click", () => { if (ui.noteId) { NL.togglePin(ui.noteId); renderAll(); } });

    /* --- Nouvelle note / actions --- */
    $("newNoteBtn").addEventListener("click", async () => {
      const n = await NL.createNote({ title: "", body: "", categoryId: ui.catId || NL.defaultCategoryId() });
      if (!n) return;
      ui.search = globalSearch.value = "";
      ui.color = colorFilter.value = "";
      if (ui.pinnedOnly) $("pinFilterBtn").click();
      ui.noteId = n.id;
      renderAll();
      edTitle.focus();
    });
    $("delBtn").addEventListener("click", async () => {
      const n = selectedNote(); if (!n) return;
      if (NL.state.settings.confirmDelete) {
        const ok = await NL.confirmDlg(t("deleteNoteNamed", { name: NL.esc(n.title || t("Sans titre")) }), { danger: true, okLabel: t("Supprimer") });
        if (!ok) return;
      }
      ui.selected.delete(n.id);
      const next = visibleNotes().filter(x => x.id !== n.id)[0]?.id || null;
      if (!await NL.deleteNote(n.id)) return;
      ui.noteId = next;
      renderAll();
      NL.toast(t("Note supprimée"));
    });
    $("dupBtn").addEventListener("click", async () => {
      const n = selectedNote(); if (!n) return;
      const copy = await NL.duplicateNote(n.id);
      if (!copy) return;
      ui.noteId = copy.id;
      renderAll(); NL.toast(t("Note dupliquée"));
    });
    $("exportOneBtn").addEventListener("click", () => {
      const n = selectedNote(); if (!n) return;
      NL.exportNoteDo(n, $("oneFormat").value);
    });

    /* --- Filtres --- */
    globalSearch.addEventListener("input", () => { ui.search = globalSearch.value; renderList(); renderEditor(); });
    sortSelect.addEventListener("change", () => { NL.setSetting("sort", sortSelect.value); renderList(); });
    colorFilter.addEventListener("change", () => {
      ui.color = colorFilter.value;
      // Le premier choix sert d'intitulé : « Couleur » au repos, « Toutes » quand un filtre est actif.
      colorFilter.options[0].textContent = ui.color ? t("Toutes") : t("Couleur");
      renderList(); renderEditor();
    });
    pinFilterBtn.addEventListener("click", () => {
      ui.pinnedOnly = !ui.pinnedOnly;
      pinFilterBtn.classList.toggle("primary", ui.pinnedOnly);
      renderList(); renderEditor();
    });

    /* --- Sélection multiple --- */
    $("bulkExportBtn").addEventListener("click", () => {
      const ns = NL.state.notes.filter(n => ui.selected.has(n.id));
      NL.exportCollectionDo(ns, "notes-selectionnees", $("bulkFormat").value);
    });
    $("bulkDeleteBtn").addEventListener("click", async () => {
      const ns = NL.state.notes.filter(n => ui.selected.has(n.id));
      if (!ns.length) return;
      if (NL.state.settings.confirmDelete) {
        const ok = await NL.confirmDlg(t("deleteSelection", { n: ns.length }), { danger: true, okLabel: t("Supprimer") });
        if (!ok) return;
      }
      if (!await NL.deleteNotes(ns.map(n => n.id))) return;
      ui.selected.clear();
      ui.noteId = null;
      renderAll();
      NL.toast(t("Notes supprimées"));
    });
    $("bulkClearBtn").addEventListener("click", () => { ui.selected.clear(); renderList(); });

    /* --- Export / sauvegarde --- */
    $("exportBtn").addEventListener("click", () => { menu.classList.add("hidden"); NL.exportBackup(); });
    $("mBackup").addEventListener("click", async () => {
      menu.classList.add("hidden");
      const fmt = await pickFormat(t("Exporter toutes les notes"));
      if (fmt) NL.exportCollectionDo(NL.state.notes, "toutes-les-notes", fmt);
    });
    $("mExportCat").addEventListener("click", async () => {
      menu.classList.add("hidden");
      const ns = ui.catId ? NL.notesInCategory(ui.catId) : NL.state.notes;
      const base = ui.catId ? NL.getCategory(ui.catId)?.name : "toutes-mes-notes";
      const fmt = await pickFormat(t("exportNamed", { name: base || t("Toutes les notes") }));
      if (fmt) NL.exportCollectionDo(ns, base || "notes", fmt);
    });
    $("mExportSel").addEventListener("click", async () => {
      menu.classList.add("hidden");
      const ns = NL.state.notes.filter(n => ui.selected.has(n.id));
      if (!ns.length) { NL.toast(t("Sélectionne d'abord des notes (cases à cocher)")); return; }
      const fmt = await pickFormat(`Exporter ${ns.length} note(s)`);
      if (fmt) NL.exportCollectionDo(ns, "notes-selectionnees", fmt);
    });

    async function pickFormat(title) {
      const wrap = document.createElement("div");
      wrap.innerHTML = `<div><label class="label">${t("Format d'export")}</label>
        <select id="pf-fmt" class="field">
          ${NL.MANY_FORMATS.map(f => `<option value="${f}" ${f === "qnbak" ? "selected" : ""}>${f.toUpperCase()}${f === "qnbak" ? t(" — sauvegarde de la sélection") : ""}</option>`).join("")}
        </select></div>
        <p class="modal-msg">${t("Pour sauvegarder toute la bibliothèque, utilise Sauvegarder dans le tableau de bord.")}</p>`;
      const r = await NL.modal({
        title, body: wrap,
        actions: [{ label: t("Annuler"), value: null }, { label: t("Exporter"), value: "ok", className: "primary" }]
      });
      return r === "ok" ? wrap.querySelector("#pf-fmt").value : null;
    }

    /* --- Import / restauration --- */
    $("importBtn").addEventListener("click", () => { menu.classList.add("hidden"); fileInput.click(); });
    fileInput.addEventListener("change", () => {
      const f = fileInput.files[0];
      fileInput.value = "";
      if (f) importFile(f);
    });

    async function importFile(file) {
      try {
        if (file.size > MAX_BACKUP_BYTES) throw new Error("Fichier supérieur à 32 Mio.");
        const ext = file.name.split(".").pop().toLowerCase();
        const text = await file.text();
        if (ext === "json" || ext === "qnbak") return await importJSON(text, file.name, ext);
        if (!["txt", "md", "markdown", "html", "htm", "rtf"].includes(ext)) {
          throw new Error("Format d’import non pris en charge.");
        }
        return await importText(text, file.name);
      } catch (error) {
        NL.toast(t("Import impossible. ") + translatedError(error));
      }
    }

    async function importJSON(text, filename, ext) {
      const parsed = NL.parseJSONImport(text, ext === "qnbak");
      const expectedRevision = NL.state.revision;
      const full = parsed.scope === "library";
      const actions = [
        { label: t("Annuler"), value: null },
        { label: t("Ignorer les conflits"), value: "skip" },
        ...(full ? [{ label: t("Restaurer la bibliothèque…"), value: "replace" }] : []),
        { label: t("Fusionner"), value: "duplicate", className: "primary" }
      ];
      const summary = document.createElement("div");
      summary.innerHTML = `<p class="modal-msg">${t("importSummary", { notes: counted("noteCount", parsed.notes.length), categories: counted("categoryCount", parsed.categories.length) })}</p>`;
      const preferences = document.createElement("input");
      if (parsed.settings || parsed.theme || parsed.draft) {
        const label = document.createElement("label");
        preferences.type = "checkbox";
        label.append(preferences, t(" Restaurer aussi les préférences et le brouillon lors d’une fusion"));
        summary.append(label);
      }
      const choice = await NL.modal({ title: t("importNamed", { name: filename }), body: summary, actions, wide: true });
      if (!choice) return;
      if (choice === "replace") {
        const ok = await NL.confirmDlg(
          t("Remplacer les notes, la corbeille, les catégories, le brouillon et les réglages actuels ? Tu peux d’abord annuler et sauvegarder la bibliothèque actuelle."),
          { danger: true, okLabel: t("Remplacer") });
        if (!ok) return;
      }
      const added = await NL.applyImport(parsed, choice, expectedRevision, preferences.checked);
      if (added === null) return;
      renderAll();
      NL.toast(choice === "replace" ? t("Bibliothèque restaurée") : t("notesImported", { n: added }));
    }

    async function importText(text, filename) {
      const { title, body } = NL.parseTextImport(filename, text);
      const wrap = document.createElement("div");
      wrap.innerHTML = `
        <p class="modal-msg"><strong>${NL.esc(filename)}</strong><br>
        ${t("Ce fichier sera importé comme une note en texte brut.")}</p>
        <div><label class="label">${t("Catégorie de destination")}</label>
        <select id="it-cat" class="field qn-select">${NL.categoryOptions()}</select></div>`;
      wrap.querySelector("#it-cat").value = NL.defaultCategoryId() || "";
      const r = await NL.modal({
        title: t("Importer un fichier texte"), body: wrap, wide: true,
        actions: [{ label: t("Annuler"), value: null }, { label: t("Importer"), value: "ok", className: "primary" }]
      });
      if (r !== "ok") return;
      if (!await NL.createNote({ title, body, categoryId: wrap.querySelector("#it-cat").value || null })) return;
      renderAll();
      NL.toast(t("Fichier importé comme note"));
    }

    /* --- Catégories --- */
    $("addCatBtn").addEventListener("click", async () => {
      const wrap = document.createElement("div");
      wrap.innerHTML = `
        <div><label class="label" for="nc-name">${t("Nom de la catégorie")}</label>
        <input id="nc-name" class="field" maxlength="40" placeholder="${t("Ex : Travail")}" autocomplete="off"></div>
        <div><label class="label">${t("Couleur")}</label><div id="nc-colors" class="swatches"></div></div>`;
      let color = NL.CATEGORY_COLORS[NL.state.categories.length % NL.CATEGORY_COLORS.length];
      const box = wrap.querySelector("#nc-colors");
      const paint = () => {
        box.innerHTML = NL.CATEGORY_COLORS.map(c =>
          `<button type="button" class="swatch ${c === color ? "active" : ""}" data-c="${c}" style="background:${c};color:${c}"></button>`).join("");
        box.querySelectorAll(".swatch").forEach(b => b.onclick = () => { color = b.dataset.c; paint(); });
      };
      paint();
      const r = await NL.modal({
        title: t("Nouvelle catégorie"), body: wrap,
        actions: [{ label: t("Annuler"), value: null }, { label: t("Créer"), value: "ok", className: "primary", beforeClose: () => {
          if (wrap.querySelector("#nc-name").value.trim()) return true;
          wrap.querySelector("#nc-name").focus();
          return false;
        } }]
      });
      if (r !== "ok") return;
      const c = await NL.createCategory(wrap.querySelector("#nc-name").value, color);
      if (c) { ui.catId = c.id; renderAll(); NL.toast(t("categoryCreated", { name: c.name })); }
    });

    async function categoryDialog(id) {
      const c = NL.getCategory(id); if (!c) return;
      const wrap = document.createElement("div");
      const others = NL.state.categories.filter(x => x.id !== id);
      wrap.innerHTML = `
        <div><label class="label">${t("Nom")}</label>
        <input id="ce-name" class="field" maxlength="40" value="${NL.esc(c.name)}" autocomplete="off"></div>
        <div><label class="label">${t("Couleur")}</label><div id="ce-colors" class="swatches"></div></div>
        <hr style="border:0;border-top:1px solid var(--line);width:100%">
        <div style="width:100%"><label class="label">${t("Si tu supprimes : réaffecter les notes à")}</label>
        <select id="ce-re" class="field qn-select">${NL.categoryOptions(others)}</select></div>`;
      let color = c.color;
      const box = wrap.querySelector("#ce-colors");
      const paint = () => {
        box.innerHTML = NL.CATEGORY_COLORS.map(cc =>
          `<button type="button" class="swatch ${cc === color ? "active" : ""}" data-c="${cc}" style="background:${cc};color:${cc}"></button>`).join("");
        box.querySelectorAll(".swatch").forEach(b => b.onclick = () => { color = b.dataset.c; paint(); });
      };
      paint();
      const r = await NL.modal({
        title: t("categoryNamed", { name: c.name }), body: wrap, wide: true,
        actions: [
          { label: t("Supprimer"), value: "del", className: "danger" },
          { label: t("Annuler"), value: null },
          { label: t("Enregistrer"), value: "ok", className: "primary" }
        ]
      });
      if (r === "ok") {
        if (await NL.editCategory(id, wrap.querySelector("#ce-name").value, color)) NL.toast(t("Catégorie modifiée"));
        renderAll();
      } else if (r === "del") {
        const target = wrap.querySelector("#ce-re").value;
        const count = NL.notesInCategory(id).length;
        const ok = await NL.confirmDlg(
          `${t("deleteCategoryNamed", { name: NL.esc(c.name) })}<br>${count ? t("moveNotesTo", { n: count, name: NL.esc(NL.getCategory(target)?.name || t("Sans catégorie")) }) : t("Aucune note dans cette catégorie.")}`,
          { danger: true, okLabel: t("Supprimer") });
        if (ok && await NL.deleteCategory(id, target || null)) {
          if (ui.catId === id) ui.catId = "";
          renderAll();
          NL.toast(t("Catégorie supprimée"));
        }
      }
    }

    /* --- Paramètres : dialogue partagé avec le popup (core.js) --- */
    $("settingsBtn").addEventListener("click", async () => {
      menu.classList.add("hidden");
      const ok = await NL.settingsDialog();
      if (!ok) return;
      sortSelect.value = NL.state.settings.sort;
      renderAll();
      NL.toast(t("Paramètres enregistrés"));
    });

    /* --- Menu --- */
    const closeMenu = () => menu.classList.add("hidden");
    $("menuBtn").addEventListener("click", e => {
      e.stopPropagation();
      menu.classList.toggle("hidden");
    });
    document.addEventListener("click", e => {
      if (!menu.contains(e.target) && e.target !== $("menuBtn")) closeMenu();
    });
    $("mManager").addEventListener("click", () => { closeMenu(); NL.openManager(); });
    $("mTrash").addEventListener("click", async () => {
      closeMenu();
      const items = [...NL.state.trashed];
      if (!items.length) { NL.toast(t("La corbeille est vide")); return; }
      const list = document.createElement("div");
      list.className = "qn-dialog-list";
      for (const item of items) {
        const row = document.createElement("label");
        const check = document.createElement("input");
        check.type = "checkbox";
        check.value = item.id;
        row.append(check, item.title || t("Sans titre"));
        list.append(row);
      }
      const action = await NL.modal({ title: t("Corbeille"), body: list, wide: true, actions: [
        { label: t("Fermer"), value: null }, { label: t("Supprimer définitivement"), value: "purge", className: "danger" },
        { label: t("Restaurer la sélection"), value: "restore", className: "primary" }
      ] });
      if (!action) return;
      const ids = [...list.querySelectorAll("input:checked")].map(input => input.value);
      if (!ids.length) { NL.toast(t("Sélectionne au moins une note")); return; }
      if (action === "purge") {
        if (await NL.confirmDlg(t("Supprimer définitivement les notes sélectionnées ?"), { danger: true, okLabel: t("Supprimer") }) &&
            await NL.purgeNotes(ids)) NL.toast(t("Sélection supprimée définitivement"));
      } else {
        const restored = await Promise.all(ids.map(id => NL.restoreNote(id)));
        if (restored.every(Boolean)) NL.toast(t("Sélection restaurée"));
      }
    });
    $("mRecovery").addEventListener("click", async () => {
      closeMenu();
      const items = NL.recoveries();
      if (!items.length) { NL.toast(t("Aucune saisie à récupérer")); return; }
      const list = document.createElement("div");
      list.className = "qn-dialog-list";
      for (const [index, item] of items.entries()) {
        const row = document.createElement("label");
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "qn-recovery";
        radio.value = index;
        radio.checked = index === 0;
        row.append(radio, `${item.title || t("Sans titre")} · ${NL.previewOf(item, 80)}`);
        list.append(row);
      }
      const action = await NL.modal({ title: t("Récupérer une saisie"), body: list, wide: true, actions: [
        { label: t("Annuler"), value: null }, { label: t("Enregistrer comme nouvelle note"), value: true, className: "primary" }
      ] });
      if (!action) return;
      const item = items[Number(list.querySelector("input:checked")?.value)];
      if (!item) return;
      const created = await NL.createNote({ title: item.title, body: item.body, rich: item.rich,
        categoryId: NL.getCategory(item.categoryId)?.id ?? NL.defaultCategoryId() });
      if (!created) return;
      NL.forgetRecovery(item.key);
      ui.catId = "";
      ui.noteId = created.id;
      renderAll();
      NL.toast(t("Saisie récupérée"));
    });
    $("mLegacy").addEventListener("click", async () => {
      closeMenu();
      try {
        const original = await NL.readLegacy();
        if (original) NL.download("NotesLocal-donnees-originales.json", JSON.stringify(original, null, 2), "application/json");
      } catch (error) { NL.toast(translatedError(error)); }
    });
    $("mLegacy").hidden = !NL.state.hasLegacy;
    $("mAbout").addEventListener("click", async () => {
      closeMenu();
      await NL.modal({
        title: "QuickNote",
        body: `<p class="modal-msg">${t("Version")} ${NL.esc(extensionApi.runtime.getManifest().version)}</p><p class="modal-msg">${t("Développé par")} <strong>Nexora444</strong>.</p>`,
        actions: [{ label: t("Fermer"), value: null, className: "primary" }]
      });
    });

    /* --- En-tête --- */
    $("themeBtn").addEventListener("click", () => NL.toggleTheme());

    /* --- Sync --- */
    NL.subscribe(what => {
      if (what.includes("language")) {
        for (const option of sortSelect.options) option.textContent = t(NL.SORT_LABELS[option.value]);
        for (const select of [edColor, $("colorFilter")].filter(Boolean)) {
          for (const option of select.options) {
            option.textContent = select === colorFilter && !option.value ? t(ui.color ? "Toutes" : "Couleur") :
              NL.NOTE_COLORS.find(color => color.value === option.value)?.name ?? option.textContent;
          }
        }
      }
      if (what.includes("settings")) NL.setIfNotFocused(sortSelect, NL.state.settings.sort);
      if (what === "theme") return;
      renderAll();
    });

    NL.applyTheme();
    renderAll();
    void NL.welcome();
  }

  boot().catch(e => { console.error("QuickNote dashboard:", e); NL.toast(t("Erreur d'initialisation")); });
})();
