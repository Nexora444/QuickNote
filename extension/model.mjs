import { translate, validLanguage } from "./i18n.mjs";
import { documentText, validateDocument } from "./rich-model.mjs";

export const DEFAULT_SETTINGS = {
  fontSize: "medium", language: "en", sort: "updated-desc", confirmDelete: true,
  defaultCategoryId: null, accent: "violet", spellcheck: true, showCounts: true
};

export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;
const MAX_NOTES = 20000;
const MAX_CATEGORIES = 2000;
const MAX_BODY = 4 * 1024 * 1024;
const GRAY = "#959cab";
const own = (value, key) => Object.hasOwn(value, key);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const byName = name => name.trim().normalize("NFC").toLocaleLowerCase("fr");
export const emptyDraft = () => ({ title: "", body: "", updatedAt: null });
const now = () => new Date().toISOString();
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const colorOf = (value, fallback = "") => typeof value === "string" && /^#[a-f\d]{6}$/i.test(value)
  ? value.toLowerCase() : fallback;
const hasId = value => typeof value === "string" && value.length > 0 && value.length <= 2048;

function fail(message) { throw new Error(message); }
function text(value, limit, field) {
  if (typeof value !== "string" || value.length > limit) fail(`${field} invalide ou trop long.`);
  return value;
}
function date(value, fallback) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : fallback;
}
function settingsOf(value, categories) {
  const d = object(value) ? value : {};
  const sort = /^(updated|created)-(asc|desc)$|^title-(asc|desc)$/.test(d.sort) ? d.sort : "updated-desc";
  return {
    language: validLanguage(d.language),
    fontSize: ["small", "medium", "large"].includes(d.fontSize) ? d.fontSize : "medium",
    sort, spellcheck: d.spellcheck !== false, showCounts: d.showCounts !== false,
    confirmDelete: typeof d.confirmDelete === "boolean" ? d.confirmDelete : true,
    defaultCategoryId: categories.some(c => c.id === d.defaultCategoryId) ? d.defaultCategoryId : null,
    accent: ["violet", "bleu", "vert", "rose", "ambre"].includes(d.accent) ? d.accent : "violet"
  };
}
function draftOf(value) {
  if (value == null) return emptyDraft();
  if (!object(value)) fail("Brouillon invalide.");
  return { title: text(value.title ?? "", 4096, "Titre du brouillon"),
    body: text(value.body ?? "", MAX_BODY, "Brouillon"), updatedAt: date(value.updatedAt, null) };
}
function noteOf(src, timestamp, fallback) {
  if (!object(src)) fail("Note invalide.");
  const rich = src.rich == null ? null : validateDocument(src.rich);
  const title = text(src.title ?? "", 4096, "Titre");
  const body = text(rich ? documentText(rich) : src.body ?? "", MAX_BODY, "Contenu");
  const createdAt = date(src.createdAt, timestamp);
  const note = { id: hasId(src.id) ? src.id : fallback, title, body, rich, color: colorOf(src.color),
    pinned: src.pinned === true, categoryId: hasId(src.categoryId) ? src.categoryId : null,
    createdAt, updatedAt: date(src.updatedAt, createdAt) };
  if (date(src.deletedAt, null)) note.deletedAt = src.deletedAt;
  return note;
}

