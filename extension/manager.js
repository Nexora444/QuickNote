import { extensionApi } from "./webextension.mjs";
import { t, noteStats } from "./i18n.mjs";
import { mountNoteEditor } from "./note-editor.mjs";
import "./core.js";
/* ============ QuickNote — Niveau 2 : gestion intermédiaire ============
   Cette interface fonctionne à deux endroits avec exactement le même code :
   - dans le popup agrandi (popup.html, vue #managerView) — chemin principal ;
   - dans la page autonome manager.html — repli quand le popup ne peut pas
     être ouvert programmatiquement depuis une autre page de l'extension. */
(() => {
  "use strict";
  const NL = window.NotesLocal;
  const $ = NL.$;

  // État local de l'interface
  const ui = { catId: null, noteId: null, search: "" };
  let started = false;

  async function startManagerUI() {
    if (started) return;
    started = true;

    if (!NL.state.ready) await NL.init();

    const catList = $("catList"), noteList = $("noteList");
    const searchInput = $("searchInput"), sortSelect = $("sortSelect");
    const edTitle = $("edTitle"), edCat = $("edCat"), edColor = $("edColor");
    const pinBtn = $("pinBtn"), crumbs = $("crumbs"), edDates = $("edDates"), edStats = $("edStats");

    /* --- Options de tri (intitulés courts partagés avec le dashboard) --- */
    sortSelect.innerHTML = Object.entries(NL.SORT_LABELS)
      .map(([v, l]) => `<option value="${v}">${t(l)}</option>`).join("");
    sortSelect.value = NL.state.settings.sort || "updated-desc";

    edColor.innerHTML = NL.NOTE_COLORS
      .map(c => `<option value="${NL.esc(c.value)}">${NL.esc(c.name)}</option>`).join("");

    /* --- Sélections --- */
    const richEditor = mountNoteEditor(NL);

    const selectedCat = () => NL.getCategory(ui.catId);
    const selectedNote = () => NL.getNote(ui.noteId);
    const visibleNotes = () => {
      let ns = selectedCat() ? NL.notesInCategory(ui.catId) : NL.state.notes.slice();
      ns = NL.searchNotes(ns, ui.search);
      return NL.sortNotes(ns, sortSelect.value);
    };

    function ensureSelection() {
      if (ui.catId && !NL.getCategory(ui.catId)) ui.catId = null;
      if (ui.noteId && !NL.getNote(ui.noteId)) ui.noteId = null;
      if (ui.noteId && selectedCat() && selectedNote()?.categoryId !== ui.catId && !ui.search) {
        // la note a changé de catégorie ailleurs : on reste dessus si visible, sinon première note
        const vis = visibleNotes();
        if (!vis.some(n => n.id === ui.noteId)) ui.noteId = vis[0]?.id || null;
      }
    }

    /* --- Rendus --- */
    function renderCats() {
      const all = [{ id: "", name: t("Toutes les notes"), color: "", n: NL.state.notes.length }];
      const cats = NL.state.categories.map(c => ({ ...c, n: NL.notesInCategory(c.id).length }));
      catList.innerHTML = [...all, ...cats].map(c => `
        <button class="mg-cat ${(ui.catId || "") === c.id ? "active" : ""}" data-id="${NL.esc(c.id)}">
          <span class="dot" style="background:${NL.esc(c.color || "var(--muted)")}"></span>
          <span class="nm">${NL.esc(c.name)}</span>
          <span class="ct">${c.n}</span>
          ${c.id ? `<span class="edit" data-edit="${NL.esc(c.id)}" title="${t("Modifier la catégorie")}">
            ${NL.icon("edit")}</span>` : ""}
        </button>`).join("") || `<div class="empty-state">${t("Aucune catégorie")}</div>`;

      catList.querySelectorAll(".mg-cat").forEach(b => b.addEventListener("click", e => {
        const editId = e.target.closest("[data-edit]")?.dataset.edit;
        if (editId) { e.stopPropagation(); categoryDialog(editId); return; }
        ui.catId = b.dataset.id || null;
        ui.noteId = visibleNotes()[0]?.id || null;
        renderAll();
      }));
    }

    function renderList() {
      const ns = visibleNotes();
      if (!ui.noteId && ns.length) ui.noteId = ns[0].id;
      noteList.innerHTML = ns.map(n => `
        <button class="mg-note ${n.id === ui.noteId ? "active" : ""}" data-id="${NL.esc(n.id)}"
                style="--note-color:${NL.esc(n.color || "transparent")}">
          <span class="t">${n.pinned ? `<span class="pin" title="${t("Épinglée")}">${NL.icon("pin")}</span>` : ""}<span>${NL.esc(n.title || t("Sans titre"))}</span></span>
          <span class="p">${NL.esc(NL.previewOf(n, 80))}</span>
          <span class="d">${NL.getCategory(n.categoryId) ? `${NL.esc(NL.getCategory(n.categoryId).name)} · ` : ""}${NL.fmtDate(n.updatedAt)}</span>
        </button>`).join("") ||
        `<div class="empty-state">${ui.search ? t("Aucun résultat pour cette recherche.") : `${t("Aucune note ici.")}<br>${t("Clique sur « Note » pour commencer.")}`}</div>`;
      noteList.querySelectorAll(".mg-note").forEach(b => b.addEventListener("click", () => {
        ui.noteId = b.dataset.id;
        renderAll();
      }));
    }

    let renderedNoteId;
    let renderedTitle = "";
    function renderEditor() {
      const n = selectedNote();
      $("editorPane").style.opacity = n ? "1" : ".55";
      [edTitle, edCat, edColor, pinBtn, $("exportBtn"), $("dupBtn"), $("delBtn")].forEach(el => el.disabled = !n);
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
        : t("Sélectionne une note");
      edDates.textContent = n ? t("dates", { created: NL.fmtDate(n.createdAt), updated: NL.fmtDate(n.updatedAt) }) : "";
      const w = NL.wordsOf(n?.body), c = (n?.body || "").length;
      edStats.textContent = noteStats(w, c);
    }

    function renderAll() {
      ensureSelection();
      renderCats(); renderList(); renderEditor();
    }

    /* --- Édition (jamais de réinitialisation pendant la saisie) --- */
    edTitle.addEventListener("input", () => {
      if (selectedNote()) void NL.updateNote(ui.noteId, { title: edTitle.value }, { title: renderedTitle });
    });
    edCat.addEventListener("change", () => {
      const n = selectedNote(); if (!n) return;
      const newCatId = edCat.value; // capturé AVANT : updateNote ré-renderise le sélecteur
      NL.updateNote(ui.noteId, { categoryId: newCatId || null });
      if (!ui.search) ui.catId = newCatId; // suit la note dans sa nouvelle catégorie
      renderAll();
    });
    edColor.addEventListener("change", () => selectedNote() && NL.updateNote(ui.noteId, { color: edColor.value }));
    pinBtn.addEventListener("click", () => { if (ui.noteId) { NL.togglePin(ui.noteId); renderAll(); } });

    /* --- Actions notes --- */
    $("newNoteBtn").addEventListener("click", async () => {
      const catId = ui.catId || NL.defaultCategoryId();
      const n = await NL.createNote({ title: "", body: "", categoryId: catId });
      if (!n) return;
      ui.catId = catId; ui.noteId = n.id; ui.search = "";
      searchInput.value = "";
      renderAll();
      edTitle.focus();
    });

    $("delBtn").addEventListener("click", async () => {
      const n = selectedNote(); if (!n) return;
      if (NL.state.settings.confirmDelete) {
        const ok = await NL.confirmDlg(t("deleteNoteNamed", { name: NL.esc(n.title || t("Sans titre")) }), { danger: true, okLabel: t("Supprimer") });
        if (!ok) return;
      }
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
      renderAll();
      NL.toast(t("Note dupliquée"));
    });

    $("exportBtn").addEventListener("click", () => {
      const n = selectedNote(); if (!n) return;
      NL.exportNoteDo(n, $("oneFormat").value);
    });

    /* --- Recherche & tri --- */
    searchInput.addEventListener("input", () => {
      ui.search = searchInput.value;
      renderList(); renderEditor();
    });
    sortSelect.addEventListener("change", () => {
      NL.setSetting("sort", sortSelect.value);
      renderList();
    });

    /* --- Catégories : création / édition --- */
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
      const name = wrap.querySelector("#nc-name").value;
      const c = await NL.createCategory(name, color);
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
        const nm = wrap.querySelector("#ce-name").value;
        if (await NL.editCategory(id, nm, color)) NL.toast(t("Catégorie modifiée"));
        renderAll();
      } else if (r === "del") {
        const target = wrap.querySelector("#ce-re").value;
        const count = NL.notesInCategory(id).length;
        const ok = await NL.confirmDlg(
          `${t("deleteCategoryNamed", { name: NL.esc(c.name) })}<br>${count ? t("moveNotesTo", { n: count, name: NL.esc(NL.getCategory(target)?.name || t("Sans catégorie")) }) : t("Aucune note dans cette catégorie.")}`,
          { danger: true, okLabel: t("Supprimer") });
        if (ok && await NL.deleteCategory(id, target || null)) {
          if (ui.catId === id) ui.catId = target;
          renderAll();
          NL.toast(t("Catégorie supprimée"));
        }
      }
    }

    /* --- En-tête --- */
    // Bouton thème : lié une seule fois (le popup l'a déjà relié dans sa vue rapide).
    const themeBtn = $("themeBtn");
    if (themeBtn && !themeBtn.dataset.nlBound) {
      themeBtn.dataset.nlBound = "1";
      themeBtn.addEventListener("click", () => NL.toggleTheme());
    }

    // Gestion complète : nouvel onglet, et la gestion intermédiaire se ferme.
    $("openDashBtn").addEventListener("click", async () => {
      NL.openDashboard();
      if (document.body.classList.contains("popup")) { window.close(); return; }
      try {
        const t = await extensionApi.tabs.getCurrent();
        if (t && t.id != null) await extensionApi.tabs.remove(t.id);
      } catch (_) { /* l'onglet reste ouvert si la fermeture est refusée */ }
    });

    /* --- Sync avec les autres fenêtres --- */
    NL.subscribe(what => {
      if (what.includes("language")) {
        for (const option of sortSelect.options) option.textContent = t(NL.SORT_LABELS[option.value]);
        for (const option of edColor.options) {
          option.textContent = NL.NOTE_COLORS.find(color => color.value === option.value)?.name ?? option.textContent;
        }
      }
      if (what.includes("settings")) NL.setIfNotFocused(sortSelect, NL.state.settings.sort);
      if (what === "theme") return; // déjà appliqué par le core
      renderAll();
    });

    NL.applyTheme();
    renderAll();
  }

  // Auto-démarrage uniquement sur la page autonome manager.html.
  if (document.body.classList.contains("manager")) {
    startManagerUI().then(() => NL.welcome()).catch(e => { console.error("QuickNote manager:", e); NL.toast(t("Erreur d'initialisation")); });
  }

  // Rendu disponible pour le popup (vue intégrée).
  NL.startManagerUI = startManagerUI;
})();
