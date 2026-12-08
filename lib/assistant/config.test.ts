import { isAssistantEnabledFor, assistantFlagOn, assistantSttRateLimitPerMinute } from "@/lib/assistant/config";

const who = { accountId: "acc-1", actorId: "actor-1", email: "Owner@Example.com" };

describe("assistant kill switch + allow-list", () => {
  it("is off when ASSISTANT_ENABLED is unset", () => {
    expect(assistantFlagOn({})).toBe(false);
    expect(isAssistantEnabledFor(who, { ASSISTANT_ALLOWED_ACCOUNTS: "acc-1" })).toBe(false);
  });

  it("is off for any value other than true/1", () => {
    for (const v of ["", "false", "0", "yes", "off"]) {
      expect(isAssistantEnabledFor(who, { ASSISTANT_ENABLED: v, ASSISTANT_ALLOWED_ACCOUNTS: "acc-1" })).toBe(false);
    }
  });

  it("fails closed when the flag is on but the allow-list is empty or unset", () => {
    expect(isAssistantEnabledFor(who, { ASSISTANT_ENABLED: "true" })).toBe(false);
    expect(isAssistantEnabledFor(who, { ASSISTANT_ENABLED: "true", ASSISTANT_ALLOWED_ACCOUNTS: " , " })).toBe(false);
  });

  it("enables only allow-listed accounts, actors or emails (case-insensitive)", () => {
    const env = { ASSISTANT_ENABLED: "1", ASSISTANT_ALLOWED_ACCOUNTS: "acc-1, other" };
    expect(isAssistantEnabledFor(who, env)).toBe(true);
    expect(
      isAssistantEnabledFor({ accountId: "x", actorId: "actor-1" }, { ...env, ASSISTANT_ALLOWED_ACCOUNTS: "actor-1" }),
    ).toBe(true);
    expect(isAssistantEnabledFor(who, { ...env, ASSISTANT_ALLOWED_ACCOUNTS: "owner@example.com" })).toBe(true);
    expect(isAssistantEnabledFor({ accountId: "nope" }, env)).toBe(false);
  });

  it("'*' opens it to everyone (slice 6) but still needs the flag", () => {
    expect(
      isAssistantEnabledFor({ accountId: "z" }, { ASSISTANT_ENABLED: "true", ASSISTANT_ALLOWED_ACCOUNTS: "*" }),
    ).toBe(true);
    expect(isAssistantEnabledFor({ accountId: "z" }, { ASSISTANT_ALLOWED_ACCOUNTS: "*" })).toBe(false);
  });
});

describe("dictation rate limit", () => {
  it("defaults to 6 per minute and can be overridden", () => {
    expect(assistantSttRateLimitPerMinute({})).toBe(6);
    expect(assistantSttRateLimitPerMinute({ ASSISTANT_STT_RATE_LIMIT_PER_MINUTE: "3" })).toBe(3);
    expect(assistantSttRateLimitPerMinute({ ASSISTANT_STT_RATE_LIMIT_PER_MINUTE: "nope" })).toBe(6);
  });
});
