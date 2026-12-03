const block = ["paragraph", "heading", "blockquote", "bullet_list", "ordered_list"];
const inline = ["text", "hard_break"];

export function safeLink(value) {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return ["https:", "http:", "mailto:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function validateDocument(document) {
  let count = 0;
  function normalize(node, types, depth) {
    if (!node || !types.includes(node.type) || depth > 24 || ++count > 30000) {
      throw new Error("Structure du texte enrichi invalide.");
    }
    const type = node.type;
    const out = { type };
    if (node.marks !== undefined) {
      if (!inline.includes(type) || !Array.isArray(node.marks) || node.marks.length > 4) {
        throw new Error("Mise en forme invalide.");
      }
      const seen = new Set();
      const marks = node.marks.map(mark => {
        if (!mark || !["strong", "em", "underline", "link"].includes(mark.type) || seen.has(mark.type)) {
          throw new Error("Mise en forme inconnue.");
        }
        seen.add(mark.type);
        if (mark.type !== "link") return { type: mark.type };
        const href = safeLink(mark.attrs?.href);
        if (!href) throw new Error("Lien invalide.");
        return { type: "link", attrs: { href } };
      });
      if (marks.length) out.marks = marks;
    }
    if (type === "text") {
      if (typeof node.text !== "string" || !node.text || node.content !== undefined) {
        throw new Error("Texte invalide.");
      }
      return { ...out, text: node.text };
    }
    if (type === "hard_break") return out;
    if (type === "heading") {
      if (![1, 2, 3].includes(node.attrs?.level)) throw new Error("Niveau de titre invalide.");
      out.attrs = { level: node.attrs.level };
    }
    if (type === "ordered_list") {
      const order = node.attrs?.order ?? 1;
      if (!Number.isSafeInteger(order) || order < 1 || order > 999999) throw new Error("Numéro de liste invalide.");
      out.attrs = { order };
    }
    const children = node.content ?? [];
    if (!Array.isArray(children)) throw new Error("Contenu enrichi invalide.");
    const isTextBlock = type === "paragraph" || type === "heading";
    if (!children.length && !isTextBlock) throw new Error("Un bloc de texte est manquant.");
    const allowed = isTextBlock ? inline : type.endsWith("_list") ? ["list_item"] : block;
    if (type === "list_item" && children[0]?.type !== "paragraph") throw new Error("Élément de liste invalide.");
    if (children.length) out.content = children.map(child => normalize(child, allowed, depth + 1));
    return out;
  }
  return normalize(document, ["doc"], 0);
}

export function documentText(node) {
  if (node.type === "text") return node.text;
  if (node.type === "hard_break") return "\n";
  const separator = ["paragraph", "heading"].includes(node.type) ? "" : "\n";
  return (node.content ?? []).map(documentText).join(separator);
}
