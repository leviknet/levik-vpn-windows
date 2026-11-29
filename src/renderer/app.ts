import { preferredDesktopLocale } from "../desktop-core/shared/locale";
import { loadingSkeleton } from "../desktop-core/renderer/loading";
import { requiredUpdateDialog } from "../desktop-core/renderer/requiredUpdate";
import { KeyboardNavigation, patchHtml, tabKeyShortcut } from "../desktop-core/renderer/accessibility";
import { desktopMessages } from "../desktop-core/renderer/locale";
import { desktopFeatureMessages } from "../desktop-core/renderer/featureLocale";
import { TrafficRates, trafficStatsMarkup, updateTrafficChart, updateTrafficHistory } from "../desktop-core/renderer/traffic";
import { EXTERNAL_AUTO_ID } from "../shared/externalPool";
import type { AppSettings, AppSnapshot, AppTab, DiagnosisAction, DiagnosisSummary, TunnelServer, WindowsProcess, PendingApproval, GameExitComparison, GameSessionRecord } from "../shared/contracts";
import { isDiagnosisAction } from "../shared/contracts";
import { activeVariant, countryName, groupByCountry, serverProtocolShortLabel, type CountryGroup, type CountryServer } from "../shared/serverGroups";
import { shouldShowLogin } from "../shared/sessionState";
import { mergeProcessList, normalizeProcessSelection, processStatusLabel, resolveProcessCompanions, sortProcessList } from "../shared/processes";
import QRCode from "qrcode";
import { GAMES, gameProcesses } from "../shared/games";
import { isFinalState, REMOTE_COMMANDS, remoteCommandLabel, remoteIdleHint, remoteStatusText } from "../shared/remote";
import type { IssuedCommand, RemoteCommand, RemoteDevice } from "../shared/remote";
import { dropStatusText, formatDropBytes, isOpenDropState } from "../shared/drop";
import type { DropControl, DropDevice, DropTransfer } from "../shared/drop";
import { dropAmountText, dropDeviceStatus, dropFilesText, dropPercent, mountDropUi } from "./dropUi";
import { mountPairingUi } from "./pairingUi";
import { countrySwitchLabel, serverSwitchLabel, hotSwitchMessages, renderHotSwitchNotice } from "../desktop-core/renderer/serverSwitchUi";
import { renderGuestScreen } from "./guest";
import { windowsMessages } from "./windowsLocale";
import { gameMessages, localizeGameRuntimeText } from "./gameLocale";

const SUPPORT_CHAT_URL = "https://t.me/leviksupportbot";
let desktopLocale = window.levik.locale;
let copy = desktopMessages(desktopLocale);
let features = desktopFeatureMessages(desktopLocale);
let windowsCopy = windowsMessages(desktopLocale);
let gameCopy = gameMessages(desktopLocale);
let gameNumberLocale = desktopLocale === "en" ? "en-US" : "ru-RU";
const gameRuntimeText = (text: string): string => localizeGameRuntimeText(text, desktopLocale);
let localTime = new Intl.DateTimeFormat(desktopLocale, { hour: "2-digit", minute: "2-digit" });
document.documentElement.lang = desktopLocale;

let hotCopy = hotSwitchMessages(desktopLocale);

let state: AppSnapshot | null = null;
let guestScreen = false;
let activeTab: AppTab = "home";
let loginWaiting = false;
/** The main process reported this sign-in as pending; when it stops, the attempt is over. */
let loginSeenPending = false;
let loginMode: "browser" | "qr" = "browser";
/** «Вход по QR-коду»: this computer shows a QR, or takes the code a signed-in device shows. */
let qrPanel: "show" | "enter" | null = null;
let authorizationUri: string | null = null;
let authorizationCode: string | null = null;
let authorizationQrSvg: string | null = null;
let authorizationMatch: number | null = null;
let authorizationTelegramUri: string | null = null;
let approvalRequested = false;
/** Approvals hidden with "Later"; they stay pending on the server. */
const hiddenApprovals = new Set<string>();
let answeringApproval = false;
let authorizationRetryTimer: ReturnType<typeof setTimeout> | null = null;
let showProcessDialog = false;
let processDialogLoading = false;
let processDialogRequest = 0;
let processList: WindowsProcess[] = [];
let pendingProcesses = new Set<string>();
let processSearchQuery = "";
let serverSearchQuery = "";
let gameSearchQuery = "";
let openGameSession: string | null = null;
let favoritesOnly = false;
/** Countries whose servers are open in the server list. */
const expandedCountries = new Set<string>();
let devicesSubscriptionId: string | null = null;
let supportDialog: { creating: boolean; url: string | null } | null = null;
let homeRoadSaving = false;
let relaunchingAsAdmin = false;
/** "It's not the VPN": checked each time the support dialog opens. */
let diagnosis: { running: boolean; result: DiagnosisSummary | null } = { running: false, result: null };
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let renderedSnapshotKey: string | null = null;
/** The device whose remote is open. */
let remoteDeviceId: string | null = null;
let remoteSending: RemoteCommand | null = null;
let remoteLoading = false;
let remoteRequestedAt = 0;
let remotePollTimer: ReturnType<typeof setInterval> | null = null;
const REMOTE_STALE_MS = 60_000;
const REMOTE_POLL_MS = 5_000;
const REMOTE_PLATFORM_LABELS: Record<RemoteDevice["platform"], string> = { android: "Android", windows: "Windows", macos: "macOS", linux: "Linux" };
/** Transfers with a button pressed and not answered yet. */
const dropBusy = new Set<string>();
let dropSendingTo: string | null = null;
let dropRequestedAt = 0;
const DROP_STALE_MS = 30_000;

const root = requiredElement("app");
const trafficRates = new TrafficRates();
const dropUi = mountDropUi({
  get locale() { return desktopLocale; },
  drop: () => (state && state.account && state.drop.available && !state.update.required && !shouldShowLogin(state) ? state.drop : null),
  icon,
  busy: (id) => dropBusy.has(id),
  sendingTo: () => dropSendingTo,
  send: (deviceId, paths) => void sendDropFiles(deviceId, paths),
  answer: (transfer, answer) => void dropAction(transfer.id, () => window.levik.answerDrop(transfer.id, answer, transfer.prompt?.code ?? null)),
  control: (id, action) => void dropAction(id, () => window.levik.controlDrop(id, action)),
  showFiles: (id) => void run(() => window.levik.showDropFiles(id)),
  toast: (message) => showToast(message),
  fileManagerHint: features.drop.fileManagerHint,
});
const pairingUi = mountPairingUi({
  api: window.levik,
  icon,
  escapeHtml,
  escapeAttribute,
  render: () => render(),
  toast: (message, tone) => showToast(message, tone),
  pairingVisible: () => Boolean(state && !shouldShowLogin(state) && !state.guest && !guestScreen && activeTab === "profile"),
  listen,
}, { get login() { return copy.login; }, get pairing() { return copy.pairing; } });

const keyboard = new KeyboardNavigation(root, (modal) => {
  switch (modal.getAttribute("aria-labelledby")) {
    case "approval-title": {
      const approval = visibleApproval();
      if (approval && !answeringApproval) {
        hiddenApprovals.add(approval.id);
        render();
      }
      break;
    }
    case "process-dialog-title": closeProcessDialog(); break;
    case "devices-dialog-title": closeDevicesDialog(); break;
    case "remote-dialog-title": closeRemoteDialog(); break;
    case "support-dialog-title": if (!supportDialog?.creating) closeSupportDialog(); break;
  }
});
let eventBindings = new AbortController();
function listen<K extends keyof HTMLElementEventMap>(element: HTMLElement | null, type: K, handler: (event: HTMLElementEventMap[K]) => void): void {
  element?.addEventListener(type, handler, { signal: eventBindings.signal });
}

function render(preserveScroll = true): void {
  keyboard.beforeRender();
  eventBindings.abort();
  eventBindings = new AbortController();
  try { renderContent(preserveScroll); }
  finally {
    keyboard.afterRender();
    updateTrafficChart(root, trafficRates, formatBytes, desktopLocale);
    updateTrafficHistory(root, state?.trafficHistory ?? [], formatBytes, desktopLocale);
  }
}

render();
void window.levik.snapshot().then((snapshot) => {
  state = snapshot;
  trafficRates.sample(snapshot, performance.now());
  render();
});

window.levik.onNavigate((tab) => {
  activeTab = tab;
  devicesSubscriptionId = null;
  render(false);
});

window.levik.onSnapshot((snapshot) => {
  if (snapshot.status !== state?.status || snapshot.sessionStartedAt !== state?.sessionStartedAt) trafficRates.sample(snapshot, performance.now());
  state = snapshot;
  if (loginWaiting && snapshot.loginPending) loginSeenPending = true;
  if (snapshot.sessionAvailable || (loginWaiting && loginSeenPending && !snapshot.loginPending)) clearLoginWaiting();
  if (snapshot.sessionAvailable) qrPanel = null;
  const nextSnapshotKey = snapshotRenderKey(snapshot);
  if (renderedSnapshotKey === nextSnapshotKey) {
    updateLiveData();
  } else {
    render();
  }
});

const sessionDurationTimer = setInterval(() => {
  if (document.hidden) return;
  if (state) {
    trafficRates.sample(state, performance.now());
    updateTrafficChart(root, trafficRates, formatBytes, desktopLocale);
  }
  document.querySelectorAll<HTMLElement>("[data-session-duration]").forEach((element) => {
    element.textContent = formatDuration(sessionSeconds());
  });
}, 1_000);
window.addEventListener("pagehide", () => clearInterval(sessionDurationTimer), { once: true });

function renderContent(preserveScroll: boolean): void {
  const contentScrollTop = preserveScroll ? document.querySelector<HTMLElement>(".content")?.scrollTop ?? 0 : 0;
  const logScrollTop = preserveScroll ? document.querySelector<HTMLElement>(".log-view")?.scrollTop ?? 0 : 0;
  const processScrollTop = preserveScroll ? document.querySelector<HTMLElement>(".process-list")?.scrollTop ?? 0 : 0;
  if (!state) {
    renderedSnapshotKey = null;
    patchHtml(root, `<main class="login">${loadingSkeleton(copy.shell.loading, 4)}</main>`);
    return;
  }
  const nextLocale = preferredDesktopLocale(state.settings.language, window.levik.locale);
  if (nextLocale !== desktopLocale) {
    desktopLocale = nextLocale;
    copy = desktopMessages(desktopLocale);
    features = desktopFeatureMessages(desktopLocale);
    hotCopy = hotSwitchMessages(desktopLocale);
    windowsCopy = windowsMessages(desktopLocale);
    gameCopy = gameMessages(desktopLocale);
    gameNumberLocale = desktopLocale === "en" ? "en-US" : "ru-RU";
    localTime = new Intl.DateTimeFormat(desktopLocale, { hour: "2-digit", minute: "2-digit" });
    document.documentElement.lang = desktopLocale;
  }
  document.documentElement.dataset.theme = state.settings.theme;
  document.documentElement.dataset.advancedMode = String(state.settings.advancedMode === true);
  if (activeTab === "game" && !state.game?.available) activeTab = "home";
  renderedSnapshotKey = snapshotRenderKey(state);
  dropUi.update();
  if (state.update.required) {
    patchHtml(root, requiredUpdateDialog(state.update, copy, escapeHtml));
    listen(document.getElementById("required-update-button"), "click", () => void run(() => {
      if (state?.update.status === "downloaded") return window.levik.installUpdate();
      if (state?.update.status === "available") return window.levik.downloadUpdate();
      return window.levik.checkForUpdates();
    }));
    return;
  }
  if (state.guest || guestScreen) {
    renderGuestScreen(root, state, run, () => { guestScreen = false; render(); }, desktopLocale);
    return;
  }
  if (shouldShowLogin(state)) {
    pairingUi.stop();
    renderLogin();
    pairingUi.bind();
    return;
  }
  patchHtml(root, `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand">
          <img class="brand-mark brand-mark-light" src="../assets/logo-light.png" alt="" width="42" height="42" />
          <img class="brand-mark brand-mark-dark" src="../assets/logo-dark.png" alt="" width="42" height="42" />
          <div><div class="brand-name">Levik VPN</div><div class="brand-caption">Windows</div></div>
        </div>
        <nav class="nav" aria-label="${copy.shell.navigation}">
          ${navButton("home", copy.shell.home, "home")}
          ${navButton("servers", copy.shell.servers, "servers")}
          ${state.game?.available ? navButton("game", "Game", "game") : ""}
          ${navButton("stats", copy.shell.stats, "stats")}
          ${navButton("profile", copy.shell.profile, "profile")}
        </nav>
        <div class="sidebar-status">
          <div class="status-line"><span class="status-dot ${escapeHtml(state.status)}"></span><span>${state.game?.only && state.status === "connected" ? windowsCopy.gameConnected : statusTitle(state.status)}</span></div>
          <div class="status-subtitle">${escapeHtml(state.hotSwitch?.phase === "uncertain" ? hotCopy.routeIndeterminate : state.statusDetail ?? (state.game?.only ? windowsCopy.gamePlanWithoutVPN : copy.home.ready))}</div>
        </div>
      </aside>
      <main class="content"><div class="content-inner">${renderElevationNotice()}${activeTab === "home" ? renderUpdateNews() : ""}${renderUpdateNotice()}${renderConflicts()}${renderAnnouncements()}${renderTelemetryNotice()}${renderPage()}</div></main>
    </div>
    ${showProcessDialog ? renderProcessDialog() : ""}
    ${devicesSubscriptionId ? renderDevicesDialog(devicesSubscriptionId) : ""}
    ${supportDialog ? renderSupportDialog(supportDialog) : ""}
    ${remoteDeviceId ? renderRemoteDialog(remoteDeviceId) : ""}
    ${renderApprovalDialog()}`);
  bindCommonEvents();
  bindPageEvents();
  bindApprovalDialog();
  bindRemoteDialog();
  bindDrop();
  if (activeTab === "profile") {
    loadRemoteIfStale();
    loadDropIfStale();
  }
  applyProgressWidths();
  applyProcessFilter();
  applyServerFilter();
  applyGameFilter();
  const content = document.querySelector<HTMLElement>(".content");
  if (content) content.scrollTop = contentScrollTop;
  const logView = document.querySelector<HTMLElement>(".log-view");
  if (logView) logView.scrollTop = logScrollTop;
  const processListElement = document.querySelector<HTMLElement>(".process-list");
  if (processListElement) processListElement.scrollTop = processScrollTop;
}

/** «Показать QR-код»: a signed-in device scans it, or types the code under it. */
function renderLoginQr(): string {
  const login = copy.login;
  if (!(loginWaiting && loginMode === "qr")) {
    return `<p class="login-qr-caption">${login.expired}</p>
      <button class="button primary login-primary" id="qr-restart-button" ${state?.busy ? "disabled" : ""}>${icon("refresh")} ${login.newQr}</button>`;
  }
  return `<div class="login-qr" role="img" aria-label="${login.qrLabel}">${authorizationQrSvg ?? `<span class="spinner"></span>`}</div>
    ${authorizationCode ? `<div class="login-code" aria-label="${login.codeLabel} ${escapeAttribute(authorizationCode.split("").join(" "))}">${escapeHtml(authorizationCode)}</div>` : ""}
    <p class="login-qr-caption">${login.scanHint}</p>
    ${renderLoginMatch()}`;
}

function renderLogin(): void {
  const login = copy.login;
  const qrActive = qrPanel !== null;
  patchHtml(root, `
    <main class="login">
      <section class="login-card card">
        <div class="login-shield">${icon("shield")}</div>
        <h1>${login.welcome}</h1>
        <p>${login.intro}</p>
        ${qrActive ? `
          <div class="pairing-switch login-switch" role="group" aria-label="${login.qrSignIn}">
            <button class="${qrPanel === "show" ? "active" : ""}" data-login-qr="show" aria-pressed="${qrPanel === "show"}">${login.showQr}</button>
            <button class="${qrPanel === "enter" ? "active" : ""}" data-login-qr="enter" aria-pressed="${qrPanel === "enter"}">${login.enterCode}</button>
          </div>
          ${qrPanel === "show" ? renderLoginQr() : pairingUi.renderCodeSignIn()}
          <button class="button login-secondary" id="cancel-login-button">${icon("close")} ${login.cancel}</button>
        ` : `<button class="button primary login-primary" id="login-button" ${state?.busy || loginWaiting ? "disabled" : ""}>
          ${state?.busy ? `<span class="spinner"></span>` : icon("login")} ${loginWaiting ? login.waiting : login.signIn}
        </button>
        ${loginWaiting ? renderLoginMatch() : ""}
        ${loginWaiting && authorizationUri ? `<button class="button compact login-secondary" id="reopen-login-button">${icon("external")} ${approvalRequested ? login.confirmBrowser : login.reopenBrowser}</button>` : ""}
        ${!loginWaiting ? `<button class="button login-secondary" id="qr-login-button">${icon("qr")} ${login.qrSignIn}</button>` : ""}`}
        <button class="button login-secondary" id="guest-open">${login.guest}</button>
        <div class="login-status">${escapeHtml(state?.statusDetail ?? (loginWaiting && !authorizationMatch ? login.browserHint : ""))}</div>
      </section>
    </main>`);
  listen(document.getElementById("telegram-login-button"), "click", () => {
    if (authorizationTelegramUri) void run(() => window.levik.openExternal(authorizationTelegramUri as string));
  });
  listen(document.getElementById("login-button"), "click", () => void beginLogin("browser"));
  listen(document.getElementById("guest-open"), "click", () => { guestScreen = true; render(); });
  listen(document.getElementById("qr-login-button"), "click", () => {
    qrPanel = "show";
    void beginLogin("qr");
  });
  listen(document.getElementById("qr-restart-button"), "click", () => void beginLogin("qr"));
  document.querySelectorAll<HTMLButtonElement>("[data-login-qr]").forEach((button) => listen(button, "click", () => {
    const next = button.dataset.loginQr === "enter" ? "enter" : "show";
    if (next === qrPanel) return;
    qrPanel = next;
    if (next === "show") {
      void beginLogin("qr");
      return;
    }
    // The QR of this computer stops working once the user types a code instead.
    if (loginWaiting) void run(() => window.levik.cancelLogin());
    clearLoginWaiting();
    render();
  }));
  listen(document.getElementById("cancel-login-button"), "click", () => {
    if (loginWaiting) void run(() => window.levik.cancelLogin());
    qrPanel = null;
    clearLoginWaiting();
    render();
  });
  listen(document.getElementById("reopen-login-button"), "click", () => {
    const uri = authorizationUri;
    if (uri) void run(() => window.levik.openExternal(uri));
  });
}

function renderPage(): string {
  switch (activeTab) {
    case "home": return renderHome();
    case "servers": return renderServers();
    case "game": return renderGame();
    case "stats": return renderStats();
    case "profile": return renderProfile();
  }
}

function gameEgressExplanation(exit: GameExitComparison | undefined): string {
  if (!exit) return gameCopy.egress.noData;
  const scope = exit.confidence === "subnet" ? gameCopy.egress.subnet
    : exit.confidence === "operator" ? gameCopy.egress.operator
      : exit.confidence === "region" ? gameCopy.egress.region : "";
  switch (exit.egressStatus) {
    case "legacy": return gameCopy.egress.legacy;
    case "service-unavailable": return gameCopy.egress.serviceUnavailable;
    case "collecting": return gameCopy.egress.collecting;
    case "stale": return gameCopy.egress.stale;
    case "unavailable": return gameCopy.egress.unavailable;
    default: return exit.egress?.method === "ttl-hop"
      ? `${gameCopy.egress.lowerBound}${scope ? " " + scope : ""}`
      : exit.egress?.latencyMs != null ? scope || gameCopy.egress.measured
        : gameCopy.egress.waiting;
  }
}

