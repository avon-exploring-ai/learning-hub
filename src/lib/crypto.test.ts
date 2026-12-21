import { describe, expect, it } from "vitest";
import {
  createVault,
  DecryptError,
  decryptJson,
  encryptJson,
  unlockVault,
  WrongPassphraseError,
} from "./crypto.ts";

const ITER = 1000; // fast for tests; real vaults use KDF_ITERATIONS

describe("vault crypto", () => {
  it("round-trips data through the passphrase", async () => {
    const { header, key } = await createVault("correct horse battery", ITER);
    const blob = await encryptJson(key, { hello: "world" }, "notes.bin");
    const reopened = await unlockVault(header, "correct horse battery");
    expect(await decryptJson(reopened, blob, "notes.bin")).toEqual({ hello: "world" });
  });

  it("rejects a wrong passphrase", async () => {
    const { header } = await createVault("correct horse battery", ITER);
    await expect(unlockVault(header, "wrong")).rejects.toBeInstanceOf(WrongPassphraseError);
  });

  it("detects tampering", async () => {
    const { key } = await createVault("correct horse battery", ITER);
    const blob = await encryptJson(key, { a: 1 }, "notes.bin");
    blob[blob.length - 1] ^= 1;
    await expect(decryptJson(key, blob, "notes.bin")).rejects.toBeInstanceOf(DecryptError);
  });

  it("refuses a file presented under another name", async () => {
    const { key } = await createVault("correct horse battery", ITER);
    const blob = await encryptJson(key, { a: 1 }, "notes.bin");
    await expect(decryptJson(key, blob, "videos.bin")).rejects.toBeInstanceOf(DecryptError);
  });

  it("never stores the passphrase or key in the header", async () => {
    const { header } = await createVault("correct horse battery", ITER);
    expect(JSON.stringify(header)).not.toContain("correct horse");
  });

  it("produces a key that cannot be exported after unlock", async () => {
    const { header } = await createVault("correct horse battery", ITER);
    const key = await unlockVault(header, "correct horse battery");
    expect(key.extractable).toBe(false);
  });
});
