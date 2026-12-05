import { randomBytes } from "crypto";
import { createSecretBox, SecretBoxError } from "./secret-box";

const k = () => randomBytes(32).toString("base64");
const CTX = "ctx:a";

function box(env: Record<string, string | undefined>) {
  return createSecretBox({
    env: (n) => env[n],
    keyEnv: "T_KEY",
    keyIdEnv: "T_KEY_ID",
    previousKeysEnv: "T_PREV",
    prefix: "pay1",
  });
}

function tamper(stored: string, index: number, fn: (b: Buffer) => Buffer): string {
  const parts = stored.split(":");
  parts[index] = fn(Buffer.from(parts[index], "base64")).toString("base64");
  return parts.join(":");
}

describe("secret box", () => {
  it("round-trips and randomises the IV", () => {
    const b = box({ T_KEY: k() });
    const a1 = b.encrypt("sk_test_abc", CTX);
    const a2 = b.encrypt("sk_test_abc", CTX);
    expect(a1).not.toBe(a2);
    expect(a1.startsWith("pay1:k1:")).toBe(true);
    expect(a1).not.toContain("sk_test_abc");
    expect(b.decrypt(a1, CTX)).toBe("sk_test_abc");
    expect(b.decrypt(a2, CTX)).toBe("sk_test_abc");
  });

  it("fails under a different AAD context", () => {
    const b = box({ T_KEY: k() });
    const stored = b.encrypt("v", "payment_gateway:c1:stripe");
    expect(() => b.decrypt(stored, "payment_gateway:c2:stripe")).toThrow(SecretBoxError);
    expect(() => b.decrypt(stored, "payment_gateway:c1:revolut")).toThrow(SecretBoxError);
    expect(() => b.decrypt(stored, "")).toThrow(SecretBoxError);
  });

  it("fails with the wrong key without leaking the value", () => {
    const stored = box({ T_KEY: k() }).encrypt("secret-value", CTX);
    let msg = "";
    try {
      box({ T_KEY: k() }).decrypt(stored, CTX);
    } catch (e) {
      expect(e).toBeInstanceOf(SecretBoxError);
      msg = (e as Error).message;
    }
    expect(msg).not.toBe("");
    expect(msg).not.toContain("secret-value");
    expect(msg).not.toContain(stored);
  });

  describe("tampering", () => {
    const b = box({ T_KEY: k() });
    const stored = b.encrypt("some secret", CTX);

    it("rejects a flipped ciphertext, tag or IV bit", () => {
      for (const idx of [2, 3, 4]) {
        const bad = tamper(stored, idx, (buf) => {
          const c = Buffer.from(buf);
          c[0] ^= 1;
          return c;
        });
        expect(() => b.decrypt(bad, CTX)).toThrow(SecretBoxError);
      }
    });

    it("rejects truncated IV, tag and ciphertext", () => {
      for (const idx of [2, 3, 4]) {
        expect(() => b.decrypt(tamper(stored, idx, (buf) => buf.subarray(0, buf.length - 1)), CTX)).toThrow(SecretBoxError);
      }
    });

    it("rejects empty parts, missing parts and extra parts", () => {
      expect(() => b.decrypt("pay1:k1:::", CTX)).toThrow(SecretBoxError);
      expect(() => b.decrypt(stored.split(":").slice(0, 4).join(":"), CTX)).toThrow(SecretBoxError);
      expect(() => b.decrypt(`${stored}:extra`, CTX)).toThrow(SecretBoxError);
      expect(() => b.decrypt("", CTX)).toThrow(SecretBoxError);
    });

    it("does not echo a malformed key id", () => {
      const parts = stored.split(":");
      parts[1] = "<script>evil</script>";
      let msg = "";
      try {
        b.decrypt(parts.join(":"), CTX);
      } catch (e) {
        msg = (e as Error).message;
      }
      expect(msg).not.toBe("");
      expect(msg).not.toContain("evil");
    });
  });

  it("supports rotation via previous keys", () => {
    const old = k();
    const stored = box({ T_KEY: old, T_KEY_ID: "k1" }).encrypt("v", CTX);
    const rotated = box({ T_KEY: k(), T_KEY_ID: "k2", T_PREV: `k1:${old}` });
    expect(rotated.decrypt(stored, CTX)).toBe("v");
    expect(rotated.needsReencryption(stored)).toBe(true);
    expect(rotated.needsReencryption(rotated.encrypt("v", CTX))).toBe(false);
    expect(() => box({ T_KEY: k(), T_KEY_ID: "k2" }).decrypt(stored, CTX)).toThrow(SecretBoxError);
  });

  it("rejects malformed previous-keys entries", () => {
    const cur = k();
    const stored = box({ T_KEY: cur }).encrypt("v", CTX);
    for (const prev of ["nocolon", ":abc", "k1:", "k1:c2hvcnQ=", "bad id:" + k(), `k1:${k()},broken`]) {
      const b = box({ T_KEY: cur, T_KEY_ID: "k9", T_PREV: prev });
      expect(b.isConfigured()).toBe(false);
      expect(() => b.decrypt(stored, CTX)).toThrow(SecretBoxError);
    }
  });

  it("throws on missing/short key and bad format; isConfigured reflects it", () => {
    expect(() => box({}).encrypt("x", CTX)).toThrow(SecretBoxError);
    expect(() => box({ T_KEY: "c2hvcnQ=" }).encrypt("x", CTX)).toThrow(SecretBoxError);
    expect(box({}).isConfigured()).toBe(false);
    expect(box({ T_KEY: k() }).isConfigured()).toBe(true);
    expect(() => box({ T_KEY: k() }).decrypt("plain text", CTX)).toThrow(SecretBoxError);
    expect(box({ T_KEY: k() }).isEncrypted("pay1:k1:a:b:c")).toBe(true);
    expect(box({ T_KEY: k() }).isEncrypted("nope")).toBe(false);
  });
});