function renderGameOnlyNotice(): string {
  if (!state?.game?.only) return "";
  return `<div class="game-notice is-info" role="note">${icon("game")}<span><strong>${windowsCopy.gameOnlyTitle}</strong> ${windowsCopy.gameOnlyHint}</span><button class="button compact" data-vpn-trial>${windowsCopy.gameTrial}</button></div>`;
}

/** «Только Game» has no VPN to switch on: the home page leads to Game and to the VPN trial. */
function renderGameOnlyHome(): string {
  if (!state) return "";
  const gameOn = state.settings.gameEnabled === true && ["connected", "connecting", "reconnecting"].includes(state.status);
  const busy = state.busy || ["connecting", "disconnecting", "reconnecting"].includes(state.status);
  return `
    <header class="page-header"><div><h1>${copy.shell.home}</h1><div class="subtitle">${windowsCopy.gamePlan}</div></div></header>
    <div class="home-grid">
      <section class="connection-card card game-only-card">
        <div class="connection-label">Levik Game</div>
        <div class="connection-title ${gameOn ? "connected" : ""}">${gameOn ? windowsCopy.gameConnected : windowsCopy.gameDisabled}</div>
        <div class="game-only-mark" aria-hidden="true">${icon("game")}</div>
        <p class="game-only-text">${windowsCopy.gameOnlyDetail}</p>
        <div class="game-only-actions">
          <button class="button primary" data-tab="game">${icon("game")} ${gameOn ? windowsCopy.gameRoute : windowsCopy.gameChoose}</button>
          ${gameOn ? `<button class="button" id="game-only-off" ${busy ? "disabled" : ""}>${icon("power")} ${windowsCopy.gameTurnOff}</button>` : ""}
        </div>
        ${state.status === "error" && state.statusDetail ? `<div class="connection-detail">${escapeHtml(state.statusDetail)}</div>` : ""}
      </section>
      <div class="side-stack">
        <section class="compact-card card game-only-trial"><h2 class="card-title">${windowsCopy.gameTrialQuestion}</h2><div class="card-caption">${windowsCopy.gameTrialDetail}</div><button class="button primary" data-vpn-trial>${icon("shield")} ${windowsCopy.gameTrialStart}</button></section>
      </div>
    </div>`;
}

function renderGame(): string {
  if (!state?.game?.available) return "";
  const game = state.game;
  const runtime = game.runtime;
  const enabled = state.settings.gameEnabled === true;
  const active = game.routes.find((route) => route.id === game.activeRouteId);
  const selectedIds = state.settings.gameIds ?? [];
  const busy = state.busy || ["connecting", "disconnecting", "reconnecting"].includes(state.status);
  const match = runtime?.currentMatch ?? runtime?.lastMatch;
  const decision = runtime?.currentMatch ? runtime.routeDecision : null;
  const carrying = enabled && state.status === "connected" && Boolean(runtime?.currentMatch && decision);
  const selected = runtime?.exits.find((exit) => exit.nodeId === runtime.selectedExitId);
  const report = runtime?.matchReport;
  const direct = runtime?.exits.find((exit) => exit.nodeId === "direct")?.direct;
  const metric = (value: number | null | undefined, approximate = false, lowerBound = false): string => value == null ? gameCopy.game.noMeasurement : `${lowerBound ? gameCopy.game.lowerBoundPrefix : ""}${approximate || lowerBound ? "≈" : ""}${Math.round(value)}${gameCopy.game.ms}`;
  const networkMetric = (exit: GameExitComparison): string => metric(exit.estimatedRttMs, exit.nodeId !== "direct" || exit.approximate, exit.evidence === "lower-bound");
  const routeTitle = carrying && decision
    ? decision.exitId === "direct" ? gameCopy.game.routeDirect : `${gameCopy.game.routeVia} ${decision.exitName}`
    : !enabled ? gameCopy.game.disabled : gameCopy.game.noActiveUdp;
  const protectionText = !carrying ? gameCopy.game.inactiveProtection
    : runtime?.protection.reason ?? (runtime?.protection.effective ? `${gameCopy.game.protectionPaths} ${runtime.protection.pathCount ?? 0}.`
      : state.settings.gameProtection === false ? gameCopy.game.protectionOff : gameCopy.game.protectionSingle);
  const nodes = [...new Map(game.routes.map((route) => [route.nodeId ?? route.id, route])).entries()];
  return `
    <header class="page-header"><div><div class="game-eyebrow">LEVIK GAME</div><h1>${gameCopy.game.title}</h1><div class="subtitle">${gameCopy.game.subtitle}</div></div><span class="game-access">${icon("check")} Game Squad</span></header>
    <section class="card game-hero" aria-label="${gameCopy.game.connection}">
      <div class="game-hero-top"><div><span class="game-status ${carrying ? "is-live" : ""}"><span class="status-dot ${carrying ? "connected" : "disconnected"}"></span>${carrying ? gameCopy.game.activeTraffic : !enabled ? gameCopy.game.modeOff : state.status !== "connected" ? gameCopy.game.vpnDisconnected : game.phase === "degraded" ? gameCopy.game.degraded : game.phase === "probing" ? gameCopy.game.probing : active ? gameCopy.game.waitingTraffic : gameCopy.game.waitingConnect}</span>
      <h2>${escapeHtml(routeTitle)}</h2>
      <p>${runtime?.currentMatch ? `${gameCopy.game.server} ${escapeHtml(runtime.currentMatch.address)}:${runtime.currentMatch.port}${runtime.currentMatch.region || runtime.currentMatch.operator ? ` · ${escapeHtml([runtime.currentMatch.region, runtime.currentMatch.operator].filter(Boolean).join(" · "))}` : ""}` : report?.server ? `${gameCopy.game.lastUDP} ${escapeHtml(report.server.address)}:${report.server.port}${report.exitName ? ` · ${report.exitId === "direct" ? gameCopy.game.directAdverb : gameCopy.game.viaLower + escapeHtml(report.exitName)}` : ""}` : match ? `${gameCopy.game.lastServer} ${escapeHtml(match.address)}:${match.port}. ${gameCopy.game.previousExitUnknown}` : gameCopy.game.detectServer}</p>
      <p class="game-selection">${carrying && decision ? escapeHtml(gameRuntimeText(decision.reason)) : gameCopy.game.unconfirmed}</p>
      ${carrying && (runtime?.activeMatchFlowCount ?? 0) > 1 ? `<p class="game-selection">${gameCopy.game.activeFlows} ${runtime?.activeMatchFlowCount}. ${gameCopy.game.mainFlow}${runtime?.mixedMatchExits ? " " + gameCopy.game.mixedExits : ""}</p>` : ""}</div><div class="game-hero-mark" aria-hidden="true">${icon("game")}</div></div>
      <label class="game-consent game-mode"><input id="game-protection" type="checkbox" ${state.settings.gameProtection !== false ? "checked" : ""} ${busy ? "disabled" : ""}/><span>${gameCopy.game.lossProtection} <small>${escapeHtml(gameRuntimeText(protectionText))}</small></span></label>
      ${runtime?.protection.limitedByUpload ? `<p class="game-upload-notice" role="status">${escapeHtml(gameRuntimeText(runtime.protection.reason ?? gameCopy.game.uploadLimited))}</p>` : ""}
      ${carrying ? `<div class="game-metrics" data-technical>${decision?.exitId !== "direct" ? `<div><span>${gameCopy.game.access}</span><strong>${metric(selected?.access?.latencyMs)}</strong></div><div><span>${gameCopy.game.egress}</span><strong>${metric(selected?.egress?.latencyMs, selected?.egress?.approximate, selected?.egress?.method === "ttl-hop")}</strong></div>` : `<div><span>${gameCopy.game.udpRoute}</span><strong>${gameCopy.game.direct}</strong></div><div><span>${gameCopy.game.levikRedundancy}</span><strong>${gameCopy.game.notApplicable}</strong></div>`}<div><span>${gameCopy.game.directEstimate}</span><strong>${metric(direct?.latencyMs, direct?.approximate, direct?.method === "ttl-hop")}</strong></div></div><p class="game-selection">${decision?.exitId !== "direct" ? escapeHtml(gameEgressExplanation(selected)) + " " : ""}${gameCopy.game.networkEstimates}</p>` : ""}
      <div class="game-hero-bottom"><span class="muted">${enabled && state.status === "connected" ? gameCopy.game.retainFlows : (game.only ? gameCopy.game.matchOnly : gameCopy.game.regularServer + escapeHtml(selectedServer()?.name ?? gameCopy.game.autoSelect))}</span><button class="button ${enabled ? "" : "primary"}" id="game-toggle" ${busy || (!enabled && (!gameProcesses(state.settings).length || !game.routes.length)) ? "disabled" : ""}>${icon("power")} ${enabled ? windowsCopy.gameTurnOff : gameCopy.game.turnOn}</button></div>
    </section>
    ${renderGameOnlyNotice()}
    ${renderGameInsights()}
    ${renderGameSessions()}
    ${game.message ? `<div class="game-notice" role="status">${icon("pulse")}<span>${escapeHtml(gameRuntimeText(game.message))}</span></div>` : ""}
    ${!game.routes.length ? `<div class="game-notice">${gameCopy.game.noRoutes}</div>` : ""}
    <section class="game-library"><div class="game-section-header"><div><h2>${gameCopy.game.myGames}</h2><p class="muted">${gameCopy.game.libraryHelp}</p></div><button class="button compact" id="game-add" ${busy ? "disabled" : ""}>${icon("browse")} ${gameCopy.game.addExecutable}</button></div>
      <label class="search-field game-search">${icon("search")}<input id="game-search" type="search" placeholder="${gameCopy.game.search}" aria-label="${gameCopy.game.search}" value="${escapeAttribute(gameSearchQuery)}" /></label>
      <div class="game-grid">${GAMES.map((item) => `<button class="game-tile ${selectedIds.includes(item.id) ? "selected" : ""}" data-game-id="${item.id}" data-game-name="${escapeAttribute(item.name.toLowerCase())}" aria-pressed="${selectedIds.includes(item.id)}" ${busy ? "disabled" : ""}><span class="game-monogram game-art-${item.id}">${escapeHtml(item.initials)}</span><span class="game-tile-copy"><strong>${escapeHtml(item.name)}</strong><small>${game.installedGames?.some((installed) => installed.gameId === item.id) ? gameCopy.game.installed : ""}${escapeHtml(gameCopy.genres[item.genre])}</small></span><span class="game-tile-check">${selectedIds.includes(item.id) ? icon("check") : "+"}</span></button>`).join("")}</div>
      <p id="game-no-results" class="muted" hidden>${gameCopy.game.gameNotFound}</p>
      ${(state.settings.gameProcesses ?? []).length ? `<div class="game-custom">${(state.settings.gameProcesses ?? []).map((name) => `<button class="button compact" data-game-remove="${escapeAttribute(name)}" aria-label="${gameCopy.game.remove} ${escapeAttribute(name)}" ${busy ? "disabled" : ""}>${escapeHtml(name)} ${icon("close")}</button>`).join("")}</div>` : ""}
    </section>
    <section class="card game-routes"><div class="game-section-header"><div><h2>${gameCopy.game.compare}${match ? gameCopy.game.compareServerSuffix : ""}</h2><p class="muted">${gameCopy.game.compareHelp}</p></div><button class="button compact" id="game-measure" ${!enabled || state.status !== "connected" || game.phase === "probing" || busy ? "disabled" : ""}>${icon("refresh")} ${gameCopy.game.check}</button></div>
      <label class="game-route-preference"><span>${gameCopy.game.preferredExit}</span><select id="game-route-select" ${busy ? "disabled" : ""}><option value="" ${!state.settings.gameRouteId ? "selected" : ""}>${copy.servers.automatic}</option>${nodes.map(([nodeId, route]) => `<option value="${escapeAttribute(nodeId)}" ${state?.settings.gameRouteId === nodeId || state?.settings.gameRouteId === route.id ? "selected" : ""}>${escapeHtml(game.nodes?.find((node) => node.nodeId === nodeId)?.name ?? runtime?.exits.find((exit) => exit.nodeId === nodeId)?.name ?? route.name)}</option>`).join("")}</select></label>
      ${runtime?.nextRouteDecision ? `<p class="game-footnote">${gameCopy.game.nextChoice} <strong>${escapeHtml(gameRuntimeText(runtime.nextRouteDecision.exitName))}</strong>. ${escapeHtml(gameRuntimeText(runtime.nextRouteDecision.reason))} ${gameCopy.game.keepExisting}</p>` : ""}
      <div class="game-route-list">${runtime?.exits.length ? runtime.exits.map((exit) => `<div class="game-route-row"><div class="game-route-title">${icon("server")}<span><strong>${escapeHtml(gameRuntimeText(exit.name))}</strong><small>${exit.state === "draining" ? gameCopy.game.draining : exit.state === "disabled" ? gameCopy.game.nodeOff : exit.nodeId === "direct" ? gameCopy.game.physicalPath : escapeHtml(gameEgressExplanation(exit))}</small><small>${exit.nodeId === "direct" ? `D ${metric(exit.direct?.latencyMs, exit.direct?.approximate, exit.direct?.method === "ttl-hop")}` : `A ${metric(exit.access?.latencyMs)} · B ${metric(exit.egress?.latencyMs, exit.egress?.approximate, exit.egress?.method === "ttl-hop")}`} · ${gameCopy.game.probeLoss} ${exit.lossPercent == null ? gameCopy.game.unknown : Math.round(exit.lossPercent * 10) / 10 + "%"}</small></span></div><span><strong>${networkMetric(exit)}</strong><small>${carrying && exit.nodeId === decision?.exitId ? gameCopy.game.currentFlow : exit.nodeId === runtime.nextRouteDecision?.exitId ? gameCopy.game.nextFlow : gameCopy.game.candidate}</small>${exit.evidence === "lower-bound" ? `<small>${gameCopy.game.lowerBound}</small>` : ""}</span></div>`).join("") : nodes.map(([nodeId, route]) => {
        const qualities = game.routes.filter((item) => (item.nodeId ?? item.id) === nodeId).map((item) => game.quality[item.id]).filter((item) => item?.latencyMs != null);
        const best = qualities.sort((a, b) => a!.latencyMs! - b!.latencyMs!)[0];
        return `<div class="game-route-row"><div class="game-route-title">${icon("server")}<span><strong>${escapeHtml(game.nodes?.find((node) => node.nodeId === nodeId)?.name ?? route.name)}</strong><small>${match ? gameCopy.game.serverKnown : gameCopy.game.onlyAccessKnown}</small></span></div><span>${metric(best?.latencyMs)}<small>${gameCopy.game.segmentA}</small></span></div>`;
      }).join("")}</div>
      <p class="game-footnote">${gameCopy.game.measureHelp}</p>
      ${match?.region || match?.operator ? `<p class="game-footnote">${gameCopy.game.attribution} <button class="game-attribution-link" id="game-data-source">© DB-IP.com</button> · <button class="game-attribution-link" id="game-data-license">CC BY 4.0</button>. ${gameCopy.game.attributionHelp}</p>` : ""}
      <label class="game-consent"><input id="game-region-telemetry" type="checkbox" ${state.settings.gameRegionTelemetry === true ? "checked" : ""}/><span>${gameCopy.game.consent} <small>${gameCopy.game.consentHelp}</small></span></label>
    </section>`;
}

