import { app, BrowserWindow, dialog, Menu, nativeImage, Notification, powerMonitor, Tray } from "electron";
import { join } from "node:path";
import { DESKTOP_LOCALE_ARGUMENT, preferredDesktopLocale, resolveDesktopLocale, type DesktopLocale } from "../desktop-core/shared/locale";
import { nativeMessages } from "../desktop-core/shared/nativeLocale";
import type { AppSnapshot, AppTab, ConnectionStatus } from "../shared/contracts";
import { AppController } from "./appController";
import { DiskLog, redactLogLine } from "./diagnostics/diskLog";
import { openCabinet, registerIpc } from "./ipc";
import { startElevated } from "./windows/elevation";
import { DEEP_LINK_SCHEME, deepLinkFromArgv } from "./platform/links";
import type { AppNotice } from "./platform/notices";

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let controller: AppController | null = null;
let quitting = false;
let lastTrayKey = "";
let started = false;
let relaunching = false;
let desktopLocale: DesktopLocale = "ru";
let nativeCopy = nativeMessages(desktopLocale);
/** A levik:// link that arrived before the window was ready. */
let pendingLink: AppTab | null = deepLinkFromArgv(process.argv);

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();

app.on("second-instance", (_event, argv) => {
  showWindow();
  const tab = deepLinkFromArgv(argv);
  if (tab) openLink(tab);
});

app.whenReady().then(async () => {
  desktopLocale = resolveDesktopLocale(app.getPreferredSystemLanguages());
  nativeCopy = nativeMessages(desktopLocale);
  app.setAppUserModelId("com.leviknet.vpn.windows");
  // Installed builds only: a development run would register electron.exe instead.
  if (app.isPackaged) app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
  controller = new AppController();
  mainWindow = createWindow();
  registerIpc(controller, mainWindow, { relaunchAsAdministrator }, () => controller?.uiLocale() ?? desktopLocale);
  createTray();
  controller.on("changed", updateTray);
  controller.on("updateInstalling", () => { quitting = true; });
  controller.on("notify", showNotice);
  powerMonitor.on("suspend", () => controller?.recordPowerEvent("suspend"));
  powerMonitor.on("resume", () => {
    controller?.recordPowerEvent("resume");
    void controller?.restoreAfterSystemResume();
  });
  powerMonitor.on("unlock-screen", () => void controller?.restoreAfterSystemResume());
  await controller.initialize();
  mainWindow.show();
  started = true;
  if (pendingLink) {
    const tab = pendingLink;
    pendingLink = null;
    // The renderer listens for navigation once its page has loaded.
    if (mainWindow.webContents.isLoading()) mainWindow.webContents.once("did-finish-load", () => openLink(tab));
    else openLink(tab);
  }
}).catch(async (error: unknown) => {
  // A NUL in the text would cut the dialog short, and the flush must precede its modal loop.
  const message = redactLogLine(error instanceof Error ? error.message : String(error));
  console.error("Levik VPN startup failed", message);
  const log = new DiskLog(join(app.getPath("userData"), "logs"));
  log.write(`Запуск не удался: ${message}`);
  await log.flush();
  dialog.showErrorBox(nativeCopy.dialog.startupError, message);
  app.quit();
});

app.on("activate", () => showWindow());

app.on("before-quit", (event) => {
  if (quitting || !controller) return;
  event.preventDefault();
  quitting = true;
  if (controller.hasUpdateReadyOnQuit()) {
    void controller.installUpdate().catch(() => {
      quitting = false;
      showWindow();
      dialog.showErrorBox(nativeCopy.dialog.updateFailed, nativeCopy.dialog.updateFailedHelp);
    });
    return;
  }
  void controller.shutdown().then(() => app.quit()).catch(() => {
    quitting = false;
    showWindow();
    dialog.showErrorBox(nativeCopy.dialog.shutdownFailed, nativeCopy.dialog.shutdownFailedHelp);
  });
});

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 400,
    minHeight: 620,
    show: false,
    backgroundColor: "#090e18",
    title: "Levik VPN",
    icon: applicationIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "..", "preload.js"),
      additionalArguments: [DESKTOP_LOCALE_ARGUMENT + desktopLocale],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  });
  window.loadFile(join(__dirname, "..", "renderer", "index.html"));
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    if (controller?.snapshot().settings.closeToTray ?? true) window.hide();
    else requestQuit();
  });
  window.on("focus", () => controller?.returnedFromCabinet());
  window.on("show", refreshTrayMenu);
  window.on("hide", refreshTrayMenu);
  return window;
}

function createTray(): void {
  const icon = trayIcon("disconnected");
  if (icon.isEmpty()) {
    console.error("Levik VPN tray icon is unavailable; continuing without tray");
    return;
  }
  tray = new Tray(icon);
  tray.setToolTip(`Levik VPN — ${nativeCopy.tray.status.disconnected}`);
  tray.on("click", () => toggleWindow());
  updateTray(controller?.snapshot());
}

