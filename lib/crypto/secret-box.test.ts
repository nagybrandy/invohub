import { randomBytes } from "crypto";
import { createSecretBox, SecretBoxError } from "./secret-box";

const k = () => randomBytes(32).toString("base64");

function box(env: Record<string, string | undefined>) {
  return createSecretBox({
    env: (n) => env[n],
    keyEnv: "T_KEY",
    keyIdEnv: "T_KEY_ID",
    previousKeysEnv: "T_PREV",
    prefix: "pay1",
  });
}

describe("secret box", () => {
  it("round-trips and randomises the IV", () => {
    const b = box({ T_KEY: k() });
    const a1 = b.encrypt("sk_test_abc");
    const a2 = b.encrypt("sk_test_abc");
    expect(a1).not.toBe(a2);
    expect(a1.startsWith("pay1:k1:")).toBe(true);
    expect(a1).not.toContain("sk_test_abc");
    expect(b.decrypt(a1)).toBe("sk_test_abc");
    expect(b.decrypt(a2)).toBe("sk_test_abc");
  });

  it("fails with the wrong key without leaking the value", () => {
    const stored = box({ T_KEY: k() }).encrypt("secret-value");
    let msg = "";
    try {
      box({ T_KEY: k() }).decrypt(stored);
    } catch (e) {
      expect(e).toBeInstanceOf(SecretBoxError);
      msg = (e as Error).message;
    }
    expect(msg).not.toBe("");
    expect(msg).not.toContain("secret-value");
    expect(msg).not.toContain(stored);
  });

  it("detects tampering", () => {
    const b = box({ T_KEY: k() });
    const parts = b.encrypt("x").split(":");
    parts[4] = Buffer.from("tampered!").toString("base64");
    expect(() => b.decrypt(parts.join(":"))).toThrow(SecretBoxError);
  });

  it("supports rotation via previous keys", () => {
    const old = k();
    const stored = box({ T_KEY: old, T_KEY_ID: "k1" }).encrypt("v");
    const rotated = box({ T_KEY: k(), T_KEY_ID: "k2", T_PREV: `k1:${old}` });
    expect(rotated.decrypt(stored)).toBe("v");
    expect(rotated.needsReencryption(stored)).toBe(true);
    expect(rotated.needsReencryption(rotated.encrypt("v"))).toBe(false);
    expect(() => box({ T_KEY: k(), T_KEY_ID: "k2" }).decrypt(stored)).toThrow(SecretBoxError);
  });

  it("throws on missing/short key and bad format; isConfigured reflects it", () => {
    expect(() => box({}).encrypt("x")).toThrow(SecretBoxError);
    expect(() => box({ T_KEY: "c2hvcnQ=" }).encrypt("x")).toThrow(SecretBoxError);
    expect(box({}).isConfigured()).toBe(false);
    expect(box({ T_KEY: k() }).isConfigured()).toBe(true);
    expect(() => box({ T_KEY: k() }).decrypt("plain text")).toThrow(SecretBoxError);
    expect(box({ T_KEY: k() }).isEncrypted("pay1:k1:a:b:c")).toBe(true);
    expect(box({ T_KEY: k() }).isEncrypted("nope")).toBe(false);
  });
});