function renderGameInsights(): string {
  const game = state?.game;
  if (!game || !state) return "";
  const runtime = game.runtime;
  const samples = (runtime?.estimateHistory ?? []).slice(-60);
  const good = samples.filter((sample) => sample.latencyMs !== null && Number.isFinite(sample.latencyMs));
  const maximum = Math.max(10, ...good.map((sample) => sample.latencyMs!)) * 1.15;
  const started = samples[0]?.measuredAt ?? 0;
  const span = Math.max(1, (samples.at(-1)?.measuredAt ?? started) - started);
  let drawing = ""; let connected = false;
  for (const sample of samples) {
    if (sample.latencyMs === null || !Number.isFinite(sample.latencyMs)) { connected = false; continue; }
    drawing += `${connected ? "L" : "M"}${(12 + (sample.measuredAt - started) / span * 576).toFixed(1)},${(112 - sample.latencyMs / maximum * 94).toFixed(1)} `; connected = true;
  }
  const decision = runtime?.currentMatch && state.settings.gameEnabled && state.status === "connected" ? runtime.routeDecision : null;
  const selected = decision ? runtime?.exits.find((exit) => exit.nodeId === decision.exitId) : undefined;
  const paths = decision && decision.exitId !== "direct" ? (runtime?.ingressPaths ?? []).filter((path) => path.exitNodeId === decision.exitId).slice(0, 8) : [];
  const activeEntries = new Set(paths.filter((path) => path.active).map((path) => path.entryNodeId || path.routeId));
  const entryNodes = new Set(paths.map((path) => path.entryNodeId || path.routeId));
  const singleNode = paths.filter((path) => path.active).length > 1 && activeEntries.size === 1;
  const report = runtime?.matchReport;
  const match = runtime?.currentMatch ?? runtime?.lastMatch;
  const lowerBoundHistory = samples.some((sample) => sample.lowerBound);
  const meshLinks = (runtime?.meshRows ?? []).flatMap((row) => row.neighbors
    .filter((neighbor) => neighbor.nodeId === decision?.exitId && paths.some((path) => path.entryNodeId === row.nodeId && path.entryNodeId !== path.exitNodeId))
    .map((neighbor) => ({ entry: row.nodeId, exit: neighbor.nodeId, quality: neighbor.quality }))).slice(0, 8);
  const metric = (value: number | null | undefined): string => value == null ? "—" : Math.round(value).toLocaleString(gameNumberLocale);
  const emptyHistory = good.length === 1 ? gameCopy.insights.oneEstimate
    : match ? `${gameCopy.insights.serverWithoutEstimate} ${decision?.exitId !== "direct" ? gameEgressExplanation(selected) : gameCopy.insights.directNotMeasured}`
      : gameCopy.insights.waitingTraffic;
  const reportLoss = report?.exitId === "direct" ? gameCopy.insights.notMeasured : report?.lossPercent == null ? gameCopy.insights.notEnough
    : report.lossPercent > 0 && report.lossPercent < .1 ? gameCopy.insights.smallLoss : report.lossPercent.toLocaleString(gameNumberLocale, { maximumFractionDigits: 1 }) + "%";
  return `<section class="card game-insights" aria-label="${gameCopy.insights.diagnostics}">
    <div class="game-section-header"><div><div class="game-eyebrow">${gameCopy.insights.path}</div><h2>${gameCopy.insights.pc} ${decision?.exitId === "direct" ? gameCopy.insights.serverLower : gameCopy.insights.exitToServer}</h2></div><span class="game-live-label">${decision ? escapeHtml(gameRuntimeText(decision.exitName)) : gameCopy.insights.noActive}</span></div>
    ${decision ? `<div class="game-flow"><div class="game-flow-origin">${icon("devices")}<strong>${gameCopy.insights.yourPC}</strong></div><div class="game-flow-paths">${paths.length ? paths.map((path, index) => `<div class="game-path ${path.active ? "responding" : "silent"}"><span class="game-path-number">${index + 1}</span><div><strong>${escapeHtml(game.nodes?.find((node) => node.nodeId === path.entryNodeId)?.name ?? runtime?.exits.find((exit) => exit.nodeId === path.entryNodeId)?.name ?? game.routes.find((route) => route.id === path.routeId)?.name ?? gameCopy.insights.entry)} → ${escapeHtml(gameRuntimeText(decision.exitName))}</strong><small>${path.active ? gameCopy.insights.replicates : gameCopy.insights.unused}</small></div><b>${metric(path.latencyMs)}${gameCopy.game.ms}</b></div>`).join("") : `<div class="game-path"><div><strong>${decision.exitId === "direct" ? gameCopy.insights.directNoVpn : escapeHtml(gameRuntimeText(decision.exitName))}</strong></div></div>`}<div class="game-path"><span class="game-path-number">→</span><div><strong>${escapeHtml(runtime?.currentMatch?.address ?? gameCopy.insights.server)}${runtime?.currentMatch ? ":" + runtime.currentMatch.port : ""}</strong><small>${gameCopy.insights.pinned}</small></div>${icon("game")}</div></div></div>${paths.length ? `<p class="game-footnote">${gameCopy.insights.nodes} ${entryNodes.size} · ${gameCopy.insights.paths} ${paths.length} · ${gameCopy.insights.copiesVia} ${activeEntries.size} ${activeEntries.size === 1 ? gameCopy.insights.node : gameCopy.insights.nodesPlural}</p>` : ""}${singleNode ? `<div class="game-notice" role="status">${icon("pulse")}<span>${gameCopy.insights.singleNode}</span></div>` : ""}` : `<p class="game-footnote">${report?.exitName ? `${gameCopy.insights.lastConnection} ${report.exitId === "direct" ? gameCopy.insights.directObject : gameCopy.insights.exitPrefix + escapeHtml(report.exitName)}. ${gameCopy.insights.historyOnly}` : gameCopy.insights.routePending}</p>`}
    ${meshLinks.length ? `<div class="game-mesh" data-technical><h3>${gameCopy.insights.mesh}</h3><table><caption>${gameCopy.insights.meshCaption}</caption><thead><tr><th scope="col">${gameCopy.insights.entryToExit}</th><th scope="col">RTT</th><th scope="col">${gameCopy.insights.loss}</th></tr></thead><tbody>${meshLinks.map((link) => `<tr><th scope="row">${escapeHtml(game.nodes?.find((node) => node.nodeId === link.entry)?.name ?? runtime?.exits.find((exit) => exit.nodeId === link.entry)?.name ?? gameCopy.insights.entry)} → ${escapeHtml(selected?.name ?? gameCopy.insights.exit)}</th><td>${metric(link.quality.latencyMs)}${gameCopy.game.ms}</td><td>${link.quality.lossPercent.toLocaleString(gameNumberLocale, { maximumFractionDigits: 1 })}%</td></tr>`).join("")}</tbody></table></div>` : ""}
    <div class="game-chart-heading"><strong>${gameCopy.insights.estimateHistory}</strong><span>${good.length ? `${gameCopy.insights.estimateCount} ${good.length}${lowerBoundHistory ? gameCopy.insights.includesBounds : ""}` : match ? gameCopy.insights.noEstimates : gameCopy.insights.waitingServer}</span></div>
    ${good.length > 1 ? `<svg class="game-chart" viewBox="0 0 600 132" role="img" aria-label="${gameCopy.insights.chartLabel}${lowerBoundHistory ? gameCopy.insights.chartBound : ""}"><path class="game-chart-grid" d="M12 18H588 M12 65H588 M12 112H588"/><path class="game-chart-line" d="${drawing}"/><text x="12" y="130">${Math.ceil(maximum)}${gameCopy.game.ms}${gameCopy.insights.scale}</text><text x="588" y="130" text-anchor="end">${gameCopy.insights.latest}</text></svg>` : `<div class="game-chart-empty">${icon("pulse")}<span>${escapeHtml(emptyHistory)}</span></div>`}
    ${report ? `<div class="game-chart-heading"><strong>${gameCopy.insights.lastReport} ${Math.max(1, Math.round(report.durationMs / 60_000))}${gameCopy.insights.minutes}</strong><span>${gameCopy.insights.estimateLabel}</span></div><p class="game-footnote">${report.server ? `${escapeHtml(report.server.address)}:${report.server.port} · ` : ""}${report.exitName ? report.exitId === "direct" ? gameCopy.insights.directSentence : `${gameCopy.insights.viaPrefix}${escapeHtml(report.exitName)}.` : gameCopy.insights.noHistoricalExit}${report.protection && report.exitId !== "direct" ? ` ${gameCopy.insights.maxPaths} ${report.protection.pathCount}.` : ""}${report.routeDecision ? " " + escapeHtml(gameRuntimeText(report.routeDecision.reason)) : ""}${report.lowerBound ? " " + gameCopy.insights.includesPartial : ""}${report.averageRttMs == null ? " " + gameCopy.insights.undefinedEstimates : ""}</p><div class="game-proof"><div><strong>${report.averageRttMs == null ? "—" : (report.lowerBound ? gameCopy.game.lowerBoundPrefix + "≈" : "≈") + metric(report.averageRttMs) + gameCopy.game.ms}</strong><span>${gameCopy.insights.average}</span></div><div data-technical><strong>${report.p95RttMs == null ? "—" : (report.lowerBound ? gameCopy.game.lowerBoundPrefix + "≈" : "≈") + metric(report.p95RttMs) + gameCopy.game.ms}</strong><span>${gameCopy.insights.p95}</span></div><div><strong>${report.jitterMs == null ? "—" : metric(report.jitterMs) + gameCopy.game.ms}</strong><span>${gameCopy.insights.jitter}</span></div><div><strong>${reportLoss}</strong><span>${gameCopy.insights.relayLoss}</span></div><div><strong>${report.exitId === "direct" ? gameCopy.game.notApplicable : report.rescuedPackets.toLocaleString(gameNumberLocale)}</strong><span>${gameCopy.insights.rescued}</span></div><div><strong>${report.receivedPackets.toLocaleString(gameNumberLocale)}</strong><span>${gameCopy.insights.unique}</span></div></div>` : ""}
    <p class="game-footnote">${gameCopy.insights.proofHelp}</p>
  </section>`;
}

