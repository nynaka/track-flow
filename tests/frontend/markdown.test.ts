import { describe, expect, it } from "vitest";
import { renderMarkdownToSafeHtml } from "../../src/frontend/src/utils/markdown";

describe("Markdown 4-platform pipeline & XSS sanitization", () => {
  it("renders GFM tables, strikethrough, and task lists", () => {
    const md = [
      "| Col1 | Col2 |",
      "| --- | --- |",
      "| A | ~~old~~ |",
      "",
      "- [x] Done",
      "- [ ] Todo",
    ].join("\n");
    const html = renderMarkdownToSafeHtml(md);
    expect(html).toContain("<table>");
    expect(html).toContain("<del>old</del>");
    expect(html).toContain('type="checkbox"');
  });

  it("preserves GFM table column alignment (:--, :--:, --:)", () => {
    const md = [
      "| Left | Center | Right | Default |",
      "| :-- | :--: | --: | --- |",
      "| L | C | R | D |",
    ].join("\n");
    const html = renderMarkdownToSafeHtml(md);
    expect(html).toContain('<th align="left">Left</th>');
    expect(html).toContain('<th align="center">Center</th>');
    expect(html).toContain('<th align="right">Right</th>');
    expect(html).toContain("<th>Default</th>");
    expect(html).toContain('<td align="left">L</td>');
    expect(html).toContain('<td align="center">C</td>');
    expect(html).toContain('<td align="right">R</td>');
    expect(html).toContain("<td>D</td>");
  });

  it("renders GitHub Alerts (> [!NOTE] / > [!WARNING])", () => {
    const md = "> [!WARNING]\n> Watch out for breaking changes.";
    const html = renderMarkdownToSafeHtml(md);
    expect(html).toContain("admonition-warning");
    expect(html).toContain("Watch out for breaking changes.");
  });

  it("renders MkDocs admonitions (!!! note and ??? tip collapsible)", () => {
    const md = [
      '!!! note "補足説明"',
      "    これはMkDocsのAdmonitionです。",
      "",
      '??? tip "折りたたみヒント"',
      "    詳細はここに記述します。",
    ].join("\n");
    const html = renderMarkdownToSafeHtml(md);
    expect(html).toContain("admonition-note");
    expect(html).toContain("補足説明");
    expect(html).toContain("<details");
    expect(html).toContain("折りたたみヒント");
  });

  it("renders Docusaurus admonitions (:::danger ... :::)", () => {
    const md = [":::danger 重要警告", "削除すると元に戻せません。", ":::"].join("\n");
    const html = renderMarkdownToSafeHtml(md);
    expect(html).toContain("admonition-danger");
    expect(html).toContain("重要警告");
    expect(html).toContain("削除すると元に戻せません。");
  });

  it("renders GitLab KaTeX math and preserves mermaid code block", () => {
    const md = [
      "Inline math $E=mc^2$ here.",
      "",
      "```mermaid",
      "flowchart LR",
      "  A --> B",
      "```",
    ].join("\n");
    const html = renderMarkdownToSafeHtml(md);
    expect(html).toContain("katex");
    expect(html).toContain("language-mermaid");
  });

  it("strictly sanitizes XSS payloads", () => {
    const md = [
      '<script>alert("xss")</script>',
      '<img src="x" onerror="alert(1)" />',
      "[click](javascript:alert(1))",
    ].join("\n\n");
    const html = renderMarkdownToSafeHtml(md);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain('target="_blank"');
  });

  it("opens hyperlinks in a new tab with noopener noreferrer", () => {
    const md = [
      "[Example](https://example.com)",
      "https://github.com/example/repo",
      "[Task 1](/tasks/1)",
    ].join("\n\n");
    const html = renderMarkdownToSafeHtml(md);
    expect(html).toContain(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">Example</a>',
    );
    expect(html).toContain(
      '<a href="https://github.com/example/repo" target="_blank" rel="noopener noreferrer">https://github.com/example/repo</a>',
    );
    expect(html).toContain(
      '<a href="/tasks/1" target="_blank" rel="noopener noreferrer">Task 1</a>',
    );
  });

  it("keeps in-page anchor links and footnotes in the same tab", () => {
    const md = ["[Jump](#section)", "", "Footnote[^1]", "", "[^1]: Note detail"].join("\n");
    const html = renderMarkdownToSafeHtml(md);
    expect(html).toContain('<a href="#section">Jump</a>');
    expect(html).not.toContain('href="#section" target="_blank"');
    expect(html).not.toContain('target="_blank"');
  });
});
