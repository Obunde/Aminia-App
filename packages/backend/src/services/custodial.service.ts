import { createKeyPairSignerFromBytes, generateKeyPairSigner, KeyPairSigner } from "@solana/kit";
import { CustodialRole } from "@prisma/client";
import { getEnv } from "../config/env.js";
import { decryptKeyMaterial, encryptKeyMaterial, sha256Hex } from "../lib/crypto.js";
import { prisma } from "../lib/prisma.js";

/**
 * Manages invisible custodial Solana accounts for buyers and sellers.
 * Private keys are AES-256-GCM encrypted at rest using CUSTODIAL_ENCRYPTION_KEY.
 */
export class CustodialAccountService {
  async getOrCreateCustodialAccount(params: {
    role: CustodialRole;
    normalizedPhone: string;
  }) {
    const externalRef = `${params.role.toLowerCase()}:${sha256Hex(params.normalizedPhone)}`;
    const existing = await prisma.custodialAccount.findUnique({
      where: { externalRef },
    });
    if (existing) {
      return existing;
    }

    const env = getEnv();
    const signer = await generateKeyPairSigner();
    const rawKeyBytes = await this.exportKeyPairBytes(signer);
    const encryptedKeyMaterial = encryptKeyMaterial(rawKeyBytes, env.CUSTODIAL_ENCRYPTION_KEY);

    return prisma.custodialAccount.create({
      data: {
        role: params.role,
        externalRef,
        solanaPubkey: signer.address,
        encryptedKeyMaterial,
      },
    });
  }

  async loadSigner(custodialAccountId: string): Promise<KeyPairSigner> {
    const record = await prisma.custodialAccount.findUniqueOrThrow({
      where: { id: custodialAccountId },
    });
    const env = getEnv();
    const rawKeyBytes = decryptKeyMaterial(
      record.encryptedKeyMaterial,
      env.CUSTODIAL_ENCRYPTION_KEY
    );
    return createKeyPairSignerFromBytes(rawKeyBytes);
  }

  private async exportKeyPairBytes(signer: KeyPairSigner): Promise<Uint8Array> {
    const privJwk = await crypto.subtle.exportKey("jwk", signer.keyPair.privateKey);
    const pubJwk = await crypto.subtle.exportKey("jwk", signer.keyPair.publicKey);
    const privBytes = Buffer.from(privJwk.d ?? "", "base64url");
    const pubBytes = Buffer.from(pubJwk.x ?? "", "base64url");
    const combined = new Uint8Array(64);
    combined.set(privBytes, 0);
    combined.set(pubBytes, 32);
    return combined;
  }
}
