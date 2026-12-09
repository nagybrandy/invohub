// lib/crypto/secret-box.ts
// Generic AES-256-GCM secret box with key ids and rotation, parameterised by
// the env variable names. Server-only. Stored format:
//   <prefix>:<kid>:<iv b64>:<tag b64>:<ciphertext b64>
//
// NOTE: lib/nav/credentials.ts keeps its own (older, gcm1/gcm2) implementation
// untouched; this box is for new consumers (payment gateway secrets) and uses
// the same scheme and parameters, plus AAD context binding: a value only
// decrypts under the context it was encrypted with. Error messages never include plaintext or
// stored values.
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const DEFAULT_KEY_ID = "k1";
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

export class SecretBoxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretBoxError";
  }
}

export interface SecretBoxConfig {
  /** Env var holding the current base64 32-byte key. */
  keyEnv: string;
  /** Env var holding the current key id (default "k1"). */
  keyIdEnv: string;
  /** Env var holding retired keys: "kid:base64[,kid:base64...]". */
  previousKeysEnv: string;
  /** Format tag, e.g. "pgs1". */
  prefix: string;
  /** Env reader; defaults to process.env. Injectable for tests. */
  env?: (name: string) => string | undefined;
}

export function createSecretBox(config: SecretBoxConfig) {
  const read = config.env ?? ((n: string) => process.env[n]);
  const { keyEnv, keyIdEnv, previousKeysEnv, prefix } = config;
  const unreadable = "A tárolt titok nem fejthető vissza (hibás vagy hiányzó kulcs, vagy sérült adat).";

  function decodeKey(raw: string, envName: string): Buffer {
    const key = Buffer.from(raw.trim(), "base64");
    if (key.length !== 32) {
      throw new SecretBoxError(
        `${envName} 32 bájtra kell dekódolódjon (jelenleg ${key.length}). Generáláshoz: openssl rand -base64 32`
      );
    }
    return key;
  }

  function currentKeyId(): string {
    const id = read(keyIdEnv)?.trim() || DEFAULT_KEY_ID;
    if (!KEY_ID_PATTERN.test(id)) {
      throw new SecretBoxError(`${keyIdEnv} csak [A-Za-z0-9_-] karaktereket tartalmazhat (max 32).`);
    }
    return id;
  }

  function loadCurrent(): { id: string; key: Buffer } {
    const raw = read(keyEnv)?.trim();
    if (!raw) throw new SecretBoxError(`${keyEnv} nincs beállítva. Generáláshoz: openssl rand -base64 32`);
    return { id: currentKeyId(), key: decodeKey(raw, keyEnv) };
  }

  function loadPrevious(): Map<string, Buffer> {
    const keys = new Map<string, Buffer>();
    const raw = read(previousKeysEnv)?.trim();
    if (!raw) return keys;
    for (const entry of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
      const sep = entry.indexOf(":");
      const id = sep > 0 ? entry.slice(0, sep) : "";
      if (!KEY_ID_PATTERN.test(id)) {
        throw new SecretBoxError(`${previousKeysEnv} formátuma: kulcsazonosító:base64[,kulcsazonosító:base64]`);
      }
      keys.set(id, decodeKey(entry.slice(sep + 1), previousKeysEnv));
    }
    return keys;
  }

  function isEncrypted(value: string | null | undefined): boolean {
    return !!value && value.startsWith(`${prefix}:`);
  }

  return {
    isConfigured(): boolean {
      try {
        loadCurrent();
        loadPrevious();
        return true;
      } catch {
        return false;
      }
    },
    currentKeyId,
    isEncrypted,
    encrypt(plainText: string, context: string): string {
      const { id, key } = loadCurrent();
      const iv = randomBytes(IV_LENGTH);
      const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
      cipher.setAAD(Buffer.from(context, "utf8"));
      const ct = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
      return [prefix, id, iv.toString("base64"), cipher.getAuthTag().toString("base64"), ct.toString("base64")].join(":");
    },
    decrypt(stored: string, context: string): string {
      const parts = stored.split(":");
      if (parts.length !== 5 || parts[0] !== prefix) {
        throw new SecretBoxError("A tárolt titok formátuma nem a várt titkosított formátum.");
      }
      const [, kid, ivB64, tagB64, dataB64] = parts;
      const current = loadCurrent();
      const key = kid === current.id ? current.key : loadPrevious().get(kid);
      if (!key) {
        const shown = KEY_ID_PATTERN.test(kid) ? `"${kid}" azonosítójú` : "ismeretlen azonosítójú";
        throw new SecretBoxError(`A(z) ${shown} titkosítási kulcs nincs beállítva (${previousKeysEnv}).`);
      }
      const iv = Buffer.from(ivB64, "base64");
      const tag = Buffer.from(tagB64, "base64");
      if (iv.length !== IV_LENGTH || tag.length !== AUTH_TAG_LENGTH) throw new SecretBoxError(unreadable);
      try {
        const d = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
        d.setAuthTag(tag);
        d.setAAD(Buffer.from(context, "utf8"));
        return Buffer.concat([d.update(Buffer.from(dataB64, "base64")), d.final()]).toString("utf8");
      } catch {
        throw new SecretBoxError(unreadable);
      }
    },
    /** True when a stored value should be rewritten (not in this format, or under a non-current key id). */
    needsReencryption(stored: string | null | undefined): boolean {
      if (!stored) return false;
      if (!isEncrypted(stored)) return true;
      return stored.split(":")[1] !== currentKeyId();
    },
  };
}
