import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { NotesPage } from "../../src/frontend/src/pages/NotesPage";
import { computeLineDiff } from "../../src/frontend/src/utils/diff";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("computeLineDiff", () => {
  it("computes added, removed, and unchanged lines accurately", () => {
    const res = computeLineDiff("line 1\nline 2\nline 3", "line 1\nline 2 edited\nline 3\nline 4");
    expect(res.hasChanges).toBe(true);
    expect(res.removedCount).toBe(1);
    expect(res.addedCount).toBe(2);
    expect(res.lines.map((l) => `${l.type}:${l.text}`)).toEqual([
      "unchanged:line 1",
      "removed:line 2",
      "added:line 2 edited",
      "unchanged:line 3",
      "added:line 4",
    ]);
  });

  it("reports no changes for identical texts with CRLF normalized", () => {
    const res = computeLineDiff("a\r\nb", "a\nb");
    expect(res.hasChanges).toBe(false);
    expect(res.addedCount).toBe(0);
    expect(res.removedCount).toBe(0);
  });
});

describe("NotesPage version history and diff modal", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.restoreAllMocks();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(api, "listActionCandidates").mockResolvedValue([]);
    vi.spyOn(api, "getNoteTrash").mockResolvedValue({
      retention_days: 90,
      folders: [],
      notes: [],
    });
    vi.spyOn(api, "getNoteTree").mockResolvedValue({
      folders: [],
      notes: [
        {
          id: 5,
          folder_id: null,
          title: "最新版タイトル",
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-05T00:00:00Z",
        },
      ],
    });
    vi.spyOn(api, "getNote").mockResolvedValue({
      id: 5,
      folder_id: null,
      title: "最新版タイトル",
      content: "共通行\n新しい行",
      ancestors: [],
      version_count: 2,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-05T00:00:00Z",
    });
    vi.spyOn(api, "listNoteVersions").mockResolvedValue([
      {
        id: 102,
        note_id: 5,
        version_number: 2,
        title: "v2タイトル",
        content: "共通行\nv2の行",
        created_at: "2026-12-04T00:00:00Z",
      },
      {
        id: 101,
        note_id: 5,
        version_number: 1,
        title: "初期タイトル",
        content: "共通行\n初期の行",
        created_at: "2026-12-02T00:00:00Z",
      },
    ]);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("opens history modal, displays diff vs latest, switches to v1, and restores it", async () => {
    const restoreSpy = vi.spyOn(api, "restoreNoteVersion").mockResolvedValue({
      id: 5,
      folder_id: null,
      title: "初期タイトル",
      content: "共通行\n初期の行",
      ancestors: [],
      version_count: 3,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-05T01:00:00Z",
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/notes?noteId=5"]}>
          <NotesPage />
        </MemoryRouter>,
      );
    });
    await flush();
    await flush();

    expect(container.textContent).toContain("最終更新: 2026/12/05 09:00:00");

    const historyBtn = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.includes("履歴 (2)"),
    );
    expect(historyBtn).toBeTruthy();

    await act(async () => {
      historyBtn!.click();
    });
    await flush();
    await flush();

    expect(container.querySelector('[aria-label="ノート変更履歴と差分"]')).toBeTruthy();
    expect(container.textContent).toContain("v2");
    expect(container.textContent).toContain("v1");
    expect(container.textContent).toContain("タイトルの変更");
    expect(container.textContent).toContain("v2の行");
    expect(container.textContent).toContain("新しい行");

    // Select v1 in version list
    const versionAside = container.querySelector('[aria-label="バージョン一覧"]');
    const v1Btn = Array.from(versionAside?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
      (b) => b.textContent?.includes("v1"),
    );
    expect(v1Btn).toBeTruthy();
    await act(async () => {
      v1Btn!.click();
    });
    await flush();
    expect(container.textContent).toContain("初期の行");

    // Restore v1
    const restoreBtn = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.includes("v1 に戻す"),
    );
    expect(restoreBtn).toBeTruthy();
    await act(async () => {
      restoreBtn!.click();
    });
    await flush();
    await flush();

    expect(restoreSpy).toHaveBeenCalledWith(5, 101);
    expect(container.textContent).toContain("バージョン v1 の内容に復元しました。");
    expect(container.textContent).toContain("履歴 (3)");
  });
});
