import { icon } from "../extension/icon.mjs";
import { Schema } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { baseKeymap, setBlockType, toggleMark, wrapIn, lift } from "prosemirror-commands";
import { history, undo, redo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { addListNodes, wrapInList, splitListItem } from "prosemirror-schema-list";
import { documentText, safeLink, validateDocument } from "../extension/rich-model.mjs";

const nodes = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { content: "inline*", group: "block", parseDOM: [{ tag: "p" }, { tag: "div" }], toDOM: () => ["p", 0] },
    heading: {
      attrs: { level: { default: 1 } }, content: "inline*", group: "block", defining: true,
      parseDOM: [1, 2, 3].map(level => ({ tag: "h" + level, attrs: { level } })),
      toDOM: node => ["h" + node.attrs.level, 0]
    },
    blockquote: { content: "block+", group: "block", defining: true,
      parseDOM: [{ tag: "blockquote" }], toDOM: () => ["blockquote", 0] },
    text: { group: "inline" },
    hard_break: { inline: true, group: "inline", selectable: false,
      parseDOM: [{ tag: "br" }], toDOM: () => ["br"] }
  }
}).spec.nodes;

const schema = new Schema({
  nodes: addListNodes(nodes, "paragraph block*", "block"),
  marks: {
    strong: { parseDOM: [{ tag: "strong" }, { tag: "b" }, { style: "font-weight=bold" }], toDOM: () => ["strong", 0] },
    em: { parseDOM: [{ tag: "em" }, { tag: "i" }, { style: "font-style=italic" }], toDOM: () => ["em", 0] },
    underline: { parseDOM: [{ tag: "u" }, { style: "text-decoration=underline" }], toDOM: () => ["u", 0] },
    link: { attrs: { href: {} }, inclusive: false,
      parseDOM: [{ tag: "a[href]", getAttrs(node) {
        const href = safeLink(node.getAttribute("href"));
        return href ? { href } : false;
      } }],
      toDOM: mark => ["a", { href: safeLink(mark.attrs.href) ?? "", rel: "noreferrer noopener" }, 0] }
  }
});

export function documentFromText(text) {
  return { type: "doc", content: text.split(/\r\n|\n|\r/).map(line => ({
    type: "paragraph", ...(line ? { content: [{ type: "text", text: line }] } : {})
  })) };
}

function plugins() {
  return [
    history(),
    keymap({
      "Mod-z": undo, "Mod-Shift-z": redo, "Mod-y": redo, "Mod-b": toggleMark(schema.marks.strong),
      "Mod-i": toggleMark(schema.marks.em), "Mod-u": toggleMark(schema.marks.underline),
      Enter: splitListItem(schema.nodes.list_item)
    }),
    keymap(baseKeymap)
  ];
}