function renderGameSessions(): string {
  const sessions = (state?.game?.sessions ?? []).slice(0, 10);
  const connected = state?.status === "connected";
  const number = (value: number): string => value.toLocaleString(gameNumberLocale);
  const ping = (value: number | null, lowerBound: boolean): string => value == null ? "—" : `${lowerBound ? gameCopy.game.lowerBoundPrefix : ""}≈${Math.round(value)}${gameCopy.game.ms}`;
  const loss = (session: GameSessionRecord): string => session.direct ? gameCopy.sessions.unmeasured : session.lossPercent == null ? gameCopy.sessions.noData
    : session.lossPercent > 0 && session.lossPercent < .1 ? gameCopy.insights.smallLoss : session.lossPercent.toLocaleString(gameNumberLocale, { maximumFractionDigits: 1 }) + "%";
  const when = (at: number): string => new Date(at).toLocaleString(gameNumberLocale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const minutes = (ms: number): string => ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))}${gameCopy.sessions.seconds}` : `${Math.round(ms / 60_000)}${gameCopy.sessions.minutes}`;
  const rows = sessions.map((session) => {
    const live = session.live && connected;
    const total = session.paths.reduce((sum, path) => sum + path.packets, 0);
    const top = session.paths[0];
    const name = GAMES.find((item) => item.id === session.gameId)?.name ?? gameCopy.sessions.custom;
    const route = session.direct ? gameCopy.game.direct : top && total ? `${top.name} · ${Math.round(top.packets / total * 100)}%` : session.exitName;
    return `<details class="game-session" data-game-session="${escapeAttribute(session.id)}" ${openGameSession === session.id ? "open" : ""}>
      <summary><span class="game-session-title"><strong>${escapeHtml(name)}${live ? ` <span class="game-session-live">${gameCopy.sessions.live}</span>` : ""}</strong><small>${escapeHtml(when(session.startedAt))} · ${minutes(session.durationMs)}${session.region ? ` · ${escapeHtml(session.region)}` : ""}</small></span>
      <span class="game-session-value"><strong>${ping(session.averageRttMs, session.lowerBound)}</strong><small>${gameCopy.sessions.average}</small></span>
      <span class="game-session-value"><strong>${escapeHtml(loss(session))}</strong><small>${gameCopy.sessions.loss}</small></span>
      <span class="game-session-route"><strong>${escapeHtml(route)}</strong><small>${session.direct ? gameCopy.sessions.noRedundancy : `${gameCopy.sessions.exitPrefix} ${escapeHtml(session.exitName)}`}</small></span></summary>
      <div class="game-session-body">
        <div class="game-proof">
          <div><strong>${ping(session.minRttMs, session.lowerBound)}</strong><span>${gameCopy.sessions.minPing}</span></div>
          <div data-technical><strong>${ping(session.p95RttMs, session.lowerBound)}</strong><span>${gameCopy.sessions.p95}</span></div>
          <div><strong>${session.jitterMs == null ? "—" : Math.round(session.jitterMs) + gameCopy.game.ms}</strong><span>${gameCopy.sessions.jitter}</span></div>
          <div><strong>${escapeHtml(loss(session))}</strong><span>${gameCopy.sessions.lossAfter}${session.lostPackets ? ` · ${number(session.lostPackets)}${gameCopy.sessions.packets}` : ""}</span></div>
          <div><strong>${number(session.sentPackets)} / ${number(session.receivedPackets)}</strong><span>${gameCopy.sessions.sentReceived}</span></div>
          <div><strong>${session.direct ? "—" : number(session.rescuedPackets + session.recoveredPackets)}</strong><span>${gameCopy.sessions.rescued}${session.recoveredPackets ? `${gameCopy.sessions.fec} ${number(session.recoveredPackets)}` : ""}</span></div>
        </div>
        ${session.paths.length ? `<table class="game-session-paths"><caption>${gameCopy.sessions.pathSummary} ${session.pathCount}.</caption><thead><tr><th scope="col">${gameCopy.sessions.server}</th><th scope="col">${gameCopy.sessions.first}</th><th scope="col">${gameCopy.sessions.share}</th></tr></thead><tbody>${session.paths.map((path) => `<tr><th scope="row">${escapeHtml(path.name)}</th><td>${number(path.packets)}</td><td><span class="game-session-share" aria-hidden="true"><span data-progress="${total ? Math.round(path.packets / total * 100) : 0}"></span></span>${total ? Math.round(path.packets / total * 100) : 0}%</td></tr>`).join("")}</tbody></table>` : `<p class="game-footnote">${session.direct ? gameCopy.sessions.directHelp : gameCopy.sessions.noCounters}</p>`}
      </div>
    </details>`;
  }).join("");
  return `<section class="card game-sessions" aria-label="${gameCopy.sessions.aria}">
    <div class="game-section-header"><div><div class="game-eyebrow">${gameCopy.sessions.history}</div><h2>${gameCopy.sessions.recent}</h2><p class="muted">${gameCopy.sessions.help}</p></div></div>
    ${rows ? `<div class="game-session-list">${rows}</div>` : `<div class="game-chart-empty">${icon("pulse")}<span>${gameCopy.sessions.empty}</span></div>`}
  </section>`;
}

function applyGameFilter(): void {
  const query = gameSearchQuery.trim().toLowerCase();
  let visible = 0;
  document.querySelectorAll<HTMLElement>("[data-game-name]").forEach((tile) => {
    tile.hidden = !(tile.dataset.gameName ?? "").includes(query);
    if (!tile.hidden) visible++;
  });
  const empty = document.getElementById("game-no-results");
  if (empty) empty.hidden = visible !== 0;
}

function renderHome(): string {
  if (!state) return "";
  if (state.game?.only) return renderGameOnlyHome();
  const home = copy.home;
  const connected = state.status === "connected";
  const transitional = ["connecting", "disconnecting", "reconnecting"].includes(state.status);
  const disconnectAction = ["connected", "connecting", "reconnecting"].includes(state.status) || (state.status === "error" && state.settings.killSwitch);
  const server = state.hotSwitch?.phase === "uncertain" ? null : selectedServer();
  return `
    <header class="page-header"><div><h1>${copy.shell.home}</h1><div class="subtitle">${state.game?.only ? windowsCopy.gamePlan : home.subtitle}</div></div></header>
    ${renderGameOnlyNotice()}
    <div class="home-grid">
      <section class="connection-card card">
        <div class="connection-label">${home.connection}</div>
        <div class="connection-title ${connected ? "connected" : ""}">${statusTitle(state.status)}</div>
        <button class="power-button ${connected ? "connected" : ""} ${transitional ? "transitioning" : ""}" id="power-button" aria-label="${disconnectAction ? home.disconnect : transitional ? statusTitle(state.status) : home.connect}" aria-busy="${transitional}" ${state.status === "disconnecting" || (state.busy && !disconnectAction) ? "disabled" : ""}>${icon("power")}</button>
        <label class="home-server-picker">
          <span class="home-server-flag" aria-hidden="true">${countryFlagSvg(server?.countryCode ?? null)}</span>
          <select id="home-server-select" aria-label="${home.quickServer}" ${state.servers.length && !state.busy ? "" : "disabled"}>
            ${state.hotSwitch?.phase === "uncertain" ? `<option value="" selected disabled>${hotCopy.routeNotConfirmed}</option>` : ""}
            ${state.servers.length ? `<option value="auto" ${state.settings.automaticServer && state.hotSwitch?.phase !== "uncertain" ? "selected" : ""}>${escapeHtml(state.settings.automaticServer && automaticServerName() ? `${home.automatic} · ${automaticServerName()}` : home.auto)}</option>${state.servers.some((server) => server.id === EXTERNAL_AUTO_ID) ? `<option value="${EXTERNAL_AUTO_ID}" ${manualServerId() === EXTERNAL_AUTO_ID ? "selected" : ""}>${home.unlimitedAuto}</option>` : ""}${groupByCountry(state.servers.filter((server) => server.id !== EXTERNAL_AUTO_ID), copy.servers.numbered).map(serverOptions).join("")}` : `<option>${home.noServer}</option>`}
          </select>
        </label>
        <div class="connection-detail">${escapeHtml(state.hotSwitch?.phase === "uncertain" ? hotCopy.routeIndeterminateDetail : state.statusDetail ?? home.connectHint)}</div>
        ${state.pauseUntil ? `<p class="connection-detail">${home.paused} ${escapeHtml(localTime.format(state.pauseUntil))}</p>` : ""}
        ${state.status === "error" ? `<button class="button compact" id="home-diagnosis-button">${home.diagnose}</button>` : ""}
        ${externalPoolProgress()}
        ${renderHotSwitchNotice(state, desktopLocale, escapeHtml)}
      </section>
      <div class="side-stack">
        <section class="compact-card card"><h2 class="card-title">${home.session}</h2><div class="card-caption">${home.localCounters}</div><div class="metric-grid"><div class="metric"><div class="metric-label">${home.duration}</div><div class="metric-value" data-session-duration>${formatDuration(sessionSeconds())}</div></div><div class="metric"><div class="metric-label">${home.mode}</div><div class="metric-value">${routingTitle(state.settings.routingMode)}</div></div></div></section>
        <section class="compact-card card"><h2 class="card-title">${home.protection}</h2><div class="card-caption">${home.protectionHint}</div><div class="metric-grid"><div class="metric"><div class="metric-label">${home.reconnect}</div><div class="metric-value">${state.settings.autoReconnect ? home.on : home.off}</div></div><div class="metric"><div class="metric-label">DNS</div><div class="metric-value">${state.settings.useDoh ? home.encrypted : home.ordinary}</div></div></div></section>
      </div>
    </div>`;
}

function externalPoolCard(): string {
  if (!state?.servers.some((server) => server.id === EXTERNAL_AUTO_ID)) return "";
  const messages = copy.servers;
  const filter = `${messages.unlimited} ${copy.home.auto} безлимитные серверы автовыбор`.toLocaleLowerCase(desktopLocale);
  return `<div class="server-card ${manualServerId() === EXTERNAL_AUTO_ID ? "selected" : ""}" data-server-filter="${escapeAttribute(filter)}" data-server-favorite="false"><button class="server-select" data-server-id="${EXTERNAL_AUTO_ID}" aria-label="${messages.selectUnlimited}"><span class="server-flag auto-flag" aria-hidden="true">${icon("servers")}</span><span class="server-copy"><span class="server-name">${messages.unlimited}</span><span class="server-meta">${messages.unlimitedHint}</span></span><span class="radio"></span></button></div>`;
}

function externalPoolProgress(): string {
  const progress = state?.externalPoolProgress;
  if (!progress) return "";
  const home = copy.home;
  return `<div class="external-check" role="status" aria-live="polite"><div class="external-check-orbit" aria-hidden="true"><span></span><span></span><span></span></div><strong>${home.routeSearch}</strong><p>${home.routeSearchHint}</p><progress max="${progress.total}" value="${progress.checked}" aria-label="${home.checkedServers}"></progress><small>${home.routeSearchCount(progress.checked, progress.total)}</small></div>`;
}

function renderServers(): string {
  if (!state) return "";
  const messages = copy.servers;
  return `
    <header class="page-header"><div><h1>${messages.title}</h1><div class="subtitle">${messages.subtitle}</div></div><div class="toolbar"><button class="button icon-button ${favoritesOnly ? "active" : ""}" id="favorites-filter-button" aria-label="${messages.favorites}" aria-pressed="${favoritesOnly}">${icon("star")}</button><button class="button icon-button" id="ping-button" aria-label="${messages.ping}">${icon("pulse")}</button><button class="button icon-button" id="refresh-button" aria-label="${messages.refresh}">${icon("refresh")}</button></div></header>
    <p class="server-switch-explainer" ${state.status === "connected" ? "" : "hidden"}>${hotCopy.hotSwitchHint}</p>
    <div id="hot-switch-status">${renderHotSwitchNotice(state, desktopLocale, escapeHtml)}</div>
    <label class="server-search"><span>${icon("search")}</span><input id="server-search-input" type="search" aria-label="${messages.searchHint}" aria-keyshortcuts="/" placeholder="${messages.searchHint}" autocomplete="off" value="${escapeAttribute(serverSearchQuery)}" /></label>
    ${state.servers.length ? `<div class="server-list">${autoCard()}${externalPoolCard()}${groupByCountry(state.servers.filter((server) => server.id !== EXTERNAL_AUTO_ID), copy.servers.numbered).map(countryCard).join("")}</div><div class="empty card-flat server-empty" hidden>${messages.noResults}</div>` : `<div class="empty card-flat">${messages.empty}</div>`}`;
}

/** Node load from the website: free below 0.4, busy below 0.75, crowded above. */
function serverLoadLabel(load: number | undefined): { level: "free" | "busy" | "full"; text: string } | null {
  if (load === undefined) return null;
  const level = load < 0.4 ? "free" : load < 0.75 ? "busy" : "full";
  return { level, text: copy.servers.load[level] };
}

/** The server picked by hand; null while Smart Auto chooses. */
function manualServerId(): string | null {
  return state && !state.settings.automaticServer && state.hotSwitch?.phase !== "uncertain" ? state.selectedServerId : null;
}

/** «Германия · Франкфурт» for the server Smart Auto is on now. */
function automaticServerName(): string | null {
  if (!state?.selectedServerId || state.hotSwitch?.phase === "uncertain") return null;
  for (const country of groupByCountry(state.servers.filter((server) => server.id !== EXTERNAL_AUTO_ID), copy.servers.numbered)) {
    const node = country.nodes.find((item) => item.variants.some((variant) => variant.id === state?.selectedServerId));
    if (node) return country.nodes.length > 1 ? `${countryTitle(country)} · ${node.label}` : countryTitle(country);
  }
  return null;
}

/** «Автоматически» first in the list, as on Android, docs/app-platform.md "Smart Auto". */
function autoCard(): string {
  if (!state) return "";
  const automatic = state.settings.automaticServer;
  const current = automatic ? automaticServerName() : null;
  const latency = current && state.selectedServerId ? ` · ${latencyLabel(state.serverLatencies[state.selectedServerId])}` : "";
  const messages = copy.servers;
  const meta = current ? `${messages.current} ${escapeHtml(current)}${escapeHtml(latency)}` : messages.autoHint;
  const filter = `${messages.automatic} автоматически авто smart auto`.toLocaleLowerCase(desktopLocale);
  return `<div class="server-card auto-card ${automatic ? "selected" : ""}" data-server-filter="${escapeAttribute(filter)}" data-server-favorite="false"><button class="server-select" id="auto-server-button" aria-pressed="${automatic}" aria-label="${messages.selectAuto}"><span class="server-flag auto-flag" aria-hidden="true">${icon("servers")}</span><span class="server-copy"><span class="server-name">${messages.automatic}</span><span class="server-meta">${meta}</span></span><span class="radio"></span></button></div>`;
}

/** Quick-connect choices: one per server, «Германия · Франкфурт» when the country has several. */
function serverOptions(country: CountryGroup): string {
  const title = countryTitle(country);
  return country.nodes.map((node) => {
    const variant = activeVariant(node, state?.selectedServerId ?? null);
    const name = country.nodes.length > 1 ? `${title} · ${node.label}` : title;
    const hint = serverSwitchLabel(state, variant.id, desktopLocale);
    return `<option value="${escapeAttribute(variant.id)}" ${variant.id === manualServerId() ? "selected" : ""}>${escapeHtml(hint ? `${name} · ${hint}` : name)}</option>`;
  }).join("");
}

/** docs/app-platform.md "Server list": a country with several servers opens into them. */
function countryCard(country: CountryGroup): string {
  if (country.nodes.length === 1) return serverCard(country.nodes[0]!, country);
  const messages = copy.servers;
  const selectedId = state?.selectedServerId ?? null;
  const code = country.countryCode;
  const title = countryTitle(country);
  const selectedNode = country.nodes.find((node) => node.variants.some((variant) => variant.id === manualServerId())) ?? null;
  const favorite = country.nodes.some(isFavoriteNode);
  const expanded = expandedCountries.has(code);
  const latencies = country.nodes
    .map((node) => state?.serverLatencies[activeVariant(node, selectedId).id])
    .filter((value): value is number => typeof value === "number");
  const latency = selectedNode
    ? latencyLabel(state?.serverLatencies[activeVariant(selectedNode, selectedId).id])
    : latencies.length ? messages.minimumLatency(Math.min(...latencies)) : messages.unmeasured;
  const hint = countrySwitchLabel(state, country.nodes.flatMap((node) => node.variants.map((variant) => variant.id)), desktopLocale);
  const summary = [messages.count(country.nodes.length), selectedNode?.label, latency, hint].filter(Boolean).join(" · ");
  const filter = [title, countryName(code), code, ...country.nodes.flatMap((node) => [node.label, ...node.variants.map((variant) => `${variant.name} ${serverProtocolShortLabel(variant)}`)])]
    .join(" ").toLocaleLowerCase(desktopLocale);
  const listId = `country-servers-${code}`;
  const action = selectedNode ? messages.selected(title, selectedNode.label) : messages.selectBest(title);
  return `<div class="server-card country-card ${selectedNode ? "selected" : ""} ${expanded ? "expanded" : ""}" data-server-filter="${escapeAttribute(filter)}" data-server-favorite="${favorite}"><button class="server-select" data-country-code="${escapeAttribute(code)}" aria-label="${escapeAttribute(action)}"><span class="server-flag" aria-hidden="true">${countryFlagSvg(code)}</span><span class="server-copy"><span class="server-name">${escapeHtml(title)}${favorite ? `<span class="country-favorite" aria-hidden="true">${icon("star")}</span>` : ""}</span><span class="server-meta">${escapeHtml(summary)}</span></span><span class="radio"></span></button><button class="country-toggle" data-country-toggle="${escapeAttribute(code)}" aria-expanded="${expanded}" aria-controls="${escapeAttribute(listId)}" aria-label="${escapeAttribute(messages.inCountry(title))}">${icon("chevron")}</button><div class="country-servers" id="${escapeAttribute(listId)}" role="group" aria-label="${escapeAttribute(messages.inCountry(title))}" ${expanded ? "" : "hidden"}>${country.nodes.map((node) => countryNodeRow(node, title)).join("")}</div></div>`;
}

/** A country with one server, or an entry that is never grouped: one card as before. */
function serverCard(node: CountryServer, country: CountryGroup): string {
  const server = activeVariant(node, state?.selectedServerId ?? null);
  const selected = node.variants.some((variant) => variant.id === manualServerId());
  const favorite = isFavoriteNode(node);
  const title = countryTitle(country);
  const maintenance = maintenanceLabel(node);
  const place = country.countryCode ? (node.labelled ? `${node.label} · ` : "") : `${countryLabel(server.countryCode)} · `;
  const filter = `${title} ${node.label} ${node.variants.map((variant) => `${variant.name} ${serverProtocolShortLabel(variant)}`).join(" ")} ${countryLabel(server.countryCode)} ${countryName(server.countryCode) ?? ""}`.toLocaleLowerCase(desktopLocale);
  return `<div class="server-card ${selected ? "selected" : ""}" data-server-filter="${escapeAttribute(filter)}" data-server-favorite="${favorite}"><button class="server-select" data-server-id="${escapeAttribute(server.id)}" aria-label="${copy.servers.choose} ${escapeAttribute(title)}${maintenance ? `, ${escapeAttribute(maintenance.toLocaleLowerCase(desktopLocale))}` : ""}"><span class="server-flag" aria-hidden="true">${countryFlagSvg(server.countryCode)}</span><span class="server-copy"><span class="server-name">${escapeHtml(title)}</span><span class="server-meta">${escapeHtml(place)}${serverStatus(server, maintenance)}</span>${maintenance ? `<span class="server-maintenance">${escapeHtml(maintenance)}</span>` : ""}</span><span class="radio"></span></button>${favoriteButton(node, server)}${protocolSwitch(node, server, title)}</div>`;
}

/** One server inside an opened country. */
function countryNodeRow(node: CountryServer, countryTitle: string): string {
  const server = activeVariant(node, state?.selectedServerId ?? null);
  const selected = node.variants.some((variant) => variant.id === manualServerId());
  const maintenance = maintenanceLabel(node);
  const name = `${countryTitle}, ${node.label}`;
  return `<div class="country-node ${selected ? "selected" : ""}"><button class="server-select" data-server-id="${escapeAttribute(server.id)}" aria-label="${copy.servers.choose} ${escapeAttribute(name)}${maintenance ? `, ${escapeAttribute(maintenance.toLocaleLowerCase(desktopLocale))}` : ""}"><span class="server-copy"><span class="server-name">${escapeHtml(node.label)}</span><span class="server-meta">${serverStatus(server, maintenance)}</span>${maintenance ? `<span class="server-maintenance">${escapeHtml(maintenance)}</span>` : ""}</span><span class="radio"></span></button>${favoriteButton(node, server)}${protocolSwitch(node, server, name)}</div>`;
}

/** Protocol, latency and load; HTML. */
function serverStatus(server: TunnelServer, maintenance: string): string {
  const load = serverLoadLabel(state?.serverLoad[server.id]);
  const hint = serverSwitchLabel(state, server.id, desktopLocale);
  return `<span data-technical>${escapeHtml(serverProtocol(server))} · </span>${latencyLabel(state?.serverLatencies[server.id])}${load && !maintenance ? ` · <span class="server-load ${load.level}">${load.text}</span>` : ""}${hint ? ` · <span class="server-switch-label">${escapeHtml(hint)}</span>` : ""}`;
}

function latencyLabel(latency: number | null | undefined): string {
  return latency === undefined ? copy.servers.unmeasured : latency === null ? copy.servers.noResponse : copy.servers.latency(latency);
}

function maintenanceLabel(node: CountryServer): string {
  const end = node.variants.map((variant) => state?.serverMaintenance[variant.id]).find((value) => value !== undefined);
  return end === undefined ? "" : copy.servers.maintenance(localTime.format(end));
}

function isFavoriteNode(node: CountryServer): boolean {
  return node.variants.some((variant) => state?.settings.favoriteServerIds.includes(variant.id));
}

function favoriteButton(node: CountryServer, server: TunnelServer): string {
  const favorite = isFavoriteNode(node);
  return `<button class="favorite-button ${favorite ? "active" : ""}" data-favorite-server-id="${escapeAttribute(server.id)}" data-favorite-group-ids="${escapeAttribute(node.variants.map((variant) => variant.id).join(","))}" aria-label="${favorite ? copy.servers.removeFavorite : copy.servers.addFavorite}" aria-pressed="${favorite}">${icon("star")}</button>`;
}

function protocolSwitch(node: CountryServer, server: TunnelServer, title: string): string {
  if (!state?.settings.advancedMode) return "";
  if (node.variants.length < 2) return "";
  return `<div class="protocol-switch" role="radiogroup" aria-label="${copy.servers.protocol} ${escapeAttribute(title)}">${node.variants.map((variant) => {
    const active = variant.id === server.id;
    const hint = serverSwitchLabel(state, variant.id, desktopLocale);
    return `<button class="protocol-option ${active ? "active" : ""}" role="radio" aria-checked="${active}" data-server-id="${escapeAttribute(variant.id)}" aria-label="${escapeAttribute(`${serverProtocolShortLabel(variant)}${hint ? `, ${hint}` : ""}`)}">${escapeHtml(serverProtocolShortLabel(variant))}${hint ? `<span class="protocol-switch-caption">${escapeHtml(hint)}</span>` : ""}</button>`;
  }).join("")}</div>`;
}

/** Country labels follow the UI locale. Subscription remarks keep their original names. */
function countryTitle(country: CountryGroup): string {
  return (country.countryCode ? countryName(country.countryCode, desktopLocale) : null) ?? country.nodes[0]!.label;
}

function renderStats(): string {
  if (!state) return "";
  const stats = copy.stats;
  return `
    <header class="page-header"><div><h1>${stats.title}</h1><div class="subtitle">${stats.subtitle}</div></div></header>
    <div class="stats-grid">
      ${statCard("clock", formatDuration(sessionSeconds()), stats.duration, true)}
      ${statCard("download", formatBytes(state.downloadBytes), stats.received, false, "data-download-bytes")}
      ${statCard("upload", formatBytes(state.uploadBytes), stats.sent, false, "data-upload-bytes")}
    </div>
    ${trafficStatsMarkup(desktopLocale)}
    <section class="logs card"><h2 class="card-title">${stats.diagnostics}</h2><div class="card-caption">${stats.privacy}</div><div class="log-view">${escapeHtml(state.logs.join("\n") || stats.empty)}</div></section>`;
}

function renderProfile(): string {
  if (!state) return "";
  const accountSection = state.account
    ? `<section class="section card">
        <div class="account-row"><div class="avatar">${icon("profile")}</div><div><div class="account-name">${escapeHtml(state.account.userLabel)}</div><div class="account-state">${copy.profile.accountSynced}</div></div></div>
        <div class="subscription-list">${state.account.subscriptions.map(subscriptionCard).join("") || `<div class="empty">${copy.profile.noSubs}</div>`}</div>
      </section>`
    : `<section class="section card">
        <div class="account-row"><div class="avatar">${icon("profile")}</div><div><div class="account-name">Levik Account</div><div class="card-caption">${copy.profile.offline}</div></div></div>
      </section>`;
  return `
    <header class="page-header"><div><h1>${copy.profile.title}</h1><div class="subtitle">${windowsCopy.profileSubtitle}</div></div><div class="toolbar"><button class="button" id="cabinet-button">${icon("external")} ${copy.profile.cabinet}</button><button class="button" id="support-button">${icon("support")} ${copy.profile.support}</button><button class="button danger" id="logout-button">${icon("logout")} ${copy.profile.signOut}</button></div></header>
    <div class="profile-grid">
      ${accountSection}
      ${renderRemoteDevices()}
      ${renderDrop()}
      ${renderGuestEntry()}
      ${renderServiceRoutes()}
      ${renderHomeRoad()}
      ${pairingUi.renderConnectDevice()}
      <section class="section card"><h2 class="card-title">${copy.settings.title}</h2><div class="settings-list">
        ${selectSetting(copy.settings.routing, copy.settings.routingHelp, "routing-mode", state.settings.routingMode, [["global",copy.settings.routeAll],["bypassRu",copy.settings.routeOutside],["blockedOnly",copy.settings.routeSelected]])}
        ${switchSetting(copy.settings.reconnect, copy.settings.reconnectHelp, "autoReconnect", state.settings.autoReconnect)}
        ${switchSetting(copy.settings.autoConnect, copy.settings.autoConnectHelp, "autoConnectOnLaunch", state.settings.autoConnectOnLaunch)}
        ${switchSetting("Kill Switch", copy.settings.killSwitchHelp, "killSwitch", state.settings.killSwitch)}
        ${switchSetting(copy.settings.autoUpdate, copy.settings.autoUpdateHelp, "autoInstallUpdates", state.settings.autoInstallUpdates ?? false)}
        <details class="advanced-settings" id="advanced-settings" ${advancedSettingsOpen ? "open" : ""}>
          <summary>${copy.settings.advanced}</summary>
        ${switchSetting("DNS over HTTPS", copy.settings.dohHelp, "useDoh", state.settings.useDoh)}
        <label class="setting-row" for="dns-server"><span><span class="setting-name">${copy.settings.dns}</span><span class="setting-help">${state.settings.useDoh ? copy.settings.dohServerHelp : copy.settings.dnsServerHelp}</span></span><input id="dns-server" class="dns-server-input" value="${escapeAttribute(state.settings.dnsServer)}" list="dns-presets" inputmode="decimal" maxlength="15"></label>
        <datalist id="dns-presets"><option value="1.1.1.1">Cloudflare</option><option value="8.8.8.8">Google</option><option value="94.140.14.14">AdGuard</option><option value="9.9.9.9">Quad9</option></datalist>
        ${switchSetting(copy.settings.preventDnsLeaks, windowsCopy.dnsLeakHelp, "preventDnsLeaks", state.settings.preventDnsLeaks)}
        ${switchSetting("Anti-DPI", copy.settings.antiDpiHelp, "antiDpiEnabled", state.settings.antiDpiEnabled)}
        </details>
        ${selectSetting(copy.settings.splitTunnel, windowsCopy.splitTunnelHelp, "split-tunnel-mode", state.settings.splitTunnelMode, [["off",copy.settings.splitOff],["bypass",copy.settings.splitBypass],["only",copy.settings.splitOnly]])}
        ${state.settings.splitTunnelMode !== "off" ? `<div class="setting-row"><div><div class="setting-name">${copy.settings.apps}</div><div class="setting-help">${state.settings.splitTunnelProcesses.length ? `${copy.settings.selected} ${resolveProcessCompanions(state.settings.splitTunnelProcesses).length}` : copy.settings.chooseAppsHint}</div></div><button class="button compact" id="process-picker-button">${icon("process")} ${copy.settings.choose}</button></div>` : ""}
        ${switchSetting(windowsCopy.startAtLogin, windowsCopy.startAtLoginHelp, "launchAtLogin", state.settings.launchAtLogin)}
        ${switchSetting(copy.settings.closeToTray, copy.settings.closeToTrayHelp, "closeToTray", state.settings.closeToTray)}
        ${switchSetting(copy.settings.sync, syncHelp(), "syncSettings", state.settings.syncSettings)}
        ${switchSetting(copy.settings.presence, copy.settings.presenceHelp, "sharePresence", state.settings.sharePresence)}
        ${switchSetting(copy.settings.sleepAtHome, copy.settings.sleepAtHomeHelp, "sleepAtHome", state.settings.sleepAtHome)}
        ${switchSetting(copy.settings.telemetry, copy.settings.telemetryHelp, "connectionTelemetry", state.settings.connectionTelemetry)}
        ${selectSetting(copy.settings.theme, copy.settings.themeHelp, "theme", state.settings.theme, [["system",copy.settings.themeSystem],["dark",copy.settings.themeDark],["light",copy.settings.themeLight],["amoled","AMOLED"]])}
        ${selectSetting(copy.settings.language, copy.settings.languageHelp, "language", state.settings.language ?? "auto", [["auto", copy.settings.languageAuto], ["ru", "Русский"], ["en", "English"]])}
        ${selectSetting(copy.settings.updateChannel, copy.settings.updateChannelHelp, "update-channel", state.settings.updateChannel ?? "stable", [["stable", copy.settings.updateStable], ["beta", copy.settings.updateBeta]], ["checking", "downloading", "downloaded", "installing"].includes(state.update.status))}
        ${switchSetting(copy.settings.advancedMode, copy.settings.advancedModeHelp, "advancedMode", state.settings.advancedMode === true)}
        ${updateSetting()}
      </div></section>
    </div>`;
}

const TELEMETRY_DETAILS_URL = "https://leviknet.org/legal/privacy#connection-telemetry";

function syncHelp(): string {
  const base = copy.settings.syncHelp;
  const syncedAt = state?.settings.syncSettings ? state.settingsSyncedAt : null;
  return syncedAt ? `${base}. ${copy.settings.syncedAt} ${localTime.format(syncedAt)}` : base;
}

function renderAnnouncements(): string {
  if (!state?.announcements.length) return "";
  return state.announcements.map((item) => `<section class="announcement card ${item.level}" role="${item.level === "critical" ? "alert" : "status"}" aria-labelledby="announcement-${escapeAttribute(item.id)}">
    <div class="announcement-copy"><h2 class="card-title" id="announcement-${escapeAttribute(item.id)}">${escapeHtml(item.title)}</h2><p class="card-caption">${escapeHtml(item.body)}</p></div>
    <div class="announcement-actions">${item.linkUrl ? `<button class="button compact" data-announcement-link="${escapeAttribute(item.linkUrl)}">${icon("external")} ${copy.notice.details}</button>` : ""}<button class="button icon-button" data-dismiss-announcement="${escapeAttribute(item.id)}" aria-label="${copy.notice.dismiss}">${icon("close")}</button></div>
  </section>`).join("");
}

// Per-device convenience only: the banner comes back for the next version.
const DISMISSED_UPDATE_KEY = "levik.dismissedUpdateVersion";

function dismissedUpdateVersion(): string | null {
  try { return window.localStorage.getItem(DISMISSED_UPDATE_KEY); } catch { return null; }
}

let advancedSettingsOpen = false;
let updateNewsDismissed = false;

function renderUpdateNews(): string {
  const news = state?.updateNews;
  if (!news || updateNewsDismissed) return "";
  return `<section class="card announcement" aria-labelledby="update-news-title">
    <div class="announcement-copy">
      <h2 class="card-title" id="update-news-title">${copy.update.news} ${escapeHtml(news.version)}</h2>
      ${news.title ? `<p class="card-caption"><strong>${escapeHtml(news.title)}</strong></p>` : ""}
      ${news.notes ? `<p class="card-caption">${escapeHtml(news.notes)}</p>` : ""}
    </div>
    <button class="button icon-button" id="dismiss-update-news" aria-label="${copy.update.closeNews}">${icon("close")}</button>
  </section>`;
}

function renderUpdateNotice(): string {
  const update = state?.update;
  if (!update?.version || !["available", "downloading", "downloaded", "installing"].includes(update.status)) return "";
  if (update.status === "available" && !update.required && dismissedUpdateVersion() === update.version) return "";
  const busy = update.status === "downloading" || update.status === "installing";
  const label = update.status === "downloaded" ? copy.update.install
    : update.status === "downloading" ? `${copy.update.downloading} ${update.progress ?? 0}%`
    : update.status === "installing" ? copy.update.installing : copy.update.download;
  const caption = update.status === "downloaded"
    ? windowsCopy.updateDownloaded
    : update.releaseNotes ?? windowsCopy.updateHint(state?.appVersion ?? "");
  return `<section class="announcement card" role="status" aria-labelledby="update-notice-title">
    <div class="announcement-copy"><h2 class="card-title" id="update-notice-title">${escapeHtml(update.required ? `${copy.update.required} ${update.version}` : update.releaseTitle ?? `${windowsCopy.updateAvailable} ${update.version}`)}</h2><p class="card-caption">${escapeHtml(caption)}</p></div>
    <div class="announcement-actions"><button class="button primary compact" id="update-notice-button" ${busy ? "disabled aria-busy=\"true\"" : ""}>${icon(update.status === "downloaded" ? "install" : "update")} ${label}</button>${update.status === "available" && !update.required ? `<button class="button icon-button" id="update-notice-dismiss" aria-label="${windowsCopy.updateDismiss}">${icon("close")}</button>` : ""}</div>
  </section>`;
}

function renderElevationNotice(): string {
  if (state?.networkService === "ready") return "";
  if (state?.networkService === "unavailable") return `<section class="announcement card warning" role="alert">
    <div class="announcement-copy"><h2 class="card-title">${windowsCopy.networkServiceUnavailable}</h2><p class="card-caption">${windowsCopy.networkServiceRepair}</p></div>
  </section>`;
  if (state?.elevated !== false) return "";
  return `<section class="announcement card warning" role="alert" aria-labelledby="elevation-title">
    <div class="announcement-copy"><h2 class="card-title" id="elevation-title">${windowsCopy.adminTitle}</h2><p class="card-caption">${windowsCopy.adminDetail}</p></div>
    <div class="announcement-actions"><button class="button primary compact" id="relaunch-admin-button" ${relaunchingAsAdmin ? "disabled aria-busy=\"true\"" : ""}>${icon("shield")} ${relaunchingAsAdmin ? windowsCopy.adminWaiting : windowsCopy.adminRelaunch}</button></div>
  </section>`;
}

function renderConflicts(): string {
  const conflicts = state?.conflicts;
  if (!conflicts?.items.length) return "";
  const blocking = conflicts.items.some((item) => item.kind !== "vpn");
  const closable = conflicts.items.some((item) => item.closable);
  const busy = conflicts.checking || conflicts.closing;
  return `<section class="announcement card ${blocking ? "critical" : "warning"} conflicts" role="alert" aria-labelledby="conflicts-title" aria-busy="${busy}">
    <div class="announcement-copy">
      <h2 class="card-title" id="conflicts-title">${blocking ? windowsCopy.conflictBlocking : windowsCopy.conflictWarning}</h2>
      <p class="card-caption">${closable ? windowsCopy.conflictCloseHint : windowsCopy.conflictManual}</p>
      <ul class="conflict-list">${conflicts.items.map((item) => `<li class="conflict-item"><span class="conflict-name">${escapeHtml(item.name)}${item.processName ? ` <span class="conflict-process">${escapeHtml(item.processName)}</span>` : ""}</span><span class="conflict-detail">${escapeHtml(item.detail)}</span></li>`).join("")}</ul>
    </div>
    <div class="announcement-actions">
      ${closable ? `<button class="button primary compact" id="close-conflicts-button" ${busy ? "disabled" : ""}>${conflicts.closing ? windowsCopy.conflictClosing : windowsCopy.conflictClose}</button>` : ""}
      <button class="button compact" id="check-conflicts-button" ${busy ? "disabled" : ""}>${icon("refresh")} ${conflicts.checking && !conflicts.closing ? windowsCopy.conflictChecking : windowsCopy.conflictRecheck}</button>
    </div>
  </section>`;
}

function renderTelemetryNotice(): string {
  if (!state || state.settings.telemetryNoticeShown) return "";
  return `<section class="telemetry-notice card" aria-labelledby="telemetry-notice-title">
    <div><h2 class="card-title" id="telemetry-notice-title">${copy.notice.telemetryTitle}</h2>
    <p class="card-caption">${copy.notice.telemetryDescription}</p></div>
    <div class="telemetry-notice-actions"><button class="button compact" id="telemetry-details-button">${icon("external")} ${copy.notice.details}</button><button class="button compact" id="telemetry-decline-button">${copy.notice.telemetryDecline}</button><button class="button compact primary" id="telemetry-accept-button">${copy.notice.telemetryAccept}</button></div>
  </section>`;
}

function subscriptionCard(subscription: NonNullable<AppSnapshot["account"]>["subscriptions"][number]): string {
  const selected = state?.selectedSubscriptionId === subscription.uuid;
  const limit = subscription.traffic.limitBytes;
  const percent = limit > 0 ? Math.min(100, Math.round(subscription.traffic.usedBytes / limit * 100)) : 0;
  return `<div class="subscription-wrap"><button class="subscription ${selected ? "selected" : ""}" data-subscription-id="${escapeAttribute(subscription.uuid)}"><span class="subscription-head"><span class="subscription-title">${escapeHtml(subscription.title)}</span><span class="badge">${escapeHtml(subscription.status)}</span></span><span class="progress" role="progressbar" aria-label="${copy.profile.usedTraffic}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span class="progress-fill ${subscription.traffic.usedBytes > 0 ? "has-usage" : ""}" data-progress="${percent}"></span></span><span class="subscription-meta"><span>${formatBytes(subscription.traffic.usedBytes)} ${copy.profile.of} ${limit > 0 ? formatBytes(limit) : "∞"}</span><span>${subscription.devices.used}/${subscription.devices.limit} ${copy.profile.devicesCount}</span></span></button><div class="subscription-actions"><button class="button compact" data-devices-subscription-id="${escapeAttribute(subscription.uuid)}">${icon("devices")} ${copy.profile.devices}</button>${subscription.shield.supported ? `<button class="button compact" data-shield-subscription-id="${escapeAttribute(subscription.uuid)}" data-shield-enabled="${subscription.shield.enabled}">${icon("shield")} Shield: ${subscription.shield.enabled ? copy.profile.shieldOn : copy.profile.shieldOff}</button>` : ""}${subscription.actions.renew ? `<button class="button compact" data-renew-subscription-id="${escapeAttribute(subscription.uuid)}">${icon("renew")} ${copy.profile.renew}</button>` : ""}</div></div>`;
}

