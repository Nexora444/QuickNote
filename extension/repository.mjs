import { checkLibrarySize, DEFAULT_SETTINGS, initialize, mutate } from "./model.mjs";

const STORE = "local";
const formerPresets = [
  ["youtube", "YouTube", "#df5b5b"], ["claude", "Claude", "#e2a26b"],
  ["chatgpt", "ChatGPT", "#55ad7f"], ["gemini", "Gemini", "#5f8fe8"],
  ["twitch", "Twitch", "#9a7bec"], ["important", "Important", "#d9c24e"], ["autre", "Autre", "#959cab"]
].map(([id, name, color]) => ({ id, name, color }));

function removeFormerPresets(state, legacy) {
  const historicalIds = new Set(Array.isArray(legacy?.categories) ? legacy.categories.map(category => category?.id) : []);
  const removed = new Set(state.categories.filter(category => !historicalIds.has(category.id) &&
    formerPresets.some(preset => category.id === preset.id && category.name === preset.name &&
      category.color === preset.color)).map(category => category.id));
  state.categories = state.categories.filter(category => !removed.has(category.id));
  for (const note of state.notes) {
    if (removed.has(note.categoryId)) note.categoryId = null;
  }
  if (removed.has(state.settings.defaultCategoryId)) state.settings.defaultCategoryId = null;
  state.settings = { ...DEFAULT_SETTINGS, ...state.settings };
  state.removedFormerPresets = true;
  if (removed.size) state.revision++;
}

export function openRepository(indexedDB, readLegacy) {
  const db = new Promise((resolve, reject) => {
    const request = indexedDB.open("quicknote", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Stockage bloqué. Ferme les autres vues de QuickNote puis rouvre l’extension."));
  });

  async function transaction(mode, handler) {
    const database = await db;
    return new Promise((resolve, reject) => {
      let tx;
      if (mode === "readwrite") {
        try { tx = database.transaction(STORE, mode, { durability: "strict" }); }
        catch (error) { if (!(error instanceof TypeError)) throw error; }
      }
      tx ??= database.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let value, cause;
      tx.onerror = event => { cause ??= event.target.error; };
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(cause ?? tx.error ?? new Error("Écriture annulée."));
      function handle(request, callback) {
        request.onsuccess = () => {
          try { callback(request.result); }
          catch (error) { cause = error; tx.abort(); }
        };
      }
      handle(store.get("library"), current => {
        value = handler(current, store, handle);
      });
    });
  }

  const ready = (async () => {
    const stored = await transaction("readonly", current => current);
    if (stored) {
      if (stored.removedFormerPresets) return;
      await transaction("readwrite", (current, store, handle) => {
        if (current.removedFormerPresets) return;
        handle(store.get("legacy"), previous => {
          removeFormerPresets(current, previous);
          store.put(current, "library");
        });
      });
      return;
    }
    const original = await readLegacy();
    await transaction("readwrite", (current, store) => {
      if (current) return;
      let initial = initialize(original);
      try { checkLibrarySize(initial); }
      catch (error) {
        initial = initialize({});
        initial.hasLegacy = true;
        initial.migrationIssue = error.message;
      }
      store.put(initial, "library");
      if (Object.keys(original).length) store.put(original, "legacy");
    });
  })();

  return {
    async read() {
      await ready;
      return transaction("readonly", state => state);
    },
    async legacy() {
      await ready;
      let original;
      await transaction("readonly", (_, store, handle) => handle(store.get("legacy"), data => { original = data; }));
      return original ?? null;
    },
    async write(action) {
      await ready;
      return transaction("readwrite", (state, store) => {
        const value = mutate(state, action);
        checkLibrarySize(state);
        state.revision++;
        store.put(state, "library");
        return { state, value };
      });
    }
  };
}
