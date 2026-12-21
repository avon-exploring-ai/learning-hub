/**
 * Vault encryption, shared by the browser app and the Node build script.
 *
 * - A random 256-bit data key encrypts every file (AES-256-GCM).
 * - The data key is stored wrapped by a key derived from the passphrase
 *   (PBKDF2-SHA256), so the passphrase can change without re-encrypting files.
 * - Each file's name is bound in as GCM additional data, so files cannot be
 *   swapped for one another undetected.
 */
import { fromB64, toB64, toHex, type Bytes } from "./encoding.ts";

export const KDF_ITERATIONS = 600_000;
const BLOB_VERSION = 1;

export interface FileEntry {
  sha256: string;
  size: number;
}

export interface VaultHeader {
  format: 1;
  kdf: { name: "PBKDF2"; hash: "SHA-256"; iterations: number; salt: string };
  wrappedKey: { iv: string; data: string };
  files: Record<string, FileEntry>;
  updated: string;
}

export class WrongPassphraseError extends Error {
  constructor() {
    super("Wrong passphrase");
  }
}

export class DecryptError extends Error {}

const subtle = globalThis.crypto.subtle;
const te = new TextEncoder();
const td = new TextDecoder();

function random(n: number): Bytes {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

async function deriveWrappingKey(passphrase: string, salt: Bytes, iterations: number) {
  const base = await subtle.importKey("raw", te.encode(passphrase.normalize("NFC")), "PBKDF2", false, [
    "deriveKey",
  ]);
  return subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["wrapKey", "unwrapKey"],
  );
}

/** Make a new data key and a header holding it wrapped by the passphrase. */
export async function createVault(passphrase: string, iterations = KDF_ITERATIONS) {
  const salt = random(16);
  const iv = random(12);
  const key = await subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const wrapping = await deriveWrappingKey(passphrase, salt, iterations);
  const wrapped = new Uint8Array(await subtle.wrapKey("raw", key, wrapping, { name: "AES-GCM", iv }));
  const header: VaultHeader = {
    format: 1,
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt: toB64(salt) },
    wrappedKey: { iv: toB64(iv), data: toB64(wrapped) },
    files: {},
    updated: new Date().toISOString(),
  };
  return { header, key };
}

/** Recover the data key. The key cannot be exported, only used. */
export async function unlockVault(header: VaultHeader, passphrase: string): Promise<CryptoKey> {
  if (header.format !== 1 || header.kdf.name !== "PBKDF2") throw new Error("Unsupported vault format");
  const wrapping = await deriveWrappingKey(passphrase, fromB64(header.kdf.salt), header.kdf.iterations);
  try {
    return await subtle.unwrapKey(
      "raw",
      fromB64(header.wrappedKey.data),
      wrapping,
      { name: "AES-GCM", iv: fromB64(header.wrappedKey.iv) },
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } catch {
    throw new WrongPassphraseError();
  }
}

/** Layout: [version byte][12-byte IV][ciphertext + tag]. */
export async function encryptBytes(key: CryptoKey, plain: Bytes, label: string): Promise<Bytes> {
  const iv = random(12);
  const ct = new Uint8Array(
    await subtle.encrypt({ name: "AES-GCM", iv, additionalData: te.encode(label) }, key, plain),
  );
  const out = new Uint8Array(1 + iv.length + ct.length);
  out[0] = BLOB_VERSION;
  out.set(iv, 1);
  out.set(ct, 1 + iv.length);
  return out;
}

export async function decryptBytes(key: CryptoKey, blob: Bytes, label: string): Promise<Bytes> {
  if (blob.length < 1 + 12 + 16 || blob[0] !== BLOB_VERSION) throw new DecryptError("Not a vault file");
  try {
    const plain = await subtle.decrypt(
      { name: "AES-GCM", iv: blob.slice(1, 13), additionalData: te.encode(label) },
      key,
      blob.slice(13),
    );
    return new Uint8Array(plain);
  } catch {
    throw new DecryptError(`Could not decrypt ${label}`);
  }
}

export async function encryptJson(key: CryptoKey, value: unknown, label: string) {
  return encryptBytes(key, te.encode(JSON.stringify(value)), label);
}

export async function decryptJson<T>(key: CryptoKey, blob: Bytes, label: string): Promise<T> {
  return JSON.parse(td.decode(await decryptBytes(key, blob, label))) as T;
}

export async function encryptText(key: CryptoKey, text: string, label: string) {
  return encryptBytes(key, te.encode(text), label);
}

export async function decryptText(key: CryptoKey, blob: Bytes, label: string) {
  return td.decode(await decryptBytes(key, blob, label));
}

export async function sha256Hex(bytes: Bytes): Promise<string> {
  return toHex(new Uint8Array(await subtle.digest("SHA-256", bytes)));
}
