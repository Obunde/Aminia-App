import assert from "node:assert/strict";
import test from "node:test";
import { assertEscrowPartyAccess } from "../src/middleware/auth.js";
import {
  hashPassword,
  signAuthToken,
  verifyPassword,
  verifySignedAuthToken,
} from "../src/services/auth.service.js";

test("scrypt password hashing uses random salts and verifies securely", () => {
  const hashA = hashPassword("CommerceVault#2026");
  const hashB = hashPassword("CommerceVault#2026");

  assert.notEqual(hashA, hashB);
  assert.equal(verifyPassword("CommerceVault#2026", hashA), true);
  assert.equal(verifyPassword("WrongPassword", hashA), false);
});

test("signed role tokens verify HMAC integrity and reject tampering", () => {
  const secret = "test_role_signing_secret_32_bytes_min";
  const token = signAuthToken(
    { sub: "usr_buyer_1", email: "buyer@acornstudio.co.ke", role: "BUYER" },
    secret
  );

  const verified = verifySignedAuthToken(token, secret);
  assert.ok(verified);
  assert.equal(verified.sub, "usr_buyer_1");
  assert.equal(verified.role, "BUYER");

  const tampered = `${token.slice(0, -4)}dead`;
  assert.equal(verifySignedAuthToken(tampered, secret), null);
});

test("RBAC party ownership check isolates BUYER, SELLER, and ADMIN access", () => {
  const escrow = { buyerUserId: "buyer_1", sellerUserId: "seller_1" };

  assert.equal(
    assertEscrowPartyAccess(escrow, { role: "BUYER", subject: "buyer_1" }),
    true
  );
  assert.equal(
    assertEscrowPartyAccess(escrow, { role: "BUYER", subject: "buyer_2" }),
    false
  );
  assert.equal(
    assertEscrowPartyAccess(escrow, { role: "SELLER", subject: "seller_1" }),
    true
  );
  assert.equal(
    assertEscrowPartyAccess(escrow, { role: "SELLER", subject: "seller_9" }),
    false
  );
  assert.equal(
    assertEscrowPartyAccess(escrow, { role: "ADMIN", subject: "admin_1" }),
    true
  );
});
