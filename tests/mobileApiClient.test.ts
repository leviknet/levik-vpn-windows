import { afterEach, describe, expect, it, vi } from "vitest";
import type { DesktopLocale } from "../src/desktop-core/shared/locale";
import { DeviceIdentity } from "../src/main/security/deviceIdentity";
import { RequestSigner } from "../src/main/security/requestSigner";
import {
  isAuthenticationRejected,
  MobileApiClient,
} from "../src/main/api/mobileApiClient";

function client(locale: DesktopLocale = "ru"): MobileApiClient {
  return new MobileApiClient(
    "https://leviknet.com",
    new RequestSigner(DeviceIdentity.create()),
    "1.2.3",
    undefined,
    () => locale,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("Mobile API authentication rejection", () => {
  it.each([
    ["ru", "Синхронизируйте время"],
    ["en", "Sync your computer’s clock"],
  ] as const)("explains clock skew during sign-in without rejecting the session (%s)", async (locale, hint) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      ok: false, error: { code: "stale_request" },
    }, { status: 401 })));

    await expect(client(locale).createChallenge({})).rejects.toMatchObject({
      code: "stale_request",
      authenticationRejected: false,
      message: expect.stringContaining(hint),
    });
  });

  it("authorizes an activation code with the current session", async () => {
    let capturedBody = "";
    const fetchMock = vi.fn(async (_url: URL, init?: RequestInit) => {
      capturedBody = Buffer.from(init?.body as Uint8Array).toString("utf8");
      return new Response(JSON.stringify({ ok: true, state: "authorized" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await client().authorizeActivation("stored-token", "ABCD-EFGH-JKMN-PQRS");

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://leviknet.com/api/mobile/v1/activation/authorize");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer stored-token" });
    expect(capturedBody).toBe('{"code":"ABCD-EFGH-JKMN-PQRS"}');
  });

  it("does not treat a malformed intermediary 401 response as a definitive logout", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("offline", {
      status: 401,
      headers: { "Content-Type": "text/html" },
    })));

    const error = await client().account("stored-token").catch((caught: unknown) => caught);

    expect(isAuthenticationRejected(error)).toBe(false);
  });

  it("recognizes a valid API unauthorized response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      ok: false,
      error: { code: "unauthorized" },
    }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    })));

    const error = await client().account("expired-token").catch((caught: unknown) => caught);

    expect(isAuthenticationRejected(error)).toBe(true);
  });
});

it("opts in to dedicated IP metadata and posts a signed order only on request", async () => {
  const calls: RequestInit[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: URL, init: RequestInit) => {
    calls.push({ ...init, body: init.body?.toString() ?? null });
    return Response.json({ ok: true });
  }));
  const api = client();
  await api.account("session");
  expect(calls[0]?.headers).toMatchObject({ "X-Levik-Personal-IP": "1", "X-Levik-Access-Details": "1" });
  const request = { kind: "personal_ip", country: "GB", subscriptionId: "test", paymentMethodId: "crypto" } as const;
  await api.createPersonalOrder("session", request);
  expect(calls).toHaveLength(2);
  expect(calls[1]?.headers).toMatchObject({ "X-Levik-Signature": expect.any(String) });
  expect(calls[1]?.body?.toString()).toBe(JSON.stringify(request));
});
