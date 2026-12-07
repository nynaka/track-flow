import { describe, expect, it } from "vitest";
import {
  FILE_PAGE_SIZE_OPTIONS,
  buildPageNumbers,
  paginateItems,
} from "../../src/frontend/src/utils/pagination";

describe("pagination utilities", () => {
  it("exposes expected page size options", () => {
    expect(FILE_PAGE_SIZE_OPTIONS).toEqual([10, 20, 50, 100, 200, "all"]);
  });

  it("paginates items with numeric page sizes and clamps out-of-range pages", () => {
    const items = Array.from({ length: 45 }, (_, i) => i + 1);

    const p1 = paginateItems(items, 1, 20);
    expect(p1.items).toHaveLength(20);
    expect(p1.items[0]).toBe(1);
    expect(p1.items[19]).toBe(20);
    expect(p1.currentPage).toBe(1);
    expect(p1.totalPages).toBe(3);
    expect(p1.totalItems).toBe(45);
    expect(p1.startIndex).toBe(1);
    expect(p1.endIndex).toBe(20);

    const p3 = paginateItems(items, 3, 20);
    expect(p3.items).toEqual([41, 42, 43, 44, 45]);
    expect(p3.startIndex).toBe(41);
    expect(p3.endIndex).toBe(45);

    const clampedHigh = paginateItems(items, 99, 20);
    expect(clampedHigh.currentPage).toBe(3);
    expect(clampedHigh.items).toEqual([41, 42, 43, 44, 45]);

    const clampedLow = paginateItems(items, 0, 20);
    expect(clampedLow.currentPage).toBe(1);
    expect(clampedLow.items[0]).toBe(1);
  });

  it("returns all items on a single page when pageSize is 'all'", () => {
    const items = Array.from({ length: 35 }, (_, i) => i + 1);
    const res = paginateItems(items, 2, "all");
    expect(res.items).toHaveLength(35);
    expect(res.currentPage).toBe(1);
    expect(res.totalPages).toBe(1);
    expect(res.startIndex).toBe(1);
    expect(res.endIndex).toBe(35);
  });

  it("handles empty item list safely", () => {
    const res = paginateItems([], 1, 20);
    expect(res.items).toEqual([]);
    expect(res.currentPage).toBe(1);
    expect(res.totalPages).toBe(1);
    expect(res.totalItems).toBe(0);
    expect(res.startIndex).toBe(0);
    expect(res.endIndex).toBe(0);
  });

  it("builds compact page number lists with ellipsis for large page counts", () => {
    expect(buildPageNumbers(1, 1)).toEqual([1]);
    expect(buildPageNumbers(2, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(buildPageNumbers(1, 10)).toEqual([1, 2, 3, "ellipsis", 10]);
    expect(buildPageNumbers(5, 10)).toEqual([1, "ellipsis", 4, 5, 6, "ellipsis", 10]);
    expect(buildPageNumbers(10, 10)).toEqual([1, "ellipsis", 8, 9, 10]);
  });
});
