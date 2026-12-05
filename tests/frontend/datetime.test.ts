import { describe, expect, it } from "vitest";
import { formatJstDateTime, parseUtcTimestamp } from "../../src/frontend/src/utils/datetime";

describe("datetime JST formatting utilities", () => {
  it("treats timezone-less ISO strings from SQLite as UTC and converts to JST", () => {
    // 2026-12-05 07:27:13 UTC -> 2026/12/05 16:27:13 JST
    expect(formatJstDateTime("2026-12-05T07:27:13")).toBe("2026/12/05 16:27:13");
    expect(formatJstDateTime("2026-12-05T07:27:13.456789")).toBe("2026/12/05 16:27:13");
    expect(formatJstDateTime("2026-12-05 07:27:13")).toBe("2026/12/05 16:27:13");
  });

  it("converts explicit UTC (Z / +00:00) timestamps to JST including date rollover", () => {
    // 2026-12-05 16:30:00 UTC -> 2026/12/06 01:30:00 JST
    expect(formatJstDateTime("2026-12-05T16:30:00Z")).toBe("2026/12/06 01:30:00");
    expect(formatJstDateTime("2026-12-05T16:30:00+00:00")).toBe("2026/12/06 01:30:00");
  });

  it("preserves timestamps already carrying +09:00 offset", () => {
    expect(formatJstDateTime("2026-12-05T16:27:13+09:00")).toBe("2026/12/05 16:27:13");
  });

  it("parses naive and Z-suffixed UTC timestamps to the exact same epoch ms", () => {
    const a = parseUtcTimestamp("2026-12-05T07:27:13").getTime();
    const b = parseUtcTimestamp("2026-12-05T07:27:13Z").getTime();
    expect(a).toBe(b);
  });
});
