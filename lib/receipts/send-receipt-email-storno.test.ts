// A sztornó receipt e-mail is clearly titled as a cancelling receipt and
// names the receipt it cancels.
import { sendReceiptEmail } from "@/lib/receipts/send-receipt-email";

jest.mock("@/lib/receipts/service", () => ({ getReceiptById: jest.fn() }));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn() }));
jest.mock("@/lib/email/send", () => ({ sendEmail: jest.fn() }));
jest.mock("@/lib/email/sender", () => ({ resolveSenderIdentity: jest.fn() }));

const { getReceiptById } = require("@/lib/receipts/service");
const { getCompanyByUserId } = require("@/lib/companies/service");
const { sendEmail } = require("@/lib/email/send");
const { resolveSenderIdentity } = require("@/lib/email/sender");

const common = {
  userId: "u1",
  currency: "HUF",
  paymentMethod: "cash",
  qrToken: "t",
  qrUrl: "https://invohub.app/receipts/view?token=t",
  navSubmitted: false,
  lineItems: [],
  issuedAt: "2026-12-03T10:00:00.000Z",
  createdAt: "2026-12-03T10:00:00.000Z",
  updatedAt: "2026-12-03T10:00:00.000Z",
  cancelledAt: null,
  cancelledByReceiptId: null,
};

describe("sendReceiptEmail — sztornó receipt", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resolveSenderIdentity.mockResolvedValue({ fromName: "InvoHub", replyTo: undefined });
    getCompanyByUserId.mockResolvedValue({ name: "Acme Kft." });
    sendEmail.mockResolvedValue({ ok: true });
  });

  it("titles the mail as a cancelling receipt and references the original's number", async () => {
    getReceiptById.mockImplementation(async (_u: string, id: string) =>
      id === "r2"
        ? { ...common, id: "r2", receiptNumber: "NYG-2026-002", totalAmount: -5000, stornoOfReceiptId: "r1" }
        : { ...common, id: "r1", receiptNumber: "NYG-2026-001", totalAmount: 5000, stornoOfReceiptId: null }
    );

    const result = await sendReceiptEmail("u1", "r2", "a@b.hu");

    expect(result.ok).toBe(true);
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.subject).toContain("Sztornó nyugta");
    expect(mail.subject).toContain("NYG-2026-002");
    expect(mail.html).toContain("Sztornó nyugta");
    expect(mail.html).toContain("NYG-2026-001");
  });

  it("keeps the plain 'Nyugta' wording for a normal receipt", async () => {
    getReceiptById.mockResolvedValue({
      ...common, id: "r1", receiptNumber: "NYG-2026-001", totalAmount: 5000, stornoOfReceiptId: null,
    });
    await sendReceiptEmail("u1", "r1", "a@b.hu");
    expect(sendEmail.mock.calls[0][0].subject).not.toContain("Sztornó");
  });
});
