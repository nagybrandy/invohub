// lib/email/templates/render.test.ts
import { renderEmailBodies, renderTemplate } from "@/lib/email/templates/render";
import { DEFAULT_EMAIL_TEMPLATES } from "@/lib/email/templates/defaults";
import { SAMPLE_VARIABLES } from "@/lib/email/templates/editor";

describe("renderTemplate", () => {
  it("substitutes variables", () => {
    const result = renderTemplate(
      "Hello {{clientName}}, invoice {{invoiceNumber}} for {{total}}",
      {
        clientName: "Acme",
        invoiceNumber: "INV-001",
        total: "€127.00",
      }
    );
    expect(result).toBe("Hello Acme, invoice INV-001 for €127.00");
  });

  it("replaces missing variables with empty string", () => {
    expect(renderTemplate("Due: {{dueDate}}", {})).toBe("Due: ");
  });

  it("handles repeated placeholders", () => {
    expect(
      renderTemplate("{{invoiceNumber}} / {{invoiceNumber}}", {
        invoiceNumber: "X",
      })
    ).toBe("X / X");
  });

  it("preserves Hungarian characters (Számla, ő/ű) unmangled — no encoding corruption", () => {
    const result = renderTemplate("Számla {{invoiceNumber}} — {{companyName}}, {{clientName}}", {
      invoiceNumber: "INV-2026-042",
      companyName: "Nagy Ünőke Kft.",
      clientName: "Fűszer Üzletház Zrt.",
    });
    expect(result).toBe("Számla INV-2026-042 — Nagy Ünőke Kft., Fűszer Üzletház Zrt.");
    // Explicit codepoint checks — catch silent mojibake (e.g. UTF-8 bytes
    // reinterpreted as Latin-1/1252) that a plain string-equality assert
    // could still pass if both sides were corrupted identically.
    expect(result).toContain("á"); // Számla
    expect(result).toContain("ő"); // Ünőke
    expect(result).toContain("ű"); // Fűszer
    expect(result.codePointAt(result.indexOf("ő"))).toBe(0x151);
    expect(result.codePointAt(result.indexOf("ű"))).toBe(0x171);
  });
});

describe("renderEmailBodies (payment link)", () => {
  const vars = { clientName: "Acme", invoiceNumber: "INV-1", paymentLink: "" };
  const link = '<a href="{{paymentLink}}">Pay now</a>';

  it("drops a link-only paragraph and the text line when there is no payment link", () => {
    const out = renderEmailBodies(
      { bodyHtml: `<p>Hi {{clientName}}</p><p>${link}</p>`, bodyText: "Hi {{clientName}}\nPay: {{paymentLink}}\nBye" },
      vars
    );
    expect(out.html).toBe("<p>Hi Acme</p>");
    expect(out.text).toBe("Hi Acme\nBye");
  });

  it("drops a link in the middle of a sentence but keeps the sentence", () => {
    const out = renderEmailBodies({ bodyHtml: `<p>Please ${link} today, {{clientName}}.</p>` }, vars);
    expect(out.html).toBe("<p>Please  today, Acme.</p>");
    expect(out.html).not.toContain("<a");
  });

  it("drops the link when it appears twice, keeping unrelated paragraphs and other links", () => {
    const out = renderEmailBodies(
      { bodyHtml: `<p>${link}</p><p>Text ${link}</p><p><a href="https://x.hu">Site</a></p>` },
      vars
    );
    expect(out.html).toBe('<p>Text </p><p><a href="https://x.hu">Site</a></p>');
  });

  it("leaves everything unchanged when there is a payment link", () => {
    const out = renderEmailBodies(
      { bodyHtml: `<p>${link}</p>`, bodyText: "Pay: {{paymentLink}}" },
      { ...vars, paymentLink: "https://pay/1" }
    );
    expect(out.html).toBe('<p><a href="https://pay/1">Pay now</a></p>');
    expect(out.text).toBe("Pay: https://pay/1");
  });

  it("falls back to the html as text when there is no bodyText", () => {
    expect(renderEmailBodies({ bodyHtml: "<p>{{clientName}}</p>" }, vars).text).toBe("<p>Acme</p>");
  });

  it("the default invoice mail has no dead link or empty paragraph without a payment link", () => {
    const out = renderEmailBodies(DEFAULT_EMAIL_TEMPLATES[0]!, SAMPLE_VARIABLES);
    expect(out.html).not.toContain("<a");
    expect(out.html).not.toContain("<p></p>");
    expect(out.text).not.toContain("Pay:");
  });
});

describe("SAMPLE_VARIABLES mirror what the senders pass", () => {
  it("dueDate is the stored ISO date, like invoice.dueDate", () => {
    expect(SAMPLE_VARIABLES.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("paymentLink is empty, like the real sends (no payment page yet)", () => {
    expect(SAMPLE_VARIABLES.paymentLink).toBe("");
  });
});
