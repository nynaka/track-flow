import { describe, expect, it } from "vitest";
import {
  getCustomDateRange,
  getDayRange,
  getIsoWeekRange,
  getIsoWeeksInYear,
  getMonthRange,
  shiftDateRange,
  shiftDay,
  shiftIsoWeek,
  shiftMonth,
} from "../../src/frontend/src/utils/period";

describe("period utilities", () => {
  it("computes single-day range and label", () => {
    const r = getDayRange("2026-11-29");
    expect(r.dateFrom).toBe("2026-11-29");
    expect(r.dateTo).toBe("2026-11-29");
    expect(r.label).toContain("2026-11-29");
  });

  it("computes custom date range for both single day and multi-day spans", () => {
    const single = getCustomDateRange("2026-11-29", "2026-11-29");
    expect(single).toEqual({
      dateFrom: "2026-11-29",
      dateTo: "2026-11-29",
      label: "2026-11-29",
    });

    const multi = getCustomDateRange("2026-11-10", "2026-11-14");
    expect(multi.dateFrom).toBe("2026-11-10");
    expect(multi.dateTo).toBe("2026-11-14");
    expect(multi.label).toBe("2026-11-10 〜 2026-11-14（5日間）");

    // Swaps automatically if inputs are reversed
    const reversed = getCustomDateRange("2026-11-14", "2026-11-10");
    expect(reversed.dateFrom).toBe("2026-11-10");
    expect(reversed.dateTo).toBe("2026-11-14");
  });

  it("shifts custom date range by its inclusive day span", () => {
    expect(shiftDateRange("2026-11-29", "2026-11-29", -1)).toEqual({
      dateFrom: "2026-11-28",
      dateTo: "2026-11-28",
    });
    expect(shiftDateRange("2026-11-10", "2026-11-14", 1)).toEqual({
      dateFrom: "2026-11-15",
      dateTo: "2026-11-19",
    });
    expect(shiftDateRange("2026-11-10", "2026-11-14", -1)).toEqual({
      dateFrom: "2026-11-05",
      dateTo: "2026-11-09",
    });
  });

  it("computes ISO week range with both week number and start/end dates", () => {
    const w = getIsoWeekRange(2026, 48);
    expect(w.isoYear).toBe(2026);
    expect(w.isoWeek).toBe(48);
    expect(w.dateFrom).toBe("2026-11-23");
    expect(w.dateTo).toBe("2026-11-29");
    expect(w.label).toContain("第48週");
    expect(w.label).toContain("2026-11-23");
    expect(w.label).toContain("2026-11-29");
    expect(w.optionLabel).toContain("第48週");
    expect(w.optionLabel).toContain("2026-11-23");
    expect(w.optionLabel).toContain("2026-11-29");
  });

  it("lists 53 ISO weeks for 2026 and 52 ISO weeks for 2025", () => {
    const weeks2026 = getIsoWeeksInYear(2026);
    expect(weeks2026.length).toBe(53);
    expect(weeks2026[0].isoWeek).toBe(1);
    expect(weeks2026[0].dateFrom).toBe("2025-12-29");
    expect(weeks2026[0].dateTo).toBe("2026-01-04");

    const weeks2025 = getIsoWeeksInYear(2025);
    expect(weeks2025.length).toBe(52);
  });

  it("computes month range including leap year February", () => {
    const feb2024 = getMonthRange(2024, 2);
    expect(feb2024.dateFrom).toBe("2024-02-01");
    expect(feb2024.dateTo).toBe("2024-02-29");
    expect(feb2024.label).toContain("2024年2月");

    const feb2026 = getMonthRange(2026, 2);
    expect(feb2026.dateFrom).toBe("2026-02-01");
    expect(feb2026.dateTo).toBe("2026-02-28");
  });

  it("shifts day, ISO week, and month across year boundaries", () => {
    expect(shiftDay("2026-01-01", -1)).toBe("2025-12-31");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");

    const prevWeek = shiftIsoWeek(2026, 1, -1);
    expect(prevWeek.isoYear).toBe(2025);
    expect(prevWeek.isoWeek).toBe(52);

    const nextMonth = shiftMonth(2026, 12, 1);
    expect(nextMonth).toEqual({ year: 2027, month: 1 });

    const prevMonth = shiftMonth(2026, 1, -1);
    expect(prevMonth).toEqual({ year: 2025, month: 12 });
  });
});
