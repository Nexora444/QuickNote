import { extensionApi } from "./webextension.mjs";
import { t, noteStats } from "./i18n.mjs";
import "./manager.js";
/* ============ QuickNote — Niveau 1 : popup rapide ============
   Le popup affiche deux niveaux sans jamais ouvrir de fenêtre indépendante :
   - vue rapide (brouillon) par défaut ;
   - vue « gestion intermédiaire » agrandie (même popup, corps élargi). */
(() => {
  "use strict";
  const NL = window.NotesLocal;
  const $ = NL.$;

  async function boot() {
    await NL.init();

    const draftEl = $("draft");
    const statsEl = $("draftStats");
    const categorySelect = $("quickCategory");
    let chosenCategory = null;
    function renderCategories() {
      const categories = NL.state.categories;
      const updated = NL.categoryOptions();
      if (categorySelect.dataset.options !== updated) {
        categorySelect.innerHTML = updated;
        categorySelect.dataset.options = updated;
      }
      if (chosenCategory && !NL.getCategory(chosenCategory)) chosenCategory = null;
      categorySelect.value = chosenCategory ?? NL.defaultCategoryId() ?? "";
      categorySelect.disabled = !categories.length;
      categorySelect.parentElement.hidden = !categories.length;
    }
    categorySelect.addEventListener("change", () => { chosenCategory = categorySelect.value; });
    const menu = $("menu");
    const fmtBox = $("draftFormats");
    const quickView = $("quickView");
    const managerView = $("managerView");

    /* --- Rendu du brouillon (sans jamais écraser la saisie en cours) --- */
    // force = premier rendu au chargement : le textarea vient d'apparaître,
    // aucune saisie n'est possible à ce stade ; on restaure donc le brouillon
    // même si l'autofocus a déjà placé le curseur dedans.
    let renderedDraft = "";
    function renderDraft(force) {
      if (force) draftEl.value = NL.state.draft.body ?? "";
      else NL.setIfNotFocused(draftEl, NL.state.draft.body);
      if (draftEl.value === NL.state.draft.body) renderedDraft = draftEl.value;
      const w = NL.wordsOf(draftEl.value);
      const c = draftEl.value.length;
      statsEl.textContent = noteStats(w, c);
    }

    /* --- Saisie : chaque frappe met à jour l'état + persistance --- */
    draftEl.addEventListener("input", () => {
      NL.setDraft({ body: draftEl.value }, renderedDraft);
      const w = NL.wordsOf(draftEl.value);
      const c = draftEl.value.length;
      statsEl.textContent = noteStats(w, c);
    });

    /* --- Enregistrer : dialogue titre + catégorie --- */
    $("saveBtn").addEventListener("click", async () => {
      const body = draftEl.value;
      if (!body.trim()) { NL.toast(t("Le brouillon est vide")); draftEl.focus(); return; }
      const button = $("saveBtn");
      if (button.disabled) return;
      button.disabled = true;
      try {
        const res = await NL.saveNoteDialog({ defaultTitle: NL.state.draft.title || "", selectedCategoryId: categorySelect.value });
        if (!res || !await NL.saveDraftAsNote({ ...res, body })) return;
        chosenCategory = null;
        renderCategories();
        renderDraft(true);
        NL.toast(t("noteSaved", { name: res.title }));
        draftEl.focus();
      } finally {
        button.disabled = false;
      }
    });

    /* --- Plus d'options : le MÊME popup s'agrandit (niveau 2 intégré) --- */
    async function enterManager() {
      closeMenu();
      await NL.startManagerUI();
      quickView.classList.add("hidden");
      managerView.classList.remove("hidden");
      document.body.classList.add("mode-manager");
      $("menuBtn").classList.add("hidden");
      $("backBtn").classList.remove("hidden");
      $("openDashBtn").classList.remove("hidden");
    }
    function exitManager() {
      managerView.classList.add("hidden");
      quickView.classList.remove("hidden");
      document.body.classList.remove("mode-manager");
      $("menuBtn").classList.remove("hidden");
      $("backBtn").classList.add("hidden");
      $("openDashBtn").classList.add("hidden");
      renderDraft();
      draftEl.focus();
    }
    $("moreBtn").addEventListener("click", enterManager);
    $("backBtn").addEventListener("click", exitManager);

    /* --- Menu trois points --- */
    const closeMenu = () => { menu.classList.add("hidden"); fmtBox.classList.add("hidden"); };
    $("menuBtn").addEventListener("click", e => {
      e.stopPropagation();
      const willOpen = menu.classList.contains("hidden");
      closeMenu();
      if (willOpen) menu.classList.remove("hidden");
    });
    document.addEventListener("click", e => {
      if (!menu.contains(e.target) && e.target !== $("menuBtn")) closeMenu();
    });

    $("mExportDraft").addEventListener("click", () => {
      fmtBox.classList.toggle("hidden");
    });
    fmtBox.querySelectorAll("button[data-fmt]").forEach(b => {
      b.addEventListener("click", () => { NL.exportDraftDo(b.dataset.fmt); closeMenu(); });
    });

    $("mClearDraft").addEventListener("click", async () => {
      closeMenu();
      if (!NL.state.draft.body.trim() && !NL.state.draft.title.trim()) { NL.toast(t("Le brouillon est déjà vide")); return; }
      const ok = await NL.confirmDlg(t("Effacer définitivement le contenu du brouillon ?"), { danger: true, okLabel: t("Effacer") });
      if (ok && await NL.clearDraft()) { renderDraft(true); NL.toast(t("Brouillon effacé")); }
    });

    $("mManager").addEventListener("click", () => { enterManager(); });
    $("mDashboard").addEventListener("click", () => { closeMenu(); NL.openDashboard(); });
    $("mSettings").addEventListener("click", async () => {
      closeMenu();
      await NL.settingsDialog();
      renderDraft();
    });

    $("mAbout").addEventListener("click", async () => {
      closeMenu();
      await NL.modal({
        title: "QuickNote",
        body: `<p class="modal-msg">${t("Version")} ${NL.esc(extensionApi.runtime.getManifest().version)}</p><p class="modal-msg">${t("Développé par")} <strong>Nexora444</strong>.</p>`,
        actions: [{ label: t("Fermer"), value: null, className: "primary" }]
      });
    });

    /* --- Thème --- */
    const themeBtn = $("themeBtn");
    themeBtn.dataset.nlBound = "1"; // le gestionnaire intégré ne doit pas re-lier ce bouton
    themeBtn.addEventListener("click", () => NL.toggleTheme());

    /* --- Réactions aux changements venant d'autres fenêtres --- */
    NL.subscribe(what => {
      if (what.includes("draft") || what === "init") renderDraft();
      if (what.includes("categories") || what.includes("settings")) renderCategories();
    });

    NL.applyTheme();
    renderCategories();
    renderDraft(true);
    draftEl.focus();
    void NL.welcome();
  }

  boot().catch(e => { console.error("QuickNote popup:", e); NL.toast(t("Erreur d'initialisation")); });
})();
