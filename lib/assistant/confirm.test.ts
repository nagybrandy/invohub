jest.mock("@/db", () => ({ db: {} }));

import { confirmPendingAction, cancelPendingAction, type ConfirmDeps } from "@/lib/assistant/confirm";
import { computeContentHash } from "@/lib/assistant/pending";
import type { AssistantTool } from "@/lib/assistant/registry";

const NOW = new Date("2026-12-04T10:00:00Z");
const input = { id: "inv-1" };
const state = { status: "draft", updatedAt: "t1" };

function row(over: Record<string, unknown> = {}) {
  return {
    id: "p1",
    conversationId: "conv-1",
    userId: "acc-1",
    tool: "issue_invoice",
    input,
    contentHash: computeContentHash("issue_invoice", input, state),
    status: "pending",
    expiresAt: new Date(NOW.getTime() + 5 * 60_000),
    ...over,
  };
}

function setup(rowOver: Record<string, unknown> | null = {}, current: unknown = state) {
  const commit = jest.fn().mockResolvedValue({ ok: true, summary: { invoiceNumber: "2026-1" } });
  const tool = {
    name: "issue_invoice",
    level: "confirm",
    snapshot: jest.fn().mockResolvedValue(current),
    commit,
  } as unknown as AssistantTool<any>;
  const deps = {
    getPending: jest.fn().mockResolvedValue(rowOver === null ? null : row(rowOver)),
    claim: jest.fn().mockResolvedValue(true),
    setStatus: jest.fn().mockResolvedValue(undefined),
    logAction: jest.fn().mockResolvedValue(undefined),
    getTool: jest.fn().mockReturnValue(tool),
  } satisfies ConfirmDeps;
  return { commit, tool, deps };
}

const args = { userId: "acc-1", actorId: "me", pendingId: "p1", now: NOW };

