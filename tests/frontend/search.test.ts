import { describe, expect, it } from "vitest";
import {
  buildSnippet,
  splitHighlightSegments,
  tokenizeQuery,
} from "../../src/frontend/src/utils/search";

describe("search utilities", () => {
  it("tokenizes half-width and full-width whitespace queries", () => {
    expect(tokenizeQuery("  OAuth2　JWT   検証 ")).toEqual(["OAuth2", "JWT", "検証"]);
    expect(tokenizeQuery("   ")).toEqual([]);
  });

  it("builds snippet around first matching token or from start when empty", () => {
    const longText = `${"あ".repeat(120)}重要キーワード${"い".repeat(120)}`;
    const snippet = buildSnippet(longText, ["重要キーワード"], 60);
    expect(snippet).toContain("重要キーワード");
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);

    const head = buildSnippet(longText, [], 30);
    expect(head.length).toBeLessThanOrEqual(31);
    expect(head.endsWith("…")).toBe(true);
  });

  it("splits highlight segments case-insensitively", () => {
    const segs = splitHighlightSegments("OAuth2 の設定と oauth2 検証", ["oauth2"]);
    expect(segs.filter((s) => s.highlighted).map((s) => s.text)).toEqual(["OAuth2", "oauth2"]);
    expect(segs.map((s) => s.text).join("")).toBe("OAuth2 の設定と oauth2 検証");
  });
});
