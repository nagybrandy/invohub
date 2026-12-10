// __tests__/screens/settings/templates.test.tsx
// Beállítások → E-mail szerkesztő: the preview shows the template body with the
// placeholders filled, rendered by the same renderTemplate the sender uses.
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { DEFAULT_EMAIL_TEMPLATES } from "@/lib/email/templates/defaults";
import { SAMPLE_VARIABLES } from "@/lib/email/templates/editor";
import { renderTemplate } from "@/lib/email/templates/render";

const BODY = "<p>Kedves {{clientName}},</p><p>Számla: <strong>{{invoiceNumber}}</strong> – {{total}}</p>";
const mockTemplates = [
  { id: "t1", userId: "u", type: "invoice_notification", subject: "{{invoiceNumber}} – {{companyName}}", bodyHtml: BODY, createdAt: "", updatedAt: "" },
];

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock("lucide-react-native", () => {
  const { View } = require("react-native");
  return new Proxy({}, { get: () => View });
});
jest.mock("@/hooks/useEmailTemplates", () => ({
  useEmailTemplates: () => ({ templates: mockTemplates, loading: false, error: null, update: jest.fn() }),
}));
jest.mock("@/components/email/EmailBodyEditor", () => ({ EmailBodyEditor: () => null }));
jest.mock("@/components/email/EmailPreview", () => jest.requireActual("@/components/email/EmailPreview.web"));
jest.mock("@/components/settings/SettingsSheet", () => {
  const { View } = require("react-native");
  return { SettingsPage: ({ children }: { children: React.ReactNode }) => <View>{children}</View>, SettingsNote: () => null };
});
jest.mock("@/components/settings/SaveBar", () => ({ SaveBar: () => null }));
jest.mock("@/lib/ui/use-measured-width", () => ({
  useMeasuredWidth: () => ({ width: 1000, measured: true, onLayout: () => {} }),
}));

import EmailTemplatesScreen from "@/app/(app)/settings/templates";

describe("E-mail szerkesztő screen", () => {
  it("shows the template body, placeholders filled with sample data, in the preview", async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<EmailTemplatesScreen />);
    });
    const frames = tree.root.findAllByType("iframe" as never);
    expect(frames).toHaveLength(1);
    const srcDoc = frames[0]!.props.srcDoc as string;
    expect(srcDoc).toContain(renderTemplate(BODY, SAMPLE_VARIABLES));
    expect(srcDoc).toContain("Kedves Minta Kft.,");
    expect(srcDoc).not.toContain("{{");
  });

  it("every default template renders a non-empty body with no placeholder left", () => {
    for (const tpl of DEFAULT_EMAIL_TEMPLATES) {
      const out = renderTemplate(tpl.bodyHtml, SAMPLE_VARIABLES);
      expect(out.replace(/<[^>]+>/g, "").trim().length).toBeGreaterThan(0);
      expect(out).not.toContain("{{");
    }
  });
});
