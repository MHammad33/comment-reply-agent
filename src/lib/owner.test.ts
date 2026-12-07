import { describe, expect, it } from "vitest";
import { isOwnerToken, needsOwner, ownerSignInEnabled, signInOwner } from "./owner";

const env = { OWNER_SECRET: "a-long-owner-secret-123", NODE_ENV: "production" };

describe("owner sign-in", () => {
  it("gives a token for the right secret, and the token checks out", () => {
    const token = signInOwner("a-long-owner-secret-123", env);
    expect(token).toBeTruthy();
    expect(token).not.toContain("a-long-owner-secret");
    expect(isOwnerToken(token!, env)).toBe(true);
  });

  it("ignores spaces around the typed secret", () => {
    expect(signInOwner("  a-long-owner-secret-123 ", env)).toBe(signInOwner("a-long-owner-secret-123", env));
  });

  it.each(["", "wrong", "a-long-owner-secret-12", "a-long-owner-secret-1234"])("rejects %j", (input) => {
    expect(signInOwner(input, env)).toBeNull();
  });

  it("rejects missing, tampered and old cookies", () => {
    const token = signInOwner("a-long-owner-secret-123", env)!;
    expect(isOwnerToken(undefined, env)).toBe(false);
    expect(isOwnerToken(token.slice(1), env)).toBe(false);
    // A new secret signs the owner out.
    expect(isOwnerToken(token, { ...env, OWNER_SECRET: "another-long-secret-456" })).toBe(false);
  });

  it("is off in production with no secret, or one that is too short", () => {
    for (const OWNER_SECRET of [undefined, "", "short"]) {
      const e = { OWNER_SECRET, NODE_ENV: "production" };
      expect(ownerSignInEnabled(e)).toBe(false);
      expect(signInOwner("short", e)).toBeNull();
      expect(isOwnerToken("anything", e)).toBe(false);
    }
  });

  it("treats local dev with no secret as the owner", () => {
    expect(isOwnerToken(undefined, { NODE_ENV: "development" })).toBe(true);
  });

  it("locks real platforms only", () => {
    expect(needsOwner("youtube")).toBe(true);
    expect(needsOwner("fake")).toBe(false);
  });
});
