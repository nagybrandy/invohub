import { buildSystemPrompt } from "@/lib/assistant/prompt";

// Owner, 2026-12-07: "make an invoice for Nagy Bendegúz" took 8 rounds. The
// prompt must make the model call the draft tool at once, ask everything that
// is missing together, and not detour through a separate partner step.
describe("system prompt: fast invoice drafting", () => {
  const prompt = buildSystemPrompt(new Date("2026-12-07T00:00:00Z"));

  it("tells the model a form is on screen: one short sentence, never the fields", () => {
    expect(prompt).toMatch(/needs_info with form:"shown", a form is on screen/);
    expect(prompt).toMatch(/Reply with ONE short sentence/);
    expect(prompt).toMatch(/Never list or ask for the fields in text/);
    expect(prompt).not.toMatch(/ask for ALL the missing facts in ONE short message/);
  });

  it("keeps the one-question rule for other tools' needs_info (no form)", () => {
    expect(prompt).toMatch(/without form:"shown".*ONE short question/);
  });

  it("calls create_invoice_draft at once, even with only the partner name", () => {
    expect(prompt).toMatch(/call create_invoice_draft at once with what they said, even if it is only the partner name/);
    expect(prompt).not.toMatch(/Do not write a questionnaire first/);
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

describe("system prompt: server events", () => {
  it("explains [event] lines are written by the server and the model continues the original request", () => {
    const prompt = buildSystemPrompt(new Date("2026-12-07T00:00:00Z"));
    expect(prompt).toMatch(/A line starting with \[event\] is written by the server/);
    expect(prompt).toMatch(/Continue the user's original request\. If nothing is left to do, answer with one short sentence\./);
  });
});

describe("system prompt: formatting", () => {
  it("allows only bold, bullets and numbered lists", () => {
    const prompt = buildSystemPrompt(new Date("2026-12-07T00:00:00Z"));
    expect(prompt).toMatch(/You may use \*\*bold\*\*, '- ' bullets and '1\.' lists\. No other markdown, no links, no tables\./);
  });
});
