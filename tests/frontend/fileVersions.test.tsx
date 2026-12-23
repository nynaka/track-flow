import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../src/frontend/src/api/client";
import { FileVersionHistoryModal } from "../../src/frontend/src/components/FileVersionHistoryModal";
import type { FileVersion, StoredFile, StoredFileDetail } from "../../src/frontend/src/types/api";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("FileVersionHistoryModal", () => {
  let container: HTMLDivElement;
  let root: Root;

  const baseFile: StoredFile = {
    id: 10,
    folder_id: null,
    sha256_hash: "c".repeat(64),
    original_filename: "spec.md",
    description: "最新仕様書",
    content_type: "text/markdown",
    file_size: 48,
    reference_count: 1,
    version_count: 2,
    current_version: 3,
    is_text: true,
    created_at: "2026-12-23T12:00:00Z",
  };

  const mockVersions: FileVersion[] = [
    {
      id: 202,
      file_id: 10,
      version_number: 2,
      sha256_hash: "b".repeat(64),
      original_filename: "spec.md",
      description: "第2版",
      content_type: "text/markdown",
      file_size: 36,
      is_text: true,
      created_at: "2026-12-22T12:00:00Z",
    },
    {
      id: 201,
      file_id: 10,
      version_number: 1,
      sha256_hash: "a".repeat(64),
      original_filename: "spec.md",
      description: "初版",
      content_type: "text/markdown",
      file_size: 20,
      is_text: true,
      created_at: "2026-12-21T12:00:00Z",
    },
  ];

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("renders version list, text diffs (latest/prev/preview), and restores a version", async () => {
    vi.spyOn(api, "listFileVersions").mockResolvedValue(mockVersions);
    vi.spyOn(api, "getFileText").mockResolvedValue({
      is_text: true,
      content: "line 1\nline 2 v3\nline 3",
      reason: null,
      file_size: 22,
      content_type: "text/markdown",
    });
    vi.spyOn(api, "getFileVersionText").mockImplementation(async (_fid, vid) => {
      if (vid === 202) {
        return {
          is_text: true,
          content: "line 1\nline 2 v2",
          reason: null,
          file_size: 16,
          content_type: "text/markdown",
        };
      }
      return {
        is_text: true,
        content: "line 1\nline 2 v1",
        reason: null,
        file_size: 16,
        content_type: "text/markdown",
      };
    });

    const restoredDetail: StoredFileDetail = {
      ...baseFile,
      sha256_hash: "b".repeat(64),
      current_version: 4,
      version_count: 3,
      references: [],
    };
    const restoreSpy = vi.spyOn(api, "restoreFileVersion").mockResolvedValue(restoredDetail);
    vi.spyOn(window, "confirm").mockReturnValue(true);

    const onClose = vi.fn();
    const onRestored = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        <FileVersionHistoryModal file={baseFile} onClose={onClose} onRestored={onRestored} />,
      );
    });
    await flush();
    await flush();

    // Version list shows v2 and v1
    expect(container.textContent).toContain("v2");
    expect(container.textContent).toContain("v1");
    // Diff against latest shows removed v2 line and added v3 line
    const diffEl = container.querySelector('[aria-label="ファイルの差分"]');
    expect(diffEl).not.toBeNull();
    expect(diffEl?.textContent).toContain("line 2 v2");
    expect(diffEl?.textContent).toContain("line 2 v3");

    // Switch to "直前の版との差分"
    const prevTab = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("直前の版との差分"),
    );
    expect(prevTab).toBeTruthy();
    await act(async () => {
      prevTab!.click();
    });
    await flush();
    await flush();
    expect(container.querySelector('[aria-label="ファイルの差分"]')?.textContent).toContain(
      "line 2 v1",
    );

    // Switch to "この版の内容"
    const previewTab = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("この版の内容"),
    );
    await act(async () => {
      previewTab!.click();
    });
    await flush();
    expect(container.querySelector('[aria-label="バージョンのテキスト内容"]')?.textContent).toBe(
      "line 1\nline 2 v2",
    );

    // Click restore button for v2
    const restoreBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("v2 に戻す"),
    );
    expect(restoreBtn).toBeTruthy();
    await act(async () => {
      restoreBtn!.click();
    });
    await flush();

    expect(restoreSpy).toHaveBeenCalledWith(10, 202);
    expect(onRestored).toHaveBeenCalledWith(restoredDetail, 2);
    expect(onClose).toHaveBeenCalled();
  });

  it("shows unavailable message for non-text binary files while keeping download link", async () => {
    const binFile: StoredFile = {
      ...baseFile,
      original_filename: "image.png",
      content_type: "image/png",
      is_text: false,
      version_count: 1,
      current_version: 2,
    };
    vi.spyOn(api, "listFileVersions").mockResolvedValue([
      {
        ...mockVersions[1],
        original_filename: "image.png",
        content_type: "image/png",
        is_text: false,
      },
    ]);
    vi.spyOn(api, "getFileText").mockResolvedValue({
      is_text: false,
      content: null,
      reason: "テキスト系ファイルではないため差分表示に対応していません。",
      file_size: 1024,
      content_type: "image/png",
    });
    vi.spyOn(api, "getFileVersionText").mockResolvedValue({
      is_text: false,
      content: null,
      reason: "テキスト系ファイルではないため差分表示に対応していません。",
      file_size: 900,
      content_type: "image/png",
    });

    await act(async () => {
      root.render(
        <FileVersionHistoryModal
          file={binFile}
          onClose={() => {}}
          onRestored={async () => {}}
        />,
      );
    });
    await flush();
    await flush();

    expect(container.textContent).toContain(
      "テキスト系ファイルではないため差分表示に対応していません。",
    );
    const dlLink = container.querySelector('a[href="/api/v1/files/10/versions/201/download"]');
    expect(dlLink).not.toBeNull();
  });
});
