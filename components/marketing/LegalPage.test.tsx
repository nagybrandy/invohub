// components/marketing/LegalPage.test.tsx
// The draft badge shows only while the provider details are incomplete.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";

let mockDraft = true;
jest.mock("@/lib/legal-content", () => ({
  getLegalDocument: () => ({
    title: "Impresszum",
    updated: "x",
    draft: mockDraft,
    sections: [{ heading: "A szolgáltató adatai", body: "Cégnév: Példa Kft." }],
  }),
}));
jest.mock("expo-router", () => ({ router: { replace: jest.fn() } }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "hu" } }),
}));
jest.mock("@/components/marketing/PublicPage", () => ({
  PublicPage: ({ children }: { children: React.ReactNode }) => {
    const { View } = require("react-native");
    return <View>{children}</View>;
  },
  proseStyles: { column: "", h1: "", h2: "", body: "", meta: "" },
}));
jest.mock("@/lib/theme/icon-colors", () => ({ useIconColors: () => ({ primary: "#00f" }) }));
jest.mock("lucide-react-native", () => ({ ArrowLeft: () => null }));
for (const m of ["box", "heading", "hstack", "pressable", "text", "vstack"]) {
  jest.mock(`@/components/ui/${m}`, () => require("@/__tests__/mocks/gluestack-ui"));
}

import { LegalPage } from "@/components/marketing/LegalPage";

function render() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<LegalPage documentId="imprint" />);
  });
  return tree;
}
const badges = (t: TestRenderer.ReactTestRenderer) =>
  t.root.findAll((n) => n.props?.testID === "legal-draft-badge");

describe("LegalPage", () => {
  it("shows the draft badge while the document is a draft", () => {
    mockDraft = true;
    expect(badges(render()).length).toBeGreaterThan(0);
  });

  it("hides the draft badge once the document is final", () => {
    mockDraft = false;
    const tree = render();
    expect(badges(tree)).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).toContain("Példa Kft.");
  });
});
