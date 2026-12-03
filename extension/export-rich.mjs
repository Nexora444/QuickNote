import { safeLink } from "./rich-model.mjs";

const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const markdown = str => str.replace(/[\\`*_[\]{}<>#~|]/g, "\\$&");

export function renderRichHTML(node) {
  if (node.type === "text") {
    return (node.marks ?? []).reduce((value, mark) => {
      if (mark.type === "link") {
        const href = safeLink(mark.attrs?.href);
        return href ? `<a href="${escape(href)}" rel="noreferrer noopener">${value}</a>` : value;
      }
      const tag = { strong: "strong", em: "em", underline: "u" }[mark.type];
      return tag ? `<${tag}>${value}</${tag}>` : value;
    }, escape(node.text));
  }
  if (node.type === "hard_break") return "<br>";
  const inner = (node.content ?? []).map(renderRichHTML).join("");
  if (node.type === "ordered_list") return `<ol start="${Number(node.attrs?.order) || 1}">${inner}</ol>`;
  const tag = node.type === "heading" && [1, 2, 3].includes(node.attrs?.level) ? `h${node.attrs.level}` :
    { paragraph: "p", blockquote: "blockquote", list_item: "li", bullet_list: "ul" }[node.type];
  return tag ? `<${tag}>${inner}</${tag}>` : inner;
}

export function renderRichMarkdown(node) {
  const children = node.content ?? [];
  if (node.type === "text") {
    return (node.marks ?? []).reduce((value, mark) => {
      if (mark.type === "strong") return `**${value}**`;
      if (mark.type === "em") return `*${value}*`;
      if (mark.type === "underline") return `<u>${value}</u>`;
      const href = safeLink(mark.attrs?.href);
      return href ? `[${value}](<${href.replace(/[<>]/g, c => encodeURIComponent(c))}>)` : value;
    }, markdown(node.text));
  }
  if (node.type === "hard_break") return "  \n";
  if (node.type === "heading") return `#${"#".repeat(node.attrs.level)} ${children.map(renderRichMarkdown).join("")}`;
  if (node.type === "blockquote") return children.map(renderRichMarkdown).join("\n\n").split("\n").map(line => `> ${line}`).join("\n");
  if (node.type === "bullet_list" || node.type === "ordered_list") {
    return children.map((item, index) => {
      const prefix = node.type === "ordered_list" ? `${node.attrs.order + index}. ` : "- ";
      return prefix + renderRichMarkdown(item).replace(/\n/g, "\n" + " ".repeat(prefix.length));
    }).join("\n");
  }
  return children.map(renderRichMarkdown).join(node.type === "paragraph" ? "" : "\n\n");
}

function pdfInline(node) {
  if (node.type === "hard_break") return "\n";
  const item = { text: node.text ?? "" };
  for (const mark of node.marks ?? []) {
    if (mark.type === "strong") item.bold = true;
    if (mark.type === "em") item.italics = true;
    if (mark.type === "underline") item.decoration = "underline";
    if (mark.type === "link" && safeLink(mark.attrs?.href)) {
      item.link = safeLink(mark.attrs.href);
      item.decoration = "underline";
      item.color = "#3e4aaa";
    }
  }
  return item;
}

function pdfBlock(node) {
  const children = node.content ?? [];
  if (node.type === "bullet_list") return { ul: children.map(pdfBlock), margin: [0, 0, 0, 8] };
  if (node.type === "ordered_list") return { ol: children.map(pdfBlock), start: node.attrs.order, margin: [0, 0, 0, 8] };
  if (node.type === "list_item") return { stack: children.map(pdfBlock) };
  if (node.type === "blockquote") return { stack: children.map(pdfBlock), italics: true, margin: [16, 0, 0, 6] };
  return {
    text: children.length ? children.map(pdfInline) : " ",
    ...(node.type === "heading" ? { bold: true, fontSize: 17 - node.attrs.level } : {}),
    margin: [0, 0, 0, 7]
  };
}

export function pdfDocument(notes, { untitled = "Untitled", collection = "QuickNote notes" } = {}) {
  return {
    info: { title: notes.length === 1 ? notes[0].title || untitled : collection, creator: "QuickNote" },
    pageSize: "A4", pageMargins: [48, 48, 48, 48],
    defaultStyle: { font: "Roboto", fontSize: 11, lineHeight: 1.18 },
    content: notes.flatMap((note, i) => [
      { text: note.title || untitled, fontSize: 21, bold: true, margin: [0, 0, 0, 14],
        ...(i ? { pageBreak: "before" } : {}) },
      ...(note.rich ? (note.rich.content ?? []).map(pdfBlock) : [{ text: note.body || " " }])
    ])
  };
}
