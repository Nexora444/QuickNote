import { extensionApi } from "./webextension.mjs";
import { t, applyPageLanguage, languages, locale, setLanguage, translatedError, validLanguage } from "./i18n.mjs";
import { icon } from "./icon.mjs";
import { plainRTF } from "./rtf.mjs";
import { DEFAULT_SETTINGS, emptyDraft, mutate, backupOf, sanitizeBackup, serializeBackup } from "./model.mjs";
import { documentText } from "./rich-model.mjs";
import { renderRichHTML, renderRichMarkdown } from "./export-rich.mjs";

(() => {
  "use strict";

  /* ---------------- Utilitaires ---------------- */
  const $ = id => document.getElementById(id);
  const localizePage = applyPageLanguage(document);
  localizePage();
  const uid = () => (crypto.randomUUID ? crypto.randomUUID()
    : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2));
  const stamp = () => new Date().toISOString();
  const esc = s => String(s ?? "").replace(/[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safe = s => (String(s || "note")).normalize("NFKD")
    .replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 55) || "note";
  const fmtDate = iso => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return "—";
    return d.toLocaleString(locale(), { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  const wordsOf = t => { t = (t || "").trim(); return t ? t.split(/\s+/).length : 0; };

  // Remplace la valeur d'un champ UNIQUEMENT s'il n'a pas le focus.
  // Mesure anti-perte de texte : jamais de réinitialisation pendant la saisie.
  const setIfNotFocused = (el, value) => {
    if (!el) return;
    if (document.activeElement === el) return;
    const v = value ?? "";
    if (el.value !== v) el.value = v;
  };

  /* ---------------- Palettes ---------------- */
  const NOTE_COLORS = [
    { get name() { return t("Défaut"); }, value: "" },
    { get name() { return t("Bleu"); }, value: "#5b8def" },
    { get name() { return t("Violet"); }, value: "#9a7bec" },
    { get name() { return t("Vert"); }, value: "#55ad7f" },
    { get name() { return t("Jaune"); }, value: "#d9ae4e" },
    { get name() { return t("Orange"); }, value: "#e08d52" },
    { get name() { return t("Rouge"); }, value: "#df5b5b" },
    { get name() { return t("Rose"); }, value: "#dd7fae" },
    { get name() { return t("Gris"); }, value: "#959cab" }
  ];

  const CATEGORY_COLORS = [
    "#df5b5b", "#e2a26b", "#d9c24e", "#55ad7f",
    "#5f8fe8", "#9a7bec", "#dd7fae", "#959cab",
    "#5fb8c9", "#b0855b"
  ];

  /* ---------------- Accent de couleur (personnalisation) ----------------
     Chaque préréglage fournit des variantes sombre / claire pour les
     variables --accent, --accent-text, --accent-soft et --accent-strong
     (violet plein des boutons primaires). */
  const ACCENTS = {
    violet: { get label() { return t("Violet (défaut)"); },
      dark:  { accent: "#a99cff", accentText: "#c3b8ff", accentSoft: "#2e2a48", strong: "#7a6ae8" },
      light: { accent: "#6c5ce0", accentText: "#5a4bd1", accentSoft: "#edeaff", strong: "#6c5ce0" } },
    bleu: { get label() { return t("Bleu"); },
      dark:  { accent: "#82b4ff", accentText: "#a9cbff", accentSoft: "#222d47", strong: "#3f7fe0" },
      light: { accent: "#3b7ddd", accentText: "#2f66bd", accentSoft: "#e4eeff", strong: "#3b7ddd" } },
    vert: { get label() { return t("Vert"); },
      dark:  { accent: "#74d3a0", accentText: "#9fe4bf", accentSoft: "#1f3a2c", strong: "#2f9e6b" },
      light: { accent: "#2f9e6b", accentText: "#267d56", accentSoft: "#e3f5ec", strong: "#2f9e6b" } },
    rose: { get label() { return t("Rose"); },
      dark:  { accent: "#f2a4c6", accentText: "#f7c3da", accentSoft: "#432634", strong: "#d66a9c" },
      light: { accent: "#d6538f", accentText: "#b03d74", accentSoft: "#fce9f2", strong: "#d6538f" } },
    ambre: { get label() { return t("Ambre"); },
      dark:  { accent: "#eec27a", accentText: "#f2d49e", accentSoft: "#3d3320", strong: "#cf9a3d" },
      light: { accent: "#c98a2d", accentText: "#a06f1f", accentSoft: "#faf1e0", strong: "#c98a2d" } }
  };

  /* Intitulés courts des tris, partagés par les trois interfaces. */
  const SORT_LABELS = {
    "updated-desc": "Modifié ↓",
    "updated-asc": "Modifié ↑",
    "created-desc": "Créé ↓",
    "created-asc": "Créé ↑",
    "title-asc": "Titre A → Z",
    "title-desc": "Titre Z → A"
  };

  /* État de la vue et opérations en attente de confirmation du service worker. */
  const state = {
    notes: [], trashed: [], categories: [], theme: "dark",
    draft: emptyDraft(), settings: { ...DEFAULT_SETTINGS }, ready: false, revision: -1
  };
  const listeners = new Set();
  const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
  const notify = what => { for (const fn of listeners) {
    try { fn(what); } catch (error) { console.error(error); }
  } };
  let committed;
  const pending = new Map();
  const viewId = uid();
  const prefix = "quicknote:recovery:";
  let failure = "";
  let initTask;
  let settingsPreview;

  async function request(kind, action) {
    const response = await extensionApi.runtime.sendMessage({ quicknote: true, kind, action });
    if (!response?.ok) throw new Error(response?.error ?? "Service de stockage indisponible.");
    return response;
  }

  function publish() {
    if (!committed) return;
    const rendered = structuredClone(committed);
    for (const action of pending.values()) {
      try { mutate(rendered, action); } catch { /* La réponse du service détaillera le conflit. */ }
    }
    const { notes, categories, draft, theme, settings, revision, migrationIssue, hasLegacy, onboarded } = rendered;
    const themeChanged = theme !== state.theme || settings.accent !== state.settings.accent;
    const languageChanged = locale() !== validLanguage(settings.language);
    if (languageChanged && !welcoming) {
      setLanguage(settings.language);
      localizePage();
    }
    Object.assign(state, { notes: notes.filter(note => !note.deletedAt),
      trashed: notes.filter(note => note.deletedAt), categories, draft, theme, settings, revision, migrationIssue, hasLegacy, onboarded });
    if (themeChanged || languageChanged) applyTheme();
    applyFontSize();
    document.body.dataset.counts = settings.showCounts ? "on" : "off";
    const draftInput = $("draft");
    if (draftInput) draftInput.spellcheck = settings.spellcheck;
    notify("notes,categories,settings,draft" + (languageChanged && !welcoming ? ",language" : ""));
  }

  function useSnapshot(snapshot) {
    if (snapshot && (!committed || snapshot.revision >= committed.revision)) committed = snapshot;
  }

  function status() {
    let element = $("storageStatus");
    if (!element) {
      element = document.createElement("div");
      element.id = "storageStatus";
      element.className = "storage-status";
      element.setAttribute("role", "status");
      document.body.append(element);
    }
    element.textContent = failure || (state.migrationIssue ? t("Données V5 à vérifier dans le tableau de bord.") : "");
    element.classList.toggle("error", !!failure);
    $("mRecovery")?.classList.toggle("hidden", !recoveries().length);
  }

  function remember(action, result) {
    const noteEdit = action.type === "patch" && ["body", "title", "rich"].some(key => Object.hasOwn(action.data, key));
    if (action.type !== "draft" && !noteEdit) return null;
    const key = prefix + viewId + ":" + (action.target ?? "draft");
    const note = noteEdit ? result : { title: action.data.title || t("Brouillon récupéré"), body: action.data.body ?? "" };
    const value = JSON.stringify({ action: action.id, note });
    if (value.length > 200000) return null;
    try {
      localStorage.setItem(key, value);
      return { key, value };
    } catch { return null; }
  }

  function recoveries() {
    const items = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        const entry = JSON.parse(localStorage.getItem(key));
        if (typeof entry?.note?.body === "string" && !pending.has(entry.action)) {
          const note = getNote(entry.note.id);
          const alreadySaved = note ? note.body === entry.note.body && note.title === entry.note.title &&
            JSON.stringify(note.rich) === JSON.stringify(entry.note.rich) :
            !entry.note.id && (state.draft.body === entry.note.body || state.notes.some(n => n.body === entry.note.body));
          if (!alreadySaved) items.push({ key, ...entry.note });
        }
      }
    } catch { /* Le stockage secondaire peut être indisponible. */ }
    return items;
  }

  function forget(item) {
    try {
      if (item && localStorage.getItem(item.key) === item.value) localStorage.removeItem(item.key);
    } catch { /* L’écriture principale reste confirmée dans IndexedDB. */ }
  }

  async function perform(type, options = {}) {
    const action = { id: uid(), at: stamp(), type, ...options };
    let saved;
    try {
      const current = structuredClone(committed);
      for (const earlier of pending.values()) {
        try { mutate(current, earlier); } catch { /* Attendre la réponse de cette opération. */ }
      }
      const result = mutate(current, action);
      pending.set(action.id, action);
      failure = "";
      saved = remember(action, result);
      // Envoyer immédiatement le message pour que le worker puisse finir même si le popup se ferme.
      const response = request("write", action);
      publish();
      status();
      const confirmation = await response;
      useSnapshot(confirmation.state);
      forget(saved);
      return confirmation.value;
    } catch (error) {
      if (!saved && type === "draft" && options.data?.body) saved = remember(action);
      if (!saved && type === "patch" && options.data) {
        const original = getNote(options.target);
        if (original) {
          const note = { ...original, ...options.data };
          if (options.data.rich) note.body = documentText(options.data.rich);
          saved = remember(action, note);
        }
      }
      failure = translatedError({ message: error.message.replace(/ La saisie est conservée.*$| Une copie de la saisie.*$/, "") }) +
        (saved ? t(" Saisie disponible dans la récupération.") : "");
      toast(failure);
      return null;
    } finally {
      pending.delete(action.id);
      publish();
      status();
    }
  }

  async function refresh() {
    try {
      const next = (await request("read")).state;
      if (next.revision > state.revision) {
        useSnapshot(next);
        publish();
        status();
      }
    } catch { /* Une prochaine ouverture ou action retentera la lecture. */ }
  }

  function init() {
    initTask ??= (async () => {
      useSnapshot((await request("read")).state);
      publish();
      applyTheme();
      applyFontSize();
      state.ready = true;
      if (state.migrationIssue) failure = t("Certaines données anciennes nécessitent une récupération. Ouvre le tableau de bord.");
      status();
    })();
    return initTask;
  }

  extensionApi.runtime.onMessage.addListener(message => {
    if (state.ready && message?.quicknoteChanged > state.revision) void refresh();
  });
  window.addEventListener("focus", () => { if (state.ready) void refresh(); });

  /* ---------------- Thème & paramètres ---------------- */
  function refreshThemeIcons() {
    const dark = document.body.dataset.theme === "dark";
    const themeIcon = icon(dark ? "sun" : "moon");
    const title = dark ? t("Mode sombre actif — passer au clair") : t("Mode clair actif — passer au sombre");
    document.querySelectorAll("[data-theme-icon]").forEach(b => {
      b.innerHTML = themeIcon;
      b.title = title;
      b.setAttribute("aria-label", title);
    });
  }

  function applyTheme() {
    const theme = settingsPreview?.theme ?? state.theme;
    const accent = settingsPreview?.accent ?? state.settings.accent;
    document.body.dataset.theme = theme;
    refreshThemeIcons();
    const palette = (ACCENTS[accent] ?? ACCENTS.violet)[theme];
    const st = document.body.style;
    st.setProperty("--accent", palette.accent);
    st.setProperty("--accent-text", palette.accentText);
    st.setProperty("--accent-soft", palette.accentSoft);
    st.setProperty("--accent-strong", palette.strong);
  }

  const toggleTheme = () => perform("settings", { theme: state.theme === "dark" ? "light" : "dark" });

  function applyFontSize() {
    document.documentElement.dataset.fontSize = settingsPreview?.fontSize ?? state.settings.fontSize ?? "medium";
  }

  const setSetting = (key, value) => perform("settings", { data: { [key]: value } });

  /* ---------------- Accès ---------------- */
  const getNote = id => state.notes.find(n => n.id === id) || null;
  const getCategory = id => state.categories.find(c => c.id === id) || null;
  const defaultCategoryId = () =>
    (state.settings.defaultCategoryId && getCategory(state.settings.defaultCategoryId))
      ? state.settings.defaultCategoryId
      : null;
  const categoryOptions = (categories = state.categories) => `<option value="">${t("Sans catégorie")}</option>` +
    categories.map(({ id, name }) => `<option value="${esc(id)}">${esc(name)}</option>`).join("");
  const notesInCategory = id => state.notes.filter(n => n.categoryId === id);

  /* ---------------- Tri & recherche ---------------- */
  const SORTS = {
    "updated-desc": (a, b) => new Date(b.updatedAt) - new Date(a.updatedAt),
    "updated-asc": (a, b) => new Date(a.updatedAt) - new Date(b.updatedAt),
    "created-desc": (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
    "created-asc": (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
    "title-asc": (a, b) => (a.title || t("Sans titre")).localeCompare(b.title || t("Sans titre"), locale()),
    "title-desc": (a, b) => (b.title || t("Sans titre")).localeCompare(a.title || t("Sans titre"), locale())
  };
  // Les notes épinglées passent toujours en premier, quel que soit le tri.
  const sortNotes = (list, mode) => {
    const cmp = SORTS[mode] || SORTS["updated-desc"];
    return list.slice().sort((a, b) => (+b.pinned - +a.pinned) || cmp(a, b));
  };
  const searchNotes = (list, q) => {
    q = (q || "").trim().toLowerCase();
    if (!q) return list;
    return list.filter(n => `${n.title}\n${n.body}`.toLowerCase().includes(q));
  };
  const previewOf = (n, len = 90) => {
    const text = (n.body || "").replace(/\s+/g, " ").trim();
    return text ? text.slice(0, len) : t("Note vide");
  };

  const createNote = (data = {}) => perform("create", { data });
  const saveDraftAsNote = data => perform("saveDraft", { data });
  function updateNote(id, patch, previous) {
    const note = getNote(id);
    if (!note) return Promise.resolve(null);
    const expected = previous ?? Object.fromEntries(Object.keys(patch).map(key => [key, note[key] ?? null]));
    return perform("patch", { target: id, data: patch, expected });
  }
  const deleteNotes = targets => perform("trash", { targets });
  const deleteNote = id => deleteNotes([id]);
  const duplicateNote = id => perform("duplicate", { target: id });
  const togglePin = id => updateNote(id, { pinned: !getNote(id)?.pinned });
  const restoreNote = id => perform("restore", { target: id });
  const purgeNotes = targets => perform("purge", { targets });
  const createCategory = (name, color) => perform("categoryCreate", { data: { name, color } });
  const editCategory = (id, name, color) => perform("categoryEdit", { target: id, data: { name, color } });
  const deleteCategory = (id, destination) => perform("categoryDelete", { target: id, destination });
  const setDraft = (patch, expected = state.draft.body) => perform("draft", { data: patch, expected });
  const clearDraft = () => setDraft({ title: "", body: "" });
  const applyImport = (data, mode, expectedRevision, restorePreferences) => perform("import", { data, mode, expectedRevision, restorePreferences });

  /* ---------------- Toast ---------------- */
  let toastTimer = null;
  function toast(msg) {
    let t = $("toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "toast"; t.className = "toast";
      document.body.append(t);
    }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  /* ---------------- Modales ---------------- */
  // modal({title, body, actions, wide, soft, boxClass}) -> Promise<value|null>
  // soft : fond moins opaque (l'interface reste visible derrière la modale).
  function modal({ title, body, actions = [], wide = false, soft = false, boxClass = "", dismissible = true } = {}) {
    return new Promise(resolve => {
      const overlay = document.createElement("div");
      overlay.className = "overlay" + (soft ? " soft" : "");
      const box = document.createElement("div");
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-label", title ?? "");
      box.className = "modal" + (boxClass ? " " + boxClass : "");
      if (wide) box.style.maxWidth = "520px";
      const head = document.createElement("div");
      head.className = "modal-head";
      head.innerHTML = `<h2>${esc(title || "")}</h2>`;
      const x = document.createElement("button");
      x.setAttribute("aria-label", t("Fermer"));
      x.className = "icon-btn"; x.innerHTML = icon("close");
      if (dismissible) head.append(x);
      const bodyEl = document.createElement("div");
      bodyEl.className = "modal-body";
      if (typeof body === "string") bodyEl.innerHTML = body;
      else if (body) bodyEl.append(body);
      const foot = document.createElement("div");
      foot.className = "modal-foot";
      const close = value => {
        document.removeEventListener("keydown", onKey);
        overlay.remove();
        resolve(value);
      };
      for (const a of actions) {
        const b = document.createElement("button");
        b.className = "btn " + (a.className || "");
        b.textContent = a.label;
        b.onclick = () => {
          if (typeof a.beforeClose === "function" && a.beforeClose() === false) return;
          close(a.value);
        };
        foot.append(b);
      }
      x.onclick = () => close(null);
      overlay.onclick = e => { if (dismissible && e.target === overlay) close(null); };
      const onKey = event => {
        if (event.defaultPrevented || !box.contains(document.activeElement)) return;
        if (dismissible && event.key === "Escape") close(null);
        if (event.key === "Enter" && event.target instanceof HTMLInputElement &&
            ["text", "url"].includes(event.target.type) && !event.isComposing) {
          const primary = foot.querySelector("button.primary");
          if (primary) {
            event.preventDefault();
            primary.click();
          }
        }
      };
      document.addEventListener("keydown", onKey);
      box.append(head, bodyEl, foot);
      overlay.append(box);
      document.body.append(overlay);
      (bodyEl.querySelector("input, textarea, select") ?? (dismissible ? x : foot.firstElementChild))?.focus();
    });
  }

  function confirmDlg(message, { danger = false, okLabel = t("Confirmer") } = {}) {
    return modal({
      title: danger ? t("Confirmation") : "QuickNote",
      body: `<p class="modal-msg">${message}</p>`,
      actions: [
        { label: t("Annuler"), value: false },
        { label: okLabel, value: true, className: danger ? "danger" : "primary" }
      ]
    });
  }

  /* ---------------- Dialogue de paramètres partagé ----------------
     Utilisé par le popup (modale « douce » superposée) et le dashboard.
     Tous les réglages sont appliqués et persistés. Retourne true si enregistré. */
  async function settingsDialog() {
    const s = state.settings;
    const wrap = document.createElement("div");
    wrap.className = "qn-settings";
    wrap.innerHTML = `
      <section class="qn-settings-section">
        <label for="st-language">${t("Langue")}
          <select id="st-language" class="field qn-select">${languageOptions()}</select>
        </label>
      </section>
      <section class="qn-settings-section">
        <h3>${t("Apparence")}</h3>
        <div class="qn-settings-grid">
          <label for="st-theme">${t("Thème")}
            <select id="st-theme" class="field qn-select">
              <option value="dark">${t("Sombre")}</option><option value="light">${t("Clair")}</option>
            </select>
          </label>
          <label for="st-font">${t("Taille du texte")}
            <select id="st-font" class="field qn-select">
              <option value="small">${t("Petite")}</option><option value="medium">${t("Moyenne")}</option><option value="large">${t("Grande")}</option>
            </select>
          </label>
        </div>
        <fieldset class="qn-accents">
          <legend>${t("Couleur d’accent")}</legend>
          <div class="qn-accent-options"></div>
        </fieldset>
      </section>
      <section class="qn-settings-section">
        <h3>${t("Édition")}</h3>
        <label class="qn-setting-switch">${t("Correction orthographique")}
          <input type="checkbox" id="st-spelling" role="switch" ${s.spellcheck ? "checked" : ""}>
        </label>
        <label class="qn-setting-switch">${t("Afficher le compteur de mots")}
          <input type="checkbox" id="st-counts" role="switch" ${s.showCounts ? "checked" : ""}>
        </label>
      </section>
      <section class="qn-settings-section">
        <h3>${t("Organisation")}</h3>
        <label for="st-sort">${t("Tri des notes")}
          <select id="st-sort" class="field qn-select">
            ${Object.entries(SORT_LABELS).map(([v, l]) => `<option value="${v}">${t(l)}</option>`).join("")}
          </select>
        </label>
        ${state.categories.length ? `<label for="st-defcat">${t("Présélection à l’enregistrement")}
          <select id="st-defcat" class="field qn-select">${categoryOptions()}</select>
        </label>` : ""}
        <label class="qn-setting-switch">${t("Confirmer la mise à la corbeille")}
          <input type="checkbox" id="st-confirm" role="switch" ${s.confirmDelete ? "checked" : ""}>
        </label>
      </section>`;

    const field = id => wrap.querySelector("#" + id);
    field("st-language").value = validLanguage(s.language);
    field("st-theme").value = state.theme;
    field("st-font").value = s.fontSize;
    field("st-sort").value = s.sort;
    if (field("st-defcat")) field("st-defcat").value = s.defaultCategoryId ?? "";
    const colors = wrap.querySelector(".qn-accent-options");
    colors.innerHTML = Object.entries(ACCENTS).map(([key, accent]) => `
      <label class="qn-accent" title="${esc(accent.label)}" style="--swatch-color:${accent.dark.strong}">
        <input type="radio" name="accent" value="${key}" aria-label="${esc(accent.label)}" ${key === s.accent ? "checked" : ""}>
        <span aria-hidden="true"></span>
      </label>`).join("");

    const preview = () => {
      settingsPreview = { theme: field("st-theme").value, fontSize: field("st-font").value,
        accent: colors.querySelector(":checked").value };
      applyTheme();
      applyFontSize();
    };
    wrap.addEventListener("change", preview);
    const choice = await modal({
      title: t("Paramètres"), body: wrap, soft: true, boxClass: "qn-settings-modal",
      actions: [{ label: t("Annuler"), value: null }, { label: t("Enregistrer"), value: "ok", className: "primary" }]
    });
    try {
      if (choice !== "ok") return false;
      return !!(await perform("settings", {
        theme: field("st-theme").value,
        data: {
          language: field("st-language").value,
          fontSize: field("st-font").value,
          accent: colors.querySelector(":checked").value,
          sort: field("st-sort").value,
          defaultCategoryId: field("st-defcat")?.value || null,
          confirmDelete: field("st-confirm").checked,
          spellcheck: field("st-spelling").checked,
          showCounts: field("st-counts").checked
        }
      }));
    } finally {
      settingsPreview = undefined;
      applyTheme();
      applyFontSize();
    }
  }

  const languageOptions = () => Object.entries(languages)
    .map(([value, name]) => `<option value="${value}" lang="${value}">${name}</option>`).join("");
  let welcoming = false;
  async function welcome() {
    if (state.onboarded || welcoming) return;
    welcoming = true;
    const content = document.createElement("div");
    content.className = "qn-welcome";
    content.innerHTML = `
      <p class="modal-msg"></p>
      <label for="welcome-language"><span></span>
        <select id="welcome-language" class="field qn-select">${languageOptions()}</select>
      </label>
      <ol>${Array.from({ length: 3 }, () => "<li><strong></strong><span></span></li>").join("")}</ol>`;
    const selector = content.querySelector("select");
    selector.value = locale();
    const tips = [
      ["Note rapide", "Saisis ton idée et enregistre-la."],
      ["Gestionnaire", "Ouvre « Plus d’options » pour retrouver et classer tes notes."],
      ["Tableau de bord", "Gère ta bibliothèque, les imports et les sauvegardes."]
    ];
    const render = () => {
      content.querySelector("p").textContent = t("Merci d’avoir installé QuickNote.");
      content.querySelector("label span").textContent = t("Langue");
      content.querySelectorAll("li").forEach((item, index) => {
        item.firstElementChild.textContent = t(tips[index][0]);
        item.lastElementChild.textContent = t(tips[index][1]);
      });
      const dialog = content.closest(".modal");
      if (dialog) {
        const heading = t("Bienvenue dans QuickNote");
        dialog.querySelector("h2").textContent = heading;
        dialog.setAttribute("aria-label", heading);
        dialog.querySelector(".modal-foot .primary").textContent = t("Continuer");
      }
    };
    render();
    selector.addEventListener("change", () => {
      setLanguage(selector.value);
      localizePage();
      applyTheme();
      notify("language,settings,categories,draft");
      render();
    });
    try {
      await modal({ title: t("Bienvenue dans QuickNote"), body: content, soft: true, boxClass: "qn-welcome-modal",
        dismissible: false, actions: [{ label: t("Continuer"), value: true, className: "primary" }] });
      await perform("settings", { data: { language: selector.value }, onboard: true });
    } finally {
      welcoming = false;
      publish();
    }
  }

  // Modale de sauvegarde : titre, catégorie éventuelle et couleur facultative.
  // Retourne {title, categoryId, color} ou null.
  async function saveNoteDialog({ defaultTitle = "", selectedCategoryId, allowColor = true } = {}) {
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div><label class="label" for="dlg-title">${t("Titre de la note (obligatoire)")}</label>
      <input id="dlg-title" class="field" maxlength="160" placeholder="${t("Ex : Idées vidéo")}" autocomplete="off"></div>
      ${state.categories.length ? `<div><label class="label" for="dlg-cat">${t("Catégorie")}</label>
      <select id="dlg-cat" class="field qn-select"></select></div>` : ""}
      ${allowColor ? `<div><label class="label">${t("Couleur de la note (optionnel)")}</label><div id="dlg-colors" class="swatches"></div></div>` : ""}
    `;
    const titleEl = wrap.querySelector("#dlg-title");
    const catSel = wrap.querySelector("#dlg-cat");
    if (catSel) {
      catSel.innerHTML = categoryOptions();
      catSel.value = selectedCategoryId === "" ? "" : getCategory(selectedCategoryId)?.id ?? defaultCategoryId() ?? "";
    }
    titleEl.value = defaultTitle || "";
    let chosenColor = "";
    const colorsEl = wrap.querySelector("#dlg-colors");
    if (colorsEl) {
      const renderSw = () => {
        colorsEl.innerHTML = NOTE_COLORS.map(c =>
          `<button type="button" class="swatch ${c.value === chosenColor ? "active" : ""}" data-v="${esc(c.value)}" title="${esc(c.name)}" style="background:${c.value || "var(--panel3)"};color:${c.value || "var(--muted)"}"></button>`
        ).join("");
        colorsEl.querySelectorAll(".swatch").forEach(b => b.onclick = () => {
          chosenColor = b.dataset.v; renderSw();
        });
      };
      renderSw();
    }
    const result = await modal({
      title: t("Enregistrer la note"),
      body: wrap,
      actions: [{
        label: t("Annuler"), value: null
      }, {
        label: t("Enregistrer"), value: "save", className: "primary",
        beforeClose: () => {
          // Validation AVANT fermeture : le dialogue reste ouvert en cas d'erreur.
          if (!titleEl.value.trim()) { toast(t("Le titre est obligatoire")); titleEl.focus(); return false; }
          if (catSel?.value && !getCategory(catSel.value)) { toast(t("Choisis une catégorie")); return false; }
        }
      }]
    });
    if (result !== "save") return null;
    return { title: titleEl.value.trim(), categoryId: catSel?.value || null, color: chosenColor };
  }

  /* ---------------- Ouverture des niveaux ---------------- */
  const openManager = () => extensionApi.tabs.create({ url: extensionApi.runtime.getURL("manager.html") });
  const openDashboard = id => extensionApi.tabs.create({ url: extensionApi.runtime.getURL("dashboard.html") +
    (typeof id === "string" ? `?note=${encodeURIComponent(id)}` : "") });

  /* Exports lisibles et sauvegarde native versionnée. */
  const mdOf = note => `# ${(note.title || t("Sans titre")).replace(/[\\#]/g, "\\$&")}\n\n${note.rich ? renderRichMarkdown(note.rich) : note.body || ""}\n`;
  const txtOf = note => `${note.title || t("Sans titre")}\n\n${note.body || ""}`;
  const htmlDocOf = (title, notes) => `<!doctype html><html lang="${locale()}"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font:16px/1.65 system-ui,sans-serif;max-width:820px;margin:40px auto;padding:0 20px;color:#242637}article{overflow-wrap:anywhere}article+article{border-top:1px solid #ddd;margin-top:30px}pre{white-space:pre-wrap;font:inherit}</style></head>
<body>${notes.map(n => `<article><h1>${esc(n.title || t("Sans titre"))}</h1>${n.rich ? renderRichHTML(n.rich) : `<pre>${esc(n.body)}</pre>`}</article>`).join("")}</body></html>`;
  const rtfEsc = value => String(value ?? "").replace(/[\\{}\r\n\t\u007f-\uffff]/g, char => {
    if (char === "\r") return "";
    if (char === "\n") return "\\par ";
    if (char === "\t") return "\\tab ";
    if ("\\{}".includes(char)) return "\\" + char;
    const unit = char.charCodeAt(0);
    return `\\u${unit > 32767 ? unit - 65536 : unit}?`;
  });
  const xmlEsc = value => String(value ?? "").replace(/[\uD800-\uDFFF]/gu, "�").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "�")
    .replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[char]));
  const MANY_FORMATS = ["qnbak", "json", "txt", "md", "html", "csv", "xml", "rtf", "pdf"];

  function download(name, content, type) {
    const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function exportBackup(notes, full = true) {
    try {
      const { state: saved } = await request("read");
      const selection = notes ? saved.notes.filter(note => notes.some(item => item.id === note.id)) : saved.notes;
      const data = serializeBackup(backupOf(saved, selection, full));
      download(`QuickNote-${stamp().slice(0, 10)}.qnbak`, data, "application/json");
    } catch (error) {
      toast(t("Sauvegarde impossible. ") + translatedError(error));
    }
  }

  async function exportPDF(notes, base) {
    try {
      const { makePDF } = await import("./pdf-bundle.mjs");
      download(base + ".pdf", await makePDF(notes, { untitled: t("Sans titre"), collection: t("Notes QuickNote") }), "application/pdf");
    } catch (error) {
      const option = await modal({ title: t("Exporter le PDF avec les polices du navigateur"),
        body: `<p class="modal-msg">${esc(translatedError(error))}</p>`,
        actions: [{ label: t("Annuler"), value: false }, { label: t("Ouvrir l’aperçu d’impression"), value: true, className: "primary" }] });
      if (!option) return;
      try {
        const id = uid();
        const key = "quicknote-print:" + id;
        await extensionApi.storage.session.set({ [key]: notes.map(n => ({ title: n.title, body: n.body, rich: n.rich ?? null })) });
        try {
          const params = new URLSearchParams({ id, lang: locale(), size: state.settings.fontSize ?? "medium" });
          await extensionApi.tabs.create({ url: `${extensionApi.runtime.getURL("print.html")}?${params}` });
        } catch (openError) {
          await extensionApi.storage.session.remove(key);
          throw openError;
        }
      } catch (printError) { toast(t("Impossible d’ouvrir l’aperçu : ") + translatedError(printError)); }
    }
  }

  function exportCollectionDo(notes, base, format) {
    if (!notes.length) { toast(t("Aucune note à exporter")); return false; }
    base = safe(base || "notes");
    switch (format) {
      case "qnbak": exportBackup(notes, false); break;
      case "json": download(base + ".json", JSON.stringify(backupOf(state, notes, false), null, 2), "application/json"); break;
      case "txt": download(base + ".txt", notes.map(txtOf).join("\n\n---\n\n"), "text/plain;charset=utf-8"); break;
      case "md": download(base + ".md", notes.map(mdOf).join("\n\n---\n\n"), "text/markdown;charset=utf-8"); break;
      case "html": download(base + ".html", htmlDocOf(notes.length === 1 ? notes[0].title : base, notes), "text/html;charset=utf-8"); break;
      case "rtf": download(base + ".rtf", "{\\rtf1\\ansi\\uc1 " + notes.map(n =>
        `{\\b ${rtfEsc(n.title || t("Sans titre"))}}\\par ${rtfEsc(n.body)}\\par\\par `).join("") + "}", "application/rtf"); break;
      case "xml": download(base + ".xml", `<?xml version="1.0" encoding="UTF-8"?><notes>${notes.map(n =>
        `<note id="${xmlEsc(n.id)}" category="${xmlEsc(getCategory(n.categoryId)?.name)}" color="${xmlEsc(n.color)}" pinned="${!!n.pinned}"><title>${xmlEsc(n.title)}</title><body>${xmlEsc(n.body)}</body></note>`).join("")}</notes>`, "application/xml"); break;
      case "csv": {
        const quote = value => {
          const s = String(value ?? "");
          return '"' + (/^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"';
        };
        const rows = [[t("Catégorie"), t("Titre"), t("Contenu"), t("Épinglée"), t("Couleur"), t("Créée le"), t("Modifiée le")],
          ...notes.map(n => [getCategory(n.categoryId)?.name, n.title, n.body, n.pinned ? "oui" : "non", n.color, n.createdAt, n.updatedAt])];
        download(base + ".csv", "\uFEFF" + rows.map(row => row.map(quote).join(";")).join("\r\n"), "text/csv;charset=utf-8");
        break;
      }
      case "pdf": void exportPDF(notes, base); break;
      default: toast(t("Format non pris en charge")); return false;
    }
    return true;
  }

  const exportNoteDo = (note, format) => note && exportCollectionDo([note], note.title, format);
  function exportDraftDo(format) {
    const draft = state.draft;
    if (!draft.body.trim() && !draft.title.trim()) { toast(t("Le brouillon est vide")); return false; }
    return exportNoteDo({ id: "draft", title: draft.title || t("Brouillon"), body: draft.body,
      categoryId: defaultCategoryId(), color: "", pinned: false }, format);
  }

  const parseJSONImport = (text, native = false) => {
    const data = JSON.parse(text.replace(/^\uFEFF/, ""));
    if (native && data?.format !== "quicknote-backup") throw new Error("Ce fichier n’est pas une sauvegarde QuickNote.");
    return sanitizeBackup(data);
  };

  function parseTextImport(filename, text) {
    const ext = (filename.split(".").pop() || "").toLowerCase();
    let title = filename.replace(/\.[^.]+$/, ""), body = String(text ?? "");
    if (ext === "html" || ext === "htm") {
      const template = document.createElement("template");
      template.innerHTML = body;
      const fragment = template.content;
      title = fragment.querySelector("h1, title")?.textContent?.trim() || title;
      fragment.querySelectorAll("script, style, title, iframe, object, noscript").forEach(node => node.remove());
      for (const line of fragment.querySelectorAll("br, p, div, li, pre, blockquote, h1, h2, h3")) {
        line.after(document.createTextNode("\n"));
      }
      body = fragment.textContent.trim();
    } else if (ext === "rtf") {
      body = plainRTF(body);
    }
    return { title: title.slice(0, 160), body: String(body) };
  }

  /* ---------------- Export public ---------------- */
  window.NotesLocal = {
    state, icon, subscribe, $, esc, safe, fmtDate, wordsOf, setIfNotFocused,
    NOTE_COLORS, CATEGORY_COLORS, SORT_LABELS,
    init, getNote, getCategory, defaultCategoryId, categoryOptions, notesInCategory, sortNotes, searchNotes, previewOf,
    createNote, updateNote, deleteNote, deleteNotes, togglePin, duplicateNote,
    createCategory, editCategory, deleteCategory, restoreNote, purgeNotes,
    setDraft, clearDraft, saveDraftAsNote, recoveries, forgetRecovery: key => {
      try { localStorage.removeItem(key); } catch { /* La note a déjà été enregistrée. */ }
      status();
    },
    toggleTheme, applyTheme, setSetting,
    modal, confirmDlg, saveNoteDialog, settingsDialog, welcome, toast, openManager, openDashboard,
    MANY_FORMATS, exportNoteDo, exportDraftDo, exportCollectionDo, exportBackup,
    parseJSONImport, applyImport, parseTextImport, download,
    readLegacy: async () => (await request("legacy")).value
  };
})();
