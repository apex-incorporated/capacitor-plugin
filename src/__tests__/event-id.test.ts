import { describe, it, expect } from "vitest";
import { generateEventId, isValidEventId } from "../event-id";

describe("generateEventId", () => {
  it("produces a valid UUIDv4 format", () => {
    const id = generateEventId();
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("produces unique values across many calls", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 10000; i++) {
      ids.add(generateEventId());
    }
    expect(ids.size).toBe(10000);
  });

  it("sets UUID version bits to 4", () => {
    for (let i = 0; i < 100; i++) {
      const id = generateEventId();
      const versionChar = id.charAt(14);
      expect(versionChar).toBe("4");
    }
  });

  it("sets UUID variant bits correctly (first char of 4th segment is 8/9/a/b)", () => {
    for (let i = 0; i < 100; i++) {
      const id = generateEventId();
      const variantChar = id.charAt(19);
      expect(["8", "9", "a", "b"]).toContain(variantChar);
    }
  });
});

describe("isValidEventId", () => {
  it("accepts UUIDv4 strings", () => {
    expect(isValidEventId(generateEventId())).toBe(true);
  });

  it("accepts both upper and lower case hex", () => {
    expect(isValidEventId("00112233-4455-4667-8899-AABBCCDDEEFF")).toBe(true);
    expect(isValidEventId("00112233-4455-4667-8899-aabbccddeeff")).toBe(true);
  });

  it("rejects UUIDv1/v2/v3/v5 (wrong version digit)", () => {
    expect(isValidEventId("00112233-4455-1667-8899-aabbccddeeff")).toBe(false);
    expect(isValidEventId("00112233-4455-5667-8899-aabbccddeeff")).toBe(false);
  });

  it("rejects malformed strings", () => {
    expect(isValidEventId("")).toBe(false);
    expect(isValidEventId("not-a-uuid")).toBe(false);
    expect(isValidEventId("00112233445546678899aabbccddeeff")).toBe(false);
  });
});
