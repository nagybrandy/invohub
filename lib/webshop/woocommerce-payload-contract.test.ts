// Contract test: payloads produced by the WooCommerce plugin's PHP PayloadBuilder
// (integrations/woocommerce/tests/fixtures/payloads, regenerated with
// `php integrations/woocommerce/tests/generate-fixtures.php`) must pass the
// server's request validator, so the PHP and TS sides cannot drift.
import { readdirSync, readFileSync } from "fs";
import path from "path";

import { validateWebshopOrder } from "@/lib/webshop/order-schema";
import { validateRefund } from "@/lib/webshop/refund";

const DIR = path.join(process.cwd(), "integrations/woocommerce/tests/fixtures/payloads");
const files = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();

describe("WooCommerce plugin payload contract", () => {
  it("ships a meaningful fixture set", () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
  });

  it.each(files)("%s validates against validateWebshopOrder", (file) => {
    const body = JSON.parse(readFileSync(path.join(DIR, file), "utf8"));
    const result = validateWebshopOrder(body);
    expect(result).toMatchObject({ ok: true });
  });

  it("keeps the semantic fields the server relies on", () => {
    const read = (n: string) => JSON.parse(readFileSync(path.join(DIR, `${n}.json`), "utf8"));
    expect(read("test-mode").mode).toBe("test");
    expect(read("hu-b2c-gross").mode).toBe("live");
    const multi = validateWebshopOrder(read("multi-rate-null"));
    if (!multi.ok) throw new Error("unreachable");
    expect(multi.order.lines[0].taxRatePercent).toBeNull();
    const b2b = validateWebshopOrder(read("b2b-taxnumber"));
    if (!b2b.ok) throw new Error("unreachable");
    expect(b2b.order.buyer).toMatchObject({ isCompany: true, taxNumber: "12345676-2-41" });
    const neg = validateWebshopOrder(read("negative-fee"));
    if (!neg.ok) throw new Error("unreachable");
    expect(neg.order.lines[1]).toMatchObject({ type: "fee", netTotal: -100, taxTotal: -27 });
    const eu = validateWebshopOrder(read("eu-consumer-missing-billing"));
    if (!eu.ok) throw new Error("unreachable");
    expect(eu.order.buyer.euVatNumber).toBe("ATU12345678");
  });
});

describe("WooCommerce plugin refund payload contract", () => {
  const RDIR = path.join(process.cwd(), "integrations/woocommerce/tests/fixtures/refund");
  const rfiles = readdirSync(RDIR).filter((f) => f.endsWith(".json")).sort();

  it("ships refund fixtures", () => {
    expect(rfiles.length).toBeGreaterThanOrEqual(3);
  });

  it.each(rfiles)("%s validates against validateRefund", (file) => {
    const body = JSON.parse(readFileSync(path.join(RDIR, file), "utf8"));
    expect(validateRefund(body)).toMatchObject({ ok: true });
  });
});
