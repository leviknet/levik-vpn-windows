// Codes from docs/connection-telemetry.md. Raw errors and log lines never
// leave the device; only these fixed identifiers do.

export type ProtocolName =
  | "vless-reality" | "vless-xhttp" | "vless-ws" | "vless-grpc" | "vless-tcp"
  | "hysteria2" | "tuic" | "trojan" | "shadowsocks" | "relay" | "yandex" | "other";

export { probeErrorCode } from "../../desktop-core/main/telemetry/probeErrorCode";

import { classifyCoreLogLine as classifyCoreLine } from "../../desktop-core/main/telemetry/coreLog";

// Wintun can report a duplicate inbound without naming the adapter.
export function classifyCoreLogLine(line: string): string | null {
  const code = classifyCoreLine(line);
  if (code === "core_start" && /failed to start inbound handler.*(?:already exists|0x000000b7|0xc0000035)/i.test(line)) {
    return "inbound_conflict";
  }
  return code;
}

/** Adapter names are localized and user-editable, so this is a best guess. */
export function networkTypeOfInterface(name: string | null): "wifi" | "cellular" | "ethernet" | "unknown" {
  if (!name) return "unknown";
  if (/wi-?fi|wlan|wireless|беспровод/i.test(name)) return "wifi";
  if (/cellular|mobile|wwan|lte|5g|сотов|мобильн/i.test(name)) return "cellular";
  if (/ethernet|local area connection|подключение по локальной сети/i.test(name)) return "ethernet";
  return "unknown";
}

type ServerLike = { tuic?: unknown; outbound: Record<string, unknown> };

export function protocolOf(server: ServerLike): ProtocolName {
  if (server.tuic) return "tuic";
  const protocol = typeof server.outbound.protocol === "string" ? server.outbound.protocol.toLowerCase() : "";
  const stream = isRecord(server.outbound.streamSettings) ? server.outbound.streamSettings : {};
  const network = typeof stream.network === "string" ? stream.network.toLowerCase() : "tcp";
  const security = typeof stream.security === "string" ? stream.security.toLowerCase() : "none";
  switch (protocol) {
    case "vless":
      if (network === "xhttp" || network === "splithttp") return "vless-xhttp";
      if (network === "ws") return "vless-ws";
      if (network === "grpc") return "vless-grpc";
      return security === "reality" ? "vless-reality" : "vless-tcp";
    case "hysteria":
    case "hysteria2":
      return "hysteria2";
    case "tuic":
      return "tuic";
    case "trojan":
      return "trojan";
    case "shadowsocks":
      return "shadowsocks";
    default:
      return "other";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
