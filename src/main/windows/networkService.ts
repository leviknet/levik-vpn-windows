import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { app } from "electron";
import { compiledServiceRoutes, type ServiceRouteAuth } from "../vpn/serviceRoutes";
import { TUNNEL_HEALTH_TAG } from "../vpn/tunnelHealth";
import { windowsHelperPath } from "./helperPath";

export const NETWORK_SERVICE_UNAVAILABLE = "Служба Levik VPN недоступна. Повторите установку приложения для всех пользователей Windows.";

type ServiceCommand = "check" | "core-stop" | "guard-status" | "guard-enable" | "guard-allow-tunnel" | "guard-disable" | "dns-enable" | "dns-disable";

export interface ServiceResult {
  exitCode: number;
  errorText: string;
  serviceState?: string;
  guardDetail?: string;
}

/** Ignore all free-form output, including command lines and Windows paths. */
export function guardDiagnostic(stdout: string): string {
  const label = stdout.trim();
  return /^(?:(?:launch|wait):\d{1,10}|timeout|exit|pipe_deadline|pipe_write|pipe_read)$/.test(label) ? label : "unknown";
}

export function usesNetworkService(): boolean {
  return process.platform === "win32" && app.isPackaged;
}

export function networkServicePath(): string {
  return join(dirname(windowsHelperPath()), "levik-vpn-service.exe");
}

export function runNetworkService(command: ServiceCommand): Promise<ServiceResult> {
  return new Promise((resolve) => {
    execFile(networkServicePath(), [command], { windowsHide: true, timeout: 23_000, maxBuffer: 4096 }, (error, stdout) => {
      const exitCode = error ? typeof error.code === "number" ? error.code : 1062 : 0;
      const result = { exitCode, errorText: exitCode === 1062 ? NETWORK_SERVICE_UNAVAILABLE : "" };
      if (!error) return resolve(result);
      if (command.startsWith("guard-")) {
        if (error.killed) return resolve({ ...result, guardDetail: "service_timeout" });
        if (exitCode === 31 || exitCode === 1) return resolve({ ...result, guardDetail: guardDiagnostic(stdout) });
      }
      if (command !== "check") return resolve(result);
      const label = stdout.trim();
      const serviceState = error.code === "ENOENT" ? "helper_missing"
        : /^(?:missing|starting|stopping|running|stopped:W?\d{1,10})$/.test(label) ? label : "unknown";
      resolve({ ...result, serviceState });
    });
  });
}

export async function updateWindowsDnsPolicy(enabled: boolean): Promise<void> {
  const result = await runNetworkService(enabled ? "dns-enable" : "dns-disable");
  if (result.exitCode !== 0) throw new Error(result.errorText || "Не удалось применить политику DNS Windows.");
}

/** The service never exposes a privileged RoutingService on an unauthenticated listener. */
export function networkServiceConfig(
  original: Record<string, unknown>,
  bound: Record<string, unknown>,
): { config: Record<string, unknown>; auth: ServiceRouteAuth; healthAuthorization: string } {
  const existing = compiledServiceRoutes(original)?.auth;
  const auth = existing ?? { port: 47187, user: "levik-service", password: randomBytes(24).toString("hex") };
  const config = structuredClone(bound);
  const account = { user: auth.user, pass: auth.password };
  const inbounds = config.inbounds as Array<Record<string, unknown>>;
  const health = inbounds.find((inbound) => inbound.tag === TUNNEL_HEALTH_TAG);
  if (!health) throw new Error("Настройка локальной проверки VPN отсутствует");
  health.settings = { ...(health.settings as Record<string, unknown>), accounts: [account] };
  if (!existing) {
    inbounds.push({
      tag: "levik-service-api-in", protocol: "http", listen: "127.0.0.1", port: auth.port,
      settings: { accounts: [account], allowTransparent: false },
    });
    const routing = config.routing as { rules: unknown[] };
    routing.rules.unshift({ type: "field", inboundTag: ["levik-service-api-in"], outboundTag: "levik-api" });
  }
  const api = config.api as Record<string, unknown>;
  delete api.listen;
  return { config, auth, healthAuthorization: `Basic ${Buffer.from(`${auth.user}:${auth.password}`).toString("base64")}` };
}
