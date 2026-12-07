import { buildSystemPrompt } from "@/lib/assistant/prompt";

// Owner, 2026-12-07: "make an invoice for Nagy Bendegúz" took 8 rounds. The
// prompt must make the model call the draft tool at once, ask everything that
// is missing together, and not detour through a separate partner step.
describe("system prompt: fast invoice drafting", () => {
  const prompt = buildSystemPrompt(new Date("2026-12-07T00:00:00Z"));

  it("asks for all missing facts in one message, not one at a time", () => {
    expect(prompt).toMatch(/needs_info, ask for ALL the missing facts in ONE short message/);
    expect(prompt).not.toMatch(/ONE short question about the first missing item/);
  });

  it("calls create_invoice_draft on the first turn instead of a prose questionnaire", () => {
    expect(prompt).toMatch(/call create_invoice_draft right away/);
  });

  it("does not ask for values that have defaults", () => {
    expect(prompt).toMatch(/Do not ask for the issue date, currency or payment method/);
  });

  it("handles a private-person buyer inline, without a partner-create detour", () => {
    expect(prompt).toMatch(/clientType private_person/);
    expect(prompt).toMatch(/Do not prepare a new partner just to make an invoice/);
  });

  it("still never invents facts", () => {
    expect(prompt).toMatch(/Never invent amounts, items, VAT rates, tax numbers/);
  });
});
