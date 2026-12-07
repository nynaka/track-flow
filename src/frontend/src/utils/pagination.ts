export type PageSizeOption = 10 | 20 | 50 | 100 | 200 | "all";

export const FILE_PAGE_SIZE_OPTIONS: readonly PageSizeOption[] = [10, 20, 50, 100, 200, "all"];

export interface PaginationResult<T> {
  items: T[];
  currentPage: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
}

export function paginateItems<T>(
  items: readonly T[],
  page: number,
  pageSize: PageSizeOption,
): PaginationResult<T> {
  const totalItems = items.length;
  if (totalItems === 0) {
    return {
      items: [],
      currentPage: 1,
      totalPages: 1,
      totalItems: 0,
      startIndex: 0,
      endIndex: 0,
    };
  }

  if (pageSize === "all") {
    return {
      items: [...items],
      currentPage: 1,
      totalPages: 1,
      totalItems,
      startIndex: 1,
      endIndex: totalItems,
    };
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(Math.max(1, Math.floor(page)), totalPages);
  const startOffset = (currentPage - 1) * pageSize;
  const sliced = items.slice(startOffset, startOffset + pageSize);

  return {
    items: sliced,
    currentPage,
    totalPages,
    totalItems,
    startIndex: startOffset + 1,
    endIndex: startOffset + sliced.length,
  };
}

export function buildPageNumbers(
  currentPage: number,
  totalPages: number,
): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const pages: Array<number | "ellipsis"> = [1];

  if (currentPage <= 3) {
    pages.push(2, 3, "ellipsis", totalPages);
    return pages;
  }

  if (currentPage >= totalPages - 2) {
    pages.push("ellipsis", totalPages - 2, totalPages - 1, totalPages);
    return pages;
  }

  pages.push("ellipsis", currentPage - 1, currentPage, currentPage + 1, "ellipsis", totalPages);
  return pages;
}