export function sanitizeBackup(raw, { legacy = false } = {}) {
  const data = Array.isArray(raw) ? { notes: raw } : raw;
  if (!object(data)) fail("Fichier de notes invalide.");
  if (data.format !== undefined && (data.format !== "quicknote-backup" || data.version !== 1)) {
    fail("Format ou version de sauvegarde non pris en charge.");
  }
  if (data.format === undefined && (data.schemaVersion > 5 || data.version > 5)) {
    fail("Version de sauvegarde plus récente que QuickNote.");
  }
  const scope = data.scope === "library" && data.format === "quicknote-backup" ? "library" : "selection";
  if (data.format && data.scope !== undefined && !["library", "selection"].includes(data.scope)) {
    fail("Périmètre de sauvegarde inconnu.");
  }
  if (scope === "library" && (!Array.isArray(data.categories) || !object(data.settings) || !object(data.draft) ||
      !["dark", "light"].includes(data.theme))) fail("Sauvegarde complète incomplète.");
  const input = data.notes ?? (data.note ? [data.note] :
    (own(data, "title") || own(data, "body")) ? [data] : legacy ? [] : null);
  if (!Array.isArray(input) || input.length > MAX_NOTES ||
      (data.categories !== undefined && (!Array.isArray(data.categories) || data.categories.length > MAX_CATEGORIES))) {
    fail("La sauvegarde doit contenir une liste valide de notes et catégories.");
  }
  const categories = [];
  const categoryIds = new Set();
  for (const [index, category] of (data.categories ?? []).entries()) {
    if (!object(category)) fail("Catégorie invalide.");
    const id = hasId(category.id) ? category.id : `category-${index}`;
    const name = text(category.name, 240, "Nom de catégorie").trim();
    if (!name || categoryIds.has(id)) fail("Catégorie vide ou identifiant en double.");
    categoryIds.add(id);
    categories.push({ id, name, color: colorOf(category.color, GRAY) });
  }
  const timestamp = date(data.exportedAt, "2000-01-01T00:00:00.000Z");
  const ids = new Set();
  const notes = input.map((item, index) => {
    const n = noteOf(item, timestamp, `import-${index}`);
    if (ids.has(n.id)) fail("Identifiant de note en double.");
    ids.add(n.id);
    return n;
  });
  if (scope === "library" && notes.some(n => n.categoryId !== null && !categoryIds.has(n.categoryId))) {
    fail("Une note de la sauvegarde référence une catégorie absente.");
  }
  const result = { format: "quicknote-backup", version: 1, scope, notes, categories };
  if (data.theme === "light" || data.theme === "dark") result.theme = data.theme;
  if (object(data.settings)) result.settings = settingsOf(data.settings, categories);
  if (data.draft != null) result.draft = draftOf(data.draft);
  return result;
}

export function initialize(raw) {
  const legacy = ["notes", "categories", "draft", "theme", "settings", "schemaVersion"].some(key => own(raw, key));
  const state = { revision: 0, notes: [], categories: [], removedFormerPresets: true,
    draft: emptyDraft(), settings: { ...DEFAULT_SETTINGS }, theme: "dark", migrationIssue: "",
    hasLegacy: Object.keys(raw).length > 0 };
  if (!legacy) return state;
  try {
    const data = sanitizeBackup(raw, { legacy: true });
    if (data.categories.length) state.categories = data.categories;
    state.notes = data.notes.map(n => ({ ...n, categoryId: state.categories.some(c => c.id === n.categoryId)
      ? n.categoryId : null }));
    state.theme = data.theme ?? "dark";
    state.settings = settingsOf(raw.settings, state.categories);
    const quick = !raw.draft && Array.isArray(raw.notes) && raw.notes.find(n => n?.id === raw.quickNoteId || n?.isQuick);
    state.draft = data.draft ?? (quick ? draftOf(quick) : emptyDraft());
  } catch (error) {
    state.migrationIssue = error.message;
  }
  return state;
}

function categoryId(state, id) {
  if (id == null) return null;
  if (!state.categories.some(c => c.id === id)) fail("Cette catégorie n’existe plus.");
  return id;
}