describe("confirmPendingAction", () => {
  it("executes the tool's commit once, marks it confirmed and audits with the pending id", async () => {
    const { commit, deps } = setup();
    const out = await confirmPendingAction(args, deps);
    expect(out).toEqual({ ok: true, tool: "issue_invoice", result: { invoiceNumber: "2026-1" } });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(input, { userId: "acc-1", actorId: "me", conversationId: "conv-1" });
    expect(deps.claim).toHaveBeenCalledWith("p1", "acc-1", NOW);
    expect(deps.setStatus).toHaveBeenCalledWith("p1", "confirmed");
    expect(deps.logAction).toHaveBeenCalledWith(
      expect.objectContaining({ tool: "issue_invoice", level: "confirm", outcome: "ok", pendingActionId: "p1", userId: "acc-1" }),
    );
  });

  it("looks the action up scoped to the session account: another user's id is not found and nothing runs", async () => {
    const { commit, deps } = setup(null);
    const out = await confirmPendingAction({ ...args, userId: "acc-2" }, deps);
    expect(out).toMatchObject({ ok: false, code: "not_found" });
    expect(deps.getPending).toHaveBeenCalledWith("p1", "acc-2");
    expect(commit).not.toHaveBeenCalled();
    expect(deps.claim).not.toHaveBeenCalled();
  });

  it("a click on an action that already continued is also a replay, not a second run", async () => {
    const { commit, deps } = setup({ status: "continued" });
    expect(await confirmPendingAction(args, deps)).toMatchObject({ ok: true, replayed: true });
    expect(commit).not.toHaveBeenCalled();
  });

  it("rejects an expired action (and marks it expired) without running it", async () => {
    const { commit, deps } = setup({ expiresAt: new Date(NOW.getTime() - 1) });
    const out = await confirmPendingAction(args, deps);
    expect(out).toMatchObject({ ok: false, code: "expired" });
    expect(deps.setStatus).toHaveBeenCalledWith("p1", "expired");
    expect(commit).not.toHaveBeenCalled();
  });

  it("rejects with changed_since when the target changed after the card was shown", async () => {
    const { commit, deps } = setup({}, { status: "draft", updatedAt: "t2" });
    const out = await confirmPendingAction(args, deps);
    expect(out).toMatchObject({ ok: false, code: "changed_since" });
    expect(deps.setStatus).toHaveBeenCalledWith("p1", "cancelled");
    expect(commit).not.toHaveBeenCalled();
  });

  it("claims atomically BEFORE it reads the snapshot, so two clicks cannot both pass the hash check", async () => {
    const order: string[] = [];
    const { deps, tool } = setup();
    deps.claim.mockImplementation(async () => (order.push("claim"), true));
    (tool.snapshot as jest.Mock).mockImplementation(async () => (order.push("snapshot"), state));
    await confirmPendingAction(args, deps);
    expect(order).toEqual(["claim", "snapshot"]);
  });

  it("a lost claim never reads the snapshot or commits", async () => {
    const { deps, tool, commit } = setup();
    deps.claim.mockResolvedValue(false);
    expect(await confirmPendingAction(args, deps)).toMatchObject({ ok: false, code: "not_pending" });
    expect(tool.snapshot).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it("logs only the tool name and error message when commit throws", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const { deps, commit } = setup();
    commit.mockRejectedValue(Object.assign(new Error("db down"), { secret: "S3cret!" }));
    await confirmPendingAction(args, deps);
    expect(spy.mock.calls[0]).toEqual(["[assistant confirm]", "issue_invoice", "db down"]);
    spy.mockRestore();
  });

  it("rejects when the target no longer exists", async () => {
    const { commit, deps } = setup({}, null);
    expect(await confirmPendingAction(args, deps)).toMatchObject({ ok: false, code: "changed_since" });
    expect(commit).not.toHaveBeenCalled();
  });

  it("is single-use: a replay of a confirmed action does not execute again", async () => {
    const { commit, deps } = setup({ status: "confirmed" });
    const out = await confirmPendingAction(args, deps);
    expect(out).toMatchObject({ ok: true, replayed: true });
    expect(commit).not.toHaveBeenCalled();
    expect(deps.claim).not.toHaveBeenCalled();
  });

  it("loses a race gracefully: if the atomic claim fails nothing executes", async () => {
    const { commit, deps } = setup();
    deps.claim.mockResolvedValue(false);
    expect(await confirmPendingAction(args, deps)).toMatchObject({ ok: false, code: "not_pending" });
    expect(commit).not.toHaveBeenCalled();
  });

  it.each(["cancelled", "executing", "failed", "expired"])("does not run an action in status %s", async (status) => {
    const { commit, deps } = setup({ status });
    expect(await confirmPendingAction(args, deps)).toMatchObject({ ok: false });
    expect(commit).not.toHaveBeenCalled();
  });

  it("refuses a stored tool that is not a registered confirm-level tool", async () => {
    const { commit, deps } = setup();
    deps.getTool.mockReturnValue({ name: "list_invoices", level: "read", commit });
    expect(await confirmPendingAction(args, deps)).toMatchObject({ ok: false, code: "not_found" });
    deps.getTool.mockReturnValue(undefined);
    expect(await confirmPendingAction(args, deps)).toMatchObject({ ok: false, code: "not_found" });
    expect(commit).not.toHaveBeenCalled();
  });

  it("marks the action failed and audits an error when the service refuses", async () => {
    const { commit, deps } = setup();
    commit.mockResolvedValue({ ok: false, code: "buyerAddressMissing" });
    const out = await confirmPendingAction(args, deps);
    expect(out).toMatchObject({ ok: false, code: "action_failed", reason: "buyerAddressMissing" });
    expect(deps.setStatus).toHaveBeenCalledWith("p1", "failed");
    expect(deps.logAction).toHaveBeenCalledWith(expect.objectContaining({ outcome: "error", pendingActionId: "p1" }));
  });

  it("marks the action failed when commit throws, without leaking the error", async () => {
    const { commit, deps } = setup();
    commit.mockRejectedValue(new Error("db password=hunter2"));
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const out = await confirmPendingAction(args, deps);
    spy.mockRestore();
    expect(out).toMatchObject({ ok: false, code: "action_failed" });
    expect(JSON.stringify(out)).not.toContain("hunter2");
    expect(deps.setStatus).toHaveBeenCalledWith("p1", "failed");
  });
});

describe("cancelPendingAction", () => {
  it("cancels only the account's own pending action", async () => {
    const { deps } = setup();
    expect(await cancelPendingAction({ userId: "acc-1", pendingId: "p1" }, deps)).toEqual({ ok: true });
    expect(deps.setStatus).toHaveBeenCalledWith("p1", "cancelled");
  });

  it("does not touch someone else's or an already-resolved action", async () => {
    const other = setup(null);
    expect(await cancelPendingAction({ userId: "acc-2", pendingId: "p1" }, other.deps)).toMatchObject({ ok: false, code: "not_found" });
    expect(other.deps.setStatus).not.toHaveBeenCalled();
    const done = setup({ status: "confirmed" });
    expect(await cancelPendingAction({ userId: "acc-1", pendingId: "p1" }, done.deps)).toMatchObject({ ok: false, code: "not_pending" });
    expect(done.deps.setStatus).not.toHaveBeenCalled();
  });
});
