import { parseFaqHtml } from "@/lib/assistant/knowledge/parse-faq";

const FIXTURE = `
<section id="faq-section-working-with-us"><header><h3 class="dc-faq-section__title">Working with us</h3></header>
<details
  class="dc-faq-item"
  id="faq-working-with-us--what-we-do"
  data-dc-faq-item
  data-dc-faq-section="working-with-us"
>
<summary class="dc-faq-item__summary">
<span class="dc-faq-item__question" data-dc-faq-question>What exactly does DigitalConto do?</span>
<span class="dc-faq-item__marker" aria-hidden="true"></span>
</summary><div class="dc-faq-item__answer"><p>We handle bookkeeping &amp; tax returns.</p><p>Fully remote.</p></div>
</details></section>
<section id="faq-section-taxes"><header><h3 class="dc-faq-section__title">Taxes and deadlines</h3></header>
<details class="dc-faq-item" id="faq-taxes--where-do-i-pay" data-dc-faq-item data-dc-faq-section="taxes">
<summary class="dc-faq-item__summary"><span class="dc-faq-item__question" data-dc-faq-question>Where do I pay?</span></summary>
<div class="dc-faq-item__answer"><div class="dc-faq__table-wrap"><table class="dc-faq__table"><thead><tr><th>Tax</th><th>Account</th></tr></thead><tbody><tr><td>NAV SZJA</td><td>1003-1</td></tr><tr><td>NAV TBJ</td><td>1003-2</td></tr></tbody></table></div><p>Always put your tax ID in the reference.</p><ul><li>One</li><li>Two&nbsp;items</li></ul></div>
</details></section>`;

const AT = "2026-12-05T12:00:00Z";

describe("parseFaqHtml", () => {
  it("extracts id, section, question, plain-text answer and url", () => {
    const [first] = parseFaqHtml(FIXTURE, "en", AT);
    expect(first).toEqual({
      id: "faq-working-with-us--what-we-do",
      lang: "en",
      section: { id: "working-with-us", title: "Working with us" },
      question: "What exactly does DigitalConto do?",
      answer: "We handle bookkeeping & tax returns.\nFully remote.",
      url: "https://digitalconto.hu/faq/#faq-working-with-us--what-we-do",
      fetched_at: AT,
    });
  });

  it("uses the Hungarian page url for hu", () => {
    const [first] = parseFaqHtml(FIXTURE, "hu", AT);
    expect(first.url).toBe("https://digitalconto.hu/hu/gyik/#faq-working-with-us--what-we-do");
  });

  it("flattens tables to 'label: value' lines and drops the header row; lists become lines", () => {
    const second = parseFaqHtml(FIXTURE, "en", AT)[1];
    expect(second.section.title).toBe("Taxes and deadlines");
    expect(second.answer).toBe("NAV SZJA: 1003-1\nNAV TBJ: 1003-2\nAlways put your tax ID in the reference.\nOne\nTwo items");
    expect(second.answer).not.toMatch(/<|&nbsp;/);
  });

  it("returns entries in page order", () => {
    expect(parseFaqHtml(FIXTURE, "en", AT).map((e) => e.id)).toEqual(["faq-working-with-us--what-we-do", "faq-taxes--where-do-i-pay"]);
  });

  it("ignores the featured copies of questions (ids prefixed featured-)", () => {
    const featured = `<details class="dc-faq-item dc-faq-item--featured" id="featured-faq-working-with-us--what-we-do" data-dc-faq-section="working-with-us"><summary><span data-dc-faq-question>Q?</span></summary><div class="dc-faq-item__answer"><p>A</p></div></details>`;
    const ids = parseFaqHtml(featured + FIXTURE, "en", AT).map((e) => e.id);
    expect(ids).toEqual(["faq-working-with-us--what-we-do", "faq-taxes--where-do-i-pay"]);
  });

  it("throws on markup without any FAQ item", () => {
    expect(() => parseFaqHtml("<html><body>nope</body></html>", "en", AT)).toThrow(/no FAQ items/i);
  });

  it("throws on an item without a question or answer", () => {
    const broken = `<h3 class="dc-faq-section__title">S</h3><details class="dc-faq-item" id="faq-s--x" data-dc-faq-section="s"><summary><span data-dc-faq-question></span></summary><div class="dc-faq-item__answer"></div></details>`;
    expect(() => parseFaqHtml(broken, "en", AT)).toThrow(/faq-s--x/);
  });
});