// Guest mode lives in Profile; the login screen keeps its own entry for people without a subscription.
function renderGuestEntry(): string {
  if (!state) return "";
  return `<section class="section card" aria-labelledby="guest-entry-title"><div class="section-head"><div><h2 class="card-title" id="guest-entry-title">${copy.profile.guest}</h2><div class="card-caption">${copy.profile.guestHint}</div></div><button class="button" id="guest-open">${copy.profile.open}</button></div></section>`;
}

function renderRemoteDevices(): string {
  if (!state?.account) return "";
  const remote = state.remote;
  const others = remote.devices.filter((device) => !device.current);
  const list = remote.loadedAt === null
    ? `<div class="empty">${remoteLoading ? loadingSkeleton(features.device.loading) : features.remote.error}</div>`
    : others.length
      ? `<div class="device-list remote-devices">${others.map(remoteDeviceRow).join("")}</div>`
      : `<div class="empty">${features.device.empty}</div>`;
  return `<section class="section card" aria-labelledby="remote-devices-title"><div class="section-head"><div><h2 class="card-title" id="remote-devices-title">${features.remote.title}</h2><div class="card-caption">${features.remote.description}</div></div><button class="button icon-button" id="remote-refresh-button" aria-label="${features.remote.refresh}" ${remoteLoading ? "disabled" : ""}>${icon("refresh")}</button></div>${list}</section>`;
}

// LevikDrop, docs/levik-drop.md: the profile section; the corner card and the drop zone are in dropUi.ts.

function renderDrop(): string {
  const drop = state?.drop;
  if (!state?.account || !drop?.available) return "";
  const devices = drop.devices.length
    ? `<div class="device-list drop-devices">${drop.devices.map(dropDeviceRow).join("")}</div>`
    : `<div class="empty">${drop.loadedAt === null ? loadingSkeleton(features.device.loading) : features.device.empty}</div>`;
  const quota = drop.quota
    ? features.drop.quota(formatDropBytes(drop.quota.usedBytes, desktopLocale), formatDropBytes(drop.quota.limitBytes, desktopLocale))
    : "";
  const transfers = drop.transfers.slice(0, 12);
  return `<section class="section card" aria-labelledby="drop-title"><div class="section-head"><div><h2 class="card-title" id="drop-title">${features.drop.title}</h2><div class="card-caption">${features.drop.intro(drop.limits.maxFiles, formatDropBytes(drop.limits.maxBytes, desktopLocale))}</div></div><button class="button icon-button" id="drop-refresh-button" aria-label="${features.drop.refresh}">${icon("refresh")}</button></div>
    ${devices}
    <div class="settings-list"><div class="setting-row"><div><div class="setting-name">${features.drop.folder}</div><div class="setting-help drop-folder">${escapeHtml(drop.folder)}</div></div><button class="button compact" id="drop-folder-button">${icon("browse")} ${features.drop.change}</button></div></div>
    ${quota ? `<p class="card-caption">${escapeHtml(quota)}</p>` : ""}
    ${drop.error ? `<p class="card-caption drop-error" role="status">${escapeHtml(drop.error)}</p>` : ""}
    ${transfers.length ? `<h3 class="drop-subtitle">${features.drop.history}</h3><div class="drop-transfers">${transfers.map(dropTransferRow).join("")}</div>` : ""}
  </section>`;
}

function dropDeviceRow(device: DropDevice): string {
  const busy = false; // Relay concurrency is checked after route discovery.
  const disabled = !device.ready || busy || dropSendingTo !== null;
  const online = device.ready && device.supported;
  return `<div class="device-row drop-device"><span class="process-icon">${icon("devices")}<span class="drop-presence ${online ? "online" : ""}" aria-hidden="true"></span></span><span class="process-copy"><span class="process-name">${escapeHtml(device.name)}</span><span class="process-path">${REMOTE_PLATFORM_LABELS[device.platform]} · <span class="presence ${device.ready ? "online" : ""}">${escapeHtml(dropDeviceStatus(device, busy, desktopLocale))}</span></span></span><button class="button compact" data-drop-send="${escapeAttribute(device.deviceId)}" aria-label="${features.drop.sendTo} ${escapeAttribute(device.name)}" ${disabled ? "disabled" : ""}>${dropSendingTo === device.deviceId ? `<span class="spinner"></span>` : icon("upload")} ${features.drop.send}</button></div>`;
}

function dropTransferRow(transfer: DropTransfer): string {
  const open = isOpenDropState(transfer.state);
  const busy = dropBusy.has(transfer.id);
  const title = transfer.role === "sender" ? features.drop.to(transfer.peerName) : features.drop.from(transfer.peerName);
  const verification = open && transfer.verificationCode && !transfer.prompt
    ? `<div class="drop-code" aria-label="${features.drop.verificationCode} ${escapeAttribute(transfer.verificationCode)}">${escapeHtml(transfer.verificationCode)}</div><p class="card-caption">${features.drop.verificationHint}</p>` : "";
  const buttons: string[] = [];
  if (transfer.prompt) buttons.push(`<button class="button compact primary" data-drop-prompt="${escapeAttribute(transfer.id)}">${transfer.prompt.kind === "offer" ? features.drop.acceptOrDecline : features.drop.verify}</button>`);
  if (transfer.state === "active") buttons.push(dropControlButton(transfer, "pause", features.drop.pause, busy));
  if (transfer.state === "paused") {
    buttons.push(dropControlButton(transfer, "resume", transfer.route === "lan" ? features.drop.retryLAN : transfer.reason === "lan" ? features.drop.retryCheck : features.drop.resume, busy));
    if (transfer.route && transfer.route !== "relay" && transfer.totalBytes <= 2 * 1024 ** 3 && transfer.fileCount <= 20) buttons.push(dropControlButton(transfer, "relay", features.drop.relay, busy));
  }
  if (open) buttons.push(dropControlButton(transfer, "cancel", features.drop.cancel, busy));
  if (transfer.saved) buttons.push(`<button class="button compact" data-drop-show="${escapeAttribute(transfer.id)}">${icon("browse")} ${features.drop.showFiles}</button>`);
  const progress = open || transfer.state === "done"
    ? `<span class="progress" role="progressbar" aria-label="${features.drop.progress}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${dropPercent(transfer)}"><span class="progress-fill" data-drop-progress="${escapeAttribute(transfer.id)}" data-progress="${dropPercent(transfer)}"></span></span><span class="process-path" data-drop-amount="${escapeAttribute(transfer.id)}">${escapeHtml(dropAmountText(transfer, desktopLocale))}</span>`
    : "";
  const tone = transfer.state === "done" ? "is-done" : transfer.state === "failed" || transfer.state === "expired" ? "is-failed" : open ? `is-${transfer.state}` : "is-ended";
  return `<div class="drop-transfer card-flat ${tone}"><div class="drop-transfer-head"><span class="process-icon">${icon(transfer.state === "done" ? "check" : transfer.role === "sender" ? "upload" : "download")}</span><span class="process-copy"><span class="process-name">${escapeHtml(title)}</span><span class="process-path">${escapeHtml(dropFilesText(transfer, desktopLocale))}</span></span></div>
    ${progress}
    <p class="remote-status" aria-live="polite">${escapeHtml(dropStatusText(transfer, desktopLocale))}</p>
    ${verification}
    ${buttons.length ? `<div class="subscription-actions">${buttons.join("")}</div>` : ""}</div>`;
}

function dropControlButton(transfer: DropTransfer, action: DropControl, label: string, busy: boolean): string {
  return `<button class="button compact ${action === "cancel" ? "danger" : ""}" data-drop-control="${action}" data-drop-id="${escapeAttribute(transfer.id)}" ${busy ? "disabled" : ""}>${label}</button>`;
}

function loadDropIfStale(): void {
  const now = Date.now();
  const loadedAt = state?.drop.loadedAt ?? null;
  if (!state?.account || (loadedAt !== null && now - loadedAt < DROP_STALE_MS) || now - dropRequestedAt < DROP_STALE_MS) return;
  dropRequestedAt = now;
  void window.levik.refreshDrop().catch(() => undefined);
}

async function sendDropFiles(deviceId: string, paths: string[] | null): Promise<void> {
  if (dropSendingTo) return;
  dropSendingTo = deviceId;
  render();
  try {
    await window.levik.sendDropFiles(deviceId, paths);
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
  } finally {
    dropSendingTo = null;
    render();
  }
}

async function dropAction(id: string, action: () => Promise<void>): Promise<void> {
  dropBusy.add(id);
  render();
  try {
    await action();
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
  } finally {
    dropBusy.delete(id);
    render();
  }
}

function bindDrop(): void {
  listen(document.getElementById("drop-refresh-button"), "click", () => {
    dropRequestedAt = Date.now();
    void run(() => window.levik.refreshDrop());
  });
  listen(document.getElementById("drop-folder-button"), "click", () => void run(() => window.levik.chooseDropFolder()));
  document.querySelectorAll<HTMLButtonElement>("[data-drop-send]").forEach((button) => listen(button, "click", () => {
    const deviceId = button.dataset.dropSend;
    if (deviceId) void sendDropFiles(deviceId, null);
  }));
  document.querySelectorAll<HTMLButtonElement>("[data-drop-control]").forEach((button) => listen(button, "click", () => {
    const id = button.dataset.dropId;
    const action = (["pause", "resume", "cancel"] as const).find((item) => item === button.dataset.dropControl);
    if (id && action) void dropAction(id, () => window.levik.controlDrop(id, action));
  }));
  document.querySelectorAll<HTMLButtonElement>("[data-drop-show]").forEach((button) => listen(button, "click", () => {
    const id = button.dataset.dropShow;
    if (id) void run(() => window.levik.showDropFiles(id));
  }));
  document.querySelectorAll<HTMLButtonElement>("[data-drop-prompt]").forEach((button) => listen(button, "click", () => {
    const id = button.dataset.dropPrompt;
    if (id) dropUi.reveal(id);
  }));
}

// Files dropped outside a device never open in the window.
document.addEventListener("dragover", (event) => event.preventDefault());
document.addEventListener("drop", (event) => event.preventDefault());

function renderServiceRoutes(): string {
  if (!state) return "";
  const labels = { applied: copy.rules.applied, pending: copy.rules.pending, unavailable: copy.rules.missing,
    unsupported: copy.rules.unsupported, suspended: copy.rules.suspended,
    error: copy.rules.error };
  const status = state.serviceRoutes;
  const description = state.serviceRouteNotice ?? (status ? labels[status.state] : copy.rules.intro);
  const details = state.serviceRouteDetails ?? [];
  return `<section class="section card" aria-labelledby="service-routes-title"><h2 class="card-title" id="service-routes-title">${copy.rules.title}</h2>
    <p class="card-caption" role="status">${escapeHtml(description)}</p>
    ${details.slice(0, 8).map((route) => `<div class="setting-row"><div><div class="setting-name">${escapeHtml(route.label)}</div><div class="setting-help">${escapeHtml(route.state === "blocked" || route.state === "unavailable" ? copy.rules.unavailable : `${route.state === "fallback" ? copy.rules.fallback : ""}${route.exitName}`)}</div></div></div>`).join("")}
    ${details.length > 8 ? `<p class="card-caption">${copy.rules.more} ${details.length - 8}</p>` : ""}
    <button class="button compact" id="service-routes-button">${copy.rules.configure}</button></section>`;
}

/** «Дорога домой», docs/app-platform.md "Home road": this computer as the home exit. */
function renderHomeRoad(): string {
  const road = state?.homeRoad;
  if (!state || !road || (!road.available && !road.enabled)) return "";
  const help = road.enabled ? homeRoadStatus(road) : copy.road.disabledHelp;
  return `<section class="section card" aria-labelledby="home-road-title"><div class="section-head"><div><h2 class="card-title" id="home-road-title">${copy.road.title}</h2><div class="card-caption">${copy.road.intro}</div></div></div>
    <div class="settings-list"><div class="setting-row"><div><div class="setting-name">${copy.road.share}</div><div class="setting-help">${escapeHtml(help)}</div></div><button class="switch ${road.enabled ? "on" : ""}" role="switch" aria-checked="${road.enabled}" id="home-road-switch" aria-label="${copy.road.share}" ${homeRoadSaving ? "disabled" : ""}></button></div>
    ${road.enabled ? `<div class="setting-row"><div><div class="setting-name">${copy.road.access}</div><div class="setting-help">${copy.road.accessHelp}</div></div><button class="button compact" id="home-road-cabinet-button">${icon("external")} ${copy.road.configure}</button></div>` : ""}</div></section>`;
}

