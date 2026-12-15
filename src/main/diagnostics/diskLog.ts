import { appendFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

const MAX_FILE_BYTES = 1024 * 1024;
const FLUSH_DELAY_MS = 1_000;
const MAX_BUFFERED_LINES = 2_000;
const MAX_EVENTS = 20;
const EVENT_AGE_MS = 7 * 24 * 60 * 60_000;
const ACCESS_LINE = /\bfrom \S+ accepted \S+/;
const TIMED_LINE = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z) (.+)$/;
const EVENT_CODES = [
  /^service_unavailable -?\d{1,10}(?: (?:missing|helper_missing|starting|stopping|running|stopped:W?\d{1,10}|unknown))?$/,
  /^kill_switch -?\d{1,10}(?: (?:status|enable|disable|allow-tunnel) (?:(?:launch|wait):\d{1,10}|timeout|service_timeout|exit|pipe_deadline|pipe_write|pipe_read|unknown))?$/,
  /^(?:startup_failed|service_ready|connected|interface_unavailable|connection_error)$/,
  /^attempt_failed (?:helper_failed|config_invalid|core_start_failed|timeout|refused|reset|dns|tls|http_\d{1,3}|no_vpn_network|other)(?::(?:port_unavailable|tun_failed|core_start|core_panic))?$/,
];
const OWN_HOSTS = /^(?:[a-z0-9-]+\.)*leviknet\.(?:org|com)$/i;

/**
 * Removes what could identify the user or what they visit: addresses,
 * domains other than Levik's own, identifiers, e-mails and URL queries.
 */
export function redactLogLine(line: string): string {
  return line
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, "<email>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<id>")
    .replace(/\?[^\s"'<>]+/g, "?<query>")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "<ip>")
    // Full or "::"-compressed IPv6; clock times such as 13:14:04 do not match.
    .replace(/(?<![\w:.])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?)(?![\w:])/gi, "<ip6>")
    .replace(/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\b/gi, (host) => OWN_HOSTS.test(host) || /^\w+\.(?:exe|dll|json|ts|js|go)$/i.test(host) ? host : "<host>")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "<secret>")
    .slice(0, 1_000);
}

export interface SupportLog {
  recent: string;
  events: string[];
}

// Keep only fixed codes in the longer-lived history, never raw log details.
// Recognize the previous client's messages too, including rotated logs.
function diagnosticEvent(line: string): string | undefined {
  if (line.startsWith("kill_switch ")) return line;
  const service = /^Levik VPN network service unavailable \(code (-?\d{1,10})\)(.*)$/.exec(line);
  if (service) return "service_unavailable " + service[1] + service[2];
  if (line === "Levik VPN network service ready") return "service_ready";
  if (line.startsWith("Состояние: connected")) return "connected";
  if (line.startsWith("Определение интерфейса (Win32):")) return "interface_unavailable";
  const attempt = /^(?:Сбой подключения|Ошибка подключения до остановки туннеля): (.+)$/.exec(line);
  if (attempt) return "attempt_failed " + attempt[1];
  const guard = /Kill Switch.*?код (-?\d{1,10})\b/i.exec(line);
  if (guard) return "kill_switch " + guard[1];
  if (line.startsWith("Запуск не удался:")) return "startup_failed";
  if (line.startsWith("Состояние: error")) return "connection_error";
  return undefined;
}

// One timestamp per distinct event keeps a repeating failure from crowding
// out its cause. Revalidate the on-disk history before including it.
function latestEvents(lines: string[], now: number): string[] {
  const latest = new Map<string, string>();
  for (const line of lines) {
    const match = TIMED_LINE.exec(line);
    if (!match) continue;
    const key = match[2]!;
    if (!EVENT_CODES.some((pattern) => pattern.test(key))) continue;
    const timestamp = Date.parse(match[1]!);
    if (!Number.isFinite(timestamp) || timestamp < now - EVENT_AGE_MS || timestamp > now) continue;
    if (line > (latest.get(key) ?? "")) latest.set(key, line);
  }
  return [...latest.values()].sort().slice(-MAX_EVENTS);
}

/** Two rotating logs and a small, local history for opt-in reports. */
export class DiskLog {
  private buffer: string[] = [];
  private events: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly directory: string, private readonly now: () => Date = () => new Date()) {}

  write(line: string): void {
    // Per-connection core lines name visited sites and add no diagnostic value.
    if (ACCESS_LINE.test(line) || /\[(?:Info|Debug)\]|\bINFO\b|\bDEBUG\b/.test(line)) return;
    const now = this.now();
    const timestamp = now.toISOString();
    const event = diagnosticEvent(line);
    if (event) this.events = latestEvents([...this.events, timestamp + " " + event], now.getTime());
    if (this.buffer.length >= MAX_BUFFERED_LINES) this.buffer.shift();
    this.buffer.push(timestamp + " " + redactLogLine(line));
    if (!this.timer) {
      this.timer = setTimeout(() => void this.flush(), FLUSH_DELAY_MS);
      this.timer.unref?.();
    }
  }

  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.buffer.length) return this.writing;
    const chunk = `${this.buffer.join("\n")}\n`;
    const events = this.events;
    this.events = [];
    this.buffer = [];
    this.writing = this.writing.then(async () => {
      await mkdir(this.directory, { recursive: true });
      if (events.length) await this.saveEvents(events).catch(() => {});
      await this.append(chunk);
    }).catch(() => {});
    return this.writing;
  }

  async read(maxBytes = MAX_FILE_BYTES): Promise<SupportLog> {
    await this.flush();
    const [older, newer, history] = await Promise.all([this.readFile(".1"), this.readFile(""), this.readFile(".events")]);
    const events = history.split("\n");
    const recent: string[] = [];
    for (const line of (older + newer).split("\n").reverse()) {
      if (!line || ACCESS_LINE.test(line)) continue;
      const match = TIMED_LINE.exec(line);
      const event = match && diagnosticEvent(match[2]!);
      if (event) events.push(match[1] + " " + event);
      maxBytes -= Buffer.byteLength(line) + 1;
      if (maxBytes >= 0) recent.push(line + "\n");
    }
    return { recent: recent.reverse().join(""), events: latestEvents(events, this.now().getTime()) };
  }

  private readFile(suffix: string): Promise<string> {
    return readFile(this.path(suffix), "utf8").catch(() => "");
  }

  private async saveEvents(events: string[]): Promise<void> {
    const previous = await this.readFile(".events");
    const lines = latestEvents([...previous.split("\n"), ...events], this.now().getTime());
    await writeFile(this.path(".events.tmp"), lines.join("\n"), { mode: 0o600 });
    await rename(this.path(".events.tmp"), this.path(".events"));
  }

  private async append(chunk: string): Promise<void> {
    const size = await stat(this.path("")).then((info) => info.size).catch(() => 0);
    if (size + Buffer.byteLength(chunk) > MAX_FILE_BYTES) await rename(this.path(""), this.path(".1")).catch(() => {});
    await appendFile(this.path(""), chunk, { mode: 0o600 });
  }

  private path(suffix: string): string {
    return join(this.directory, `levik-vpn.log${suffix}`);
  }
}