function updateTray(snapshot?: AppSnapshot): void {
  if (!tray) return;
  desktopLocale = preferredDesktopLocale(snapshot?.settings.language, resolveDesktopLocale(app.getPreferredSystemLanguages?.() ?? []));
  nativeCopy = nativeMessages(desktopLocale);
  const copy = nativeCopy.tray;
  const status = snapshot?.status ?? "disconnected";
  const server = snapshot?.servers.find((item) => item.id === snapshot.selectedServerId);
  const favorites = new Set(snapshot?.settings.favoriteServerIds ?? []);
  const countries = [...new Set((snapshot?.servers ?? []).filter((item) => favorites.has(item.id))
    .map((item) => item.countryCode.toUpperCase()).filter((code) => /^[A-Z]{2}$/.test(code)))];
  const available = snapshot?.sessionAvailable === true && !snapshot.guest && !snapshot.update.required;
  const key = JSON.stringify([desktopLocale, status, server?.id, snapshot?.settings.routingMode, countries, available, snapshot?.pauseUntil]);
  if (key === lastTrayKey) return;
  lastTrayKey = key;
  tray.setImage(trayIcon(status));
  const statusText = copy.status[status];
  tray.setToolTip(`Levik VPN — ${statusText}${server ? ` · ${server.name}` : ""}`);
  const transitional = ["connecting", "reconnecting", "disconnecting"].includes(status);
  const actions: Electron.MenuItemConstructorOptions[] = [];
  if (available && snapshot) {
    if (snapshot.pauseUntil) {
      const time = new Intl.DateTimeFormat(desktopLocale, { hour: "2-digit", minute: "2-digit" }).format(snapshot.pauseUntil);
      actions.push({ label: copy.pausedUntil(time), enabled: false });
    } else if (status === "connected") {
      actions.push({
        label: copy.pause,
        submenu: ([15, 60] as const).map((minutes) => ({
          label: minutes === 15 ? copy.pause15 : copy.pause60,
          click: () => runTrayAction(() => controller?.pauseVpn(minutes)),
        })),
      });
    }
    const labels = new Intl.DisplayNames([desktopLocale], { type: "region" });
    if (countries.length) {
      actions.push({
        label: copy.favorites,
        enabled: !transitional,
        submenu: countries.map((country) => ({
          label: labels.of(country) ?? country,
          click: () => runTrayAction(() => controller?.chooseCountry(country)),
        })),
      });
    }
    const modes = ["global", "bypassRu", "blockedOnly"] as const;
    actions.push({
      label: copy.mode,
      enabled: !transitional,
      submenu: modes.map((routingMode) => ({
        label: copy.routing[routingMode], type: "radio", checked: snapshot.settings.routingMode === routingMode,
        click: () => runTrayAction(() => controller?.updateSettings({ routingMode })),
      })),
    });
  }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: mainWindow?.isVisible() ? copy.hide : copy.show, click: () => toggleWindow() },
    { type: "separator" },
    { label: copy.connect, enabled: !transitional && status !== "connected", click: () => runTrayAction(() => controller?.connect()) },
    { label: copy.disconnect, enabled: ["connecting", "connected", "reconnecting", "error"].includes(status), click: () => runTrayAction(() => controller?.disconnect()) },
    { type: "separator" },
    ...actions,
    { label: copy.rules, click: () => runTrayAction(() => (controller ? openCabinet(controller, "/dashboard/rules") : undefined)) },
    { type: "separator" },
    { label: copy.quit, click: requestQuit },
  ]));
}

function trayIcon(status: ConnectionStatus): Electron.NativeImage {
  const tone = status === "connected" ? "connected" : "disconnected";
  const statusIcon = nativeImage.createFromPath(join(__dirname, "..", "assets", `tray-${tone}.png`));
  if (!statusIcon.isEmpty()) return statusIcon.resize({ width: 16, height: 16 });
  return nativeImage.createFromPath(applicationIconPath()).resize({ width: 16, height: 16 });
}

function applicationIconPath(): string {
  return join(__dirname, "..", "assets", "icon.ico");
}

function openLink(tab: AppTab): void {
  if (!controller || !mainWindow || !started) {
    pendingLink = tab;
    return;
  }
  showWindow();
  controller.handleDeepLink(tab);
}

function showNotice(notice: AppNotice): void {
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title: notice.title, body: notice.body, icon: applicationIconPath() });
  notification.on("click", () => {
    const cabinet = notice.cabinet;
    if (cabinet && controller) void openCabinet(controller, cabinet).catch(() => openLink(notice.tab));
    else openLink(notice.tab);
  });
  notification.show();
}

function showWindow(): void {
  if (!mainWindow) return;
  mainWindow.show();
  mainWindow.focus();
}

function toggleWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isVisible()) mainWindow.hide();
  else showWindow();
}

function refreshTrayMenu(): void {
  lastTrayKey = "";
  updateTray(controller?.snapshot());
}

/**
 * The elevated copy must get the single-instance lock, so this one lets go of
 * it first and takes it back when the user declines the UAC prompt.
 */
async function relaunchAsAdministrator(): Promise<void> {
  if (relaunching || quitting) return;
  relaunching = true;
  app.releaseSingleInstanceLock();
  try {
    // A development run starts electron.exe with the app folder; links are not carried over.
    await startElevated(process.execPath, app.isPackaged ? [] : [app.getAppPath()]);
  } catch (error) {
    relaunching = false;
    if (!app.requestSingleInstanceLock()) app.quit();
    throw error;
  }
  requestQuit();
}

function requestQuit(): void {
  if (!quitting) app.quit();
}

function runTrayAction(action: () => Promise<void> | undefined): void {
  void action()?.catch(() => showWindow());
}