function homeRoadStatus(road: NonNullable<AppSnapshot["homeRoad"]>): string {
  const way = [road.mode === "vpn" ? copy.road.vpn : copy.road.direct, road.lanAccess ? copy.road.lan : ""].filter(Boolean).join(", ");
  switch (road.status) {
    case "online": return copy.road.online(road.name ?? copy.road.defaultName, way);
    case "starting": return copy.road.starting;
    case "offline": return copy.road.offline;
    case "error": return road.detail ?? copy.road.error;
    case "off": return copy.road.off;
  }
}

function remoteDeviceRow(device: RemoteDevice): string {
  const presence = device.online
    ? `<span class="presence online">${features.remote.online}${device.vpnConnected ? ` · ${features.remote.vpnOn}${device.country ? ` · ${escapeHtml(device.country)}` : ""}` : " · " + features.remote.vpnOff}</span>`
    : `<span class="presence">${features.remote.offline}</span>`;
  const meta = [REMOTE_PLATFORM_LABELS[device.platform], device.appVersion ? `${features.remote.version} ${escapeHtml(device.appVersion)}` : ""].filter(Boolean).join(" · ");
  const action = device.remote
    ? `<button class="button compact" data-remote-device-id="${escapeAttribute(device.deviceId)}" aria-label="${features.remote.control}: ${escapeAttribute(device.name)}">${icon("remote")} ${features.remote.control}</button>`
    : `<span class="remote-unavailable">${features.remote.controlUnavailable}</span>`;
  return `<div class="device-row"><span class="process-icon">${icon("devices")}</span><span class="process-copy"><span class="process-name">${escapeHtml(device.name)}</span><span class="process-path">${meta} · ${presence}</span></span>${action}</div>`;
}

function latestRemoteCommand(deviceId: string): IssuedCommand | undefined {
  // The server lists the newest command first.
  return state?.remote.commands.find((command) => command.deviceId === deviceId);
}

function renderRemoteDialog(deviceId: string): string {
  const device = state?.remote.devices.find((item) => item.deviceId === deviceId);
  if (!device) return "";
  const command = latestRemoteCommand(deviceId);
  const waiting = command !== undefined && !isFinalState(command.state);
  const note = command && state?.remote.notes[command.id];
  const buttons = REMOTE_COMMANDS.map((id) => `<button class="button remote-command" data-remote-command="${id}" ${remoteSending !== null || waiting ? "disabled" : ""}>${icon(REMOTE_COMMAND_ICONS[id])} ${remoteSending === id ? features.remote.sending : remoteCommandLabel(id, desktopLocale)}</button>`).join("");
  const status = command ? `${escapeHtml(remoteCommandLabel(command.command, desktopLocale))}: ${escapeHtml(remoteStatusText(command, device, desktopLocale))}` : escapeHtml(remoteIdleHint(device, desktopLocale));
  return `<div class="dialog-backdrop" id="remote-dialog-backdrop"><section class="process-dialog remote-dialog card" role="dialog" aria-modal="true" aria-labelledby="remote-dialog-title" aria-describedby="remote-dialog-status">
    <header class="dialog-header"><div><h2 id="remote-dialog-title">${features.remote.control}: ${escapeHtml(device.name)}</h2><p>${REMOTE_PLATFORM_LABELS[device.platform]} · ${device.online ? (device.vpnConnected ? features.remote.vpnOn : features.remote.onlineVpnOff) : features.remote.offlineLower}</p></div><button class="button icon-button" id="close-remote-dialog" aria-label="${copy.settings.close}">${icon("close")}</button></header>
    <div class="remote-commands">${buttons}</div>
    <p class="remote-status" id="remote-dialog-status" aria-live="polite">${waiting ? `<span class="spinner"></span> ` : ""}${status}</p>
    <footer class="dialog-actions"><span class="dialog-spacer"></span>${note ? `<button class="button primary" data-remote-note="${escapeAttribute(command.id)}">${icon("external")} ${features.remote.diagnostics}</button>` : ""}<button class="button" id="close-remote-dialog-footer">${copy.settings.close}</button></footer>
  </section></div>`;
}

const REMOTE_COMMAND_ICONS: Record<RemoteCommand, IconName> = {
  connect: "power",
  auto_server: "servers",
  refresh_profile: "refresh",
  check_update: "update",
  collect_diagnostics: "support",
};

function loadRemoteIfStale(): void {
  const loadedAt = state?.remote.loadedAt ?? null;
  const now = Date.now();
  if (!state?.account || remoteLoading || (loadedAt !== null && now - loadedAt < REMOTE_STALE_MS) || now - remoteRequestedAt < REMOTE_STALE_MS) return;
  void loadRemote();
}

async function loadRemote(): Promise<void> {
  remoteRequestedAt = Date.now();
  remoteLoading = true;
  render();
  try {
    await window.levik.refreshRemote();
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
  } finally {
    remoteLoading = false;
    render();
  }
}

async function sendRemoteCommand(deviceId: string, command: RemoteCommand): Promise<void> {
  remoteSending = command;
  render();
  try {
    await window.levik.sendRemoteCommand(deviceId, command);
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
  } finally {
    remoteSending = null;
    render();
  }
}

function openRemoteDialog(deviceId: string): void {
  remoteDeviceId = deviceId;
  // Live events keep the answer coming; polling covers a dropped stream.
  if (!remotePollTimer) {
    remotePollTimer = setInterval(() => {
      const command = remoteDeviceId ? latestRemoteCommand(remoteDeviceId) : undefined;
      if (command && !isFinalState(command.state) && !document.hidden) void window.levik.refreshRemote().catch(() => undefined);
    }, REMOTE_POLL_MS);
  }
  render();
}

function closeRemoteDialog(): void {
  const deviceId = remoteDeviceId;
  remoteDeviceId = null;
  if (remotePollTimer) clearInterval(remotePollTimer);
  remotePollTimer = null;
  render();
  if (deviceId) document.querySelector<HTMLButtonElement>(`[data-remote-device-id="${CSS.escape(deviceId)}"]`)?.focus({ preventScroll: true });
}

function bindRemoteDialog(): void {
  listen(document.getElementById("remote-refresh-button"), "click", () => void loadRemote());
  document.querySelectorAll<HTMLElement>("[data-remote-device-id]").forEach((button) => listen(button, "click", () => {
    const deviceId = button.dataset.remoteDeviceId;
    if (deviceId) openRemoteDialog(deviceId);
  }));
  const dialog = document.querySelector<HTMLElement>(".remote-dialog");
  const deviceId = remoteDeviceId;
  if (!dialog || !deviceId) return;
  dialog.querySelectorAll<HTMLElement>("[data-remote-command]").forEach((button) => listen(button, "click", () => {
    const command = REMOTE_COMMANDS.find((item) => item === button.dataset.remoteCommand);
    if (command) void sendRemoteCommand(deviceId, command);
  }));
  dialog.querySelectorAll<HTMLElement>("[data-remote-note]").forEach((button) => listen(button, "click", () => {
    const commandId = button.dataset.remoteNote;
    if (commandId) void run(async () => {
      await window.levik.openRemoteNote(commandId);
      showToast(features.remote.linkCopied, "notice");
    });
  }));
  listen(document.getElementById("close-remote-dialog"), "click", closeRemoteDialog);
  listen(document.getElementById("close-remote-dialog-footer"), "click", closeRemoteDialog);
  listen(document.getElementById("remote-dialog-backdrop"), "click", (event) => {
    if (event.target === event.currentTarget) closeRemoteDialog();
  });
}

function updateSetting(): string {
  if (!state) return "";
  const update = state.update;
  const canInstall = update.status === "downloaded";
  const canDownload = update.status === "available";
  const disabled = ["checking", "downloading", "installing"].includes(update.status);
  const label = canInstall ? copy.settings.install : canDownload ? copy.update.download : update.status === "downloading" ? `${update.progress ?? 0}%` : update.status === "installing" ? copy.update.installing : copy.settings.check;
  return `<div class="setting-row"><div><div class="setting-name">${copy.settings.updates}</div><div class="setting-help">${escapeHtml(update.message ?? `${copy.settings.currentVersion} ${state.appVersion}`)}</div></div><button class="button compact" id="update-button" ${disabled ? "disabled" : ""}>${icon(canInstall ? "install" : "update")} ${label}</button></div>`;
}

function renderProcessDialog(): string {
  const explicit = new Set([...pendingProcesses].map((name) => name.toLowerCase()));
  const selected = new Set(resolveProcessCompanions([...pendingProcesses]).map((name) => name.toLowerCase()));
  const items = sortProcessList(mergeProcessList(processList, [...pendingProcesses]), [...pendingProcesses]);
  return `<div class="dialog-backdrop" id="process-dialog-backdrop">
    <section class="process-dialog card" role="dialog" aria-modal="true" aria-labelledby="process-dialog-title">
      <header class="dialog-header"><div><h2 id="process-dialog-title">${windowsCopy.processTitle}</h2><p>${copy.settings.processHelp}</p></div><button class="button icon-button" id="close-process-dialog" aria-label="${copy.settings.close}">${icon("close")}</button></header>
      <label class="process-search"><span>${icon("search")}</span><input id="process-search-input" aria-label="${copy.settings.processSearch}" type="search" placeholder="${copy.settings.processSearchHint}" autocomplete="off" value="${escapeAttribute(processSearchQuery)}" ${processDialogLoading ? "disabled" : ""} /></label>
      ${processDialogLoading ? loadingSkeleton(copy.settings.processLoading) : items.length ? `<div class="process-list">${items.map((item) => `<button class="process-row ${selected.has(item.name.toLowerCase()) ? "selected" : ""}" data-process-name="${escapeAttribute(item.name)}" ${selected.has(item.name.toLowerCase()) && !explicit.has(item.name.toLowerCase()) ? "disabled" : ""} data-process-filter="${escapeAttribute(`${item.name} ${item.path ?? ""}`.toLocaleLowerCase("ru"))}" aria-pressed="${selected.has(item.name.toLowerCase())}"><span class="process-icon">${icon("process")}</span><span class="process-copy"><span class="process-name">${escapeHtml(item.name)}</span><span class="process-path">${escapeHtml(`${processStatusLabel(item, copy.settings.processStatus)}${selected.has(item.name.toLowerCase()) && !explicit.has(item.name.toLowerCase()) ? ` · ${copy.settings.processCompanion}` : ""}`)}</span></span><span class="process-check">${selected.has(item.name.toLowerCase()) ? icon("check") : ""}</span></button>`).join("")}</div>` : `<div class="empty">${copy.settings.emptyProcesses}</div>`}
      <footer class="dialog-actions"><button class="button" id="browse-executable-button" ${processDialogLoading ? "disabled" : ""}>${icon("browse")} ${copy.settings.browse}</button><span class="dialog-spacer"></span><button class="button" id="cancel-process-dialog">${copy.login.cancel}</button><button class="button primary" id="save-process-dialog" ${processDialogLoading ? "disabled" : ""}>${icon("save")} ${copy.settings.save}</button></footer>
    </section>
  </div>`;
}

function renderDevicesDialog(subscriptionId: string): string {
  const subscription = state?.account?.subscriptions.find((item) => item.uuid === subscriptionId);
  if (!subscription) {
    devicesSubscriptionId = null;
    return "";
  }
  return `<div class="dialog-backdrop" id="devices-dialog-backdrop"><section class="process-dialog card" role="dialog" aria-modal="true" aria-labelledby="devices-dialog-title"><header class="dialog-header"><div><h2 id="devices-dialog-title">${copy.profile.devicesTitle}</h2><p>${copy.profile.slotsUsed} ${subscription.devices.used} ${copy.profile.of} ${subscription.devices.limit}</p></div><button class="button icon-button" id="close-devices-dialog" aria-label="${copy.settings.close}">${icon("close")}</button></header><div class="device-list">${subscription.devices.items.length ? subscription.devices.items.map((device) => `<div class="device-row"><span class="process-icon">${icon("devices")}</span><span class="process-copy"><span class="process-name">${escapeHtml(device.label)}</span><span class="process-path">${escapeHtml(device.id)}</span></span>${subscription.actions.revokeDevice ? `<button class="button compact danger" data-revoke-device-id="${escapeAttribute(device.id)}" data-revoke-subscription-id="${escapeAttribute(subscription.uuid)}">${icon("unlink")} ${copy.profile.unlink}</button>` : ""}</div>`).join("") : `<div class="empty">${copy.profile.noDevices}</div>`}</div><footer class="dialog-actions"><button class="button" id="close-devices-dialog-footer">${copy.settings.close}</button></footer></section></div>`;
}

/** The number of a sign-in in progress and the ways to approve it. */
function renderLoginMatch(): string {
  if (!authorizationMatch) return "";
  const login = copy.login;
  const hint = approvalRequested ? login.matchAppHint : login.matchHint;
  return `<div class="login-match" aria-live="polite">
    <span class="login-match-label">${login.matchLabel}</span>
    <div class="login-match-number" aria-label="${login.numberLabel} ${authorizationMatch}">${authorizationMatch}</div>
    <p class="login-match-hint">${hint}</p>
    ${authorizationTelegramUri ? `<button class="button compact login-secondary" id="telegram-login-button">${icon("external")} ${login.confirmTelegram}</button>` : ""}
  </div>`;
}

function visibleApproval(): PendingApproval | null {
  const now = Date.now();
  return state?.pendingApprovals.find((approval) => !hiddenApprovals.has(approval.id) && Date.parse(approval.expiresAt) > now) ?? null;
}

function renderApprovalDialog(): string {
  const approval = visibleApproval();
  if (!approval) return "";
  const login = copy.login;
  const numbers = approval.choices.map((choice) => `<button class="button approval-number" data-approval-number="${choice}" ${answeringApproval ? "disabled" : ""} aria-label="${login.numberLabel} ${choice}">${choice}</button>`).join("");
  return `<div class="dialog-backdrop"><section class="process-dialog approval-dialog card" role="alertdialog" aria-modal="true" aria-labelledby="approval-title" aria-describedby="approval-text" data-approval-id="${escapeAttribute(approval.id)}">
    <header class="dialog-header"><div><h2 id="approval-title">${login.newDevice}</h2><p>${escapeHtml(approval.platformLabel)} · ${escapeHtml(approval.deviceName)}</p></div></header>
    <p class="approval-text" id="approval-text">${login.approvalHint}</p>
    <div class="approval-numbers">${numbers}</div>
    <footer class="dialog-actions"><button class="button" id="approval-later" ${answeringApproval ? "disabled" : ""}>${login.later}</button><span class="dialog-spacer"></span><button class="button danger" id="approval-decline" ${answeringApproval ? "disabled" : ""}>${login.reject}</button></footer>
  </section></div>`;
}

async function answerApproval(id: string, number: number | null): Promise<void> {
  answeringApproval = true;
  render();
  try {
    const result = await window.levik.answerApproval(id, number);
    hiddenApprovals.add(id);
    showToast(result === "approved" ? copy.login.approved : copy.login.rejected, "notice");
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
  } finally {
    answeringApproval = false;
    render();
  }
}

function bindApprovalDialog(): void {
  const dialog = document.querySelector<HTMLElement>(".approval-dialog");
  const id = dialog?.dataset.approvalId;
  if (!dialog || !id) return;
  dialog.querySelectorAll<HTMLButtonElement>("[data-approval-number]").forEach((button) => {
    listen(button, "click", () => void answerApproval(id, Number(button.dataset.approvalNumber)));
  });
  listen(document.getElementById("approval-decline"), "click", () => void answerApproval(id, null));
  listen(document.getElementById("approval-later"), "click", () => {
    hiddenApprovals.add(id);
    render();
  });
}

function renderSupportDialog(dialog: { creating: boolean; url: string | null }): string {
  const content = dialog.url
    ? `<p class="support-dialog-text">${copy.support.copied}</p>
      <label class="support-link-label" for="support-link">${copy.support.link}</label>
      <div class="support-link-row"><input class="support-link" id="support-link" type="text" readonly value="${escapeAttribute(dialog.url)}" /><button class="button" id="copy-support-link">${icon("check")} ${copy.support.copy}</button></div>`
    : `<p class="support-dialog-text">${windowsCopy.supportContents}</p>
      <p class="support-dialog-text">${copy.support.privacy}</p>`;
  const subscription = state?.account?.subscriptions.find((item) => item.uuid === state?.selectedSubscriptionId);
  const expired = subscription?.expireAt && Date.parse(subscription.expireAt) <= Date.now();
  const full = subscription && subscription.devices.limit > 0 && subscription.devices.used >= subscription.devices.limit;
  const shortcuts = dialog.url || (!expired && !full) ? "" : `<div class="toolbar">
    ${full ? `<button class="button compact" id="diagnosis-devices">${copy.support.freeSlot}</button>` : ""}
    ${expired && subscription?.actions.renew ? `<button class="button compact" id="diagnosis-renew">${copy.support.renew}</button>` : ""}
  </div>`;
  const check = dialog.url ? "" : renderDiagnosis() + shortcuts;
  const actions = dialog.url
    ? `<span class="dialog-spacer"></span><button class="button" id="close-support-dialog-footer">${copy.settings.close}</button><button class="button primary" id="open-support-chat">${icon("external")} ${copy.support.openChat}</button>`
    : `<button class="button" id="support-without-report">${icon("external")} ${copy.support.withoutReport}</button><span class="dialog-spacer"></span><button class="button primary" id="create-support-report" ${dialog.creating ? "disabled" : ""}>${dialog.creating ? `<span class="spinner"></span> ${copy.support.building}` : `${icon("support")} ${copy.support.create}`}</button>`;
  return `<div class="dialog-backdrop" id="support-dialog-backdrop"><section class="process-dialog support-dialog card" role="dialog" aria-modal="true" aria-labelledby="support-dialog-title"><header class="dialog-header"><div><h2 id="support-dialog-title">${copy.support.title}</h2><p>${copy.support.chat}</p></div><button class="button icon-button" id="close-support-dialog" aria-label="${copy.settings.close}">${icon("close")}</button></header><div class="support-dialog-body">${check}${content}</div><footer class="dialog-actions">${actions}</footer></section></div>`;
}

function renderDiagnosis(): string {
  const { running, result } = diagnosis;
  const body = running || !result
    ? `<p class="diagnosis-text"><span class="spinner small"></span> ${copy.support.checking}</p>`
    : `<p class="diagnosis-text">${escapeHtml(result.text)}</p>${result.action && result.action !== "support" && result.actionLabel
      ? `<button class="button" id="diagnosis-action" data-diagnosis-action="${escapeAttribute(result.action)}">${escapeHtml(result.actionLabel)}</button>`
      : ""}${result.action === "retry" ? "" : `<button class="button compact" id="diagnosis-recheck">${copy.support.recheck}</button>`}`;
  return `<section class="diagnosis" aria-live="polite" aria-busy="${running}"><span class="diagnosis-icon">${icon("pulse")}</span><div class="diagnosis-body">${body}</div></section>`;
}

