import { execFile } from "node:child_process";
import { TUNNEL_GATEWAY_V4 } from "../vpn/xrayConfig";
import { windowsHelperPath } from "./helperPath";
import { runNetworkService, usesNetworkService, type ServiceResult as HelperResult } from "./networkService";

/** A failed helper command; telemetry reports its Windows error code. */
export class KillSwitchError extends Error {
  constructor(message: string, readonly exitCode: number) {
    super(message);
    this.name = "KillSwitchError";
  }
}

export type KillSwitchCommandRunner = (arguments_: string[]) => Promise<HelperResult>;

interface WindowsKillSwitchOptions {
  platform?: NodeJS.Platform;
  appExecutablePath?: string;
  helperExecutablePath?: string;
  /** sing-box for TUIC; permitted like Xray because it dials the VPN server itself. */
  tuicExecutablePath?: () => string;
  trustTunnelExecutablePath?: () => string | undefined;
  run?: KillSwitchCommandRunner;
  onDiagnostic?: (event: string) => void;
}

// 40 × 250 ms: a slow machine (or an antivirus scanning each helper run) needs longer than 5 s.
const ALLOW_TUNNEL_RETRIES = 40;

export class WindowsKillSwitch {
  private active = false;
  private operation: Promise<unknown> = Promise.resolve();
  private readonly platform: NodeJS.Platform;
  private readonly appExecutablePath: string;
  private readonly helperExecutablePath: string;
  private readonly run: KillSwitchCommandRunner;
  private readonly tuicExecutablePath: (() => string) | undefined;
  private readonly trustTunnelExecutablePath: (() => string | undefined) | undefined;

  constructor(
    private readonly xrayExecutablePath: () => string,
    options: WindowsKillSwitchOptions = {},
  ) {
    this.platform = options.platform ?? process.platform;
    this.appExecutablePath = options.appExecutablePath ?? process.execPath;
    this.helperExecutablePath = options.helperExecutablePath ?? windowsHelperPath();
    const run: KillSwitchCommandRunner = options.run ?? ((arguments_) => {
      if (usesNetworkService()) {
        switch (arguments_[0]) {
          case "enable": return runNetworkService("guard-enable");
          case "status": return runNetworkService("guard-status");
          case "allow-tunnel": return runNetworkService("guard-allow-tunnel");
          case "disable": return runNetworkService("guard-disable");
        }
      }
      return runHelper(this.helperExecutablePath, arguments_);
    });
    this.run = async (args) => {
      const result = await run(args);
      // Record each failure before any retry can replace its cause.
      if (result.guardDetail) options.onDiagnostic?.(`kill_switch ${result.exitCode} ${args[0]} ${result.guardDetail}`);
      return result;
    };
    this.tuicExecutablePath = options.tuicExecutablePath;
    this.trustTunnelExecutablePath = options.trustTunnelExecutablePath;
  }

  async recover(): Promise<boolean> {
    return this.serialize(() => this.recoverBoundary());
  }

  private async recoverBoundary(): Promise<boolean> {
    if (this.platform !== "win32") return false;
    const status = await this.run(["status"]);
    if (status.exitCode === 2) return false;
    if (status.exitCode !== 3) this.assertSuccessful(status, "проверить состояние");
    await this.execute(...this.enableArguments());
    this.active = true;
    return true;
  }

  async ensureActive(shouldRestore: () => boolean): Promise<boolean> {
    return this.serialize(() => this.restoreBoundary(shouldRestore));
  }

  private async restoreBoundary(shouldRestore: () => boolean): Promise<boolean> {
    if (this.platform !== "win32" || !this.active) return false;
    const status = await this.run(["status"]);
    if (status.exitCode === 0) return false;
    if (status.exitCode !== 2 && status.exitCode !== 3) {
      this.assertSuccessful(status, "проверить состояние");
    }
    if (!shouldRestore()) return false;
    // Keep monitoring after a failed repair; active also records our intent.
    await this.execute(...this.enableArguments());
    return true;
  }

  async cleanupLegacyConfig(userDataPath: string): Promise<void> {
    if (this.platform !== "win32") return;
    await this.execute("cleanup-legacy", userDataPath);
  }

  async enable(): Promise<void> {
    return this.serialize(async () => {
      if (this.platform !== "win32" || this.active) return;
      await this.execute(...this.enableArguments());
      this.active = true;
    });
  }

