import { describe, expect, it } from "vitest";
import { isConnectionError, isStaleVersionError, shouldAutoReload } from "./staleVersion";

describe("isStaleVersionError", () => {
  it("spots out-of-date page errors", () => {
    expect(isStaleVersionError({ name: "ChunkLoadError", message: "Loading chunk 123 failed." })).toBe(true);
    expect(isStaleVersionError({ message: 'Failed to find Server Action "abc". This request might be from an older or newer deployment.' })).toBe(true);
    expect(isStaleVersionError({ message: "Failed to fetch dynamically imported module: /_next/x.js" })).toBe(true);
    expect(isStaleVersionError({ message: "Failed to fetch" })).toBe(true);
    expect(isStaleVersionError({ name: "TypeError", message: "network error" })).toBe(true);
    expect(isConnectionError({ message: "network error" })).toBe(true);
    expect(isConnectionError({ message: "Loading chunk 1 failed" })).toBe(false);
  });
  it("leaves real errors alone", () => {
    expect(isStaleVersionError({ message: "Cannot read properties of undefined (reading 'name')" })).toBe(false);
    expect(isStaleVersionError(null)).toBe(false);
    expect(isStaleVersionError({ message: "Bad network error handling in widget" })).toBe(false);
  });
});

describe("shouldAutoReload", () => {
  it("reloads once a minute at most", () => {
    expect(shouldAutoReload(100_000, null)).toBe(true);
    expect(shouldAutoReload(100_000, 90_000)).toBe(false);
    expect(shouldAutoReload(200_000, 90_000)).toBe(true);
  });
});