export function mountEditor(host, toolbar, save, requestLink, { t, locale, report }) {
  let noteId = null;
  let stored = null;
  let spellcheck = true;
  let group;
  const localizedControls = [];
  let appliedLanguage = "";
  const attributes = () => ({
    "aria-label": t("Texte de la note"), role: "textbox", "aria-multiline": "true", spellcheck: String(spellcheck), lang: locale()
  });
  const buttons = new Map();
  const view = new EditorView(host, {
    state: EditorState.create({ schema, plugins: plugins() }),
    attributes,
    editable: () => noteId !== null,
    handleClick: (_, __, event) => {
      if (!event.target.closest("a")) return false;
      event.preventDefault();
      return true;
    },
    transformPastedHTML(html) {
      const template = document.createElement("template");
      template.innerHTML = html;
      template.content.querySelectorAll("img, video, audio, object, iframe, svg, script, style, form, input, link").forEach(node => node.remove());
      return template.innerHTML;
    },
    dispatchTransaction(transaction) {
      const next = view.state.apply(transaction);
      let data;
      if (transaction.docChanged && noteId) {
        try {
          const doc = validateDocument(next.doc.toJSON());
          const plain = doc.content.every(block => block.type === "paragraph" &&
            (block.content ?? []).every(node => node.type === "text" && !node.marks?.length));
          data = { body: documentText(doc), rich: plain ? null : doc };
        } catch (error) {
          report(error);
          return;
        }
      }
      const previous = stored;
      if (data) stored = data;
      view.updateState(next);
      updateToolbar();
      if (data) save(noteId, data, previous);
    }
  });

  function apply(command) {
    if (!noteId) return;
    command(view.state, view.dispatch, view);
    view.focus();
  }
  function newGroup() {
    group = document.createElement("div");
    group.className = "qn-tool-group";
    toolbar.append(group);
  }
  function button(label, title, action, { key, glyph } = {}) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "qn-tool";
    const translateControl = () => {
      element.title = t(title);
      element.setAttribute("aria-label", t(title));
      if (!glyph) element.textContent = t(label);
    };
    localizedControls.push(translateControl);
    translateControl();
    if (glyph) element.innerHTML = icon(glyph);
    element.addEventListener("mousedown", event => event.preventDefault());
    element.addEventListener("click", action);
    group.append(element);
    if (key) buttons.set(key, element);
    return element;
  }
  newGroup();
  for (const [label, title, key] of [["boldGlyph", "Gras", "strong"], ["italicGlyph", "Italique", "em"], ["underlineGlyph", "Souligner", "underline"]]) {
    button(label, title, () => apply(toggleMark(schema.marks[key])), { key }).classList.add("qn-tool-" + key);
  }
  newGroup();
  button("¶", "Paragraphe", () => apply(setBlockType(schema.nodes.paragraph)));
  button("H1", "Titre", () => apply(setBlockType(schema.nodes.heading, { level: 1 })));
  button("H2", "Sous-titre", () => apply(setBlockType(schema.nodes.heading, { level: 2 })));
  button("", "Liste à puces", () => apply(wrapInList(schema.nodes.bullet_list)), { glyph: "bullets" });
  button("", "Liste numérotée", () => apply(wrapInList(schema.nodes.ordered_list)), { glyph: "numbered" });
  button("", "Citation", () => apply(wrapIn(schema.nodes.blockquote)), { glyph: "quote" });
  button("", "Sortir de la liste ou de la citation", () => apply(lift), { glyph: "outdent" });
  newGroup();
  button("", "Ajouter un lien", async () => {
    const selected = noteId;
    const selection = view.state.selection;
    const originalDoc = view.state.doc;
    const href = await requestLink();
    if (!href || noteId !== selected || !view.state.doc.eq(originalDoc)) return;
    if (selection.empty) {
      const text = schema.text(href, [schema.marks.link.create({ href })]);
      view.dispatch(view.state.tr.replaceSelectionWith(text, false));
      view.focus();
    } else {
      apply(toggleMark(schema.marks.link, { href }));
    }
  }, { glyph: "link" });
  const emojiPanel = document.createElement("div");
  emojiPanel.className = "qn-emojis";
  emojiPanel.hidden = true;
  emojiPanel.setAttribute("role", "group");
  localizedControls.push(() => emojiPanel.setAttribute("aria-label", t("Insérer un emoji")));
  const emojiToggle = button("", "Insérer un emoji", event => {
    emojiPanel.hidden = !emojiPanel.hidden;
    event.currentTarget.setAttribute("aria-expanded", String(!emojiPanel.hidden));
    if (!emojiPanel.hidden) emojiPanel.firstElementChild.focus();
  }, { glyph: "emoji" });
  emojiToggle.setAttribute("aria-expanded", "false");
  function closeEmojis() {
    emojiPanel.hidden = true;
    emojiToggle.setAttribute("aria-expanded", "false");
  }
  for (const emoji of ["😀", "🙂", "😂", "😍", "🤔", "👀", "👍", "👏", "🙌", "💡", "📝", "📌", "✅", "⚠️", "🔥", "🎉", "❤️", "⭐", "🚀", "📅", "⏳"]) {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = emoji;
    item.addEventListener("click", () => {
      if (noteId) view.dispatch(view.state.tr.insertText(emoji));
      closeEmojis();
      view.focus();
    });
    emojiPanel.append(item);
  }
  toolbar.append(emojiPanel);
  document.addEventListener("pointerdown", event => {
    if (!emojiPanel.hidden && !emojiToggle.contains(event.target) && !emojiPanel.contains(event.target)) closeEmojis();
  });
  emojiPanel.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    closeEmojis();
    emojiToggle.focus();
  });

  newGroup();
  button("", "Annuler la dernière modification", () => apply(undo), { glyph: "undo" });
  button("", "Rétablir la dernière modification", () => apply(redo), { glyph: "redo" });
  const clearFormatting = button("", "Retirer la mise en forme", () => {
    const plain = schema.nodeFromJSON(documentFromText(documentText(view.state.doc.toJSON())));
    const change = view.state.tr.setStoredMarks([]);
    if (!plain.eq(view.state.doc)) change.replaceWith(0, view.state.doc.content.size, plain.content);
    view.dispatch(change);
    view.focus();
  }, { glyph: "eraser" });
  clearFormatting.classList.add("qn-clear-format");
  const clearLabel = document.createElement("span");
  localizedControls.push(() => { clearLabel.textContent = t("Effacer le style"); });
  clearFormatting.append(clearLabel);

  function updateToolbar() {
    clearFormatting.disabled = !stored?.rich && !view.state.storedMarks?.length;
    const { from, to, empty, $from } = view.state.selection;
    for (const [key, element] of buttons) {
      const active = empty ? schema.marks[key].isInSet(view.state.storedMarks || $from.marks())
        : view.state.doc.rangeHasMark(from, to, schema.marks[key]);
      element.setAttribute("aria-pressed", String(!!active));
      element.classList.toggle("primary", !!active);
    }
  }

  return {
    render(note, spelling = true) {
      host.hidden = toolbar.hidden = !note;
      const previousId = noteId;
      noteId = note?.id ?? null;
      if (!note || previousId !== noteId) closeEmojis();
      if (appliedLanguage !== locale()) {
        appliedLanguage = locale();
        localizedControls.forEach(localize => localize());
        toolbar.setAttribute("aria-label", t("Mise en forme"));
        spellcheck = spelling;
        view.setProps({ attributes });
      } else if (spellcheck !== spelling) {
        spellcheck = spelling;
        view.setProps({ attributes });
      }
      if (!note) {
        stored = null;
        return;
      }
      const doc = schema.nodeFromJSON(note.rich ?? documentFromText(note.body));
      if (previousId !== noteId || (!view.state.doc.eq(doc) && !view.hasFocus())) {
        view.updateState(EditorState.create({ schema, doc, plugins: plugins() }));
      }
      if (view.state.doc.eq(doc)) stored = { body: note.body, rich: note.rich ?? null };
      updateToolbar();
    }
  };
}
