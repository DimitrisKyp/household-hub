import { describe, expect, it } from "vitest";
import * as z from "zod";
import { fieldMessages, money, oneOf, optionalMoney, optionalOneOf, text } from "@/lib/validation";

const schema = z.object({
  name: text({ max: 5, required: "nameMissing", tooLong: "nameTooLong" }),
  amount: money("amountInvalid"),
  limit: optionalMoney("limitInvalid", { allowZero: true }),
  kind: oneOf(["bank", "other"], "chooseKind"),
});

describe("validation", () => {
  it("turns form strings into typed values", () => {
    const result = schema.parse({ name: " Rent ", amount: "1,250.50", limit: "", kind: "bank" });
    expect(result).toEqual({ name: "Rent", amount: 1250.5, limit: null, kind: "bank" });
    expect(schema.parse({ name: "x", amount: "12,5", limit: "0", kind: "other" }).limit).toBe(0);
  });

  it("reports one translation key per field, with the limit for length errors", () => {
    const result = schema.safeParse({ name: "far too long", amount: "abc", limit: "-1", kind: "gold" });
    expect(result.success).toBe(false);
    expect(fieldMessages(result.error!)).toEqual({
      name: { key: "nameTooLong", params: { max: 5 } },
      amount: { key: "amountInvalid", params: undefined },
      limit: { key: "limitInvalid", params: undefined },
      kind: { key: "chooseKind", params: undefined },
    });
  });

  it("keeps an optional field's own message when it's invalid (not Zod's generic one)", () => {
    const repeat = z.object({ repeat: optionalOneOf(["weekly", "monthly"], "chooseRepeat") });
    expect(repeat.parse({ repeat: "" }).repeat).toBeNull();
    const result = repeat.safeParse({ repeat: "hourly" });
    expect(result.success).toBe(false);
    expect(fieldMessages(result.error!).repeat.key).toBe("chooseRepeat");
  });

  it("requires text only when asked to", () => {
    const result = schema.safeParse({ name: "  ", amount: "1", limit: "", kind: "bank" });
    expect(result.success).toBe(false);
    expect(fieldMessages(result.error!).name.key).toBe("nameMissing");
  });
});