function applyImport(state, action) {
  if (!["replace", "skip", "duplicate"].includes(action.mode)) fail("Mode d’import inconnu.");
  if (action.mode === "replace" && action.expectedRevision !== state.revision) {
    fail("La bibliothèque a changé depuis la confirmation. Relance la restauration.");
  }
  const data = sanitizeBackup(action.data);
  const replace = action.mode === "replace";
  if (replace) {
    if (data.scope !== "library") fail("Une sauvegarde complète est nécessaire pour restaurer la bibliothèque.");
    Object.assign(state, { notes: data.notes, categories: data.categories, theme: data.theme,
      draft: data.draft, settings: data.settings });
    return data.notes.length;
  }
  const categories = [...state.categories];
  const notes = [...state.notes];
  const mapping = new Map();
  for (const [i, incoming] of data.categories.entries()) {
    const same = categories.find(c => c.color === incoming.color && (
      byName(c.name) === byName(incoming.name) ||
      (byName(c.name).startsWith(byName(incoming.name) + " (") && / \(\d+\)$/.test(c.name))
    ));
    if (same) { mapping.set(incoming.id, same.id); continue; }
    const base = incoming.name;
    let name = base, suffix = 2;
    while (categories.some(c => byName(c.name) === byName(name))) {
      const ending = ` (${suffix++})`;
      name = base.slice(0, 240 - ending.length) + ending;
    }
    let id = incoming.id;
    if (categories.some(c => c.id === id)) id = `${action.id}-c${i}`;
    while (categories.some(c => c.id === id)) id += "-";
    categories.push({ ...incoming, name, id });
    mapping.set(incoming.id, id);
  }
  const resolveCategory = id => mapping.get(id) ?? categories.find(c => c.id === id)?.id ?? null;
  const byId = new Map(notes.map(n => [n.id, n]));
  const comparable = n => ({ title: n.title, body: n.body, rich: n.rich, categoryId: n.categoryId,
    color: n.color, pinned: n.pinned, deletedAt: n.deletedAt });
  const fresh = [];
  for (const [i, item] of data.notes.entries()) {
    const incoming = { ...item, categoryId: resolveCategory(item.categoryId) };
    const local = byId.get(incoming.id);
    if (local) {
      if (action.mode !== "duplicate" || equal(comparable(local), comparable(incoming))) continue;
      if (notes.some(note => equal(comparable(note), comparable(incoming)))) continue;
      incoming.id = `${action.id}-n${i}`;
      while (byId.has(incoming.id)) incoming.id += "-";
    }
    fresh.push(incoming);
    byId.set(incoming.id, incoming);
    notes.push(incoming);
  }
  state.notes = [...fresh, ...notes.slice(0, notes.length - fresh.length)];
  state.categories = categories;
  if (action.restorePreferences) {
    if (data.theme) state.theme = data.theme;
    if (data.settings) {
      state.settings = settingsOf({ ...data.settings, defaultCategoryId:
        data.settings.defaultCategoryId ? resolveCategory(data.settings.defaultCategoryId) : null }, categories);
    }
    if (data.draft) {
      if (!state.draft.body && !state.draft.title) state.draft = data.draft;
      else if (data.draft.body && state.draft.body !== data.draft.body) {
        const id = action.id + "-draft";
        if (!state.notes.some(n => n.id === id)) {
          state.notes.unshift(noteOf({ id, title: data.draft.title || translate(state.settings.language, "Brouillon importé"), body: data.draft.body,
            categoryId: null }, date(action.at, now()), id));
          return fresh.length + 1;
        }
      }
    }
  }
  return fresh.length;
}

