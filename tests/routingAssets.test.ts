import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RoutingAssetsStore, verifyRoutingAsset } from "../src/desktop-core/main/platform/routingAssets";

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const DAY = 86_400_000;

function artifact(sequence: number, now: number, expired = false) {
  const body = Buffer.from(JSON.stringify({
    schema: 1,
    keyId: "levik-config-p256-v1",
    sequence,
    issuedAt: new Date(now - 2 * DAY).toISOString(),
    expiresAt: new Date(now + (expired ? -DAY : DAY)).toISOString(),
    ruIpv4: Array.from({ length: 1000 }, (_, i) => `5.${i >> 8}.${i & 255}.0/24`),
    ruIpv6: Array.from({ length: 100 }, (_, i) => `2a00:${i.toString(16)}::/32`),
  }));
  return { body, signature: sign("sha256", body, privateKey).toString("base64") };
}

describe("signed routing assets", () => {
  it("requires a valid signature and valid CIDRs", () => {
    const now = Date.now();
    const { body, signature } = artifact(2, now);
    expect(verifyRoutingAsset(body, signature, publicKey, now)?.russianCidrs).toHaveLength(1100);
    const tampered = Buffer.from(body.toString().replace("5.0.0.0/24", "0.0.0.0/0"));
    expect(verifyRoutingAsset(tampered, signature, publicKey, now)).toBeNull();
    expect(verifyRoutingAsset(tampered, sign("sha256", tampered, privateKey).toString("base64"), publicKey, now)).toBeNull();
  });

  it("falls back on an expired cache, rejects older mirrors and persists a newer valid list", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "levik-routing-test-"));
    try {
      const path = join(scratch, "routes.json");
      const now = Date.now();
      const expired = artifact(2, now, true);
      await writeFile(path, JSON.stringify({ body: expired.body.toString("base64"), signature: expired.signature }));
      const older = artifact(1, now);
      const newer = artifact(3, now);
      const fetch: typeof globalThis.fetch = async (input) => {
        const url = new URL(String(input));
        const { body, signature } = url.hostname === "api.cloudnote-sync.xyz" ? older : newer;
        return new Response(url.pathname.endsWith(".sig") ? signature : body.toString("utf8"));
      };
      const store = new RoutingAssetsStore(path, fetch, publicKey);
      await store.load();
      expect(store.russianCidrs()).toBeUndefined();
      await store.refresh();
      expect(store.russianCidrs()).toHaveLength(1100);
      const cache = JSON.parse(await readFile(path, "utf8"));
      expect(cache.signature).toBe(newer.signature);
      const reloaded = new RoutingAssetsStore(path, fetch, publicKey);
      await reloaded.load();
      expect(reloaded.russianCidrs()).toEqual(store.russianCidrs());
    } finally {
      await rm(scratch, { recursive: true });
    }
  });
});
