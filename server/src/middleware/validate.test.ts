import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { emailField, requiredText } from "../lib/validation.js";
import { validateBody } from "./validate.js";

function run(schema: z.ZodType, body: unknown) {
  const req = { body } as Request;
  let status = 200;
  let json: unknown;
  const res = {
    status(code: number) {
      status = code;
      return this;
    },
    json(value: unknown) {
      json = value;
      return this;
    },
  } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  validateBody(schema)(req, res, next);
  return { status, json, body: req.body, next: next as unknown as ReturnType<typeof vi.fn> };
}

const schema = z.object({
  name: requiredText("Group name", 100),
  email: emailField,
  acceptTerms: z.boolean().default(false),
  type: z.enum(["CONTRIBUTION", "DEBT_PAYMENT"]).default("CONTRIBUTION"),
});

describe("validateBody", () => {
  it("passes parsed data on, with trims and defaults applied", () => {
    const out = run(schema, { name: "  Office  ", email: " ana@example.com " });
    expect(out.next).toHaveBeenCalledOnce();
    expect(out.body).toEqual({
      name: "Office",
      email: "ana@example.com",
      acceptTerms: false,
      type: "CONTRIBUTION",
    });
  });

  it("leads with the first field's own message and lists errors per field", () => {
    const out = run(schema, { name: "   ", email: "ana@" });
    expect(out.next).not.toHaveBeenCalled();
    expect(out.status).toBe(400);
    expect(out.json).toEqual({
      error: "Group name is required",
      details: { name: ["Group name is required"], email: ["Enter a valid email address"] },
    });
  });

  it("rejects a value outside an enum", () => {
    const out = run(schema, { name: "Office", email: "ana@example.com", type: "LOAN" });
    expect(out.status).toBe(400);
    expect(Object.keys((out.json as { details: object }).details)).toEqual(["type"]);
  });
});