  async allowTunnel(): Promise<void> {
    if (this.platform !== "win32" || !this.active) return;
    // Wintun can still be registering after Xray has passed its startup grace period.
    // Retry only ERROR_NOT_FOUND; permission/filter errors must fail immediately.
    for (let attempt = 0; attempt <= ALLOW_TUNNEL_RETRIES && this.active; attempt += 1) {
      const result = await this.serialize(() => this.active
        ? this.run(["allow-tunnel", "LevikVPN", TUNNEL_GATEWAY_V4])
        : Promise.resolve({ exitCode: 0, errorText: "" }));
      if (result.exitCode !== 1168 || attempt === ALLOW_TUNNEL_RETRIES) {
        this.assertSuccessful(result, "allow-tunnel");
        return;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
    }
  }

  async disable({ tunnelStopped = false } = {}): Promise<void> {
    return this.serialize(async () => {
      if (this.platform !== "win32") return;
      let result = await this.run(["disable"]);
      if (usesNetworkService() && !this.active && result.exitCode === 1062) return;
      // The service can lose the reply even after cleanup. Disable is idempotent.
      // Keep the retry in this operation so it cannot undo a later enable.
      if (tunnelStopped && result.exitCode === 31) {
        await new Promise<void>((resolve) => setTimeout(resolve, 250));
        result = await this.run(["disable"]);
      }
      this.assertSuccessful(result, "disable");
      this.active = false;
    });
  }

  isActive(): boolean {
    return this.active;
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const pending = this.operation.then(operation);
    this.operation = pending.catch(() => {});
    return pending;
  }

  private enableArguments(): string[] {
    const tuic = this.tuicExecutablePath?.();
    const trustTunnel = this.trustTunnelExecutablePath?.();
    return ["enable", this.appExecutablePath, this.xrayExecutablePath(), ...(tuic ? [tuic] : []),
      ...(tuic && trustTunnel ? [trustTunnel] : [])];
  }

  private async execute(...arguments_: string[]): Promise<void> {
    this.assertSuccessful(await this.run(arguments_), arguments_[0] ?? "выполнить операцию");
  }

  private assertSuccessful(result: HelperResult, operation: string): void {
    if (result.exitCode === 0) return;
    if (result.exitCode === 31 || result.guardDetail === "timeout" || result.guardDetail === "service_timeout") {
      const action = operation === "disable" ? "снять блокировку Kill Switch"
        : operation === "enable" ? "включить Kill Switch"
        : operation === "allow-tunnel" ? "разрешить туннель в Kill Switch" : "проверить состояние Kill Switch";
      const detail = result.guardDetail;
      const reason = detail === "launch:2" || detail === "launch:3" ? "Windows не нашла файл компонента защиты."
        : detail === "launch:5" ? "Windows отказала в доступе при запуске компонента защиты."
        : detail?.startsWith("launch:") ? "Windows не смогла запустить компонент защиты."
        : detail?.startsWith("wait:") ? "Не удалось получить результат работы компонента защиты."
        : detail === "timeout" || detail === "service_timeout" ? "Истекло время ожидания ответа."
        : detail?.startsWith("pipe_") ? "Связь со службой VPN прервалась."
        : detail === "exit" ? "Компонент защиты вернул ошибку." : "";
      throw new KillSwitchError([`Не удалось ${action} (код ${result.exitCode}).`, reason,
        "Сообщите поддержке текст ошибки и время сбоя."].filter(Boolean).join(" "), result.exitCode);
    }
    throw new KillSwitchError(`Kill Switch не удалось ${operation}: ${result.errorText || `код ${result.exitCode}`}`, result.exitCode);
  }
}

async function runHelper(executablePath: string, arguments_: string[]): Promise<HelperResult> {
  return await new Promise<HelperResult>((resolve, reject) => {
    execFile(executablePath, arguments_, {
      windowsHide: true,
      timeout: 15_000,
      maxBuffer: 256 * 1024,
    }, (error, _stdout, stderr) => {
      if (!error) {
        resolve({ exitCode: 0, errorText: stderr.trim() });
        return;
      }
      if (typeof error.code === "number") {
        // error.message only repeats the command line; an empty errorText reports the exit code.
        resolve({ exitCode: error.code, errorText: stderr.trim() });
        return;
      }
      reject(error);
    });
  });
}
