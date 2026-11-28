import type { NextConfig } from "next";
import fs from "node:fs";
import path from "node:path";

function readRootNextPublicApiUrl(): string | undefined {
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  const rootEnvPath = path.resolve(process.cwd(), "../../.env");
  if (!fs.existsSync(rootEnvPath)) return undefined;
  const content = fs.readFileSync(rootEnvPath, "utf8");
  const match = content.match(/^NEXT_PUBLIC_API_URL\s*=\s*"?([^"\r\n#]+)"?/m);
  return match?.[1]?.trim();
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_API_URL:
      readRootNextPublicApiUrl() ?? "http://localhost:4000",
  },
};

export default nextConfig;
