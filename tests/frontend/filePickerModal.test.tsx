import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FilePickerField, FilePickerModal } from "../../src/frontend/src/components/FilePickerModal";
import type { FileFolder, StoredFile } from "../../src/frontend/src/types/api";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const folders: FileFolder[] = [
  { id: 1, parent_id: null, name: "設計書", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  { id: 2, parent_id: 1, name: "API", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  { id: 3, parent_id: null, name: "議事録", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
];

const files: StoredFile[] = [
  {
    id: 101,
    folder_id: null,
    sha256_hash: "1".repeat(64),
    original_filename: "readme.md",
    description: "トップ直下メモ",
    content_type: "text/markdown",
    file_size: 1024,
    reference_count: 0,
    created_at: "2026-12-01T00:00:00Z",
  },
  {
    id: 102,
    folder_id: 1,
    sha256_hash: "2".repeat(64),
    original_filename: "overview.pdf",
    description: "システム概要",
    content_type: "application/pdf",
    file_size: 20480,
    reference_count: 1,
    created_at: "2026-12-02T00:00:00Z",
  },
  {
    id: 103,
    folder_id: 2,
    sha256_hash: "3".repeat(64),
    original_filename: "openapi.yaml",
    description: "REST API 仕様",
    content_type: "text/yaml",
    file_size: 4096,
    reference_count: 2,
    created_at: "2026-12-03T00:00:00Z",
  },
  {
    id: 104,
    folder_id: 3,
    sha256_hash: "4".repeat(64),
    original_filename: "kickoff-api.txt",
    description: "初回ミーティング議事録",
    content_type: "text/plain",
    file_size: 512,
    reference_count: 0,
    created_at: "2026-12-04T00:00:00Z",
  },
];

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("FilePickerModal & FilePickerField", () => {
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

  it("navigates folder hierarchy via subfolders/breadcrumbs and selects a file", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();

    act(() => {
      root.render(
        <FilePickerModal
          open
          files={files}
          folders={folders}
          selectedFileId={null}
          onSelect={onSelect}
          onClose={onClose}
        />,
      );
    });

    // Root shows root file and top-level subfolders
    const listSection = container.querySelector('section[aria-label="ファイル一覧"]')!;
    expect(listSection.textContent).toContain("readme.md");
    expect(listSection.textContent).toContain("設計書");
    expect(listSection.textContent).not.toContain("openapi.yaml");

    // Click "設計書" subfolder in right pane
    const specBtn = Array.from(listSection.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("設計書"),
    )!;
    act(() => {
      specBtn.click();
    });

    expect(listSection.textContent).toContain("overview.pdf");
    expect(listSection.textContent).toContain("API");

    // Click "API" subfolder
    const apiBtn = Array.from(listSection.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("API"),
    )!;
    act(() => {
      apiBtn.click();
    });

    expect(listSection.textContent).toContain("openapi.yaml");

    // Click file row, then confirm button
    const fileBtn = Array.from(listSection.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("openapi.yaml"),
    )!;
    act(() => {
      fileBtn.click();
    });

    expect(container.textContent).toContain("設計書 / API / openapi.yaml");

    const confirmBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "このファイルを選択",
    )!;
    expect(confirmBtn.disabled).toBe(false);

    act(() => {
      confirmBtn.click();
    });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(files[2]);
  });

  it("supports parent folder navigation via up button and breadcrumbs", () => {
    act(() => {
      root.render(
        <FilePickerModal
          open
          files={files}
          folders={folders}
          selectedFileId={103}
          onSelect={vi.fn()}
          onClose={vi.fn()}
        />,
      );
    });

    // Opens directly inside selected file's folder ("設計書 > API")
    const breadcrumb = container.querySelector('nav[aria-label="フォルダ階層"]')!;
    expect(breadcrumb.textContent).toContain("設計書");
    expect(breadcrumb.textContent).toContain("API");

    // Click up button -> moves to "設計書"
    const upBtn = container.querySelector<HTMLButtonElement>('button[aria-label="上のフォルダへ"]')!;
    expect(upBtn.disabled).toBe(false);
    act(() => {
      upBtn.click();
    });

    const listSection = container.querySelector('section[aria-label="ファイル一覧"]')!;
    expect(listSection.textContent).toContain("overview.pdf");

    // Click "ルート" breadcrumb -> moves to root
    const rootCrumb = Array.from(breadcrumb.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "ルート",
    )!;
    act(() => {
      rootCrumb.click();
    });
    expect(listSection.textContent).toContain("readme.md");
  });

  it("searches across all folders by default and supports scoping to current folder", () => {
    const onSelect = vi.fn();

    act(() => {
      root.render(
        <FilePickerModal
          open
          files={files}
          folders={folders}
          selectedFileId={102}
          onSelect={onSelect}
          onClose={vi.fn()}
        />,
      );
    });

    const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="ファイルを検索"]')!;
    act(() => {
      setInputValue(searchInput, "api");
    });

    const listSection = container.querySelector('section[aria-label="ファイル一覧"]')!;
    // Both "openapi.yaml" (設計書 / API) and "kickoff-api.txt" (議事録) match globally
    expect(listSection.textContent).toContain("openapi.yaml");
    expect(listSection.textContent).toContain("kickoff-api.txt");
    expect(listSection.textContent).toContain("設計書 / API");
    expect(listSection.textContent).toContain("議事録");

    // Scope to current folder ("設計書") -> only openapi.yaml remains
    const scopeCheckbox = listSection.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    act(() => {
      scopeCheckbox.click();
    });
    expect(listSection.textContent).toContain("openapi.yaml");
    expect(listSection.textContent).not.toContain("kickoff-api.txt");

    // Double-click selects immediately
    const fileBtn = Array.from(listSection.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("openapi.yaml"),
    )!;
    act(() => {
      fileBtn.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(onSelect).toHaveBeenCalledWith(files[2]);
  });

  it("renders FilePickerField with folder path after selection and allows clearing", () => {
    const onOpenPicker = vi.fn();

    function Wrapper() {
      const [fileId, setFileId] = useState("");
      return (
        <FilePickerField
          files={files}
          folders={folders}
          selectedFileId={fileId}
          onChange={setFileId}
          onOpenPicker={onOpenPicker}
        />
      );
    }

    act(() => {
      root.render(<Wrapper />);
    });

    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="既存ファイル選択"]')!;
    act(() => {
      trigger.click();
    });
    expect(onOpenPicker).toHaveBeenCalledTimes(1);

    // Search and double-click openapi.yaml
    const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="ファイルを検索"]')!;
    act(() => {
      setInputValue(searchInput, "openapi");
    });
    const listSection = container.querySelector('section[aria-label="ファイル一覧"]')!;
    const fileBtn = Array.from(listSection.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("openapi.yaml"),
    )!;
    act(() => {
      fileBtn.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });

    // Dialog closes and field shows filename + folder path
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain("openapi.yaml");
    expect(container.textContent).toContain("設計書 / API");

    // Clear selection
    const clearBtn = container.querySelector<HTMLButtonElement>('button[aria-label="選択をクリア"]')!;
    act(() => {
      clearBtn.click();
    });
    expect(container.textContent).toContain("フォルダからファイルを選択...");
  });
});
