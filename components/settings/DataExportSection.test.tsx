// components/settings/DataExportSection.test.tsx
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("@/lib/auth-url", () => ({ getAuthBaseUrl: () => "http://app.test" }));

const mockSaveDownload = jest.fn();
jest.mock("@/components/settings/save-download", () => ({
  saveDownload: (...args: unknown[]) => mockSaveDownload(...args),
}));

const mockUi = require("@/__tests__/mocks/gluestack-ui");
jest.mock("@/components/ui/box", () => mockUi);
jest.mock("@/components/ui/text", () => mockUi);
jest.mock("@/components/ui/button", () => {
  const { Pressable } = require("react-native");
  return {
    Button: ({ testID, children, onPress, disabled }: any) => (
      <Pressable testID={testID} onPress={onPress} disabled={disabled}>
        {children}
      </Pressable>
    ),
    ButtonText: mockUi.Text,
    ButtonSpinner: ({ testID }: any) => <mockUi.View testID={testID ?? "spinner"} />,
  };
});

const { DataExportSection } = require("@/components/settings/DataExportSection");

const fetchMock = jest.fn();

function okResponse() {
  return {
    ok: true,
    status: 200,
    headers: {
      get: (n: string) => (n === "Content-Disposition" ? 'attachment; filename="invohub-export-2026-12-06.json"' : null),
    },
    blob: async () => "BLOB",
  };
}

async function render() {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<DataExportSection />);
  });
  return tree;
}

const byTestId = (tree: TestRenderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((node) => node.props.testID === id && typeof node.type !== "string")[0];

async function pressDownload(tree: TestRenderer.ReactTestRenderer) {
  await act(async () => {
    await byTestId(tree, "data-export-download").props.onPress();
  });
}

describe("DataExportSection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (global as unknown as { fetch: jest.Mock }).fetch = fetchMock;
  });

  it("renders the download button", async () => {
    const tree = await render();
    expect(byTestId(tree, "data-export-download")).toBeDefined();
    expect(JSON.stringify(tree.toJSON())).toContain("settingsPages.data.download");
  });

  it("calls the export endpoint with the session cookie and saves the file", async () => {
    mockSaveDownload.mockReturnValue(true);
    fetchMock.mockResolvedValue(okResponse());
    const tree = await render();
    await pressDownload(tree);

    expect(fetchMock).toHaveBeenCalledWith("http://app.test/api/account/export", { credentials: "include" });
    expect(mockSaveDownload).toHaveBeenCalledWith("invohub-export-2026-12-06.json", "BLOB");
    expect(JSON.stringify(tree.toJSON())).toContain("settingsPages.data.done");
  });

  it("says the download is web-only where nothing can be saved (native)", async () => {
    mockSaveDownload.mockReturnValue(false);
    fetchMock.mockResolvedValue(okResponse());
    const tree = await render();
    await pressDownload(tree);
    expect(JSON.stringify(tree.toJSON())).toContain("settingsPages.data.webOnly");
  });

  it("shows a loading state while the request is pending", async () => {
    let resolve!: (v: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));
    mockSaveDownload.mockReturnValue(true);
    const tree = await render();
    let pending!: Promise<void>;
    await act(async () => {
      pending = byTestId(tree, "data-export-download").props.onPress();
    });
    expect(byTestId(tree, "data-export-download").props.disabled).toBe(true);
    expect(JSON.stringify(tree.toJSON())).toContain("settingsPages.data.preparing");
    await act(async () => {
      resolve(okResponse());
      await pending;
    });
    expect(byTestId(tree, "data-export-download").props.disabled).toBe(false);
  });

  it("shows the rate-limit message on 429", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, headers: { get: () => null } });
    const tree = await render();
    await pressDownload(tree);
    expect(JSON.stringify(tree.toJSON())).toContain("settingsPages.data.errors.rateLimited");
    expect(mockSaveDownload).not.toHaveBeenCalled();
  });

  it("shows a generic error on other failures and on network errors", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, headers: { get: () => null } });
    const tree = await render();
    await pressDownload(tree);
    expect(JSON.stringify(tree.toJSON())).toContain("settingsPages.data.errors.exportFailed");

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await pressDownload(tree);
    expect(JSON.stringify(tree.toJSON())).toContain("settingsPages.data.errors.exportFailed");
  });
});
