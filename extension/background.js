import { openRepository } from "./repository.mjs";

let repository;
let queue = Promise.resolve();

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !message || message.quicknote !== true) return false;
  if (!["read", "write", "legacy"].includes(message.kind)) return false;
  const task = queue.then(async () => {
    repository ??= openRepository(indexedDB, () => chrome.storage.local.get(null));
    if (message.kind === "read") return { state: await repository.read() };
    if (message.kind === "legacy") return { value: await repository.legacy() };
    const result = await repository.write(message.action);
    chrome.runtime.sendMessage({ quicknoteChanged: result.state.revision }).catch(() => {});
    return result;
  });
  queue = task.catch(() => {});
  task.then(result => respond({ ok: true, ...result }), error => respond({
    ok: false, error: error.name === "QuotaExceededError" ? "Stockage plein. Exporte tes notes pour libérer de l’espace." : error.message
  }));
  return true;
});
