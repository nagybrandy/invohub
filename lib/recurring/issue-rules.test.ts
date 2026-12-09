import { FulfillmentDateRequiredError } from "@/lib/invoices/errors";
import { applyRecurringIssueRules } from "@/lib/recurring/issue-rules";
import { makeInvoice } from "@/__tests__/fixtures/invoices";

const TODAY = "2027-03-20";
const draft = (over = {}) =>
  makeInvoice({ status: "unpaid", issueDate: "2027-03-15", dueDate: "2027-03-23", fulfillmentDate: "2027-03-14", ...over });

describe("applyRecurringIssueRules", () => {
  it("refuses a recurring-origin draft without a fulfilment date (no issue-date fallback)", () => {
    for (const fulfillmentDate of [undefined, "", "   "]) {
      expect(() => applyRecurringIssueRules(draft({ fulfillmentDate }), TODAY)).toThrow(FulfillmentDateRequiredError);
    }
  });

  it("a stale issue date becomes today and the due date moves by the same number of days", () => {
    const out = applyRecurringIssueRules(draft(), TODAY);
    expect(out.issueDate).toBe("2027-03-20");
    expect(out.dueDate).toBe("2027-03-28"); // 8 days after the new issue date, like before
    expect(out.fulfillmentDate).toBe("2027-03-14"); // never touched
  });

  it("keeps a hand-edited payment term (due date moves by the same days, not reset)", () => {
    const out = applyRecurringIssueRules(draft({ dueDate: "2027-04-15" }), TODAY); // 31-day term
    expect(out.dueDate).toBe("2027-04-20");
  });

  it("does not touch an issue date of today or a future issue date typed by the user", () => {
    const today = applyRecurringIssueRules(draft({ issueDate: TODAY, dueDate: "2027-03-28" }), TODAY);
    expect(today).toMatchObject({ issueDate: TODAY, dueDate: "2027-03-28" });
    const future = applyRecurringIssueRules(draft({ issueDate: "2027-03-25", dueDate: "2027-04-02" }), TODAY);
    expect(future).toMatchObject({ issueDate: "2027-03-25", dueDate: "2027-04-02" });
  });

  it("does not mutate its input", () => {
    const input = draft();
    applyRecurringIssueRules(input, TODAY);
    expect(input.issueDate).toBe("2027-03-15");
  });
});
