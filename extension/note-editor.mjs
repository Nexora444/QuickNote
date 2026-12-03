import { locale, t, translatedError } from "./i18n.mjs";
import { mountEditor } from "./editor-bundle.mjs";
import { safeLink } from "./rich-model.mjs";

export function mountNoteEditor(notes) {
  return mountEditor(notes.$("richEditor"), notes.$("richToolbar"),
    (id, patch, previous) => notes.updateNote(id, patch, previous),
    async () => {
      const field = document.createElement("input");
      field.className = "field";
      field.placeholder = t("Ex. https://exemple.fr");
      field.setAttribute("aria-label", t("Adresse du lien"));
      const accepted = await notes.modal({ title: t("Insérer un lien"), body: field,
        actions: [{ label: t("Annuler"), value: false }, { label: t("Insérer"), value: true, className: "primary" }] });
      if (!accepted) return null;
      const href = safeLink(field.value);
      if (!href) notes.toast(t("Saisis une adresse https, http ou mailto."));
      return href;
    }, { t, locale, report: error => notes.toast(translatedError(error)) });
}