export function mutate(state, action) {
  if (!object(action) || !hasId(action.id)) fail("Action invalide.");
  const stamp = date(action.at, now());
  const note = state.notes.find(n => n.id === action.target);
  const category = state.categories.find(c => c.id === action.target);
  switch (action.type) {
    case "create":
    case "saveDraft": {
      if (action.type === "saveDraft" && state.draft.body !== action.data.body) {
        fail("Le brouillon a changé. Vérifie le texte avant de l’enregistrer.");
      }
      if (state.notes.some(n => n.id === action.id)) fail("Cette note existe déjà.");
      const n = noteOf({ ...action.data, id: action.id, createdAt: stamp, updatedAt: stamp,
        categoryId: categoryId(state, action.data.categoryId) }, stamp, action.id);
      state.notes.unshift(n);
      if (action.type === "saveDraft") state.draft = emptyDraft();
      return n;
    }
    case "patch": {
      if (!note || note.deletedAt) fail("Cette note n’est plus disponible.");
      for (const [key, value] of Object.entries(action.expected ?? {})) {
        if (!equal(value, note[key]) && !equal(action.data[key], note[key])) {
          fail("Une autre fenêtre a modifié cette note. La saisie est conservée dans la zone de récupération.");
        }
      }
      const updated = noteOf({ ...note, ...action.data, id: note.id,
        categoryId: categoryId(state, own(action.data, "categoryId") ? action.data.categoryId : note.categoryId), updatedAt: stamp }, stamp, note.id);
      state.notes[state.notes.indexOf(note)] = updated;
      return updated;
    }
    case "duplicate": {
      if (state.notes.some(n => n.id === action.id)) fail("Cette copie existe déjà.");
      if (!note || note.deletedAt) fail("Cette note n’est plus disponible.");
      const copy = { ...note, id: action.id, title: `${note.title || translate(state.settings.language, "Sans titre")} ${translate(state.settings.language, "(copie)")}`.slice(0, 4096),
        pinned: false, createdAt: stamp, updatedAt: stamp };
      state.notes.unshift(copy);
      return copy;
    }
    case "trash":
      for (const n of state.notes) if (action.targets.includes(n.id) && !n.deletedAt) n.deletedAt = stamp;
      return true;
    case "restore":
      if (!note?.deletedAt) fail("Cette note n’est plus dans la corbeille.");
      delete note.deletedAt;
      return true;
    case "purge":
      state.notes = state.notes.filter(n => !n.deletedAt || !action.targets.includes(n.id));
      return true;
    case "categoryCreate":
    case "categoryEdit": {
      if (action.type === "categoryEdit" && !category) fail("Cette catégorie n’existe plus.");
      const name = text(action.data.name, 240, "Nom de catégorie").trim();
      if (!name) fail("Saisis un nom de catégorie.");
      if (state.categories.some(c => c.id !== category?.id && byName(c.name) === byName(name))) {
        fail("Une catégorie porte déjà ce nom.");
      }
      if (!category && state.categories.some(c => c.id === action.id)) fail("Cette catégorie existe déjà.");
      const updated = { id: category?.id ?? action.id, name, color: colorOf(action.data.color, GRAY) };
      if (category) state.categories[state.categories.indexOf(category)] = updated;
      else state.categories.push(updated);
      return updated;
    }
    case "categoryDelete": {
      if (!category) fail("Cette catégorie n’existe plus.");
      const target = categoryId(state, action.destination);
      if (target === category.id) fail("Choisis une autre catégorie.");
      for (const n of state.notes) if (n.categoryId === category.id) n.categoryId = target;
      state.categories = state.categories.filter(c => c.id !== category.id);
      if (state.settings.defaultCategoryId === category.id) state.settings.defaultCategoryId = target;
      return true;
    }
    case "draft":
      if (action.expected !== undefined && action.expected !== state.draft.body && action.data.body !== state.draft.body) {
        fail("Une autre fenêtre a modifié le brouillon. Une copie de la saisie est disponible dans la récupération.");
      }
      state.draft = draftOf({ ...state.draft, ...action.data, updatedAt: stamp });
      return true;
    case "settings":
      if (action.onboard === true) state.onboarded = true;
      state.settings = settingsOf({ ...state.settings, ...action.data }, state.categories);
      if (action.theme) state.theme = action.theme === "light" ? "light" : "dark";
      return true;
    case "import":
      return applyImport(state, action);
    default:
      fail("Action inconnue.");
  }
}

export function backupOf(state, notes = state.notes, full = true) {
  const used = new Set(notes.map(note => note.categoryId));
  return { format: "quicknote-backup", version: 1, scope: full ? "library" : "selection", exportedAt: now(), notes,
    categories: full ? state.categories : state.categories.filter(c => used.has(c.id)),
    ...(full ? { theme: state.theme, settings: state.settings, draft: state.draft } : {}) };
}

export function serializeBackup(data) {
  const serialized = JSON.stringify(data);
  if (serialized.length > MAX_BACKUP_BYTES || new TextEncoder().encode(serialized).length > MAX_BACKUP_BYTES) {
    fail("La bibliothèque dépasserait la limite de sauvegarde de 32 Mio. Exporte une sélection ou libère de l’espace.");
  }
  return serialized;
}

export function checkLibrarySize(state) {
  if (state.notes.length > MAX_NOTES || state.categories.length > MAX_CATEGORIES) {
    fail("Limite de notes ou de catégories atteinte.");
  }
  serializeBackup(backupOf(state));
}
