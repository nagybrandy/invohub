// lib/account/data-export.test.ts
import { getTableName, is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";

type Row = Record<string, unknown>;
type Pred =
  | { op: "eq"; col: string; val: unknown }
  | { op: "in"; col: string; vals: unknown[] }
  | { op: "or"; preds: Pred[] };

const mockTables: Record<string, Row[]> = {};

const mockCamel = (snake: string) => snake.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
function mockMatches(row: Row, p: Pred): boolean {
  if (p.op === "eq") return row[mockCamel(p.col)] === p.val;
  if (p.op === "in") return p.vals.includes(row[mockCamel(p.col)]);
  return p.preds.some((q) => mockMatches(row, q));
}

jest.mock("drizzle-orm", () => ({
  ...jest.requireActual("drizzle-orm"),
  eq: (col: { name: string }, val: unknown) => ({ op: "eq", col: col.name, val }),
  inArray: (col: { name: string }, vals: unknown[]) => ({ op: "in", col: col.name, vals }),
  or: (...preds: unknown[]) => ({ op: "or", preds }),
}));

jest.mock("@/db", () => {
  const { getTableName: nameOf } = jest.requireActual("drizzle-orm");
  return {
    db: {
      select: (fields?: Record<string, unknown>) => ({
        from: (table: never) => {
          const rows = () => mockTables[nameOf(table)] ?? [];
          const project = (list: Row[]) =>
            list.map((row) =>
              fields ? Object.fromEntries(Object.keys(fields).map((k) => [k, row[k]])) : { ...row }
            );
          return {
            where: (pred: Pred) => Promise.resolve(project(rows().filter((r) => mockMatches(r, pred)))),
            then: (resolve: (v: Row[]) => unknown) => resolve(project(rows())),
          };
        },
      }),
    },
  };
});

import * as schema from "@/db/schema";
import { buildAccountExport, exportFilename } from "@/lib/account/data-export";
import { ACCOUNT_EXPORT_DECISIONS } from "@/lib/account/export-decisions";

const schemaTables = Object.values(schema).filter((v): v is PgTable => is(v, PgTable));

describe("export decisions guard", () => {
  it("has an explicit include/exclude decision for every table in db/schema.ts", () => {
    const names = schemaTables.map((t) => getTableName(t)).sort();
    const decided = Object.keys(ACCOUNT_EXPORT_DECISIONS).sort();
    // Fails when a table is added (or removed/renamed) without deciding
    // whether it belongs in the personal data export.
    expect(decided).toEqual(names);
  });

  it("lists every user-scoped table (user_id style column or FK to user) as decided", () => {
    const userTable = getTableConfig(schema.user);
    const scoped = schemaTables.filter((t) => {
      const cfg = getTableConfig(t);
      return (
        cfg.name !== userTable.name &&
        (cfg.columns.some((c) => /user_id$/.test(c.name)) ||
          cfg.foreignKeys.some((fk) => getTableName(fk.reference().foreignTable) === "user"))
      );
    });
    expect(scoped.length).toBeGreaterThan(10);
    for (const t of scoped) expect(ACCOUNT_EXPORT_DECISIONS[getTableName(t)]).toBeDefined();
  });

  it("always omits the known secret columns and excludes credential tables", () => {
    const omitted = (name: string) => {
      const d = ACCOUNT_EXPORT_DECISIONS[name];
      return d?.decision === "include" ? (d.omit ?? []) : [];
    };
    expect(omitted("company")).toEqual(
      expect.arrayContaining(["navTechnicalUser", "navTechnicalPassword", "navXmlSignKey", "navXmlChangeKey"])
    );
    expect(omitted("api_key")).toEqual(expect.arrayContaining(["secretHash"]));
    expect(omitted("workspace_invite")).toEqual(["tokenHash"]);
    expect(ACCOUNT_EXPORT_DECISIONS.session.decision).toBe("exclude");
    expect(ACCOUNT_EXPORT_DECISIONS.account.decision).toBe("exclude");
  });

  it("omit entries are real property names of the drizzle table", () => {
    const byName = new Map(schemaTables.map((t) => [getTableName(t), t as unknown as Record<string, unknown>]));
    for (const [name, d] of Object.entries(ACCOUNT_EXPORT_DECISIONS)) {
      if (d.decision !== "include") continue;
      for (const key of d.omit ?? []) expect(byName.get(name)).toHaveProperty(key);
    }
  });
});

function seed() {
  for (const k of Object.keys(mockTables)) delete mockTables[k];
  mockTables.user = [
    { id: "u1", name: "Anna", email: "anna@example.com", createdAt: new Date("2026-01-02T00:00:00Z") },
    { id: "u2", name: "Bela", email: "bela@example.com", createdAt: new Date("2026-01-03T00:00:00Z") },
  ];
  mockTables.company = [
    {
      id: "c1", userId: "u1", name: "Anna EV", navTechnicalUser: "tech-anna",
      navTechnicalPassword: "gcm2:secret", navXmlSignKey: "sign-secret", navXmlChangeKey: "change-secret",
    },
    { id: "c2", userId: "u2", name: "Bela EV", navTechnicalUser: "tech-bela" },
  ];
  mockTables.client = [
    { id: "cl1", userId: "u1", name: "Acme" },
    { id: "cl2", userId: "u2", name: "Other" },
  ];
  mockTables.invoice = [
    { id: "i1", userId: "u1", status: "draft", invoiceNumber: null },
    { id: "i2", userId: "u1", status: "sent", invoiceNumber: "INV-1", originalInvoiceId: "i1" },
    { id: "i3", userId: "u2", status: "sent", invoiceNumber: "INV-9" },
  ];
  mockTables.invoice_line_item = [
    { id: "l2", invoiceId: "i2", description: "B", sortOrder: 1 },
    { id: "l1", invoiceId: "i2", description: "A", sortOrder: 0 },
    { id: "l3", invoiceId: "i3", description: "zzother" },
  ];
  mockTables.nav_submission = [
    { id: "n1", invoiceId: "i2", status: "done" },
    { id: "n3", invoiceId: "i3", status: "done" },
  ];
  mockTables.receipt = [{ id: "r1", userId: "u1", receiptNumber: "NY-1" }, { id: "r2", userId: "u2", receiptNumber: "NY-2" }];
  mockTables.receipt_line_item = [{ id: "rl1", receiptId: "r1" }, { id: "rl2", receiptId: "r2" }];
  mockTables.email_template = [{ id: "e1", userId: "u1", type: "invoice" }, { id: "e2", userId: "u2", type: "invoice" }];
  mockTables.api_key = [
    { id: "k1", userId: "u1", name: "shop", publicKey: "ih_pk_x", secretHash: "HASH", enabled: true },
  ];
  mockTables.workspace_invite = [{ id: "w1", accountUserId: "u1", email: "x@y.z", tokenHash: "TOKENHASH" }];
  mockTables.workspace_access = [
    { id: "a1", accountUserId: "u1", granteeUserId: "u2", role: "viewer" },
    { id: "a2", accountUserId: "u2", granteeUserId: "u2", role: "owner" },
  ];
  mockTables.assistant_conversation = [{ id: "ac1", userId: "u1" }, { id: "ac2", userId: "u2" }];
  mockTables.assistant_message = [{ id: "am1", conversationId: "ac1", content: "hi" }, { id: "am2", conversationId: "ac2", content: "no" }];
  mockTables.assistant_attachment = [{ id: "at1", userId: "u1", mime: "image/png", dataUri: "data:BIGBLOB" }];
  mockTables.session = [{ id: "s1", userId: "u1", token: "SESSIONTOKEN" }];
  mockTables.account = [{ id: "ac", userId: "u1", password: "PWHASH", accessToken: "OAUTH" }];
  mockTables.subscription = [{ id: "sub1", userId: "u1", plan: "pro" }];
}

describe("buildAccountExport", () => {
  beforeEach(seed);
  const NOW = new Date("2026-12-06T10:00:00Z");

  it("returns null for an unknown user", async () => {
    await expect(buildAccountExport("nobody", NOW)).resolves.toBeNull();
  });

  it("carries the format fields and the profile", async () => {
    const out = (await buildAccountExport("u1", NOW))!;
    expect(out.schemaVersion).toBe(1);
    expect(out.exportedAt).toBe("2026-12-06T10:00:00.000Z");
    expect(typeof out.readme).toBe("string");
    expect(out.readme.length).toBeGreaterThan(20);
    expect(out.profile).toMatchObject({ id: "u1", name: "Anna", email: "anna@example.com" });
  });

  it("includes only the caller's own rows, never another user's", async () => {
    const out = (await buildAccountExport("u1", NOW))!;
    const json = JSON.stringify(out);
    expect((out.companies as Row[]).map((r) => r.id)).toEqual(["c1"]);
    expect((out.clients as Row[]).map((r) => r.id)).toEqual(["cl1"]);
    expect((out.invoices as Row[]).map((r) => r.id)).toEqual(["i1", "i2"]);
    expect((out.receipts as Row[]).map((r) => r.id)).toEqual(["r1"]);
    expect((out.emailTemplates as Row[]).map((r) => r.id)).toEqual(["e1"]);
    for (const leaked of ["Bela", "bela@example.com", "INV-9", "NY-2", "Other", "zzother", "tech-bela", '"no"']) {
      expect(json).not.toContain(leaked);
    }
  });

  it("nests line items (ordered) and NAV submissions under invoices; drafts and storno included", async () => {
    const out = (await buildAccountExport("u1", NOW))!;
    const invoices = out.invoices as Array<Row & { lineItems: Row[]; navSubmissions: Row[] }>;
    expect(invoices.map((i) => i.status)).toEqual(["draft", "sent"]);
    expect(invoices[1].originalInvoiceId).toBe("i1");
    expect(invoices[1].lineItems.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(invoices[1].navSubmissions.map((n) => n.id)).toEqual(["n1"]);
    expect((out.receipts as Array<{ lineItems: Row[] }>)[0].lineItems.map((l) => l.id)).toEqual(["rl1"]);
    expect((out.assistantConversations as Array<{ messages: Row[] }>)[0].messages.map((m) => m.id)).toEqual(["am1"]);
  });

  it("includes workspace grants on or held by the person", async () => {
    const out = (await buildAccountExport("u1", NOW))!;
    expect((out.workspaceAccess as Row[]).map((r) => r.id)).toEqual(["a1"]);
  });

  it("never contains secrets", async () => {
    const out = (await buildAccountExport("u1", NOW))!;
    const json = JSON.stringify(out);
    for (const secret of [
      "tech-anna", "gcm2:secret", "sign-secret", "change-secret",
      "HASH", "ih_pk_x", "TOKENHASH", "SESSIONTOKEN", "PWHASH", "OAUTH", "BIGBLOB",
    ]) {
      expect(json).not.toContain(secret);
    }
    const [company] = out.companies as Row[];
    for (const key of ["navTechnicalUser", "navTechnicalPassword", "navXmlSignKey", "navXmlChangeKey"]) {
      expect(company).not.toHaveProperty(key);
    }
    expect((out.apiKeys as Row[])[0]).toMatchObject({ name: "shop", enabled: true });
    expect(out.subscription).toMatchObject({ plan: "pro" });
  });

  it("names the file by UTC date", () => {
    expect(exportFilename(NOW)).toBe("invohub-export-2026-12-06.json");
  });
});
