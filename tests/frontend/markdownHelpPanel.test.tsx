// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MarkdownHelpPanel,
  type MarkdownHelpTab,
} from "../../src/frontend/src/components/MarkdownHelpPanel";

vi.mock("../../src/frontend/src/utils/clipboard", () => ({
  copyTextToClipboard: vi.fn().mockResolvedValue(true),
}));

import { copyTextToClipboard } from "../../src/frontend/src/utils/clipboard";

describe("MarkdownHelpPanel", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders as a non-modal aside panel with shortcuts tab content and close button", () => {
    const onSelectTab = vi.fn();
    const onClose = vi.fn();

    act(() => {
      root.render(
        <MarkdownHelpPanel
          activeTab="shortcuts"
          onSelectTab={onSelectTab}
          onClose={onClose}
        />,
      );
    });

    const aside = container.querySelector("aside");
    expect(aside).not.toBeNull();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain("ショートカット");
    expect(container.textContent).toContain("記法ヘルプ");
    expect(container.textContent).toContain("**text**");
    expect(container.textContent).toContain("~~text~~");
    expect(container.textContent).toContain("[text](url)");

    const closeBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="ヘルプを閉じる"]',
    );
    expect(closeBtn).not.toBeNull();
    act(() => {
      closeBtn!.click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("switches between shortcuts tab and syntax help tab", () => {
    let activeTab: MarkdownHelpTab = "shortcuts";
    const renderPanel = () => {
      act(() => {
        root.render(
          <MarkdownHelpPanel
            activeTab={activeTab}
            onSelectTab={(next) => {
              activeTab = next;
              renderPanel();
            }}
            onClose={() => {}}
          />,
        );
      });
    };

    renderPanel();

    const syntaxTab = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(
      (btn) => btn.textContent?.includes("記法ヘルプ"),
    );
    expect(syntaxTab).toBeDefined();
    act(() => {
      syntaxTab!.click();
    });

    expect(activeTab).toBe("syntax");
    expect(container.textContent).toContain("GitHub");
    expect(container.textContent).toContain("GitLab");
    expect(container.textContent).toContain("MkDocs");
    expect(container.textContent).toContain("Docusaurus");
    expect(container.textContent).toContain("> [!NOTE]");
    expect(container.textContent).toContain("```mermaid");
    expect(container.textContent).toContain('!!! note "タイトル"');
    expect(container.textContent).toContain(":::tip");
  });

  it("filters syntax examples by platform and copies snippet to clipboard", async () => {
    act(() => {
      root.render(
        <MarkdownHelpPanel
          activeTab="syntax"
          onSelectTab={() => {}}
          onClose={() => {}}
        />,
      );
    });

    const mkdocsFilter = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (btn) => btn.textContent?.trim() === "MkDocs",
    );
    expect(mkdocsFilter).toBeDefined();
    act(() => {
      mkdocsFilter!.click();
    });

    expect(container.textContent).toContain('!!! note "タイトル"');
    expect(container.textContent).toContain('??? tip "クリックで展開"');
    expect(container.textContent).not.toContain("> [!NOTE]");

    const copyBtn = container.querySelector<HTMLButtonElement>('button[aria-label*="コピー"]');
    expect(copyBtn).not.toBeNull();
    await act(async () => {
      copyBtn!.click();
    });
    expect(copyTextToClipboard).toHaveBeenCalledTimes(1);
    expect(vi.mocked(copyTextToClipboard).mock.calls[0][0]).toContain("!!! note");
  });
});
