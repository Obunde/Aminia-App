import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { kesToUsdcMicro, PretiumAdapter } from "../src/adapters/fiat-bridge.js";
import { computeAgreementHash, maskMsisdn, normalizeMsisdn } from "../src/lib/crypto.js";

test("MSISDN normalization and masking hides PII safely", () => {
  assert.equal(normalizeMsisdn("0712345678"), "254712345678");
  assert.equal(normalizeMsisdn("+254712345678"), "254712345678");
  assert.equal(maskMsisdn("0712345678"), "+25471****678");
});

test("Agreement hash is deterministic for canonical trade parameters", () => {
  const a = computeAgreementHash({
    tradeReference: "ORD-2026-8841",
    buyerExternalRef: "buyer:abc",
    sellerExternalRef: "seller:xyz",
    category: "DIGITAL_SERVICE",
    itemTitle: "UI/UX Design & Frontend Milestone 1",
    quantity: 1,
    amountUsdcMicro: 650_000_000n,
  });
  const b = computeAgreementHash({
    tradeReference: "ORD-2026-8841",
    buyerExternalRef: "buyer:abc",
    sellerExternalRef: "seller:xyz",
    category: "DIGITAL_SERVICE",
    itemTitle: "  ui/ux design & frontend milestone 1 ",
    quantity: 1,
    amountUsdcMicro: 650_000_000n,
  });
  assert.equal(a.hex, b.hex);
  assert.equal(a.bytes.length, 32);
});

test("KES to 6-decimal USDC conversion rounds to micro-units", () => {
  assert.equal(kesToUsdcMicro(12950, 129.5), 100_000_000n);
});

test("PretiumAdapter verifies HMAC-SHA256 webhook signatures in constant time", () => {
  const secret = "test_pretium_webhook_secret_123456";
  const adapter = new PretiumAdapter({
    baseUrl: "https://sandbox.api.pretium.africa",
    apiKey: "test-key",
    webhookSecret: secret,
  });

  const payload = JSON.stringify({
    transaction_code: "PRT-ON-1001",
    receipt_number: "UAB49KL201",
    amount_usdc: "100.000000",
  });
  const validSig = createHmac("sha256", secret).update(payload).digest("hex");

  assert.equal(adapter.verifyWebhookSignature(payload, validSig), true);
  assert.equal(adapter.verifyWebhookSignature(payload, `sha256=${validSig}`), true);
  assert.equal(adapter.verifyWebhookSignature(payload, "deadbeef"), false);
});