function switchSetting(name: string, help: string, key: keyof AppSettings, enabled: boolean): string {
  return `<div class="setting-row"><div><div class="setting-name">${name}</div><div class="setting-help">${help}</div></div><button class="switch ${enabled ? "on" : ""}" role="switch" aria-checked="${enabled}" data-setting="${key}" aria-label="${name}"></button></div>`;
}

function selectSetting(name: string, help: string, id: string, current: string, options: ReadonlyArray<readonly [string, string]>, disabled = false): string {
  return `<label class="setting-row" for="${id}"><span><span class="setting-name">${name}</span><span class="setting-help">${help}</span></span><select class="select" id="${id}">${options.map(([value,label]) => `<option value="${value}" ${value === current ? "selected" : ""}>${label}</option>`).join("")}</select></label>`;
}

function statCard(iconName: IconName, value: string, name: string, duration = false, liveAttribute = ""): string {
  return `<div class="stat-card card"><div class="stat-icon">${icon(iconName)}</div><div class="stat-number" ${duration ? "data-session-duration" : liveAttribute}>${escapeHtml(value)}</div><div class="stat-name">${name}</div></div>`;
}

function navButton(tab: AppTab, label: string, iconName: IconName): string {
  const shortcut = tabKeyShortcut(tab);
  return `<button class="nav-button ${activeTab === tab ? "active" : ""}" data-tab="${tab}" aria-current="${activeTab === tab ? "page" : "false"}"${shortcut ? ` aria-keyshortcuts="${shortcut}"` : ""}>${icon(iconName)}<span>${label}</span></button>`;
}

function bindCommonEvents(): void {
  listen(document.getElementById("guest-open"), "click", () => { guestScreen = true; render(); });
  document.querySelectorAll<HTMLElement>("[data-vpn-trial]").forEach((button) => listen(button, "click", () => void run(() => window.levik.openCabinet("/dashboard"))));
  listen(document.getElementById("game-only-off"), "click", () => void run(() => window.levik.updateSettings({ gameEnabled: false })));
  document.querySelectorAll<HTMLElement>("[data-tab]").forEach((button) => listen(button, "click", () => {
    const tab = button.dataset.tab;
    if (tab === "home" || tab === "servers" || tab === "stats" || tab === "profile" || (tab === "game" && state?.game?.available)) {
      activeTab = tab;
      render(false);
    }
  }));
}

function bindPageEvents(): void {
  const advanced = document.querySelector<HTMLDetailsElement>("#advanced-settings");
  listen(advanced, "toggle", () => { if (advanced) advancedSettingsOpen = advanced.open; });
  listen(document.getElementById("dismiss-update-news"), "click", () => { updateNewsDismissed = true; render(); });
  document.querySelectorAll<HTMLDetailsElement>("[data-game-session]").forEach((item) => listen(item, "toggle", () => {
    if (item.open) openGameSession = item.dataset.gameSession ?? null;
    else if (openGameSession === item.dataset.gameSession) openGameSession = null;
  }));
  listen(document.getElementById("game-search"), "input", (event) => { gameSearchQuery = (event.target as HTMLInputElement).value; applyGameFilter(); });
  listen(document.getElementById("game-toggle"), "click", () => void run(async () => {
    const enabled = state?.settings.gameEnabled !== true;
    await window.levik.updateSettings({ gameEnabled: enabled });
    if (enabled && state?.status === "disconnected") await window.levik.connect();
  }));
  document.querySelectorAll<HTMLElement>("[data-game-id]").forEach((button) => listen(button, "click", () => void run(async () => {
    const id = button.dataset.gameId!;
    const ids = new Set(state?.settings.gameIds ?? []);
    if (ids.has(id)) ids.delete(id); else ids.add(id);
    const gameIds = [...ids];
    await window.levik.updateSettings({ gameIds, ...(!gameIds.length && !state?.settings.gameProcesses?.length ? { gameEnabled: false } : {}) });
  })));
  listen(document.getElementById("game-add"), "click", () => void run(async () => {
    const executable = await window.levik.selectExecutable();
    if (executable) await window.levik.updateSettings({ gameProcesses: [...(state?.settings.gameProcesses ?? []), executable.name] });
  }));
  document.querySelectorAll<HTMLElement>("[data-game-remove]").forEach((button) => listen(button, "click", () => void run(async () => {
    const processes = (state?.settings.gameProcesses ?? []).filter((name) => name !== button.dataset.gameRemove);
    await window.levik.updateSettings({ gameProcesses: processes, ...(!processes.length && !state?.settings.gameIds?.length ? { gameEnabled: false } : {}) });
  })));
  listen(document.getElementById("game-route-select"), "change", (event) => void run(() => window.levik.updateSettings({ gameRouteId: (event.target as HTMLSelectElement).value || null })));
  listen(document.getElementById("game-protection"), "change", (event) => void run(() => window.levik.updateSettings({ gameProtection: (event.target as HTMLInputElement).checked })));
  listen(document.getElementById("game-region-telemetry"), "change", (event) => void run(() => window.levik.updateSettings({ gameRegionTelemetry: (event.target as HTMLInputElement).checked })));
  listen(document.getElementById("game-data-source"), "click", () => void run(() => window.levik.openExternal("https://db-ip.com/db/lite.php")));
  listen(document.getElementById("game-data-license"), "click", () => void run(() => window.levik.openExternal("https://creativecommons.org/licenses/by/4.0/")));
  listen(document.getElementById("game-measure"), "click", () => void run(() => window.levik.measureGameRoutes()));
  listen(document.getElementById("power-button"), "click", () => run(() => state && (["connected", "connecting", "reconnecting"].includes(state.status) || (state.status === "error" && state.settings.killSwitch)) ? window.levik.disconnect() : window.levik.connect()));
  listen(document.getElementById("hot-switch-reconnect"), "click", (event) => {
    const change = state?.hotSwitch;
    if (!change || change.phase === "preparing" || state?.status !== "connected") return;
    const target = change.targetServerId;
    const button = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null;
    if (button) button.disabled = true;
    void run(async () => {
      await window.levik.disconnect();
      await window.levik.selectServer(target);
      await window.levik.connect();
    }).finally(() => { if (button?.isConnected) button.disabled = false; });
  });
  listen(document.getElementById("home-server-select"), "change", (event) => {
    const serverId = (event.target as HTMLSelectElement).value;
    if (serverId === "auto") {
      if (!state?.settings.automaticServer) void run(() => window.levik.selectAutomatic());
    } else if (serverId && serverId !== manualServerId()) {
      void run(() => window.levik.selectServer(serverId));
    }
  });
  listen(document.getElementById("refresh-button"), "click", () => run(() => window.levik.refreshAccount()));
  listen(document.getElementById("ping-button"), "click", () => run(() => window.levik.pingServers()));
  listen(document.getElementById("favorites-filter-button"), "click", () => {
    favoritesOnly = !favoritesOnly;
    render();
  });
  listen(document.getElementById("server-search-input"), "input", (event) => {
    serverSearchQuery = (event.target as HTMLInputElement).value;
    applyServerFilter();
  });
  listen(document.getElementById("auto-server-button"), "click", () => run(() => window.levik.selectAutomatic()));
  document.querySelectorAll<HTMLElement>("[data-server-id]").forEach((button) => listen(button, "click", () => run(() => window.levik.selectServer(button.dataset.serverId ?? ""))));
  document.querySelectorAll<HTMLElement>("[data-country-code]").forEach((button) => listen(button, "click", () => run(() => window.levik.selectCountry(button.dataset.countryCode ?? ""))));
  document.querySelectorAll<HTMLButtonElement>("[data-country-toggle]").forEach((button) => listen(button, "click", () => {
    const code = button.dataset.countryToggle ?? "";
    const expanded = !expandedCountries.has(code);
    if (expanded) expandedCountries.add(code);
    else expandedCountries.delete(code);
    button.setAttribute("aria-expanded", String(expanded));
    button.closest(".country-card")?.classList.toggle("expanded", expanded);
    const list = document.getElementById(button.getAttribute("aria-controls") ?? "");
    if (list) list.hidden = !expanded;
  }));
  document.querySelectorAll<HTMLElement>("[data-favorite-server-id]").forEach((button) => listen(button, "click", () => {
    const currentState = state;
    const serverId = button.dataset.favoriteServerId;
    if (!currentState || !serverId) return;
    const favorites = new Set(currentState.settings.favoriteServerIds);
    // A server card covers every protocol variant of the same server.
    const groupIds = (button.dataset.favoriteGroupIds ?? serverId).split(",").filter(Boolean);
    if (groupIds.some((id) => favorites.has(id))) groupIds.forEach((id) => favorites.delete(id));
    else favorites.add(serverId);
    void run(() => window.levik.updateSettings({ favoriteServerIds: [...favorites] }));
  }));
  document.querySelectorAll<HTMLElement>("[data-subscription-id]").forEach((button) => listen(button, "click", () => run(() => window.levik.selectSubscription(button.dataset.subscriptionId ?? ""))));
  document.querySelectorAll<HTMLElement>("[data-setting]").forEach((button) => listen(button, "click", () => {
    const currentState = state;
    if (!currentState) return;
    const key = button.dataset.setting as "automaticServer" | "autoReconnect" | "autoConnectOnLaunch" | "killSwitch" | "useDoh" | "autoInstallUpdates" | "preventDnsLeaks" | "antiDpiEnabled" | "launchAtLogin" | "closeToTray" | "connectionTelemetry" | "syncSettings" | "sharePresence" | "sleepAtHome" | "advancedMode";
    // Choosing in Settings also answers the first-run notice.
    const patch: Partial<AppSettings> = key === "connectionTelemetry"
      ? { connectionTelemetry: !currentState.settings.connectionTelemetry, telemetryNoticeShown: true }
      : { [key]: !currentState.settings[key] };
    void run(() => window.levik.updateSettings(patch));
  }));
  listen(document.getElementById("language"), "change", (event) => {
    const language = (event.target as HTMLSelectElement).value;
    if (language === "auto" || language === "en" || language === "ru") void run(() => window.levik.updateSettings({ language }));
  });
  listen(document.getElementById("update-channel"), "change", (event) => {
    const updateChannel = (event.target as HTMLSelectElement).value;
    if (updateChannel === "stable" || updateChannel === "beta") void run(async () => {
      try { await window.levik.updateSettings({ updateChannel }); }
      finally { if (event.target instanceof HTMLSelectElement) event.target.value = state?.settings.updateChannel ?? "stable"; }
    });
  });
  listen(document.getElementById("telemetry-accept-button"), "click", () => void run(() => window.levik.updateSettings({ connectionTelemetry: true, telemetryNoticeShown: true })));
  listen(document.getElementById("telemetry-decline-button"), "click", () => void run(() => window.levik.updateSettings({ connectionTelemetry: false, telemetryNoticeShown: true })));
  listen(document.getElementById("telemetry-details-button"), "click", () => void run(() => window.levik.openExternal(TELEMETRY_DETAILS_URL)));
  listen(document.getElementById("dns-server"), "change", (event) => {
    const input = event.target as HTMLInputElement;
    const dnsServer = input.value.trim();
    void run(async () => {
      try { await window.levik.updateSettings({ dnsServer }); }
      finally { if (state) input.value = state.settings.dnsServer; }
    });
  });
  listen(document.getElementById("routing-mode"), "change", (event) => {
    const routingMode = (event.target as HTMLSelectElement).value as AppSettings["routingMode"];
    void run(() => window.levik.updateSettings({ routingMode }));
  });
  listen(document.getElementById("theme"), "change", (event) => {
    const theme = (event.target as HTMLSelectElement).value as AppSettings["theme"];
    void run(() => window.levik.updateSettings({ theme }));
  });
  listen(document.getElementById("split-tunnel-mode"), "change", (event) => {
    const splitTunnelMode = (event.target as HTMLSelectElement).value as AppSettings["splitTunnelMode"];
    void run(() => window.levik.updateSettings({ splitTunnelMode }));
  });
  listen(document.getElementById("process-picker-button"), "click", () => void openProcessDialog());
  listen(document.getElementById("close-process-dialog"), "click", closeProcessDialog);
  listen(document.getElementById("cancel-process-dialog"), "click", closeProcessDialog);
  listen(document.getElementById("process-dialog-backdrop"), "click", (event) => {
    if (event.target === event.currentTarget) closeProcessDialog();
  });
  document.querySelectorAll<HTMLElement>("[data-process-name]").forEach((button) => listen(button, "click", () => {
    const processName = button.dataset.processName;
    if (!processName) return;
    const existing = [...pendingProcesses].find((name) => name.toLowerCase() === processName.toLowerCase());
    if (existing) pendingProcesses.delete(existing);
    else pendingProcesses.add(processName);
    render();
    document.querySelectorAll<HTMLButtonElement>("[data-process-name]").forEach((row) => {
      if (row.dataset.processName === processName) row.focus({ preventScroll: true });
    });
  }));
  listen(document.getElementById("process-search-input"), "input", (event) => {
    processSearchQuery = (event.target as HTMLInputElement).value;
    applyProcessFilter();
  });
  listen(document.getElementById("save-process-dialog"), "click", () => void run(async () => {
    await window.levik.updateSettings({ splitTunnelProcesses: [...pendingProcesses].sort((left, right) => left.localeCompare(right)) });
    closeProcessDialog();
  }));
  listen(document.getElementById("browse-executable-button"), "click", () => void run(async () => {
    const selected = await window.levik.selectExecutable();
    if (!selected) return;
    pendingProcesses = new Set(normalizeProcessSelection([...pendingProcesses, selected.name]));
    if (!processList.some((item) => item.name.toLocaleLowerCase("en") === selected.name.toLocaleLowerCase("en"))) {
      processList = [...processList, selected].sort((left, right) => left.name.localeCompare(right.name));
    }
    render();
  }));
  document.querySelectorAll<HTMLElement>("[data-devices-subscription-id]").forEach((button) => listen(button, "click", () => {
    devicesSubscriptionId = button.dataset.devicesSubscriptionId ?? null;
    render();
  }));
  listen(document.getElementById("close-devices-dialog"), "click", closeDevicesDialog);
  listen(document.getElementById("close-devices-dialog-footer"), "click", closeDevicesDialog);
  listen(document.getElementById("devices-dialog-backdrop"), "click", (event) => {
    if (event.target === event.currentTarget) closeDevicesDialog();
  });
  document.querySelectorAll<HTMLElement>("[data-revoke-device-id]").forEach((button) => listen(button, "click", () => {
    const subscriptionId = button.dataset.revokeSubscriptionId;
    const deviceId = button.dataset.revokeDeviceId;
    if (!subscriptionId || !deviceId) return;
    const label = state?.account?.subscriptions.find((item) => item.uuid === subscriptionId)?.devices.items.find((item) => item.id === deviceId)?.label ?? copy.profile.defaultDevice;
    if (confirm(copy.profile.unlinkConfirm(label))) void run(() => window.levik.revokeDevice(subscriptionId, deviceId));
  }));
  document.querySelectorAll<HTMLElement>("[data-shield-subscription-id]").forEach((button) => listen(button, "click", () => {
    const subscriptionId = button.dataset.shieldSubscriptionId;
    if (!subscriptionId) return;
    void run(() => window.levik.setSubscriptionShield(subscriptionId, button.dataset.shieldEnabled !== "true"));
  }));
  document.querySelectorAll<HTMLElement>("[data-renew-subscription-id]").forEach((button) => listen(button, "click", () => run(() => window.levik.openCabinet("/dashboard/subscriptions"))));
  listen(document.getElementById("service-routes-button"), "click", () => run(() => window.levik.openCabinet("/dashboard/rules")));
  listen(document.getElementById("cabinet-button"), "click", () => run(() => window.levik.openCabinet("/dashboard")));
  listen(document.getElementById("home-road-cabinet-button"), "click", () => run(() => window.levik.openCabinet("/dashboard/road")));
  listen(document.getElementById("home-road-switch"), "click", () => void toggleHomeRoad());
  listen(document.getElementById("relaunch-admin-button"), "click", () => void relaunchAsAdmin());
  listen(document.getElementById("check-conflicts-button"), "click", () => void run(() => window.levik.checkConflicts()));
  listen(document.getElementById("close-conflicts-button"), "click", () => void run(async () => {
    const left = await window.levik.closeConflicts();
    if (left) showToast(windowsCopy.conflictsRemaining(left));
    else showToast(windowsCopy.conflictsCleared, "notice");
  }));
  document.querySelectorAll<HTMLElement>("[data-announcement-link]").forEach((button) => listen(button, "click", () => {
    const url = button.dataset.announcementLink;
    if (url) void run(() => window.levik.openExternal(url));
  }));
  document.querySelectorAll<HTMLElement>("[data-dismiss-announcement]").forEach((button) => listen(button, "click", () => {
    const id = button.dataset.dismissAnnouncement;
    if (id) void run(() => window.levik.dismissAnnouncement(id));
  }));
  listen(document.getElementById("update-notice-button"), "click", () => run(() => {
    if (state?.update.status === "downloaded") return window.levik.installUpdate();
    return window.levik.downloadUpdate();
  }));
  listen(document.getElementById("update-notice-dismiss"), "click", () => {
    const version = state?.update.version;
    if (version) { try { window.localStorage.setItem(DISMISSED_UPDATE_KEY, version); } catch { /* storage unavailable */ } }
    render();
  });
  listen(document.getElementById("update-button"), "click", () => run(() => {
    if (state?.update.status === "downloaded") return window.levik.installUpdate();
    if (state?.update.status === "available") return window.levik.downloadUpdate();
    return window.levik.checkForUpdates();
  }));
  listen(document.getElementById("support-button"), "click", () => {
    supportDialog = { creating: false, url: null };
    render();
    void runDiagnosis();
  });
  listen(document.getElementById("home-diagnosis-button"), "click", () => { supportDialog = { creating: false, url: null }; render(); void runDiagnosis(); });
  listen(document.getElementById("diagnosis-devices"), "click", () => void run(() => window.levik.openCabinet("/dashboard/devices")));
  listen(document.getElementById("diagnosis-renew"), "click", () => void run(() => window.levik.openCabinet("/dashboard/subscriptions")));
  listen(document.getElementById("diagnosis-recheck"), "click", () => void runDiagnosis());
  const diagnosisButton = document.getElementById("diagnosis-action");
  listen(diagnosisButton, "click", () => {
    const action = diagnosisButton?.dataset.diagnosisAction;
    if (isDiagnosisAction(action)) void applyDiagnosisAction(action);
  });
  listen(document.getElementById("close-support-dialog"), "click", closeSupportDialog);
  listen(document.getElementById("close-support-dialog-footer"), "click", closeSupportDialog);
  listen(document.getElementById("support-dialog-backdrop"), "click", (event) => {
    if (event.target === event.currentTarget && !supportDialog?.creating) closeSupportDialog();
  });
  listen(document.getElementById("support-without-report"), "click", () => run(() => window.levik.openExternal(SUPPORT_CHAT_URL)));
  listen(document.getElementById("open-support-chat"), "click", () => run(() => window.levik.openExternal(SUPPORT_CHAT_URL)));
  listen(document.getElementById("create-support-report"), "click", () => void createSupportReport());
  listen(document.getElementById("support-link"), "focus", (event) => (event.target as HTMLInputElement).select());
  listen(document.getElementById("copy-support-link"), "click", () => {
    const url = supportDialog?.url;
    if (url) void run(() => navigator.clipboard.writeText(url));
  });
  listen(document.getElementById("logout-button"), "click", () => {
    if (confirm(copy.profile.signOutConfirm)) void run(() => window.levik.logout());
  });
  pairingUi.bind();
}

