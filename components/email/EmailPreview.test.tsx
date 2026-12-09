// components/email/EmailPreview.test.tsx
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { EmailPreview } from "@/components/email/EmailPreview";

const BODY = "<p>Kedves {{clientName}},</p><p>Számla: <strong>{{invoiceNumber}}</strong></p>";

function texts() {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<EmailPreview subject="Számla {{invoiceNumber}}" bodyHtml={BODY} />);
  });
  return JSON.stringify(tree.toJSON());
}

describe("EmailPreview (native)", () => {
  it("shows the subject and the body text with the sample data filled in", () => {
    const out = texts();
    expect(out).toContain("Számla INV-2026-00012");
    expect(out).toContain("Kedves Minta Kft.,");
    expect(out).not.toContain("{{");
    expect(out).not.toContain("<p>");
  });
});
