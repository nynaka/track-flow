import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { visit } from "unist-util-visit";

const ADMONITION_MAP: Record<string, { type: string; label: string }> = {
  note: { type: "note", label: "NOTE" },
  info: { type: "info", label: "INFO" },
  tip: { type: "tip", label: "TIP" },
  important: { type: "important", label: "IMPORTANT" },
  warning: { type: "warning", label: "WARNING" },
  caution: { type: "danger", label: "CAUTION" },
  danger: { type: "danger", label: "DANGER" },
};

/**
 * Convert MkDocs admonition syntax (!!! note "Title" / ??? tip "Title")
 * into Docusaurus-style directive blocks so they flow through one unified AST.
 */
function preprocessMkDocsAdmonitions(source: string): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inCodeFence = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line.trim())) {
      inCodeFence = !inCodeFence;
      out.push(line);
      i += 1;
      continue;
    }

    if (!inCodeFence) {
      const docusaurusMatch = line.match(/^:::\s*(note|info|tip|important|warning|caution|danger)\s+([^\[\n][^\n]*)$/i);
      if (docusaurusMatch) {
        const [, kind, title] = docusaurusMatch;
        out.push(`:::${kind.toLowerCase()}[${title.trim()}]`);
        i += 1;
        continue;
      }

      const match = line.match(/^(!{3}|\?{3}\+?)\s+([a-zA-Z]+)(?:\s+"([^"]*)")?\s*$/);
      if (match) {
        const [, marker, rawType, rawTitle] = match;
        const collapsible = marker.startsWith("???");
        const open = marker === "???+";
        const kind = rawType.toLowerCase();
        const title = rawTitle ?? kind.toUpperCase();
        const directiveName = collapsible ? (open ? "admonition-open" : "admonition-fold") : kind;

        const bodyLines: string[] = [];
        i += 1;
        while (i < lines.length) {
          const next = lines[i];
          if (next.trim() === "") {
            bodyLines.push("");
            i += 1;
          } else if (/^( {4}|\t)/.test(next)) {
            bodyLines.push(next.replace(/^( {4}|\t)/, ""));
            i += 1;
          } else {
            break;
          }
        }
        const labelPart = collapsible ? `[${title}]{kind=${kind}}` : `[${title}]`;
        out.push(`:::${directiveName}${labelPart}`);
        out.push(...bodyLines);
        out.push(":::");
        continue;
      }
    }

    out.push(line);
    i += 1;
  }

  return out.join("\n");
}

function remarkGithubAlerts() {
  return (tree: any) => {
    visit(tree, "blockquote", (node: any) => {
      const firstChild = node.children?.[0];
      if (!firstChild || firstChild.type !== "paragraph") return;
      const firstText = firstChild.children?.[0];
      if (!firstText || firstText.type !== "text") return;

      const match = firstText.value.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*\n?/i);
      if (!match) return;

      const key = match[1].toLowerCase();
      const mapped = ADMONITION_MAP[key] ?? { type: "note", label: match[1].toUpperCase() };
      firstText.value = firstText.value.slice(match[0].length);

      node.data = {
        hName: "div",
        hProperties: {
          className: ["admonition", `admonition-${mapped.type}`],
        },
      };
      node.children.unshift({
        type: "paragraph",
        data: {
          hName: "p",
          hProperties: { className: ["admonition-title"] },
        },
        children: [{ type: "text", value: mapped.label }],
      });
    });
  };
}

function remarkAdmonitionDirectives() {
  return (tree: any) => {
    visit(tree, (node: any) => {
      if (node.type !== "containerDirective") return;
      const name = String(node.name || "").toLowerCase();

      if (name === "admonition-fold" || name === "admonition-open") {
        const rawKind = String(node.attributes?.kind || "note").toLowerCase();
        const mapped = ADMONITION_MAP[rawKind] ?? { type: "note", label: rawKind.toUpperCase() };
        let title = mapped.label;
        const first = node.children?.[0];
        if (first?.data?.directiveLabel) {
          title = first.children?.map((c: any) => c.value || "").join("") || mapped.label;
          node.children.shift();
        }
        node.data = {
          hName: "details",
          hProperties: {
            className: ["admonition", `admonition-${mapped.type}`],
            ...(name === "admonition-open" ? { open: true } : {}),
          },
        };
        node.children.unshift({
          type: "paragraph",
          data: {
            hName: "summary",
            hProperties: { className: ["admonition-title"] },
          },
          children: [{ type: "text", value: title }],
        });
        return;
      }

      const mapped = ADMONITION_MAP[name];
      if (!mapped) return;

      let title = mapped.label;
      const first = node.children?.[0];
      if (first?.data?.directiveLabel) {
        title = first.children?.map((c: any) => c.value || "").join("") || mapped.label;
        node.children.shift();
      }
      node.data = {
        hName: "div",
        hProperties: {
          className: ["admonition", `admonition-${mapped.type}`],
        },
      };
      node.children.unshift({
        type: "paragraph",
        data: {
          hName: "p",
          hProperties: { className: ["admonition-title"] },
        },
        children: [{ type: "text", value: title }],
      });
    });
  };
}