async function beginLogin(mode: "browser" | "qr"): Promise<void> {
  loginMode = mode;
  loginWaiting = true;
  render();
  try {
    const challenge = await window.levik.login(mode === "browser");
    authorizationUri = challenge.verificationUri;
    authorizationCode = challenge.verificationCode;
    authorizationMatch = challenge.matchNumber;
    authorizationTelegramUri = challenge.telegramUri;
    approvalRequested = challenge.approvalRequested;
    if (state?.loginPending) loginSeenPending = true;
    authorizationQrSvg = mode === "qr"
      ? await QRCode.toString(challenge.verificationUri, { type: "svg", width: 232, margin: 1 })
      : null;
    render();
    if (mode === "browser" && authorizationRetryTimer) clearTimeout(authorizationRetryTimer);
    // The user's other apps were asked: the browser opens only on request.
    if (mode === "browser" && !approvalRequested) {
      authorizationRetryTimer = setTimeout(() => {
        if (state && shouldShowLogin(state) && loginWaiting && authorizationUri) {
          void run(() => window.levik.openExternal(authorizationUri as string));
        }
      }, 7_500);
    }
  } catch (error) {
    clearLoginWaiting();
    render();
    showToast(error instanceof Error ? error.message : String(error));
  }
}

function clearLoginWaiting(): void {
  loginWaiting = false;
  authorizationUri = null;
  authorizationCode = null;
  authorizationQrSvg = null;
  authorizationMatch = null;
  authorizationTelegramUri = null;
  approvalRequested = false;
  loginSeenPending = false;
  if (authorizationRetryTimer) clearTimeout(authorizationRetryTimer);
  authorizationRetryTimer = null;
}

async function openProcessDialog(): Promise<void> {
  if (!state) return;
  showProcessDialog = true;
  processDialogLoading = true;
  const request = ++processDialogRequest;
  pendingProcesses = new Set(normalizeProcessSelection(state.settings.splitTunnelProcesses));
  processList = [];
  processSearchQuery = "";
  render();
  try {
    const running = await window.levik.listProcesses();
    if (request !== processDialogRequest) return;
    processList = mergeProcessList(running, [...pendingProcesses]);
  } catch (error) {
    if (request !== processDialogRequest) return;
    showToast(error instanceof Error ? error.message : String(error));
    processList = mergeProcessList([], [...pendingProcesses]).map((item) => ({ ...item, running: null }));
  } finally {
    if (request === processDialogRequest) {
      processDialogLoading = false;
      if (showProcessDialog) render();
    }
  }
}

function closeProcessDialog(): void {
  processDialogRequest += 1;
  showProcessDialog = false;
  processDialogLoading = false;
  render();
}

async function createSupportReport(): Promise<void> {
  if (!supportDialog || supportDialog.creating) return;
  supportDialog = { creating: true, url: null };
  render();
  try {
    const url = await window.levik.createSupportReport();
    if (supportDialog) supportDialog = { creating: false, url };
  } catch (error) {
    if (supportDialog) supportDialog = { creating: false, url: null };
    showToast(error instanceof Error ? error.message : String(error));
  }
  render();
}

async function toggleHomeRoad(): Promise<void> {
  const road = state?.homeRoad;
  if (!road || homeRoadSaving) return;
  homeRoadSaving = true;
  render();
  try {
    await run(() => window.levik.setHomeRoad(!road.enabled));
  } finally {
    homeRoadSaving = false;
    render();
  }
}

async function relaunchAsAdmin(): Promise<void> {
  if (relaunchingAsAdmin) return;
  relaunchingAsAdmin = true;
  render();
  try {
    await window.levik.relaunchAsAdmin();
  } catch (error) {
    relaunchingAsAdmin = false;
    render();
    showToast(error instanceof Error ? error.message : String(error));
  }
}

async function runDiagnosis(): Promise<void> {
  if (diagnosis.running) return;
  diagnosis = { running: true, result: null };
  render();
  try {
    diagnosis = { running: false, result: await window.levik.diagnose() };
  } catch {
    diagnosis = {
      running: false,
      result: { verdict: "FAILED", text: copy.support.checkFailed, action: null, actionLabel: null },
    };
  }
  render();
}

async function applyDiagnosisAction(action: DiagnosisAction): Promise<void> {
  if (action === "retry") return runDiagnosis();
  if (action === "support") return createSupportReport();
  // Connecting or switching shows on the main screen; the settings open beside the dialog.
  if (action !== "networkSettings") closeSupportDialog();
  await run(() => window.levik.applyDiagnosisAction(action));
}

function closeSupportDialog(): void {
  supportDialog = null;
  render();
}

function closeDevicesDialog(): void {
  devicesSubscriptionId = null;
  render();
}

function applyProgressWidths(): void {
  document.querySelectorAll<HTMLElement>("[data-progress]").forEach((element) => {
    const value = Number(element.dataset.progress);
    element.style.width = `${Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0}%`;
  });
}

function applyProcessFilter(): void {
  const query = processSearchQuery.trim().toLocaleLowerCase("ru");
  document.querySelectorAll<HTMLElement>("[data-process-filter]").forEach((element) => {
    element.hidden = Boolean(query) && !(element.dataset.processFilter ?? "").includes(query);
  });
}

function applyServerFilter(): void {
  const query = serverSearchQuery.trim().toLocaleLowerCase(desktopLocale);
  let visible = 0;
  document.querySelectorAll<HTMLElement>("[data-server-filter]").forEach((element) => {
    const matchesSearch = !query || (element.dataset.serverFilter ?? "").includes(query);
    const matchesFavorite = !favoritesOnly || element.dataset.serverFavorite === "true";
    element.hidden = !(matchesSearch && matchesFavorite);
    if (!element.hidden) visible += 1;
  });
  const empty = document.querySelector<HTMLElement>(".server-empty");
  if (empty) empty.hidden = visible > 0;
}

function snapshotRenderKey(snapshot: AppSnapshot): string {
  const { downloadBytes: _downloadBytes, uploadBytes: _uploadBytes, trafficHistory: _trafficHistory, logs: _logs, drop, ...renderedState } = snapshot;
  // Transfer progress changes many times a second: updateLiveData() writes it in place.
  const transfers = drop.transfers.map(({ doneBytes: _doneBytes, bytesPerSecond: _rate, ...rest }) => rest);
  return JSON.stringify({ ...renderedState, drop: { ...drop, transfers } });
}

function updateLiveData(): void {
  if (!state) return;
  updateTrafficHistory(root, state.trafficHistory ?? [], formatBytes, desktopLocale);
  document.querySelectorAll<HTMLElement>("[data-session-duration]").forEach((element) => {
    element.textContent = formatDuration(sessionSeconds());
  });
  const download = document.querySelector<HTMLElement>("[data-download-bytes]");
  if (download) download.textContent = formatBytes(state.downloadBytes);
  const upload = document.querySelector<HTMLElement>("[data-upload-bytes]");
  if (upload) upload.textContent = formatBytes(state.uploadBytes);
  for (const transfer of state.drop.transfers) {
    const bar = document.querySelector<HTMLElement>(`[data-drop-progress="${CSS.escape(transfer.id)}"]`);
    if (bar) bar.style.width = `${dropPercent(transfer)}%`;
    const line = document.querySelector<HTMLElement>(`[data-drop-amount="${CSS.escape(transfer.id)}"]`);
    if (line) line.textContent = dropAmountText(transfer, desktopLocale);
  }
  dropUi.live();
  const logView = document.querySelector<HTMLElement>(".log-view");
  if (logView) {
    const previousHeight = logView.scrollHeight;
    const previousTop = logView.scrollTop;
    logView.textContent = state.logs.join("\n") || copy.stats.empty;
    logView.scrollTop = previousTop <= 4 ? 0 : previousTop + logView.scrollHeight - previousHeight;
  }
}

async function run(operation: () => Promise<unknown>): Promise<void> {
  try {
    await operation();
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
  }
}

/** Errors by default; "notice" for a finished action, which must not look like a failure. */
function showToast(message: string, tone: "error" | "notice" = "error"): void {
  const toast = requiredElement("toast");
  toast.textContent = message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, "");
  toast.classList.toggle("notice", tone === "notice");
  toast.classList.add("visible");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 4_500);
}

function selectedServer(): TunnelServer | null {
  return state?.servers.find((server) => server.id === state?.selectedServerId) ?? null;
}

function sessionSeconds(): number {
  return state?.sessionStartedAt ? Math.max(0, Math.floor((Date.now() - state.sessionStartedAt) / 1_000)) : 0;
}

function statusTitle(status: AppSnapshot["status"]): string {
  return copy.status[status];
}

function routingTitle(mode: AppSettings["routingMode"]): string {
  return copy.routing[mode];
}

function serverProtocol(server: TunnelServer): string {
  const protocol = typeof server.outbound.protocol === "string" ? server.outbound.protocol.toLowerCase() : "vpn";
  if (protocol === "hysteria" || protocol === "hysteria2" || protocol === "hy2") return "Hysteria 2";
  if (protocol === "vless") {
    const security = isRecord(server.outbound.streamSettings) && typeof server.outbound.streamSettings.security === "string"
      ? server.outbound.streamSettings.security
      : null;
    return security?.toLowerCase() === "reality" ? "VLESS · Reality" : "VLESS";
  }
  if (protocol === "trojan") return "Trojan";
  if (server.tuic) return "TUIC v5";
  return protocol.toUpperCase();
}

function countryLabel(countryCode: string | null): string {
  return countryCode?.toUpperCase() || "Levik VPN";
}

function countryFlagSvg(countryCode: string | null): string {
  const normalized = countryCode?.trim().toUpperCase() ?? "";
  const shapes: Readonly<Record<string, string>> = {
    EE: '<path fill="#0072ce" d="M0 0h24v5.34H0z"/><path fill="#1a1a1a" d="M0 5.33h24v5.34H0z"/><path fill="#fff" d="M0 10.66h24V16H0z"/>',
    DE: '<path fill="#1a1a1a" d="M0 0h24v5.34H0z"/><path fill="#d00" d="M0 5.33h24v5.34H0z"/><path fill="#ffce00" d="M0 10.66h24V16H0z"/>',
    NL: '<path fill="#ae1c28" d="M0 0h24v5.34H0z"/><path fill="#fff" d="M0 5.33h24v5.34H0z"/><path fill="#21468b" d="M0 10.66h24V16H0z"/>',
    FI: '<path fill="#fff" d="M0 0h24v16H0z"/><path fill="#003580" d="M0 6h24v4H0zM7 0h4v16H7z"/>',
    FR: '<path fill="#0055a4" d="M0 0h8v16H0z"/><path fill="#fff" d="M8 0h8v16H8z"/><path fill="#ef4135" d="M16 0h8v16h-8z"/>',
    GB: '<path fill="#012169" d="M0 0h24v16H0z"/><path stroke="#fff" stroke-width="3.2" d="m0 0 24 16M24 0 0 16"/><path stroke="#c8102e" stroke-width="1.6" d="m0 0 24 16M24 0 0 16"/><path stroke="#fff" stroke-width="5" d="M12 0v16M0 8h24"/><path stroke="#c8102e" stroke-width="3" d="M12 0v16M0 8h24"/>',
    US: '<path fill="#fff" d="M0 0h24v16H0z"/><path stroke="#b22234" stroke-width="2.45" stroke-dasharray="2.45 2.45" d="M0 1.2h24M0 6.1h24M0 11h24M0 15.9h24"/><path fill="#3c3b6e" d="M0 0h10.5v8.6H0z"/><path fill="#fff" d="m2 2 .4 1.2h1.3l-1 .7.4 1.2L2 4.4.9 5.1l.4-1.2-1-.7H1.6zM7 2l.4 1.2h1.3l-1 .7.4 1.2L7 4.4l-1.1.7.4-1.2-1-.7h1.3z"/>',
    SG: '<path fill="#ef3340" d="M0 0h24v8H0z"/><path fill="#fff" d="M0 8h24v8H0z"/><path fill="#fff" fill-rule="evenodd" d="M7 1.4a3 3 0 1 0 0 5.2 2.4 2.4 0 1 1 0-5.2"/>',
    SE: '<path fill="#006aa7" d="M0 0h24v16H0z"/><path fill="#fecc00" d="M0 6h24v4H0zM7 0h4v16H7z"/>',
    CH: '<path fill="#d52b1e" d="M0 0h24v16H0z"/><path fill="#fff" d="M10 3h4v10h-4zM7 6h10v4H7z"/>',
    PL: '<path fill="#fff" d="M0 0h24v8H0z"/><path fill="#dc143c" d="M0 8h24v8H0z"/>',
    LV: '<path fill="#9e3039" d="M0 0h24v16H0z"/><path fill="#fff" d="M0 6.4h24v3.2H0z"/>',
    RU: '<path fill="#fff" d="M0 0h24v5.34H0z"/><path fill="#0039a6" d="M0 5.33h24v5.34H0z"/><path fill="#d52b1e" d="M0 10.66h24V16H0z"/>',
    JP: '<path fill="#fff" d="M0 0h24v16H0z"/><circle fill="#bc002d" cx="12" cy="8" r="4.4"/>',
    CA: '<path fill="#d80621" d="M0 0h5v16H0zM19 0h5v16h-5z"/><path fill="#fff" d="M5 0h14v16H5z"/><path fill="#d80621" d="m12 2 1 2 2-.8-.6 2.2 2 .8-2 1.5 1.2 1.8-2.5-.3.3 3.3h-2.8l.3-3.3-2.5.3 1.2-1.8-2-1.5 2-.8-.6-2.2 2 .8z"/>',
    TR: '<path fill="#e30a17" d="M0 0h24v16H0z"/><circle fill="#fff" cx="10" cy="8" r="4.2"/><circle fill="#e30a17" cx="11.5" cy="8" r="3.4"/><path fill="#fff" d="m15.2 5.8.6 1.4 1.5.1-1.2 1 .4 1.5-1.3-.8-1.3.8.4-1.5-1.2-1 1.5-.1z"/>',
  };
  const shape = shapes[normalized];
  if (shape) return `<svg class="country-flag" viewBox="0 0 24 16" focusable="false">${shape}</svg>`;
  const label = /^[A-Z]{2}$/.test(normalized) ? normalized : "VPN";
  return `<svg class="country-flag" viewBox="0 0 24 16" focusable="false"><rect width="24" height="16" fill="#245fba"/><text x="12" y="10.7" text-anchor="middle" fill="#fff" font-size="6" font-family="Segoe UI, sans-serif" font-weight="700">${label}</text></svg>`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const rest = seconds % 60;
  return hours > 0 ? `${hours}:${String(minutes).padStart(2,"0")}:${String(rest).padStart(2,"0")}` : `${minutes}:${String(rest).padStart(2,"0")}`;
}

function formatBytes(bytes: number): string {
  const [b, kb, mb, gb] = copy.stats.byteUnits;
  if (bytes < 1024) return `${bytes} ${b}`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} ${kb}`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} ${mb}`;
  return `${(bytes / 1024 ** 3).toFixed(1)} ${gb}`;
}

function requiredElement(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

function escapeAttribute(value: string): string {
  return escapeHtml(value.replace(/[\r\n]/g, ""));
}

type IconName = "chevron" | "game" | "shield" | "home" | "servers" | "stats" | "profile" | "power" | "refresh" | "server" | "clock" | "download" | "upload" | "support" | "logout" | "login" | "external" | "process" | "close" | "check" | "search" | "star" | "pulse" | "browse" | "save" | "devices" | "unlink" | "renew" | "update" | "install" | "qr" | "link" | "remote";

function icon(name: IconName): string {
  const paths: Record<IconName, string> = {
    chevron: '<path d="m6 9 6 6 6-6"/>',
    game: '<path d="M7 7h10c2 0 3 2 3.5 4l1 6c.4 2-1.5 3-3 1l-2-2h-9l-2 2c-1.5 2-3.4 1-3-1l1-6C4 9 5 7 7 7Z"/><path d="M7 10v5M4.5 12.5h5M16 11h.01M18 14h.01"/>',
    shield: '<path d="M12 3 4.8 6v4.8c0 4.5 2.9 7.5 7.2 9.3 4.3-1.8 7.2-4.8 7.2-9.3V6z"/><path d="m8.4 12 2.2 2.2 5-5"/>',
    home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10M9 20v-6h6v6"/>',
    servers: '<rect x="4" y="4" width="16" height="6" rx="2"/><rect x="4" y="14" width="16" height="6" rx="2"/><path d="M8 7h.01M8 17h.01M12 7h5M12 17h5"/>',
    stats: '<path d="M4 19V9M10 19V4M16 19v-7M22 19H2"/>',
    profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.7-4.1 3.4-6 8-6s7.3 1.9 8 6"/>',
    power: '<path d="M12 2v10"/><path d="M6.7 5.8a9 9 0 1 0 10.6 0"/>',
    refresh: '<path d="M20 6v5h-5"/><path d="M19 11a8 8 0 1 0 .2 5"/>',
    server: '<rect x="4" y="4" width="16" height="6" rx="2"/><rect x="4" y="14" width="16" height="6" rx="2"/><path d="M8 7h.01M8 17h.01"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    download: '<path d="M12 3v13M7 11l5 5 5-5M5 21h14"/>',
    upload: '<path d="M12 21V8M7 13l5-5 5 5M5 3h14"/>',
    support: '<circle cx="12" cy="12" r="9"/><path d="M8.5 9a3.5 3.5 0 1 1 5.5 2.9c-1.4 1-2 1.5-2 3.1M12 18h.01"/>',
    logout: '<path d="M10 5H5v14h5M14 8l4 4-4 4M18 12H9"/>',
    login: '<path d="M14 5h5v14h-5M10 8l-4 4 4 4M6 12h9"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v6H5V6h6"/>',
    process: '<rect x="3" y="4" width="18" height="15" rx="2"/><path d="M3 9h18M8 22h8M12 19v3"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    star: '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    pulse: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
    browse: '<path d="M3 7h7l2 2h9v10H3z"/><path d="M3 7V5h7l2 2"/>',
    save: '<path d="M5 3h12l2 2v16H5z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/>',
    devices: '<rect x="3" y="5" width="13" height="10" rx="2"/><path d="M8 19h3M9.5 15v4M19 8h2v11h-7v-2"/>',
    unlink: '<path d="m9 15-2 2a3 3 0 0 1-4-4l3-3a3 3 0 0 1 4-.2M15 9l2-2a3 3 0 1 1 4 4l-3 3a3 3 0 0 1-4 .2M8 8l8 8"/>',
    renew: '<path d="M20 7v5h-5"/><path d="M19 12a7 7 0 1 0-2 5"/><path d="M12 8v4l3 2"/>',
    update: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>',
    install: '<path d="M12 3v11M8 10l4 4 4-4"/><rect x="4" y="17" width="16" height="4" rx="1"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M15 14h2v2h-2zM19 14h2v4h-2zM14 19h4v2h-4zM20 20h1v1h-1z"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.1-1.1"/>',
    remote: '<rect x="7" y="2" width="10" height="20" rx="3"/><circle cx="12" cy="8" r="2"/><path d="M10 14h.01M14 14h.01M10 17h.01M14 17h.01"/>',
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}
