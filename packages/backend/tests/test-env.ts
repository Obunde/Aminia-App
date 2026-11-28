import { createKeyPairSignerFromBytes } from '@solana/kit';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 1. Try to load the .env from the backend folder, then the root folder
const envPaths = [
  path.resolve(__dirname, '../.env'),       // packages/backend/.env
  path.resolve(__dirname, '../../../.env'), // Aminia-App/.env (root)
  path.resolve(process.cwd(), '.env')       // Current directory
];

let loadedPath = "None";
for (const envPath of envPaths) {
  if (fs.existsSync(envPath)) {
    console.log(`\n📁 Found .env file at: ${envPath}`);
    dotenv.config({ path: envPath, override: true });
    loadedPath = envPath;
    break; // Stop after finding the first valid file
  }
}

if (loadedPath === "None") {
  console.error("\n❌ Could not find any .env file. Please create one in packages/backend/");
  process.exit(1);
}

async function testSetup() {
  console.log("🔍 Testing Environment Configuration...\n");

  // 2. Check if the variables actually exist before parsing
  if (!process.env.TREASURY_KEYPAIR_SECRET || !process.env.ADMIN_KEYPAIR_SECRET) {
    console.error("❌ ERROR: Found the .env file, but it is missing TREASURY_KEYPAIR_SECRET or ADMIN_KEYPAIR_SECRET.");
    console.log("Make sure the variables are spelled correctly and have values.");
    return;
  }

  // 3. Test loading the keypairs
  try {
    const treasuryBytes = new Uint8Array(JSON.parse(process.env.TREASURY_KEYPAIR_SECRET));
    const adminBytes = new Uint8Array(JSON.parse(process.env.ADMIN_KEYPAIR_SECRET));

    const treasurySigner = await createKeyPairSignerFromBytes(treasuryBytes);
    const adminSigner = await createKeyPairSignerFromBytes(adminBytes);

    console.log("✅ Treasury Wallet Loaded:", treasurySigner.address);
    console.log("✅ Admin Wallet Loaded:   ", adminSigner.address);
    console.log("✅ Kora Fee Payer Pubkey:", process.env.KORA_FEE_PAYER_PUBKEY || "Not set");
    
    if (treasurySigner.address === adminSigner.address) {
      console.error("❌ ERROR: Treasury and Admin wallets are the same!");
    } else {
      console.log("✅ Security Check: Treasury and Admin are separate wallets.\n");
    }
  } catch (error: any) {
    console.error("❌ Failed to parse keypairs. Check your JSON array formatting:", error.message);
    return;
  }

  // 4. Test Kora Connection
  console.log("🔍 Testing Kora Connection...");
  if (!process.env.KORA_RPC_URL || !process.env.KORA_API_KEY) {
    console.error("❌ ERROR: KORA_RPC_URL or KORA_API_KEY is missing from .env");
    return;
  }

  try {
    const response = await fetch(process.env.KORA_RPC_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.KORA_API_KEY,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getConfig",
        params: []
      })
    });

    const data = await response.json();

    if (response.ok && data.result) {
      console.log("✅ Successfully connected to Kora!");
      console.log("   Kora Version:", data.result.version || "Unknown");
    } else {
      console.error("❌ Kora Rejected the Request:", data.error?.message || response.statusText);
      console.log("   Check if KORA_API_KEY matches the one in kora.toml!");
    }
  } catch (error: any) {
    console.error("❌ Failed to reach Kora. Is the Docker container running?", error.message);
  }
}

testSetup();