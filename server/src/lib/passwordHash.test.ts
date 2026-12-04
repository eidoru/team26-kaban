import bcrypt from "bcryptjs";
import { describe, expect, it } from "vitest";

// Made with the native `bcrypt` package (v5.1.1, cost 12) before the switch to bcryptjs. Existing users'
// password hashes are in this format, so bcryptjs must keep verifying them.
const NATIVE_BCRYPT_HASH = "$2b$12$w4DvmEMHq603k5gmKbeivOo94fF.8Cz/cIdhY.nWEf/0JesOpvqt2";
const PASSWORD = "kaban-compat-test";

describe("password hashing (bcryptjs)", () => {
  it("verifies a hash made by native bcrypt", async () => {
    expect(await bcrypt.compare(PASSWORD, NATIVE_BCRYPT_HASH)).toBe(true);
    expect(await bcrypt.compare("wrong-password", NATIVE_BCRYPT_HASH)).toBe(false);
  });

  it("makes $2b$ hashes at the cost the auth routes use", async () => {
    const hash = await bcrypt.hash(PASSWORD, 12);
    expect(hash.startsWith("$2b$12$")).toBe(true);
    expect(await bcrypt.compare(PASSWORD, hash)).toBe(true);
  });
});
