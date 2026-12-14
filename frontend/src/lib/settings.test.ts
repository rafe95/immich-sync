import { describe, expect, test } from "bun:test";
import { parseRetentionDays } from "./settings.ts";

describe("parseRetentionDays", () => {
  test("accepts whole numbers in range", () => {
    expect(parseRetentionDays(" 90 ")).toEqual({ days: 90 });
    expect(parseRetentionDays("1")).toEqual({ days: 1 });
    expect(parseRetentionDays("3650")).toEqual({ days: 3650 });
  });
  test("rejects empty, fractional, negative and out-of-range", () => {
    for (const t of ["", "1.5", "-3", "abc", "0", "3651"]) expect("error" in parseRetentionDays(t)).toBe(true);
  });
});
