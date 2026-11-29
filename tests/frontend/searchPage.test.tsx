import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { SearchPage } from "../../src/frontend/src/pages/SearchPage";
import type { SearchResponse } from "../../src/frontend/src/types/api";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const SAMPLE_SEARCH_RESPONSE: SearchResponse = {
  query: "",
  total: 3,
  items: [
    {
      entity_type: "note",
      entity_id: 5,
      title: "設計ノート",
      text: "OAuth2 の設計方針をまとめたノートです。",
      timestamp: "2026-11-29T10:00:00Z",
      link: "/notes?noteId=5",
      note_id: 5,
      note_title: "設計ノート",
    },
    {
      entity_type: "work_item_comment",
      entity_id: 12,
      title: "#3 トークン実装",
      text: "OAuth2 検証コメント本文です。",
      timestamp: "2026-11-28T09:00:00Z",
      link: "/tasks/1?workItemId=3",
      task_id: 1,
      task_title: "認証タスク",
      work_item_id: 3,
      work_item_title: "トークン実装",
    },
    {
      entity_type: "task_attachment",
      entity_id: 8,
      title: "spec.pdf",
      text: "仕様書の簡単な説明テキスト",
      timestamp: "2026-11-27T08:00:00Z",
      link: "/tasks/1",
      task_id: 1,
      task_title: "認証タスク",
      file_id: 42,
      display_filename: "spec.pdf",
    },
  ],
};

describe("SearchPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("loads newest items on empty search and renders text previews and entity links", async () => {
    const searchSpy = vi.spyOn(api, "searchTexts").mockResolvedValue(SAMPLE_SEARCH_RESPONSE);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <SearchPage />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    expect(searchSpy).toHaveBeenCalledWith(expect.objectContaining({ q: "" }));

    const text = container.textContent ?? "";
    expect(text).toContain("設計ノート");
    expect(text).toContain("OAuth2 の設計方針をまとめたノートです。");
    expect(text).toContain("OAuth2 検証コメント本文です。");
    expect(text).toContain("仕様書の簡単な説明テキスト");

    const hrefs = Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/notes?noteId=5");
    expect(hrefs).toContain("/tasks/1?workItemId=3");
    expect(hrefs).toContain("/tasks/1");

    // Submit keyword search
    const input = container.querySelector<HTMLInputElement>("#global-search-input");
    expect(input).not.toBeNull();

    const setNativeInputValue = (el: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };

    await act(async () => {
      setNativeInputValue(input!, "OAuth2");
      await Promise.resolve();
    });

    const form = container.querySelector("form");
    await act(async () => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(searchSpy).toHaveBeenLastCalledWith(expect.objectContaining({ q: "OAuth2" }));
  });
});