const sanitizeSchema: NonNullable<Parameters<typeof rehypeSanitize>[0]> = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "details",
    "summary",
    "math",
    "semantics",
    "mrow",
    "mi",
    "mo",
    "mn",
    "msup",
    "msub",
    "mfrac",
    "msqrt",
    "mroot",
    "mtable",
    "mtr",
    "mtd",
    "mtext",
    "annotation",
  ],
  attributes: {
    ...defaultSchema.attributes,
    div: [
      ...(defaultSchema.attributes?.div ?? []),
      ["className", /^admonition/, /^math/, /^katex/],
    ],
    details: [["className", /^admonition/], "open"],
    summary: [["className", /^admonition-title$/]],
    p: [["className", /^admonition-title$/]],
    span: [
      ...(defaultSchema.attributes?.span ?? []),
      [
        "className",
        /^katex/,
        /^mord/,
        /^mbin/,
        /^mrel/,
        /^mopen/,
        /^mclose/,
        /^mpunct/,
        /^minner/,
        /^mop/,
        /^msupsub/,
        /^vlist/,
        /^pstrut/,
        /^sizing/,
        /^reset-size/,
        /^strut/,
        /^base/,
        /^hljs/,
      ],
      "ariaHidden",
    ],
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ["className", /^language-/, /^hljs/],
    ],
    input: [
      ...(defaultSchema.attributes?.input ?? []),
      ["type", "checkbox"],
      "checked",
      "disabled",
    ],
  },
};

function rehypeOpenLinksInNewTab() {
  return (tree: any) => {
    visit(tree, "element", (node: any) => {
      if (node.tagName !== "a") return;
      const href = node.properties?.href;
      if (typeof href !== "string") return;
      const trimmedHref = href.trim();
      if (!trimmedHref || trimmedHref.startsWith("#")) return;

      node.properties.target = "_blank";
      const existingRel = node.properties.rel;
      const relTokens = Array.isArray(existingRel)
        ? existingRel.map(String)
        : typeof existingRel === "string"
          ? existingRel.split(/\s+/).filter(Boolean)
          : [];
      for (const token of ["noopener", "noreferrer"]) {
        if (!relTokens.includes(token)) {
          relTokens.push(token);
        }
      }
      node.properties.rel = relTokens;
    });
  };
}

export interface MarkdownTocItem {
  id: string;
  text: string;
  level: number;
}

export interface RenderedMarkdownWithToc {
  html: string;
  toc: MarkdownTocItem[];
}

const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

function extractNodeText(node: any): string {
  if (!node) return "";
  if (node.type === "text" && typeof node.value === "string") {
    return node.value;
  }
  if (Array.isArray(node.children)) {
    return node.children.map(extractNodeText).join("");
  }
  return "";
}

function slugifyHeading(text: string): string {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return normalized || "section";
}

function rehypeCollectHeadingsAndIds() {
  return (tree: any, file: any) => {
    const toc: MarkdownTocItem[] = [];
    const seen = new Map<string, number>();

    visit(tree, "element", (node: any) => {
      if (!HEADING_TAGS.has(node.tagName)) return;
      const text = extractNodeText(node).replace(/\s+/g, " ").trim();
      if (!text) return;

      const baseSlug = slugifyHeading(text);
      const count = (seen.get(baseSlug) ?? 0) + 1;
      seen.set(baseSlug, count);
      const id = count === 1 ? baseSlug : `${baseSlug}-${count}`;

      node.properties = node.properties ?? {};
      node.properties.id = id;
      toc.push({
        id,
        text,
        level: Number(node.tagName.slice(1)),
      });
    });

    file.data = file.data ?? {};
    file.data.toc = toc;
  };
}

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkDirective)
  .use(remarkGithubAlerts)
  .use(remarkAdmonitionDirectives)
  .use(remarkRehype)
  .use(rehypeKatex)
  .use(rehypeHighlight, { ignoreMissing: true, plainText: ["mermaid"] })
  .use(rehypeSanitize, sanitizeSchema)
  .use(rehypeOpenLinksInNewTab)
  .use(rehypeCollectHeadingsAndIds)
  .use(rehypeStringify);

export function renderMarkdownWithToc(markdown: string): RenderedMarkdownWithToc {
  if (!markdown || !markdown.trim()) return { html: "", toc: [] };
  const prepared = preprocessMkDocsAdmonitions(markdown);
  const file = processor.processSync(prepared);
  const toc = Array.isArray((file.data as { toc?: MarkdownTocItem[] } | undefined)?.toc)
    ? ((file.data as { toc: MarkdownTocItem[] }).toc)
    : [];
  return { html: String(file), toc };
}

export function renderMarkdownToSafeHtml(markdown: string): string {
  return renderMarkdownWithToc(markdown).html;
}

export function hasMarkdownHeadings(markdown: string): boolean {
  return renderMarkdownWithToc(markdown).toc.length > 0;
}

export function resolveEffectiveShowToc(tocPreference: boolean, hasHeadings: boolean): boolean {
  return hasHeadings && tocPreference;
}
