import { describe, expect, it } from "vitest";
import { decrypt, encrypt } from "./crypto";

describe("cookie encryption", () => {
  it("round trips", () => {
    expect(decrypt(encrypt("sk-test-123"))).toBe("sk-test-123");
  });

  it("uses a new IV each time", () => {
    expect(encrypt("same")).not.toBe(encrypt("same"));
  });

  it("rejects a tampered token", () => {
    const [iv, tag, data] = encrypt("sk-test-123").split(".");
    const bytes = Buffer.from(data, "base64url");
    bytes[0] ^= 0x01; // flip one bit of the ciphertext
    expect(decrypt([iv, tag, bytes.toString("base64url")].join("."))).toBeNull();
  });

  it.each(["", "abc", "a.b.c", "...."])("rejects malformed %j", (token) => {
    expect(decrypt(token)).toBeNull();
  });
});
