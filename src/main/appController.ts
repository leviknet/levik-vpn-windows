import { personalFields, personalOrder, personalCheckout, personalMethods } from "../desktop-core/shared/personalIp";
import { checkSite, routeExplanation, serviceResult } from "../desktop-core/main/platform/serviceCheck";
import { tryAlternative, repairResult } from "../desktop-core/main/platform/connectionRepair";
import { SiteTrial, type SiteTrialContext } from "../desktop-core/main/platform/siteTrial";
import type { SiteRequest, SiteTrialAction } from "../desktop-core/shared/serviceCheck";
import { publicIp } from "./vpn/externalPool";
import { accessView, preferredSubscription } from "../desktop-core/shared/access";
import { canManualHotSwitch, mainServerSourceKey, selectMain } from "../desktop-core/main/vpn/manualHotSwitch";
import { nativeMessages } from "../desktop-core/shared/nativeLocale";
import { preferredDesktopLocale, resolveDesktopLocale, type DesktopLocale } from "../desktop-core/shared/locale";
import { NETWORK_SERVICE_UNAVAILABLE, runNetworkService, updateWindowsDnsPolicy, usesNetworkService } from "./windows/networkService";
import { ServiceRouteState } from "./vpn/serviceRouteState";
import { validateServiceRouteConfig } from "./vpn/serviceRouteTransport";
import { parseServiceRoutePolicy, serviceExitForServer, serviceServerKey, compiledServiceRoutes, rememberAutomaticMain, type ServiceRouteStatus } from "./vpn/serviceRoutes";
import { app, net } from "electron";
import { createHash, randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { platform, release } from "node:os";
import { isIPv4 } from "node:net";
import { join } from "node:path";
import type {
  AccountSummary,
  AppAnnouncement,
  AppSettings,
  AppSnapshot,
  AppTab,
  ApprovalAnswerResult,
  CabinetTarget,
  DiagnosisAction,
  HomeRoadSnapshot,
  DiagnosisSummary,
  DevicePairing,
  DevicePairingStatus,
  LoginChallenge,
  PendingApproval,
  TunnelServer,
  TuicEndpoint,
  GameSnapshot,
  GameRuntimeSnapshot,
} from "../shared/contracts";
import { isAuthenticationRejected, MobileApiClient, MobileApiError } from "./api/mobileApiClient";
import { DropEngine } from "./platform/levikDrop/engine";
import type { DropApi } from "./platform/levikDrop/engine";
import { markDownloaded } from "./windows/downloadMark";
import type { DropAnswer, DropControl } from "../shared/drop";
import type { AuthChallengeResponse, MobileAccountResponse, RoadExitResponse } from "./api/models";
import { DeviceIdentity } from "./security/deviceIdentity";
import type { SerializedIdentity } from "./security/deviceIdentity";
import { RequestSigner } from "./security/requestSigner";
import { SecureStore } from "./security/secureStore";
import { decryptTunnelProfile, prepareTunnelProfile, ruleRoutingKey } from "./vpn/tunnelProfile";
import type { PreparedTunnelProfile } from "./vpn/tunnelProfile";
import { buildXrayConfig } from "./vpn/xrayConfig";
import { GuestConnection } from "./vpn/guestConnection";
import { guestInterface, parseGuestInvitation } from "./vpn/guestSession";
import { CoreStartError, XrayManager } from "./vpn/xrayManager";
import { FAILED_TRAFFIC_CHECK_MS, isTunnelHealthy, measureTraffic } from "./vpn/tunnelHealth";
import {
  agedLoad,
  LOAD_FORGET_MS,
  nextRung,
  overloadMoveDue,
  ProtocolHistoryStore,
  protocolLabel,
  rankSmart,
  smartScore,
  spreadSeed,
  recordFailure,
  recordSuccess,
  silenceMeansDown,
  SmartLadder,
  TunnelFreezeDetector,
  rankingLatency,
  relayHosts,
  verdictOf,
  type ProtocolHistory,
  type RankedServer,
  type SmartCandidate,
} from "./vpn/smartAuto";
import { measureServerLatencies, extractServerEndpoint, retainedEndpointPings } from "./vpn/serverPinger";
import { TunnelPings } from "../desktop-core/main/vpn/tunnelPings";
import { EXTERNAL_AUTO_ID, retainExternalPool, removeDesktopExternalPool, findExternalServer } from "./vpn/externalPool";
import { openRouteProbe, measureRouteCandidates, measuredRouteUsable, type RouteMeasurement, type RouteProbeCandidate } from "./vpn/routeProbe";
import type { LiveAutoUpdate } from "./vpn/smartAutoLiveRuntime";
import { DnsLeakProtection } from "./windows/dnsLeakProtection";
import { KillSwitchError, WindowsKillSwitch } from "./windows/killSwitch";
import { bundledReleaseNotes } from "../desktop-core/main/updateNews";
import { releaseNotesText, releaseSummary } from "../desktop-core/shared/releaseNotes";
import { AppUpdater } from "./update/appUpdater";
import { releaseInstallId } from "./update/releaseControl";
import { normalizeProcessSelection } from "../shared/processes";
import { classifyCoreLogLine, networkTypeOfInterface, protocolOf } from "./telemetry/codes";
import { ConnectionTelemetry } from "./telemetry/connectionTelemetry";
import { DiskLog } from "./diagnostics/diskLog";
import { createSupportNote, MAX_SUPPORT_NOTE_BYTES, supportNoteText } from "./diagnostics/supportNote";
import { supportReportText } from "./diagnostics/supportReport";
import type { AttemptCause, AttemptStage, EndBy, PowerState, SessionSettings, SessionTrigger } from "./telemetry/sessionRecorder";
import { cabinetFallbackUrl, isAllowedExternalUrl, isHandoffUrl } from "./platform/links";
import { normalizeActivationCode, normalizePairingCode, parseDevicePairing, parseDevicePairingStatus } from "./platform/devicePairing";
import { serviceEndpoints, ServiceEndpointsStore, websiteHosts } from "./platform/serviceEndpoints";
import { RoutingAssetsStore } from "../desktop-core/main/platform/routingAssets";
import { TrafficHistory } from "../desktop-core/main/platform/trafficHistory";
import { createRoadKey, HomeRoadExit, isHomeRoadServer, parseRoadExit, roadKeyFrom, type RoadKey } from "./platform/homeRoad";
import { findWindowsOutboundInterface } from "./windows/outboundInterface";
import { isProcessElevated } from "./windows/elevation";
import { windowsHelperPath } from "./windows/helperPath";
import { closeConflictingProcesses, scanTunnelConflicts } from "./windows/tunnelConflicts";
import type { DetectedConflict } from "./windows/tunnelConflicts";
import { XRAY_STATS_ENDPOINT } from "./vpn/xrayStats";
import { TUNNEL_HEALTH_PORT } from "./vpn/tunnelHealth";
import { DEFAULT_API_ORIGIN } from "./api/apiEndpoints";
import { parseAccountNotices } from "./platform/accountNotices";
import { beaconFresh, HomeSleepPolicy, localAddresses, parseSighting, protects, scanHomes } from "./platform/levikHome";
import type { HomeAction, HomeBeacon, VerifiedHome } from "./platform/levikHome";
import { expiryNotices, NoticeState } from "./platform/notices";
import type { AppNotice } from "./platform/notices";
import {
  flagEnabled,
  currentAdvice,
  currentDisabledProtocols,
  currentSniTransportHints,
  currentXhttpMuxHosts,
  type OperatorProtocolRestrictions,
  mergeFetched,
  RemoteConfigClient,
  RemoteConfigStore,
  visibleAnnouncements,
} from "./platform/remoteConfig";
import { transportSniMatches, usesRemoteTlsFragment } from "../desktop-core/main/vpn/transportPolicy";
import type { StoredRemoteConfig } from "./platform/remoteConfig";
import {
  currentQuality,
  currentRouteResource,
  LIVE_LOAD_CONNECTED_EVERY_MS,
  LIVE_LOAD_MAX_AGE_MS,
  LiveLoadClient,
  mergeLiveLoad,
  type LiveLoad,
} from "./platform/liveLoad";
import { dnsProviderFor,
  parsePending,
  parseSettingsDocument,
  portableSettings,
  remotePatch,
  syncedChanges,
  withoutConfirmed,
} from "./platform/settingsSync";
import type { SyncedSettings } from "./platform/settingsSync";
import { LiveEvents, presenceReport, samePresence } from "./platform/liveEvents";
import type { LiveEvent, PresenceReport } from "./platform/liveEvents";
import { isAccountHint, isApprovalAnswer, isTelegramLink, matchNumber, parseApprovals } from "./platform/loginApproval";
import {
  canonicalNodeList,
  isCanonicalNodeList,
  nodeIdForServer,
  nodeIdForEndpoint,
  nodeIdForHost,
  serverSyncEndpoint,
  nodeLoadForServer,
  parseNodeList,
  reconcileFavorites,
  serversByNode,
  unionNodeLists,
} from "./platform/favoriteNodes";
import { avoidMaintenance, IdleMeter, maintenanceFor, maintenanceMove } from "./platform/maintenance";
import { countryServers } from "../shared/serverGroups";
import { captivePortal, checkServices, diagnosisSummary, diagnosisVerdict, parseDiagnoseReport, vpnPhase } from "./platform/diagnosis";
import { gameExitScope, gameProcesses, GAMES, normalizeGameIds } from "../shared/games";
import { discoverInstalledGames } from "./windows/installedGames";
import { listWindowsProcesses } from "./windows/processes";
import { measureDirectGameTargets, physicalGameSourceAddress } from "./windows/gameProbe";
import { GameHistory } from "./vpn/gameHistory";
import { GameSessions, sessionRecord } from "./vpn/gameSessions";
import { TelemetryClient } from "./telemetry/telemetryClient";
import type { ProbeMeasurement } from "./vpn/multipath/wire";
import { bestGameRoute, measureGameDataRoute, GAME_PROBE_PORT, GAME_DATA_PROBE_PORT, GAME_DIRECT_PORT, gameTag } from "./vpn/gameRoutes";
import {
  allowedFromFamily,
  createReplyKey,
  FAMILY_HELP_TEXT,
  openReply,
  parseDeliveredCommands,
  parseIssuedCommands,
  parseRemoteDevices,
  sealForReply,
} from "./platform/remoteCommands";
import type { DeliveredCommand } from "./platform/remoteCommands";
import { isFinalState, isRemoteCommand, REMOTE_COMMAND_LABELS } from "../shared/remote";
import type { RemoteCommand, RemoteSnapshot } from "../shared/remote";
import type { KeyObject } from "node:crypto";

interface TunnelReplacement {
  previousServerId?: string | null;
}

interface AppControllerEvents {
  changed: [snapshot: AppSnapshot];
  updateInstalling: [];
  notify: [notice: AppNotice];
  navigate: [tab: AppTab];
}

const BACKGROUND_TICK_MS = 5 * 60_000;
/** Levik Home: how often to listen for the home router while awake with the VPN on, asleep, or with it off. */
const HOME_TICK_MS = 60_000;
const HOME_CONNECTED_SCAN_MS = 2 * 60_000;
const HOME_IDLE_SCAN_MS = 10 * 60_000;
/** How often a connected app checks whether its server goes into maintenance. */
const MAINTENANCE_CHECK_MS = 15_000;
/** While the current node is full, its load is asked for this often to confirm it. */
const FULL_NODE_RECHECK_MS = 2 * 60_000;
/** Smart Auto waits for the routes to settle before its download. */
const TRAFFIC_CHECK_DELAY_MS = 1_500;
/** An automatic connection measures the servers again when the last measurement is older. */
const PROTOCOL_RESTRICTED_MESSAGE = "Этот протокол временно недоступен в текущей сети. Выберите другой сервер.";
const LATENCY_FRESH_MS = 2 * 60_000;
/** An automatic connection that does not carry traffic tries at most this many servers in all. */
const MAX_AUTOMATIC_CONNECT_SERVERS = 3;
/** After the remote list was shown, events keep it current this long. */
const REMOTE_WATCH_MS = 10 * 60_000;
const MAX_HANDLED_COMMANDS = 200;
const ACCOUNT_CHECK_INTERVAL_MS = 6 * 60 * 60_000;
const SETTINGS_SYNC_INTERVAL_MS = 30 * 60_000;
const SETTINGS_PUSH_DELAY_MS = 1_500;
/** The server forgets a device three minutes after its last report. */
const PRESENCE_REFRESH_MS = 2 * 60_000;
const PRESENCE_DEBOUNCE_MS = 1_500;
const LINK_REFRESH_INTERVAL_MS = 30_000;
/** Signed host list: checked twice a day, and at most once a minute when every host fails. */
const ENDPOINTS_REFRESH_MS = 12 * 60 * 60_000;
const ENDPOINTS_RETRY_MS = 60_000;
/** «Дорога домой»: the exit's relay token is renewed long before its 30 days run out. */
const HOME_ROAD_REFRESH_MS = 6 * 60 * 60_000;
/** Repeated connection failures look for conflicting apps at most this often. */
const CONFLICT_RESCAN_MS = 15_000;
/** A restart held back during a game is retried this often until the game ends. */
const HELD_RESTART_CHECK_MS = 15_000;
const NOT_ELEVATED_MESSAGE = "Levik VPN запущен без прав администратора и не может создать туннель. Нажмите «Перезапустить от имени администратора».";
const GAME_ONLY_MESSAGE = "Тариф Levik Game — это не VPN: через Levik идут только матчи выбранных игр. Включите Game на вкладке Game или получите пробный VPN в кабинете.";

const DEFAULT_SETTINGS: AppSettings = {
  language: "auto",
  updateChannel: "stable",
  advancedMode: false,
  gameEnabled: false,
  gameIds: [],
  gameProcesses: [],
  gameRouteId: null,
  gameMultipath: false,
  gameProtection: true,
  gameRegionTelemetry: false,
  routingMode: "global",
  automaticServer: true,
  autoReconnect: true,
  killSwitch: true,
  useDoh: true,
  autoInstallUpdates: false,
  dnsServer: "1.1.1.1",
  theme: "system",
  launchAtLogin: false,
  autoConnectOnLaunch: false,
  closeToTray: true,
  preventDnsLeaks: true,
  favoriteServerIds: [],
  favoriteNodes: null,
  antiDpiEnabled: false,
  antiDpiPackets: "tlshello",
  antiDpiLength: "100-200",
  antiDpiInterval: "10-20",
  splitTunnelMode: "off",
  splitTunnelProcesses: [],
  connectionTelemetry: true,
  telemetryNoticeShown: false,
  syncSettings: true,
  sharePresence: true,
  sleepAtHome: true,
};

const SETTINGS_SCHEMA_VERSION = 3;

type PersistedSettings = Partial<AppSettings> & {
  settingsSchemaVersion?: number;
};

export class AppController extends EventEmitter<AppControllerEvents> {
  private gamePassword: string | undefined;
  private gameProbeAbort: AbortController | null = null;
  private gameProbePromise: Promise<void> | null = null;
  private gameMonitor: ReturnType<typeof setInterval> | null = null;
  private gameValidatedAt = 0;
  private gamePlaying = false;
  /** The tunnel failed its checks during a match; it recovers once the match ends. */
  private recoveryHeldForMatch = false;
  /**
   * Remote changes that need a core restart, held while a game runs: a
   * restart drops every UDP flow and with it the match. `generation` is the
   * connection they were held on; any later restart already applies them.
   */
  private heldRestart: { serviceRoutes: boolean; accountRules: boolean; generation: number } | null = null;
  private heldRestartTimer: ReturnType<typeof setInterval> | null = null;
  private currentGameId = "custom";
  private gameProcessCheckAt = 0;
  private gameProcessCheckRunning = false;
  private gameLastHistoryKey: string | null = null;
  private gameLastRegionReportAt = 0;
  private readonly gameHistory = new GameHistory(join(app.getPath("userData"), "game-history.json"));
  private readonly gameSessions = new GameSessions(join(app.getPath("userData"), "game-sessions.json"));
  private readonly gameRegionTelemetry = new TelemetryClient();
  private pendingGameProfile: PreparedTunnelProfile | null = null;
  private applyingPendingGameProfile = false;
  private enforcingGameExpiry = false;
  private readonly secureStore = new SecureStore((name) => this.addLog(`Защищённое хранилище: файл ${name} повреждён и сброшен`));
  private readonly serviceRouteState = new ServiceRouteState(this.secureStore);
  private readonly routeTrial = new SiteTrial(this.secureStore);
  private readonly xray = new XrayManager();
  private readonly dnsLeakProtection = new DnsLeakProtection(this.secureStore, process.platform, undefined, usesNetworkService() ? {
    enable: () => updateWindowsDnsPolicy(true),
    disable: () => updateWindowsDnsPolicy(false),
  } : undefined);
  private readonly killSwitch = new WindowsKillSwitch(() => this.xray.executablePath(), {
    onDiagnostic: (event) => this.diskLog?.write(event),
    tuicExecutablePath: () => this.xray.tuicExecutablePath(),
    trustTunnelExecutablePath: () => this.xray.trustTunnelExecutablePath(),
  });
  private readonly guestConnection = new GuestConnection({
    interfaceFor: guestInterface,
    enableProtection: async () => {
      await this.killSwitch.enable();
      await this.dnsLeakProtection.enable();
    },
    protectionActive: () => this.killSwitch.isActive(),
    // Capture IPv6 in TUN and block it explicitly; the phone endpoint itself is IPv4.
    start: (config, name, current) => this.xray.start(config, undefined, [], current, { name, ipv6: true }),
    allowTunnel: () => this.killSwitch.allowTunnel(),
    healthy: () => isTunnelHealthy({ proxyAuthorization: this.xray.healthAuthorization }),
    stop: () => this.xray.stop(),
    releaseProtection: () => this.releaseProtection(),
    changed: (guest, statusDetail) => this.patch({ guest, statusDetail,
      status: !guest ? "disconnected" : guest.phase === "connected" ? "connected" : guest.phase === "connecting" ? "connecting" : "error",
      busy: guest?.phase === "connecting",
      sessionStartedAt: guest?.phase === "connected" ? Date.now() : null,
      hotSwitch: null, hotSwitchServerIds: [], serviceRoutes: null, serviceRouteDetails: [],
    }),
  });
  // The Kill Switch lets xray.exe out, so «past the VPN» works with it on.
  private readonly homeRoad = new HomeRoadExit({
    xrayPath: () => this.xray.executablePath(),
    log: (line) => this.diskLog?.write(line),
    roadKey: () => this.homeRoadKey(),
    findInterface: async () => (await findWindowsOutboundInterface()).name,
  });
  private homeRoadAvailable = false;
  private homeRoadKeyPair: Promise<RoadKey> | null = null;
  private homeRoadChain: Promise<void> = Promise.resolve();
  private lastHomeRoadAt = 0;
  private readonly updater: AppUpdater | null;
  private identity!: DeviceIdentity;
  private api!: MobileApiClient;
  private accessToken: string | null = null;
  private profile: PreparedTunnelProfile | null = null;
  private lastServiceRouteReport: string | null = null;
  private lastServiceRouteReportAt = 0;
  private serviceRoutesRetry: ReturnType<typeof setTimeout> | null = null;
  private serviceRoutesApplying: Promise<void> | null = null;
  private serviceRoutesRollback = false;
  /** The last conflict scan with process ids; the snapshot carries only names. */
  private detectedConflicts: DetectedConflict[] = [];
  private conflictScan: Promise<void> | null = null;
  private lastConflictScanAt = 0;
  private loginGeneration = 0;
  private reconnectAttempts = 0;
  private lastConfig: Record<string, unknown> | null = null;
  private lastTuic: TuicEndpoint | undefined;
  private lastTrustTunnel: TunnelServer["trustTunnel"];
  private connectionGeneration = 0;
  private manualSwitchIntent = 0;
  private manualSwitchPending: number | null = null;
  private selectedServerWriting: Promise<void> = Promise.resolve();
  private readonly installedMainSources = new WeakMap<Record<string, unknown>, ReadonlyMap<string, string>>();
  private tunnelOperation: Promise<void> = Promise.resolve();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private tunnelHealthTimer: ReturnType<typeof setInterval> | null = null;
  private tunnelHealthCheckRunning = false;
  private nextHealthAt = 0;
  private healthEpoch = 0;
  private observedNetwork: string | null = null;
  private networkLostAt: number | null = null;
  private get waitingForNetwork(): boolean {
    // A changed adapter may be invisible to the network-key heuristic.
    // Resume bounded retries if it cannot identify the new connection.
    return this.networkLostAt !== null && Date.now() - this.networkLostAt < 30_000;
  }
  private suspended = false;
  private uncertainSince: number | null = null;
  private healthCause: AttemptCause | null = null;
  private tunnelHealthFailures = 0;
  private coreFailure: string | null = null;
  /** Why this tunnel runs without the Kill Switch the user enabled. */
  private killSwitchFailure: string | null = null;
  private announcedUpdateVersion: string | null = null;
  private readonly failedServerIds = new Set<string>();
  private latenciesMeasuredAt = 0;
  private endpointLatencies: Record<string, number | null> = {};
  private endpointNetwork: string | null = null;
  private readonly tunnelPings = new TunnelPings();
  private routeMeasurements: Record<string, RouteMeasurement> = {};
  private routeMeasurementKeys: Record<string, string> = {};
  private routeMeasurementNetwork: string | null = null;
  private routeProbeAbort: AbortController | null = null;
  private connectionIntent = 0;
  /** Smart Auto, docs/app-platform.md: which protocols carried traffic on which network. */
  private readonly protocolHistory = new ProtocolHistoryStore(join(app.getPath("userData"), "smart-auto.json"));
  private readonly smartLadder = new SmartLadder();
  private readonly freezeDetector = new TunnelFreezeDetector();
  /** The running traffic check; a newer one replaces it. */
  private trafficCheck: symbol | null = null;
  private climbingLadder = false;
  private trafficDownloadOffset = 0;
  private trafficUploadOffset = 0;
  private lastRawDownload = 0;
  private lastRawUpload = 0;
  private pingPromise: Promise<void> | null = null;
  private resumePromise: Promise<void> | null = null;
  private diagnosisPromise: Promise<DiagnosisSummary> | null = null;
  private diagnosisGeneration = 0;
  private repairTarget: string | null = null;
  private repairAllowed: (() => boolean) | null = null;
  private lastDiagnosis: { at: number; summary: DiagnosisSummary } | null = null;
  private killSwitchErrorCode: number | null = null;
  private killSwitchHealthTimer: ReturnType<typeof setInterval> | null = null;
  private killSwitchHealthCheckRunning = false;
  private readonly telemetry = new ConnectionTelemetry(join(app.getPath("userData"), "telemetry"), {
    platform: "windows",
    app: app.getVersion(),
    os: windowsMajorVersion(release()),
  });
  private diskLog: DiskLog | null = null;
  private readonly remoteConfig = new RemoteConfigClient("windows", app.getVersion());
  private readonly remoteConfigStore = new RemoteConfigStore(join(app.getPath("userData"), "remote-config.json"));
  private readonly endpointsStore = new ServiceEndpointsStore(join(app.getPath("userData"), "service-endpoints.json"));
  private readonly routingAssets = new RoutingAssetsStore(join(app.getPath("userData"), "routing-assets.json"));
  private readonly trafficHistory = new TrafficHistory(join(app.getPath("userData"), "traffic-history.json"));
  private remoteStored: StoredRemoteConfig | null = null;
  private operatorProtocolRestrictions: OperatorProtocolRestrictions | null = null;
  private readonly tunnelProtocols = new WeakMap<Record<string, unknown>, ReadonlySet<string>>();
  private readonly tunnelFragmentHosts = new WeakMap<Record<string, unknown>, readonly string[]>();
  private protocolSwitching = false;
  private pauseTimer: ReturnType<typeof setTimeout> | null = null;
  private pauseDisconnect: Promise<void> | null = null;
  /** Node load, full nodes and quality, docs/app-platform.md "Node load". */
  private readonly liveLoadClient = new LiveLoadClient("windows", app.getVersion());
  private liveLoad: LiveLoad | null = null;
  private liveLoadRefresh: Promise<void> | null = null;
  private nextConnectedLoadAt = 0;
  /** Since when each server's node has been reported full, by server id. */
  private readonly fullSince = new Map<string, number>();
  private lastOverloadMoveAt: number | null = null;
  private overloadMoving = false;
  private remoteRefresh: Promise<void> | null = null;
  private readonly notices = new NoticeState(join(app.getPath("userData"), "notices.json"));
  private settingsRevision = 0;
  /** Whether this computer's favourites were joined with the account's list (favoriteNodes.ts). */
  private favoritesJoined = false;
  private favoriteReconciledLocal = new Set<string>();
  private reconcilingFavorites = false;
  private pendingSync: SyncedSettings = {};
  private settingsSyncChain: Promise<void> = Promise.resolve();
  private settingsPushTimer: ReturnType<typeof setTimeout> | null = null;
  private backgroundTimer: ReturnType<typeof setInterval> | null = null;
  private homeTimer: ReturnType<typeof setInterval> | null = null;
  private readonly homePolicy = new HomeSleepPolicy();
  private homeChain: Promise<void> = Promise.resolve();
  /** The server's answer per home for the window it was given in. */
  private readonly homeAnswers = new Map<string, { window: number; home: VerifiedHome | null }>();
  /** The computer's addresses when the VPN fell asleep: another network means it left home. */
  private homeAddresses: string | null = null;
  private lastHomeScanAt = 0;
  private maintenanceTimer: ReturnType<typeof setInterval> | null = null;
  private maintenanceMoving = false;
  private commandChain: Promise<void> = Promise.resolve();
  private readonly handledCommands = new Set<string>();
  private noticeChain: Promise<void> = Promise.resolve();
  private readonly shownNotices = new Set<string>();
  /** Private keys of diagnostics requests sent from here, by command id. */
  private readonly replyKeys = new Map<string, KeyObject>();
  private remoteWatchedUntil = 0;
  private readonly idleMeter = new IdleMeter();
  private liveEvents: LiveEvents | null = null;
  private drop: DropEngine | null = null;
  /** What the server holds for this computer; null when it holds nothing. */
  private sentPresence: PresenceReport | null = null;
  private sentPresenceAt = 0;
  private presenceTimer: ReturnType<typeof setTimeout> | null = null;
  private approvalsTimer: ReturnType<typeof setTimeout> | null = null;
  private presenceKeepalive: ReturnType<typeof setInterval> | null = null;
  private presenceChain: Promise<void> = Promise.resolve();
  private lastAccountCheckAt = 0;
  private lastSettingsSyncAt = 0;
  private lastLinkRefreshAt = 0;
  private nextAttemptCause: AttemptCause = "initial";
  private rollbackServerId: string | null = null;
  private recoveryCause: AttemptCause | null = null;
  private recoveryReason: "core_exited" | "probe" = "probe";
  private state: AppSnapshot = {
    appVersion: app.getVersion(),
    tab: "home",
    status: "disconnected",
    statusDetail: null,
    sessionAvailable: false,
    account: null,
    servers: [],
    serverLatencies: {},
    serverMaintenance: {},
    serverLoad: {},
    remote: { devices: [], commands: [], notes: {}, loadedAt: null },
    drop: {
      available: false, loadedAt: null, currentDevice: null, devices: [], transfers: [], quota: null,
      limits: { maxFiles: 20, maxBytes: 2 * 1024 ** 3 }, folder: app.getPath("downloads"), error: null,
    },
    selectedServerId: null,
    selectedSubscriptionId: null,
    settings: DEFAULT_SETTINGS,
    sessionStartedAt: null,
    downloadBytes: 0,
    uploadBytes: 0,
    logs: [],
    busy: true,
    update: { status: "idle", version: null, progress: null, message: null },
    announcements: [],
    pendingApprovals: [],
    loginPending: false,
    settingsSyncedAt: null,
    homeRoad: null,
    elevated: null,
    conflicts: { items: [], checking: false, closing: false },
  };

  constructor() {
    super();
    this.xray.serviceRoutes.configureSmartAuto({
      controls: () => {
        const disabled = this.disabledProtocols();
        return Object.fromEntries(this.state.servers.map((server) => {
          const now = Date.now(), resource = this.routeResource(server, now);
          const exit = this.profile?.serviceRoutes ? serviceExitForServer(this.profile.serviceRoutes, server) : null;
          return [server.id, { eligible: !disabled.has(protocolOf(server)) && !isHomeRoadServer(server.name) && (!exit || exit.state === "enabled")
            && !maintenanceFor(this.maintenanceWindows(), nodeIdForServer(server), now),
            state: resource?.state ?? "unknown", resourceHeadroom: resource?.resourceHeadroom ?? null,
            ...(resource?.id ? { routeId: resource.id } : {}) }];
        }));
      },
      canTransfer: () => !this.guestConnection.active && this.state.settings.automaticServer && this.state.status === "connected" && !this.gamePlaying && !this.liveMatch(),
      networkKey: () => this.protocolHistory.networkKey(),
      report: (update) => this.smartAutoLiveChanged(update),
    });
    this.homeRoad.on("status", (status, detail) => {
      if (status === "error" && detail) this.addLog(`Дорога домой: ${detail}`);
      this.patch({ homeRoad: this.homeRoadSnapshot() });
    });
    try {
      this.updater = new AppUpdater(() => releaseInstallId(this.identity.deviceId()), () => this.uiLocale(), () => this.state.settings.updateChannel ?? "stable");
      this.updater.on("changed", (update) => this.patch({ update }));
      this.updater.on("available", (version) => {
        if (this.state.settings.autoInstallUpdates) this.preloadUpdate();
        else this.announceUpdate(version);
      });
    } catch (error) {
      this.updater = null;
      this.state.update = { status: "error", version: null, progress: null, message: `Модуль обновлений недоступен: ${messageOf(error)}` };
    }
  }

  private uiText(ru: string, en: string): string {
    return this.uiLocale() === "en" ? en : ru;
  }

  uiLocale(): DesktopLocale {
    return preferredDesktopLocale(this.state.settings.language, resolveDesktopLocale(app.getPreferredSystemLanguages?.() ?? []));
  }

  async initialize(): Promise<void> {
    this.diskLog = new DiskLog(join(app.getPath("userData"), "logs"));
    this.diskLog.write(`Levik VPN ${app.getVersion()} started on Windows ${release()}`);
    const elevation = isProcessElevated();
    const usesService = usesNetworkService();
    const serviceReady = usesService && await this.checkNetworkService();
    if (usesService) this.state.networkService = serviceReady ? "ready" : "unavailable";
    await this.killSwitch.cleanupLegacyConfig(app.getPath("userData"));
    if (!usesService || serviceReady) await this.dnsLeakProtection.disable();
    this.identity = await this.loadIdentity();
    // Signed hosts from the last run first, so a blocked domain is not even tried.
    await Promise.all([this.endpointsStore.load(), this.routingAssets.load(), this.trafficHistory.load().catch(() => {})]);
    this.patch({ trafficHistory: this.trafficHistory.history() });
    this.api = new MobileApiClient(
      process.env.LEVIK_API_ORIGIN ?? DEFAULT_API_ORIGIN,
      new RequestSigner(this.identity),
      app.getVersion(),
      () => this.endpointsStore.refresh(ENDPOINTS_RETRY_MS),
      () => this.uiLocale(),
    );
    this.xray.on("log", (line) => this.handleCoreLog(line));
    this.xray.on("exit", (code, expected) => this.handleXrayExit(code, expected));
    this.xray.on("serviceRoutes", (status) => this.serviceRouteStatusChanged(status));
    this.xray.on("stats", (downloadBytes, uploadBytes) => this.handleTrafficStats(downloadBytes, uploadBytes));
    this.xray.on("gameDown", (movedToTunnel) => {
      const path = this.profile?.gameOnly ? "напрямую" : "через обычный VPN";
      this.addLog(movedToTunnel ? `Game: процесс маршрутизации не восстановился; игра идёт ${path}`
        : "Game: процесс маршрутизации не восстановился; переподключите VPN");
      this.updateGame({ activeRouteId: null, phase: "degraded", message: movedToTunnel
        ? `Игровой канал перестал работать: игра идёт ${path} без игровой оптимизации. Переподключите VPN между матчами, чтобы включить его снова.`
        : "Игровой канал перестал работать. Переподключите VPN." });
    });
    this.liveEvents = new LiveEvents(
      (signal) => this.api.openEvents(this.requireToken(), signal),
      isAuthenticationRejected,
    );
    this.liveEvents.on("event", (event) => this.handleLiveEvent(event));
    this.drop = new DropEngine({
      api: this.dropApi(),
      secrets: this.secureStore,
      statePath: join(app.getPath("userData"), "levikdrop", "state.json"),
      platform: "windows",
      locale: this.uiLocale(),
      defaultFolder: app.getPath("downloads"),
      markDownloaded,
      errorCode: (error) => error instanceof MobileApiError ? error.code ?? (error.status ? `http_${error.status}` : null) : null,
      log: (line) => this.addLog(line),
    });
    this.drop.on("changed", () => {
      if (this.drop) this.patch({ drop: this.drop.snapshot() });
    });
    this.drop.on("notify", (notice) => this.emit("notify", { ...notice, tab: "profile" }));
    // The stream does not clear the session itself; a regular request decides.
    this.liveEvents.on("unauthorized", () => void this.checkAccount(true));
    this.accessToken = await this.loadString("access_token");
    this.state.sessionAvailable = this.accessToken !== null;
    this.state.settings = await this.loadSettings();
    await this.loadUpdateNews();
    await this.gameHistory.load();
    await this.gameSessions.load();
    this.updateGame({ sessions: this.gameSessions.snapshot() });
    if (process.platform === "win32") void discoverInstalledGames().then((installedGames) => this.updateGame({ installedGames })).catch(() => {});
    await this.loadSyncState();
    await this.notices.load();
    this.remoteStored = await this.remoteConfigStore.load();
    await this.protocolHistory.load();
    this.state.announcements = this.announcements();
    await this.telemetry.setEnabled(telemetryAllowed(this.state.settings)).catch((error: unknown) => {
      this.addLog(`Статистика подключений: ${messageOf(error)}`);
    });
    const recoveredKillSwitch = (!usesService || serviceReady) && await this.killSwitch.recover();
    if (recoveredKillSwitch && !this.state.settings.killSwitch) {
      await this.killSwitch.disable();
    } else if (recoveredKillSwitch) {
      this.addLog("Kill Switch: восстановлена защита после предыдущего завершения приложения");
      this.patch({ status: "error", statusDetail: this.uiText("Kill Switch защищает трафик после сбоя. Подключите VPN или нажмите Отключить, чтобы снять блокировку.", "Kill Switch is protecting traffic after a failure. Connect the VPN or choose Disconnect to unblock traffic.") });
    }
    this.startKillSwitchHealthMonitor();
    this.tunnelHealthTimer = setInterval(() => this.monitorTunnel(), 2_500);
    this.gameMonitor = setInterval(() => {
      if (!this.guestConnection.active && this.state.status === "connected" && this.state.settings.gameEnabled) {
        void this.measureGameRoutes().catch(() => {});
      }
    }, 60_000);
    this.profile = await this.loadProfile();
    if (this.profile) {
      await this.migrateGamePreference(this.profile);
      // Keep the Game switch reachable during an API outage so the user can
      // disable it and connect with the ordinary cached profile. Connecting
      // with Game still requires a fresh server-side profile below.
      const cachedGame = this.profile.game;
      this.updateGame({ available: cachedGame?.enabled === true && this.state.sessionAvailable
        && (!this.profile.subscriptionExpiresAt || Date.parse(this.profile.subscriptionExpiresAt) > Date.now()),
        nodes: (cachedGame?.nodes ?? []).map(({ nodeId, name, countryCode, state }) => ({ nodeId, name, countryCode, state })),
        routes: (cachedGame?.servers ?? []).map((server) => ({ id: server.id, name: server.name, countryCode: server.countryCode, ...(server.nodeId ? { nodeId: server.nodeId } : {}) })),
      });
      this.state.servers = this.profile.servers;
      this.state.selectedSubscriptionId = this.profile.subscriptionId;
      this.state.selectedServerId = await this.loadString("selected_server")
        ?? this.bestServer(this.profile.servers)?.id
        ?? null;
    }
    this.applyLoginItemSettings();
    this.state.elevated = await elevation;
    if (!serviceReady && this.state.elevated === false) {
      this.addLog("Права: приложение запущено без прав администратора");
      this.state.statusDetail = this.networkPermissionError();
    } else if (usesService && !serviceReady) {
      this.state.statusDetail = NETWORK_SERVICE_UNAVAILABLE;
    }
    this.state.busy = false;
    this.emitChanged();
    // Before the first connection: a core left from a crash holds the adapter
    // and ports, and another VPN is shown up front.
    const leftovers = this.stopLeftoverCores();
    void this.reconcileFavorites();
    // Before any tunnel: protocol advice describes the user's own operator.
    void this.refreshRemoteConfig();
    void this.endpointsStore.refresh().then(() => this.routingAssets.refresh());
    this.backgroundTimer = setInterval(() => void this.backgroundTick(), BACKGROUND_TICK_MS);
    this.homeTimer = setInterval(() => this.checkHomeSoon(), HOME_TICK_MS);
    this.maintenanceTimer = setInterval(() => void this.checkMaintenance(), MAINTENANCE_CHECK_MS);
    this.presenceKeepalive = setInterval(() => this.reportPresenceSoon(), PRESENCE_REFRESH_MS);
    this.startLiveEvents();
    const refreshStartupAccount = async (showBusy: boolean): Promise<void> => {
      if (!this.accessToken) return;
      try {
        await this.refreshAccount(showBusy);
      } catch (error) {
        this.addLog(`Синхронизация аккаунта: ${messageOf(error)}`);
      }
      this.refreshHomeRoadSoon();
    };
    const hasCachedProfile = this.hasReusableProfile();
    if (!hasCachedProfile) await refreshStartupAccount(true);
    await leftovers;
    if (this.profile && this.state.settings.autoConnectOnLaunch) {
      void this.connect("auto_connect").catch((error: unknown) => {
        this.addLog(`Автоподключение: ${messageOf(error)}`);
      }).finally(() => {
        if (hasCachedProfile) void refreshStartupAccount(false);
      });
    } else {
      if (hasCachedProfile) void refreshStartupAccount(false);
      if (this.profile) void this.pingServers();
    }
    void this.updater?.check(true);
    this.updater?.startPeriodicChecks();
  }

  /** One system notification per new version; the home screen keeps showing the banner. */
  private announceUpdate(version: string): void {
    if (this.announcedUpdateVersion === version) return;
    this.announcedUpdateVersion = version;
    const copy = nativeMessages(this.uiLocale()).update;
    this.emit("notify", {
      title: copy.notificationTitle(version),
      body: releaseSummary(this.state.update.releaseNotes) || copy.notificationBody,
      tab: "home",
    });
  }

  snapshot(): AppSnapshot {
    const installed = this.xray.serviceRoutes?.selectableMainIds;
    const hotSwitchServerIds = this.state.status === "connected" && installed?.length && this.xray.isRunning()
      ? installed.filter((id) => this.canManualHotSwitch(id)) : [];
    const hotSwitch = this.state.status === "connected" && this.xray.serviceRoutes?.mainSelectionCertain === false
      ? { phase: "uncertain" as const, targetServerId: this.state.hotSwitch?.targetServerId ?? this.state.selectedServerId ?? "",
        message: this.uiText("Не удалось подтвердить маршрут. Переподключитесь или повторите выбор.", "Could not confirm the route. Reconnect or try selecting it again.") } : this.state.hotSwitch;
    const snapshot = structuredClone({ ...this.state, ...(hotSwitch ? { hotSwitch } : {}), hotSwitchServerIds });
    if (hotSwitchServerIds.length && this.tunnelPings.hasResults) {
      this.tunnelPings.fill(snapshot.serverLatencies, hotSwitchServerIds, this.xray.serviceRoutes?.authentication, this.protocolHistory.networkKey());
    }
    for (const server of snapshot.servers) delete server.trustTunnel;
    return snapshot;
  }

  async beginLogin(): Promise<LoginChallenge> {
    if (this.guestConnection.active) throw new Error(this.uiText("Завершите гостевой режим перед входом в аккаунт.", "End guest mode before signing in."));
    if (this.state.busy) throw new Error(this.uiText("Дождитесь завершения текущей операции", "Wait for the current operation to finish."));
    let generation = this.loginGeneration;
    this.patch({ busy: true, statusDetail: null });
    try {
      const accountHint = await this.loadString("account_hint");
      const challenge = await this.api.createChallenge({
        accountActivationSupported: true,
        numberMatchSupported: true,
        ...(isAccountHint(accountHint) ? { accountHint } : {}),
        ...this.deviceRegistration(),
      });
      if (generation !== this.loginGeneration) throw new Error(this.uiText("Вход отменён", "Sign-in cancelled."));
      generation = ++this.loginGeneration;
      void this.pollLogin(challenge, generation);
      const verificationUri = challenge.activationUriComplete ?? challenge.verificationUriComplete;
      if (!verificationUri) throw new Error(this.uiText("Сервер не вернул ссылку авторизации", "The server did not return a sign-in link."));
      const telegramUri = challenge.telegramUriComplete;
      return {
        verificationUri,
        verificationCode: challenge.activationCode ?? challenge.verificationCode ?? null,
        expiresAt: challenge.expiresAt,
        matchNumber: matchNumber(challenge.matchNumber),
        telegramUri: typeof telegramUri === "string" && isTelegramLink(telegramUri) ? telegramUri : null,
        approvalRequested: challenge.approvalRequested === true,
      };
    } finally {
      if (generation === this.loginGeneration) this.patch({ busy: false });
    }
  }

  /** This computer's key and description, sent when it signs in. */
  private deviceRegistration() {
    return {
      publicKeySpki: this.identity.publicKeySpkiBase64Url(),
      deviceLabel: "Levik VPN for Windows",
      deviceModel: `${platform()} ${process.arch}`.slice(0, 128),
      deviceOs: `Windows ${release()}`.slice(0, 128),
      appVersion: app.getVersion(),
      requestSigningAlgorithm: "RS256",
      profileEncryptionAlgorithm: "RSA-OAEP+A256GCM",
    };
  }

  /** Signs in with the code a signed-in device shows next to its QR; a computer has no camera to scan it. */
  async signInWithPairingCode(code: string): Promise<void> {
    if (this.guestConnection.active) throw new Error(this.uiText("Завершите гостевой режим перед входом в аккаунт.", "End guest mode before signing in."));
    if (this.accessToken) throw new Error(this.uiText("Этот компьютер уже вошёл в аккаунт", "This computer is already signed in."));
    if (this.state.busy) throw new Error(this.uiText("Дождитесь завершения текущей операции", "Wait for the current operation to finish."));
    const pairingCode = normalizePairingCode(code);
    // A QR sign-in waiting on screen is replaced by this one.
    const generation = ++this.loginGeneration;
    this.patch({ busy: true, statusDetail: null, loginPending: false });
    try {
      const response = await this.api.claimDevicePairing({ pairingCode, ...this.deviceRegistration() });
      if (response.state !== "authenticated" || typeof response.accessToken !== "string") {
        throw new Error(this.uiText("Сервер не подтвердил вход", "The server did not confirm sign-in."));
      }
      if (generation !== this.loginGeneration) throw new Error(this.uiText("Вход отменён", "Sign-in cancelled."));
      await this.completeSignIn(response.accessToken, null, generation);
    } finally {
      if (generation === this.loginGeneration) this.patch({ busy: false });
    }
  }

  async createDevicePairing(): Promise<DevicePairing> {
    const response = await this.withSession((token) => this.api.devicePairings(token, { op: "create" }));
    return parseDevicePairing(response.pairing);
  }

  async devicePairingStatus(id: string): Promise<DevicePairingStatus> {
    const status = parseDevicePairingStatus(await this.withSession((token) => this.api.devicePairings(token, { op: "status", id })));
    if (status.state === "connected") this.refreshRemoteIfWatched();
    return status;
  }

  async cancelDevicePairing(id: string): Promise<void> {
    await this.withSession((token) => this.api.devicePairings(token, { op: "cancel", id }));
  }

  cancelLogin(): void {
    this.loginGeneration += 1;
    this.patch({ busy: false, statusDetail: null, loginPending: false });
  }

  async logout(): Promise<void> {
    this.loginGeneration += 1;
    this.homePolicy.stopped();
    await this.stopConnection("user", "user");
    const token = this.accessToken;
    if (token) {
      await this.withdrawPresence();
      try {
        await this.api.logout(token);
      } catch (error) {
        this.addLog(`Выход на сервере: ${messageOf(error)}`);
      }
    }
    await this.clearLocalSession(null);
  }

  private accessRequest = 0;
  private refreshOnReturn = false;
  private refreshIpOnReturn = false;

  async refreshAccount(showBusy = true): Promise<void> {
    if (this.guestConnection.active) return;
    const token = this.accessToken;
    if (!showBusy && this.state.busy) return;
    const request = ++this.accessRequest;
    const current = () => this.accessRequest === request && !this.guestConnection.active && this.accessToken === token;
    const canUseCache = this.hasReusableProfile();
    if (showBusy) this.patch({ busy: true, ...(!canUseCache ? { accessCheck: "loading" } : {}) });
    let loaded = false;
    try {
      const response = await this.withSession((token) => this.api.account(token));
      if (!current()) return;
      const account = mapAccount(response);
      const subscriptionId = preferredSubscription(account.subscriptions, this.state.selectedSubscriptionId);
      loaded = true;
      if (!showBusy && ["connecting", "reconnecting", "disconnecting"].includes(this.state.status)) {
        this.patch({ account });
        return;
      }
      const selected = account.subscriptions.find((item) => item.uuid === subscriptionId);
      const loadProfile = selected?.status.toLowerCase() === "active" && (!selected.expireAt || Date.parse(selected.expireAt) > Date.now());
      this.patch({ account, selectedSubscriptionId: subscriptionId, accessCheck: loadProfile && (!canUseCache ||
        subscriptionId !== this.state.selectedSubscriptionId) ? "loading" : "ready",
        ...(this.state.status === "disconnected" && this.state.accessCheck === "loading" ? { statusDetail: null } : {}) });
      this.lastAccountCheckAt = Date.now();
      void this.syncSettingsNow();
      void this.checkExpiry();
      if (subscriptionId && loadProfile) await this.loadTunnelProfile(subscriptionId, !showBusy);
      if (current()) this.patch({ accessCheck: "ready" });
    } catch (error) {
      if (current()) this.patch({ accessCheck: this.hasReusableProfile() ? "ready" : !loaded ? "accountError"
        : error instanceof MobileApiError && error.code === "device_limit_reached" ? "deviceLimit" : "profileError" });
      throw error;
    } finally {
      if (showBusy && request === this.accessRequest && !this.guestConnection.active
        && (this.accessToken === token || !this.accessToken)) this.patch({ busy: false });
    }
  }

  async selectSubscription(subscriptionId: string): Promise<void> {
    if (this.guestConnection.active) throw new Error(this.uiText("Сначала завершите гостевой режим.", "End guest mode first."));
    if (this.routeProbeAbort) this.cancelRouteProbes();
    if (!this.state.account?.subscriptions.some((item) => item.uuid === subscriptionId)) {
      throw new Error(this.uiText("Подписка не найдена", "Subscription not found."));
    }
    const reconnect = this.connectionRequested();
    const generation = this.connectionGeneration + (reconnect ? 1 : 0);
    if (reconnect) await this.stopTunnelForReplacement();
    if (generation !== this.connectionGeneration) return;
    ++this.accessRequest;
    this.patch({ selectedSubscriptionId: subscriptionId, busy: true, accessCheck: "loading" });
    try {
      await this.loadTunnelProfile(subscriptionId);
      this.patch({ accessCheck: "ready" });
      if (reconnect && generation === this.connectionGeneration) await this.requestConnection("auto_connect", {});
    } catch (error) {
      this.patch({ accessCheck: this.hasReusableProfile() ? "ready" :
        error instanceof MobileApiError && error.code === "device_limit_reached" ? "deviceLimit" : "profileError" });
      if (reconnect && generation === this.connectionGeneration) this.patch({ status: "error", statusDetail: messageOf(error), sessionStartedAt: null });
      throw error;
    } finally {
      this.patch({ busy: false });
    }
  }

  async selectServer(serverId: string): Promise<void> {
    if (this.guestConnection.active) throw new Error(this.uiText("Сначала завершите гостевой режим.", "End guest mode first."));
    const server = this.state.servers.find((item) => item.id === serverId);
    if (!server) throw new Error(this.uiText("Сервер не найден", "Server not found."));
    this.assertProtocolAllowed(server);
    if (this.routeProbeAbort) this.cancelRouteProbes();
    if (!this.climbingLadder) this.smartLadder.reset();
    const previousServerId = this.state.status === "connected" ? this.state.selectedServerId : null;
    const reconnect = this.connectionRequested();
    const generation = this.connectionGeneration + (reconnect ? 1 : 0);
    if (reconnect) await this.stopTunnelForReplacement();
    if (generation !== this.connectionGeneration) return;
    try {
      this.state.selectedServerId = serverId;
      await this.persistSelectedServer(serverId);
      this.emitChanged();
      if (reconnect && generation === this.connectionGeneration) await this.requestConnection("auto_connect", { previousServerId });
    } catch (error) {
      if (reconnect && generation === this.connectionGeneration) this.patch({ status: "error", statusDetail: messageOf(error), sessionStartedAt: null });
      throw error;
    }
  }

  /** The user picked a server in the list: Smart Auto stops choosing for them. */
  async chooseServer(serverId: string): Promise<void> {
    if (serverId === EXTERNAL_AUTO_ID || this.state.selectedServerId === EXTERNAL_AUTO_ID) {
      if (this.state.settings.automaticServer) await this.updateSettings({ automaticServer: false });
      return this.selectServer(serverId);
    }
    if (this.guestConnection.active) throw new Error(this.uiText("Сначала завершите гостевой режим.", "End guest mode first."));
    const server = this.state.servers.find((item) => item.id === serverId);
    if (!server) throw new Error(this.uiText("Сервер не найден", "Server not found."));
    this.assertProtocolAllowed(server);
    const replacing = this.manualSwitchPending !== null;
    const intent = ++this.manualSwitchIntent;
    this.manualSwitchPending = intent;
    this.cancelRouteProbes();
    try {
      if (this.state.settings.automaticServer) await this.updateSettings({ automaticServer: false });
      if (intent === this.manualSwitchIntent) await this.chooseManualServer(serverId, intent, replacing);
    } finally {
      if (this.manualSwitchPending === intent) this.manualSwitchPending = null;
    }
  }

  /** The user picked a country: its best server, chosen by hand from then on. */
  async chooseCountry(countryCode: string): Promise<void> {
    if (this.guestConnection.active) throw new Error(this.uiText("Сначала завершите гостевой режим.", "End guest mode first."));
    if (!countryServers(this.state.servers, countryCode).length) throw new Error(this.uiText("Страна не найдена", "Country not found."));
    const replacing = this.manualSwitchPending !== null;
    const intent = ++this.manualSwitchIntent;
    this.manualSwitchPending = intent;
    this.cancelRouteProbes();
    try {
      if (this.state.settings.automaticServer) await this.updateSettings({ automaticServer: false });
      if (intent !== this.manualSwitchIntent) return;
      const servers = countryServers(this.state.servers, countryCode);
      const selected = servers.find((server) => server.id === this.state.selectedServerId);
      if (!selected && servers.some((server) => this.state.serverLatencies[server.id] === undefined)) await this.pingServers();
      if (intent !== this.manualSwitchIntent) return;
      const best = selected ?? this.bestServer(countryServers(this.state.servers, countryCode));
      if (best) await this.chooseManualServer(best.id, intent, replacing);
    } finally {
      if (this.manualSwitchPending === intent) this.manualSwitchPending = null;
    }
  }

  /** Manual routing shares the running owner's queue; recovery keeps selectServer's full replacement path. */
  private async chooseManualServer(serverId: string, intent: number, replacing: boolean): Promise<void> {
    const server = this.state.servers.find((item) => item.id === serverId);
    if (!server) throw new Error(this.uiText("Сервер не найден", "Server not found."));
    this.assertProtocolAllowed(server);
    if (!this.climbingLadder) this.smartLadder.reset();
    const routes = this.xray.serviceRoutes;
    const connected = this.state.status === "connected" && this.xray.isRunning();
    if (serverId === this.state.selectedServerId && !replacing && routes?.mainSelectionCertain !== false
      && (!connected || this.canManualHotSwitch(serverId) && routes?.mainServerId === serverId)) {
      this.patch({ hotSwitch: null });
      return;
    }
    if (!connected || !this.canManualHotSwitch(serverId)) {
      this.patch({ hotSwitch: null });
      await this.selectServer(serverId);
      return;
    }
    const generation = this.connectionGeneration;
    const profile = this.profile, config = this.lastConfig;
    const current = (): boolean => intent === this.manualSwitchIntent && generation === this.connectionGeneration
      && this.profile === profile && this.lastConfig === config
      && this.state.status === "connected" && this.xray.isRunning();
    this.patch({ hotSwitch: { phase: "preparing", targetServerId: serverId,
      message: this.uiText(`Проверяем ${server.name}. Текущее подключение продолжает работать.`, `Checking ${server.name}. Your current connection stays active.`) } });
    const result = await selectMain(routes, serverId);
    if (!current()) return;
    if (result.status === "applied") {
      rememberAutomaticMain(this.lastConfig, result.serverId, false);
      this.state.selectedServerId = result.serverId;
      void this.pingInstalledRoutes();
      this.patch({ statusDetail: this.connectedDetail(server), hotSwitch: { phase: "applied", targetServerId: result.serverId,
        message: this.uiText(`Новые соединения — через ${server.name}. Ранее открытые могут сохранять прежний выход.`, `New connections use ${server.name}. Existing connections may keep their previous exit.`) } });
      try { await this.persistSelectedServer(result.serverId); }
      catch {
        if (current()) this.patch({ hotSwitch: { phase: "applied", targetServerId: result.serverId,
          message: this.uiText("Сервер переключён, но сохранить выбор не удалось. После перезапуска он может измениться.", "The server changed, but the selection could not be saved. The server may change after restarting.") } });
      }
      return;
    }
    if (result.status === "cancelled") { this.patch({ hotSwitch: null }); return; }
    const uncertain = result.status === "uncertain" || routes.mainSelectionCertain === false;
    const message = uncertain ? this.uiText("Не удалось подтвердить маршрут. Переподключитесь или повторите выбор.", "Could not confirm the route. Reconnect or try selecting it again.")
      : result.status === "unsupported" ? this.uiText("Этот переход требует переподключения. Текущее соединение сохранено.", "This switch requires reconnecting. Your current connection stays active.")
        : this.uiText("Не удалось сменить сервер. Предыдущее подключение сохранено.", "Could not switch servers. Your previous connection is still active.");
    this.patch({ hotSwitch: { phase: uncertain ? "uncertain" : "failed", targetServerId: serverId, message },
      ...(uncertain ? { statusDetail: this.uiText("VPN работает, но текущий маршрут не подтверждён.", "The VPN is active, but the current route is unconfirmed.") } : {}) });
    throw new Error(message);
  }

  /**
   * «Автоматически» in the server list, docs/app-platform.md "Smart Auto":
   * Smart Auto picks the server now and on every connection.
   */
  async selectAutomatic(): Promise<void> {
    if (this.guestConnection.active) throw new Error(this.uiText("Сначала завершите гостевой режим.", "End guest mode first."));
    this.manualSwitchIntent += 1;
    this.manualSwitchPending = null;
    this.patch({ hotSwitch: null });
    if (!this.state.settings.automaticServer) await this.updateSettings({ automaticServer: true });
    if (this.xray.isRunning() && this.xray.serviceRoutes?.automaticAvailable) {
      await this.refreshLiveLoad(15_000);
      await this.xray.serviceRoutes.refreshAutomatic();
      return;
    }
    await Promise.all([this.refreshLiveLoad(), this.pingServers()]);
    const best = this.bestServer(this.state.servers, !this.xray.isRunning());
    if (best && best.id !== this.state.selectedServerId) await this.selectServer(best.id);
  }

  /**
   * The best server of a country, docs/app-platform.md "Server list". A server
   * of the country that is already selected stays.
   */
  async selectCountry(countryCode: string): Promise<void> {
    if (this.guestConnection.active) throw new Error(this.uiText("Сначала завершите гостевой режим.", "End guest mode first."));
    const servers = countryServers(this.state.servers, countryCode);
    if (!servers.length) throw new Error(this.uiText("Страна не найдена", "Country not found."));
    if (servers.some((server) => server.id === this.state.selectedServerId)) return;
    if (servers.some((server) => this.state.serverLatencies[server.id] === undefined)) await this.pingServers();
    const best = this.bestServer(countryServers(this.state.servers, countryCode));
    if (best) await this.selectServer(best.id);
  }

  private networkPermissionError(): string | null {
    if (this.state.networkService) return this.state.networkService === "ready" ? null : NETWORK_SERVICE_UNAVAILABLE;
    return this.state.elevated === false ? NOT_ELEVATED_MESSAGE : null;
  }

  private async checkNetworkService(): Promise<boolean> {
    const { exitCode, serviceState } = await runNetworkService("check");
    this.diskLog?.write(exitCode === 0
      ? "Levik VPN network service ready"
      : `Levik VPN network service unavailable (code ${exitCode}) ${serviceState ?? "unknown"}`);
    return exitCode === 0;
  }

  private async networkPermission(): Promise<string | null> {
    if (this.state.networkService === "unavailable" && await this.checkNetworkService()) {
      this.patch({ networkService: "ready", statusDetail: null });
    }
    return this.networkPermissionError();
  }

  async connectGuest(raw: string): Promise<void> {
    const invitation = parseGuestInvitation(raw);
    await this.tunnelOperation;
    if (this.guestConnection.active) throw new Error("Сначала завершите текущее гостевое подключение.");
    if (this.state.busy || this.connectionRequested()) throw new Error("Сначала отключите текущее VPN-подключение, затем подключитесь через телефон.");
    const permission = await this.networkPermission();
    if (permission) throw new Error(permission);
    if (this.state.homeRoad?.enabled) throw new Error("Сначала выключите «Дорогу домой», чтобы получать интернет от телефона.");
    this.clearPause();
    this.cancelLogin();
    this.cancelRouteProbes();
    this.cancelTunnelRecovery();
    this.lastConfig = null;
    this.lastTrustTunnel = undefined;
    this.lastTuic = undefined;
    this.resetTrafficStats();
    this.liveEvents?.stop();
    void this.withdrawPresence().catch(() => {});
    return this.guestConnection.connect(invitation);
  }

  async disconnectGuest(): Promise<void> {
    if (!this.guestConnection.active) return;
    await this.guestConnection.disconnect();
    this.startLiveEvents();
    this.reportPresenceSoon(true);
  }

  private hasReusableProfile(): boolean {
    const profile = this.profile;
    return profile !== null && profile.subscriptionId === this.state.selectedSubscriptionId
      && (!profile.subscriptionExpiresAt || Date.parse(profile.subscriptionExpiresAt) > Date.now());
  }

  connect(trigger: SessionTrigger = "user"): Promise<void> {
    return this.requestConnection(trigger);
  }

  private async requestConnection(trigger: SessionTrigger, replacement?: TunnelReplacement): Promise<void> {
    if (this.state.pauseUntil || this.pauseDisconnect) {
      if (trigger !== "user") return;
      const disconnecting = this.pauseDisconnect;
      this.clearPause();
      await disconnecting;
    }
    if (this.guestConnection.active) return trigger === "user" ? this.guestConnection.retry() : undefined;
    if (this.xray.isRunning() || this.state.status === "connecting") return;
    if (this.reconnectTimer && !replacement) {
      this.cancelTunnelRecovery();
      replacement = {};
    }
    const intent = ++this.connectionIntent;
    const permission = await this.networkPermission();
    if (intent !== this.connectionIntent || this.guestConnection.active) return;
    if (permission) {
      this.patch({ statusDetail: permission });
      throw new Error(permission);
    }
    // Connecting by hand at home: the VPN stays on until the next arrival.
    if (trigger === "user" && this.homePolicy.asleep) this.homePolicy.resumedByUser();
    const generation = this.connectionGeneration;
    const cached = this.hasReusableProfile();
    // Game relay authorization is periodically validated by the server.
    const validateGame = this.state.settings.gameEnabled && Date.now() - this.gameValidatedAt > 5 * 60_000;
    // Profile refresh can invalidate the session. Keep it outside the serialized core lifecycle.
    if (!cached || validateGame) {
      const subscriptionId = this.state.selectedSubscriptionId;
      if (!subscriptionId) throw new Error(this.uiText("Выберите активную подписку", "Choose an active subscription."));
      await this.loadTunnelProfile(subscriptionId);
      if (intent !== this.connectionIntent || this.guestConnection.active) return;
      if (!this.hasReusableProfile()) throw new Error(this.uiText("Нет действующего профиля VPN", "There is no valid VPN profile."));
    }
    // «Только Game» carries nothing but the chosen games' matches: never start it as a VPN.
    if (this.profile?.gameOnly && !this.state.settings.gameEnabled) {
      this.patch({ statusDetail: GAME_ONLY_MESSAGE });
      throw new Error(GAME_ONLY_MESSAGE);
    }
    if (!this.state.settings.automaticServer && this.state.selectedServerId === EXTERNAL_AUTO_ID && !await this.selectExternalRoute()) return;
    const newAutomaticSession = this.state.settings.automaticServer && !replacement && !this.telemetry.active;
    const stalePings = !hasMeasuredLatency(this.state.serverLatencies) || Date.now() - this.latenciesMeasuredAt > LATENCY_FRESH_MS;
    // Warm connections use existing measurements; a running core can recheck its routes itself.
    if (!cached && this.state.settings.automaticServer && (newAutomaticSession || stalePings)) {
      await Promise.all([
        newAutomaticSession ? this.refreshLiveLoad(15_000) : Promise.resolve(),
        stalePings ? this.pingServers() : Promise.resolve(),
      ]);
    }
    if (intent !== this.connectionIntent) return;
    const selected = this.selectedServer();
    if (newAutomaticSession || this.state.settings.automaticServer && selected && this.isProtocolDisabled(selected)) {
      if (newAutomaticSession && !cached && !await this.refreshRouteMeasurements()) return;
      await this.followBestServer(this.state.servers, newAutomaticSession);
    }
    if (intent !== this.connectionIntent) return;
    if (!this.telemetry.active) {
      // Ask for the network before Kill Switch changes the route. A late answer can label this session.
      void this.telemetry.prepareNetwork();
      this.telemetry.begin(trigger, sessionSettings(this.state.settings));
      this.nextAttemptCause = replacement ? "server_switch" : "initial";
    }
    return this.runTunnelOperation(() => this.connectTunnel(generation, new Set(), replacement));
  }

  private async connectTunnel(generation: number, failed: Set<string>, replacement?: TunnelReplacement): Promise<void> {
    if (this.guestConnection.active) return;
    if (generation !== this.connectionGeneration || this.xray.isRunning()) return;
    const server = this.selectedServer();
    if (!server || !this.profile) throw new Error(this.uiText("Выберите VPN-сервер", "Choose a VPN server."));
    // A replacement or retry inherits the existing fail-closed boundary.
    // Only a fresh connection may release protection on startup failure.
    const retainProtectionOnFailure = this.state.settings.killSwitch && this.killSwitch.isActive();
    this.resetTrafficStats();
    this.patch({ status: "connecting", statusDetail: this.uiText(`Подключение через ${server.name}…`, `Connecting through ${server.name}…`), busy: true, downloadBytes: 0, uploadBytes: 0 });
    const progress = this.recordAttempt(server, this.nextAttemptCause);
    this.nextAttemptCause = "reconnect";
    let verifyFailed = false;
    try {
      if (this.state.settings.killSwitch) await this.killSwitch.enable();
      if (this.state.settings.preventDnsLeaks) await this.dnsLeakProtection.enable();
      progress.reach("profile", "config_invalid");
      this.gamePassword = randomBytes(24).toString("hex");
      const config = this.buildAllowedTunnelConfig(this.serviceProfileFor(server), server);
      this.lastConfig = config;
      this.lastTuic = server.tuic;
      this.lastTrustTunnel = server.trustTunnel;
      progress.reach("core", "core_start_failed");
      await this.startXray(config, generation);
      this.recordNetwork();
      progress.reach("verify", "timeout");
      try {
        await this.verifyTunnelReadiness(generation, (codes) => progress.reach("verify", codes[0] ?? "other"));
      } catch (error) {
        // A core that failed on this computer fails on any server.
        verifyFailed = !(error instanceof CoreStartError);
        throw error;
      }
      this.assertCurrentConnection(generation);
      this.assertTunnelProtocols(config);
      this.tunnelHealthFailures = 0;
      this.failedServerIds.clear();
      this.reconnectAttempts = 0;
      this.patch({
        status: "connected",
        statusDetail: this.connectedDetail(server),
        sessionStartedAt: Date.now(),
      });
      // The tunnel works, so whatever else is running does not block it.
      this.clearConflicts();
      this.recordConnected();
    } catch (error) {
      this.lastConfig = null;
      this.lastTrustTunnel = undefined;
      this.lastTuic = undefined;
      let failure: unknown = error;
      try {
        await this.xray.stop();
        if (!retainProtectionOnFailure) await this.releaseProtection();
      } catch (cleanupError) {
        // Keep the original stage for diagnostics without logging raw startup errors.
        this.addLog(`Ошибка подключения до остановки туннеля: ${progress.code}`);
        failure = cleanupError;
      }
      if (generation === this.connectionGeneration) {
        progress.fail();
        failed.add(server.id);
        const next = verifyFailed && failure === error ? await this.automaticConnectFallback(server, failed) : null;
        if (next) {
          this.addLog(`Smart Auto: ${server.name} не передаёт трафик; пробуем ${next.name}`);
          this.nextAttemptCause = "failover";
          return this.connectTunnel(generation, failed, replacement);
        }
        if (generation !== this.connectionGeneration) return;
        // A full replacement has already taken down a working tunnel. Preserve
        // the connection request even if startup failed before a config existed.
        if (replacement && this.state.settings.autoReconnect && this.hasReusableProfile()) {
          this.recoveryReason = "probe";
          this.rollbackServerId = replacement.previousServerId ?? null;
          this.beginTunnelRecovery(this.uiText("Не удалось применить изменения. Восстанавливаем VPN…",
            "Could not apply changes. Restoring VPN…"), "server_switch");
          throw failure;
        }
        this.patch({ status: "error", statusDetail: messageOf(failure), sessionStartedAt: null }, failure);
        void this.telemetry.finish("error", progress.code);
        // Only a core that could not start on this computer can be blamed on other apps;
        // outside the tunnel lock, since the scan takes a second or two of PowerShell.
        if (failure instanceof CoreStartError) void this.explainFailureByConflicts(generation, failure);
        throw failure;
      }
      // A server switch or a disconnect replaced this attempt and reports its own outcome.
      if (failure !== error) this.addLog(`Остановка туннеля: ${messageOf(failure)}`);
    } finally {
      this.patch({ busy: false });
    }
  }

  /**
   * An automatic connection whose server does not carry traffic tries the next
   * best one, a few at most, instead of stopping at an error the user can only
   * answer by picking a server. The failure counts against the server's
   * protocol on this network, so the next connection does not start there.
   * Without a network of its own the computer is offline, not the server.
   */
  private async automaticConnectFallback(server: TunnelServer, failed: ReadonlySet<string>): Promise<TunnelServer | null> {
    if (!this.state.settings.automaticServer || failed.size >= MAX_AUTOMATIC_CONNECT_SERVERS) return null;
    const network = this.protocolHistory.networkKey();
    if (!network) return null;
    const node = nodeIdForServer(server) ?? server.id;
    await this.protocolHistory.update((history) => recordFailure(history, network, protocolOf(server), node, Date.now(), server.id));
    const next = this.bestServer(this.state.servers.filter((item) => !failed.has(item.id)));
    if (!next) return null;
    this.state.selectedServerId = next.id;
    await this.persistSelectedServer(next.id);
    this.emitChanged();
    return next;
  }

  async pauseVpn(minutes: 15 | 60): Promise<void> {
    if (this.guestConnection.active || this.state.status !== "connected" || this.state.pauseUntil) {
      throw new Error(this.uiText("Пауза доступна для активного VPN-подключения.", "Connect the VPN before pausing it."));
    }
    const until = Date.now() + minutes * 60_000;
    this.patch({ pauseUntil: until });
    this.cancelRouteProbes();
    this.smartLadder.reset();
    const disconnecting = this.stopConnection("user", "pause");
    this.pauseDisconnect = disconnecting;
    try {
      await disconnecting;
    } catch (error) {
      if (this.state.pauseUntil === until) this.clearPause();
      throw error;
    } finally {
      if (this.pauseDisconnect === disconnecting) this.pauseDisconnect = null;
    }
    if (this.state.pauseUntil !== until) return;
    this.pauseTimer = setTimeout(() => {
      if (this.state.pauseUntil !== until) return;
      this.clearPause();
      void this.connect("auto_connect").catch((error: unknown) => {
        const message = messageOf(error);
        this.addLog(`Подключение после паузы: ${message}`);
        if (this.state.status === "disconnected") this.patch({ status: "error", statusDetail: message });
      });
    }, Math.max(0, until - Date.now()));
    this.pauseTimer.unref();
  }

  private clearPause(): void {
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    if (this.state.pauseUntil) this.patch({ pauseUntil: null });
  }

  disconnect(): Promise<void> {
    this.cancelDiagnosis();
    if (this.repairTarget) this.xray.serviceRoutes?.cancelManualSelection?.();
    this.clearPause();
    if (this.guestConnection.active) return this.disconnectGuest();
    this.cancelRouteProbes();
    this.smartLadder.reset();
    return this.stopConnection("user", "user");
  }

  private stopConnection(by: EndBy, code: string | null): Promise<void> {
    // Account expiry and background Home decisions never release a guest's boundary.
    if (this.guestConnection.active) return (by === "user" && code === "user") || (by === "system" && code === null)
      ? this.disconnectGuest() : Promise.resolve();
    this.cancelRouteProbes();
    void this.telemetry.finish(by, code);
    this.cancelTunnelRecovery();
    this.lastConfig = null;
    this.lastTrustTunnel = undefined;
    this.lastTuic = undefined;
    this.patch({ status: "disconnecting", statusDetail: this.uiText("Отключение…", "Disconnecting…") });
    return this.runTunnelOperation(async () => {
      try {
        await this.xray.stop();
        await this.releaseProtection();
        this.patch({ status: "disconnected", statusDetail: null, sessionStartedAt: null, busy: false });
      } catch (error) {
        this.patch({ status: "error", statusDetail: messageOf(error), sessionStartedAt: null, busy: false }, error);
        throw error;
      }
    });
  }

  private async releaseProtection(): Promise<void> {
    const results = await Promise.allSettled([
      this.dnsLeakProtection.disable(), this.killSwitch.disable({ tunnelStopped: true }),
    ]);
    for (const result of results) {
      if (result.status === "rejected") this.addLog(`Снятие защиты: ${messageOf(result.reason)}`);
    }
    const failure = results.find((result) => result.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
  }

  /** Settings changed here ("user") or by another device of the account ("sync"). */
  async updateSettings(patch: Partial<AppSettings>, origin: "user" | "sync" = "user"): Promise<void> {
    if (this.guestConnection.active) {
      if (origin === "sync") return;
      throw new Error(this.uiText("Завершите гостевой режим перед изменением настроек VPN.", "End guest mode to change your VPN settings."));
    }
    this.invalidateRouteMeasurements();
    const previous = this.state.settings;
    const next = validateSettings({ ...previous, ...patch });
    if (next.updateChannel !== previous.updateChannel && this.updater && !this.updater.canChangeChannel()) {
      throw new Error(this.uiText("Дождитесь завершения обновления.", "Wait for the current update to finish."));
    }
    if (next.gameEnabled && (patch.gameEnabled === true || patch.gameProtection === true || patch.gameIds || patch.gameProcesses || patch.gameRouteId)) {
      if (!this.profile?.game?.enabled || !this.state.game?.available) throw new Error("Game Squad недоступен для выбранной подписки");
      if (!gameProcesses(next).length) throw new Error(this.uiText("Сначала выберите игру", "Choose a game first."));
      if (next.gameRouteId && !this.profile.game.servers.some((server) => server.id === next.gameRouteId || server.nodeId === next.gameRouteId)) throw new Error(this.uiText("Игровой узел недоступен", "The game server is unavailable."));
      if (patch.gameRouteId && this.profile.game.nodes?.some((node) => node.nodeId === next.gameRouteId && node.state !== "enabled")) throw new Error("Игровой узел на обслуживании. Выберите другой выход.");
    }
    const gameRulesChanged = gameProcesses(previous).join("\0") !== gameProcesses(next).join("\0");
    const hotGameRules = previous.gameEnabled === true && next.gameEnabled === true && this.state.status === "connected" && !this.state.busy;
    let reconnect = this.connectionRequested() && (affectsTunnel(previous, next) || (gameRulesChanged && !hotGameRules));
    const generation = this.connectionGeneration;
    if (previous.automaticServer !== next.automaticServer && next.automaticServer) this.cancelManualSwitch();
    this.state.settings = next;
    if (previous.language !== next.language && this.state.status === "connected" && !this.state.hotSwitch) {
      this.state.statusDetail = this.connectedDetail(this.selectedServer());
    }
    if (previous.automaticServer !== next.automaticServer) {
      await this.xray.serviceRoutes?.setAutomaticEnabled?.(next.automaticServer);
      const installed = this.xray.serviceRoutes?.mainServerId;
      if (installed) rememberAutomaticMain(this.lastConfig, installed, next.automaticServer);
    }
    await this.secureStore.put("settings", Buffer.from(JSON.stringify(serializeSettings(next))));
    if (next.updateChannel !== previous.updateChannel) void this.updater?.checkNewChannel();
    if (next.autoInstallUpdates && !previous.autoInstallUpdates && next.updateChannel === previous.updateChannel) this.preloadUpdate();
    this.applyLoginItemSettings();
    this.emitChanged();
    if (origin === "user") await this.recordSyncedChanges(previous, next);
    if (previous.favoriteNodes !== next.favoriteNodes || previous.favoriteServerIds.join("\0") !== next.favoriteServerIds.join("\0")) {
      await this.reconcileFavorites();
    }
    if (previous.sharePresence !== next.sharePresence) this.reportPresenceSoon(true);
    if (telemetryAllowed(previous) !== telemetryAllowed(next)) await this.telemetry.setEnabled(telemetryAllowed(next));
    this.telemetry.record((session) => session.updateSettings(sessionSettings(next)));
    if (!previous.automaticServer && next.automaticServer) void this.pingServers();
    if (previous.killSwitch && !next.killSwitch) await this.killSwitch.disable();
    if (previous.preventDnsLeaks && !next.preventDnsLeaks) await this.dnsLeakProtection.disable();
    if (!reconnect && hotGameRules && gameRulesChanged && generation === this.connectionGeneration) {
      try { await this.xray.updateGameProcesses(next); }
      catch {
        this.updateGame({ message: "Ядро не применило новые игровые правила. Переподключаем VPN, чтобы добавить выбранные игры." });
        reconnect = true;
      }
    }
    if (!reconnect && hotGameRules && generation === this.connectionGeneration) {
      const preference = next.gameRouteId;
      this.xray.updateGameOptions({ protection: next.gameProtection !== false,
        preferredExitId: this.profile?.game?.servers.find((server) => server.id === preference)?.nodeId ?? preference ?? null,
        exitScope: gameExitScope(next) });
    }
    // Turning Game off on «Только Game» leaves nothing for the tunnel to carry.
    if (this.profile?.gameOnly && previous.gameEnabled && !next.gameEnabled && this.connectionRequested()
      && generation === this.connectionGeneration) {
      await this.disconnect();
      return;
    }
    if (reconnect && generation === this.connectionGeneration) {
      await this.stopTunnelForReplacement();
      if (generation + 1 === this.connectionGeneration) await this.requestConnection("auto_connect", {});
    }
  }

  async shutdown(reason: "quit" | "app_update" = "quit"): Promise<void> {
    this.clearPause();
    await this.pauseDisconnect?.catch(() => {});
    this.cancelRouteProbes();
    if (this.serviceRoutesRetry) clearTimeout(this.serviceRoutesRetry);
    this.serviceRoutesRetry = null;
    this.clearHeldRestart();
    this.loginGeneration += 1;
    const saved = this.telemetry.finish("system", reason === "app_update" ? "app_update" : null);
    await this.stopConnection("system", null);
    this.stopKillSwitchHealthMonitor();
    if (this.tunnelHealthTimer) clearInterval(this.tunnelHealthTimer);
    this.tunnelHealthTimer = null;
    if (this.gameMonitor) clearInterval(this.gameMonitor);
    this.gameMonitor = null;
    if (this.backgroundTimer) clearInterval(this.backgroundTimer);
    this.backgroundTimer = null;
    if (this.homeTimer) clearInterval(this.homeTimer);
    this.homeTimer = null;
    if (this.maintenanceTimer) clearInterval(this.maintenanceTimer);
    this.maintenanceTimer = null;
    this.stopPresence();
    this.liveEvents?.stop();
    await Promise.race([Promise.all([this.withdrawPresence(), this.drop?.stop()]), delay(2_000)]);
    // Unsent setting changes are kept on disk and sent after the next start.
    if (this.settingsPushTimer) clearTimeout(this.settingsPushTimer);
    this.settingsPushTimer = null;
    await this.homeRoad.stop();
    await saved;
    this.telemetry.dispose();
    await this.trafficHistory.flush().catch(() => {});
    await this.diskLog?.flush();
  }

  async pingServers(catalog = false): Promise<void> {
    // Inside the TUN a TCP connect can finish locally even when the server is down.
    if (this.tunnelCapturesPings()) {
      await Promise.all([this.refreshLiveLoad(), catalog && this.pingInstalledRoutes(true)]);
      return;
    }
    if (this.pingPromise) return this.pingPromise;
    const servers = this.state.servers;
    const profile = this.profile;
    const network = this.protocolHistory.networkKey();
    const active = () => this.profile === profile && this.state.servers === servers && !this.tunnelCapturesPings();
    const pending = (async () => {
      const disabled = this.disabledProtocols();
      const allowed = servers.filter((server) => !disabled.has(protocolOf(server)));
      const selected = this.state.selectedServerId;
      allowed.sort((a, b) => Number(b.id === selected) - Number(a.id === selected));
      const [latencies] = await Promise.all([measureServerLatencies(allowed, active, (id, value) => {
        if (!active() || network !== this.protocolHistory.networkKey()) return;
        const sameNetwork = network === this.endpointNetwork;
        if (!sameNetwork) this.endpointLatencies = {};
        this.endpointNetwork = network;
        this.endpointLatencies[id] = value;
        const server = servers.find((item) => item.id === id);
        const route = server && this.measuredRoute(server, Date.now());
        const ms = route?.medianMs != null ? Math.round(route.medianMs) : value;
        this.patch({ serverLatencies: { ...(sameNetwork ? this.state.serverLatencies : {}), [id]: ms } });
      }), this.refreshLiveLoad()]);
      if (!active() || network !== this.protocolHistory.networkKey()) return;
      this.endpointNetwork = network;
      this.endpointLatencies = latencies;
      this.latenciesMeasuredAt = Date.now();
      this.patch({ serverLatencies: this.displayedRouteLatencies(latencies) });
      await this.followBestServer(servers);
    })();
    this.pingPromise = pending;
    try { await pending; }
    finally { if (this.pingPromise === pending) this.pingPromise = null; }
  }

  private async pingInstalledRoutes(catalog = false): Promise<void> {
    const config = this.lastConfig;
    const routes = this.xray.serviceRoutes;
    const auth = routes?.authentication;
    const candidates = config && compiledServiceRoutes(config)?.automatic?.candidates;
    if (!auth || !candidates || this.guestConnection.active || this.state.status !== "connected") return;
    const selected = routes.mainServerId ?? this.state.selectedServerId;
    const network = this.protocolHistory.networkKey();
    await this.tunnelPings.refresh({
      auth, network, candidates: catalog ? candidates : candidates.filter(({ id }) => id === selected),
      eligible: (id) => this.lastConfig === config && this.xray.isRunning() && this.state.status === "connected"
        && routes.authentication === auth && network === this.protocolHistory.networkKey()
        && this.state.serverLatencies[id] == null && this.canManualHotSwitch(id),
      changed: () => this.emitChanged(),
    });
  }

  private tunnelCapturesPings(): boolean {
    return this.xray.isRunning() || this.state.status === "connecting";
  }

  async measureGameRoutes(forGameStart = false): Promise<void> {
    if (this.gameProbePromise) return this.gameProbePromise;
    const profile = this.profile;
    const game = this.state.game;
    const password = this.gamePassword;
    if (!profile?.game?.enabled || !game?.available || !password || !this.state.settings.gameEnabled || !this.xray.isRunning()) return;
    // A fallback route is kept until reconnect: re-selecting it could move a running match.
    if (this.xray.gameFallback) return;
    const servers = profile.game.servers;
    const generation = this.connectionGeneration;
    const abort = new AbortController();
    this.gameProbeAbort = abort;
    const current = (): boolean => !abort.signal.aborted && generation === this.connectionGeneration
      && profile.subscriptionId === this.profile?.subscriptionId && sameServers(servers, this.profile?.game?.servers ?? []);
    this.updateGame({ phase: "probing", message: null });
    this.gameProbePromise = (async () => {
      const quality: NonNullable<AppSnapshot["game"]>["quality"] = {};
      this.xray.refreshGameMeasurements();
      const measuredRoutes = this.xray.gameRouteQualities;
      servers.forEach((server, index) => {
        const measured = measuredRoutes[index];
        if (measured) quality[server.id] = measured;
      });
      if (!current()) return;
      const enabled = servers.filter((server) => !profile.game?.nodes?.some((node) => node.nodeId === server.nodeId && node.state !== "enabled"));
      const best = bestGameRoute(enabled, quality);
      const activeId = this.state.game?.activeRouteId;
      // Ordinary scans keep multipath's first exit. A newly observed game can select it
      // again only before UDP flows have pinned that process session's exit.
      const selectAtStart = forGameStart && (this.xray.gameRuntimeSnapshot?.activeFlowCount ?? 0) === 0;
      const pinnedId = selectAtStart ? null : activeId;
      const historyId = this.gameHistory.preferredExit(this.currentGameId);
      const selected = pinnedId ? servers.find((server) => server.id === pinnedId)
        : this.state.settings.gameRouteId ? enabled.find((server) => server.id === this.state.settings.gameRouteId || server.nodeId === this.state.settings.gameRouteId)
        : enabled.find((server) => server.nodeId === historyId && quality[server.id]?.latencyMs != null && (quality[server.id]?.lossPercent ?? 100) <= 25) ?? best;
      const measured = selected ? quality[selected.id] : null;
      const healthy = measured?.latencyMs !== null && measured?.latencyMs !== undefined && measured.lossPercent <= 25;
      if ((!activeId || selectAtStart) && selected && healthy) {
        await this.xray.selectGameRoute(servers.indexOf(selected));
        if (!current()) return;
      }
      this.updateGame({ quality, recommendedRouteId: best?.id ?? null,
        activeRouteId: pinnedId ?? (healthy ? selected?.id ?? null : null),
        phase: healthy ? "ready" : "degraded",
        message: healthy ? null : activeId
          ? "Игровой маршрут нестабилен. Завершите матч и переподключите VPN для повторного выбора."
          : "Рабочий UDP-маршрут не найден. Игровой трафик приостановлен; обычный VPN работает.",
      });
    })().catch(() => {
      if (current()) this.updateGame({ phase: "degraded", message: "Не удалось проверить игровой маршрут. Повторите проверку." });
    }).finally(() => {
      if (this.gameProbeAbort === abort) { this.gameProbePromise = null; this.gameProbeAbort = null; }
    });
    return this.gameProbePromise;
  }

  private updateGame(patch: Partial<GameSnapshot>): void {
    this.patch({ game: { available: false, routes: [], quality: {}, activeRouteId: null,
      recommendedRouteId: null, phase: "idle", message: null, ...this.state.game, ...patch } });
  }

  private async migrateGamePreference(profile: PreparedTunnelProfile): Promise<void> {
    const previous = this.state.settings.gameRouteId;
    const nodeId = profile.game?.servers.find((server) => server.id === previous)?.nodeId;
    if (nodeId && nodeId !== previous) {
      this.state.settings = { ...this.state.settings, gameRouteId: nodeId };
      await this.secureStore.put("settings", Buffer.from(JSON.stringify(serializeSettings(this.state.settings))));
    }
  }

  private cancelGameProbes(): void {
    this.gameProbeAbort?.abort();
    this.gameProbeAbort = null;
    this.gameProbePromise = null;
    this.gameLastHistoryKey = null;
    this.pendingGameProfile = null;
    if (this.state.game) this.updateGame({ activeRouteId: null, phase: "idle", message: null, multipath: null, runtime: null });
  }

  async revokeDevice(subscriptionId: string, deviceId: string): Promise<void> {
    const subscription = this.state.account?.subscriptions.find((item) => item.uuid === subscriptionId);
    if (!subscription || !subscription.devices.items.some((item) => item.id === deviceId)) throw new Error(this.uiText("Устройство не найдено", "Device not found."));
    if (!subscription.actions.revokeDevice) throw new Error(this.uiText("Отзыв устройства недоступен для этой подписки", "This subscription does not allow removing devices."));
    if (deviceId === this.identity.deviceId()) throw new Error(this.uiText("Нельзя отвязать текущее устройство", "You cannot unlink the current device."));
    await this.withSession((token) => this.api.revokeDevice(token, subscriptionId, deviceId));
    await this.refreshAccount();
  }

  async personalPaymentMethods() {
    if (!this.state.account?.subscriptions.some(item => item.personalIp)) return [];
    return personalMethods(await this.withSession(token => this.api.paymentCatalog(token)));
  }

  private personalPaymentPending = false;

  async personalPayment(input: unknown): Promise<string> {
    const order = personalOrder(input, this.state.account?.subscriptions ?? []);
    if (!order || this.personalPaymentPending) throw new Error(this.uiText("Обновите данные подписки", "Refresh the subscription"));
    this.personalPaymentPending = true;
    try {
      const result = await this.withSession(token => this.api.createPersonalOrder(token, order));
      const link = personalCheckout(result, order);
      if (!link || !personalOrder(order, this.state.account?.subscriptions ?? [])) {
        throw new Error(this.uiText("Проверьте заказ в личном кабинете", "Check the order in your account"));
      }
      this.refreshIpOnReturn = true;
      return link;
    } finally {
      this.personalPaymentPending = false;
    }
  }

  async setSubscriptionShield(subscriptionId: string, enabled: boolean): Promise<void> {
    const subscription = this.state.account?.subscriptions.find((item) => item.uuid === subscriptionId);
    if (!subscription?.shield.supported) throw new Error(this.uiText("Levik Shield недоступен для этой подписки", "Levik Shield is unavailable for this subscription."));
    await this.withSession((token) => this.api.setSubscriptionShield(token, subscriptionId, enabled));
    await this.refreshAccount();
  }

  async authorizeActivation(code: string): Promise<void> {
    const normalized = normalizeActivationCode(code);
    await this.withSession((token) => this.api.authorizeActivation(token, normalized));
  }

  /** Remote requests get only a fixed summary. Only the local dialog can opt into details. */
  async createSupportReport(includeLog = false): Promise<string> {
    const now = new Date();
    const diagnosis = this.lastDiagnosis && now.getTime() - this.lastDiagnosis.at < DIAGNOSIS_REPORT_MS ? this.lastDiagnosis.summary : null;
    if (!includeLog) {
      // Free-form diagnostic text can contain a network name or provider-supplied address.
      const verdict = diagnosis && /^[A-Z_]{1,64}$/.test(diagnosis.verdict) ? diagnosis.verdict : null;
      return createSupportNote(["Levik VPN · " + process.platform + " " + this.state.appVersion,
        this.state.status, ...(verdict ? [verdict] : [])].join("\n"));
    }
    const log = await this.diskLog?.read(MAX_SUPPORT_NOTE_BYTES);
    const report = supportReportText(this.state, { system: `Windows ${release()} (${process.arch})`, now, diagnosis });
    return createSupportNote(supportNoteText(report, log));
  }

  /** "It's not the VPN": one sentence for the support dialog, docs/app-platform.md "Diagnosis". */
  diagnose(site?: SiteRequest): Promise<DiagnosisSummary> {
    if (this.diagnosisPromise) throw new Error(this.uiText("Проверка уже идёт", "A check is already running"));
    const generation = ++this.diagnosisGeneration;
    this.repairAllowed = null;
    this.lastDiagnosis = null;
    this.diagnosisPromise = this.runDiagnosis(site).then((summary) => {
      if (generation !== this.diagnosisGeneration) return repairResult("cancelled", this.uiLocale());
      this.lastDiagnosis = { at: Date.now(), summary };
      return summary;
    }).finally(() => { this.diagnosisPromise = null; });
    return this.diagnosisPromise;
  }

  cancelDiagnosis(): void {
    this.diagnosisGeneration++;
    this.repairAllowed = null;
  }

  async applyDiagnosisAction(action: DiagnosisAction): Promise<DiagnosisSummary | void> {
    switch (action) {
      case "connect":
        await this.connect("user");
        return;
      case "bestServer": {
        if (this.diagnosisPromise || !this.repairAllowed?.() || this.lastDiagnosis?.summary.action !== "bestServer"
          || Date.now() - this.lastDiagnosis.at >= DIAGNOSIS_REPORT_MS) return repairResult("cancelled", this.uiLocale());
        const generation = ++this.diagnosisGeneration;
        this.diagnosisPromise = this.tryRepair(generation).finally(() => { this.diagnosisPromise = null; });
        const summary = await this.diagnosisPromise;
        if (generation === this.diagnosisGeneration) this.lastDiagnosis = { at: Date.now(), summary };
        return summary;
      }
      case "servers":
        this.emit("navigate", "servers");
        return;
      default:
        // Retrying and the report run in the window; the system settings open from ipc.ts.
        return;
    }
  }

  async dismissAnnouncement(id: string): Promise<void> {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error(this.uiText("Сообщение не найдено", "Announcement not found."));
    await this.notices.dismiss(id);
    this.patch({ announcements: this.announcements() });
  }

  /** A signed-in link to the website; the plain page when the app cannot sign in. */
  async cabinetUrl(target: CabinetTarget): Promise<string> {
    if (target === "/dashboard" || target === "/dashboard/plans" || target === "/dashboard/subscriptions" || target === "/dashboard/devices") {
      this.refreshOnReturn = accessView(this.state) !== null;
    }
    if (!this.accessToken) return cabinetFallbackUrl(target);
    try {
      const response = await this.withSession((token) => this.api.webHandoff(token, target));
      if (isHandoffUrl(response.url)) return response.url;
      this.addLog("Личный кабинет: сервер вернул некорректную ссылку");
    } catch (error) {
      this.addLog(`Личный кабинет: ${messageOf(error)}`);
    }
    return cabinetFallbackUrl(target);
  }

  returnedFromCabinet(): void {
    if (this.refreshIpOnReturn && !this.state.busy) {
      this.refreshIpOnReturn = false;
      this.handleDeepLink("profile");
    } else if (this.refreshOnReturn && !this.state.busy) this.handleDeepLink("home");
  }

  /** levik://open from the website, usually after a payment. */
  handleDeepLink(tab: AppTab): void {
    this.refreshOnReturn = false;
    this.refreshIpOnReturn = false;
    this.emit("navigate", accessView(this.state) ? "home" : tab);
    const now = Date.now();
    if (!this.accessToken || this.state.busy || now - this.lastLinkRefreshAt < LINK_REFRESH_INTERVAL_MS) return;
    this.lastLinkRefreshAt = now;
    void this.refreshAccount().catch((error: unknown) => this.addLog(`Обновление аккаунта: ${messageOf(error)}`));
  }

  checkForUpdates(): Promise<void> {
    if (!this.updater) throw new Error(this.uiText("Модуль обновлений недоступен", "The app updater is unavailable."));
    return this.updater.check(false);
  }

  downloadUpdate(): Promise<void> {
    if (!this.updater) throw new Error(this.uiText("Модуль обновлений недоступен", "The app updater is unavailable."));
    return this.updater.download();
  }

  private preloadUpdate(): void {
    if (this.updater?.snapshot().status !== "available") return;
    void this.updater.download().catch(() => {});
  }

  hasUpdateReadyOnQuit(): boolean {
    return this.state.settings.autoInstallUpdates === true && this.updater?.snapshot().status === "downloaded";
  }

  private async loadUpdateNews(): Promise<void> {
    try {
      const raw = await this.loadString("update_news");
      if (!raw) return;
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== "object" || !("version" in value) || value.version !== app.getVersion()) return;
      const title = "title" in value && typeof value.title === "string" ? value.title.trim().slice(0, 256) || null : null;
      const notes = releaseNotesText("notes" in value ? value.notes : null, value.version) ?? await bundledReleaseNotes();
      if (notes) this.state.updateNews = { version: value.version, title, notes };
      await this.secureStore.remove("update_news");
    } catch {
      // The app can still start when an old notification cannot be read.
    }
  }

  async installUpdate(): Promise<void> {
    if (!this.updater) throw new Error(this.uiText("Модуль обновлений недоступен", "The app updater is unavailable."));
    const update = this.updater.snapshot();
    if (update.status === "downloaded" && update.version) {
      const news = { version: update.version, title: update.releaseTitle ?? null, notes: update.releaseNotes ?? null };
      await this.secureStore.put("update_news", Buffer.from(JSON.stringify(news))).catch(() => {});
    }
    await this.updater.install(
      async () => {
        await this.shutdown("app_update");
        // The installer runs without administrator rights and cannot end an
        // elevated core that would keep the new xray.exe from being written.
        await this.stopLeftoverCores();
      },
      () => this.emit("updateInstalling"),
    );
  }

  async restoreAfterSystemResume(): Promise<void> {
    if (this.state.pauseUntil || this.pauseDisconnect) return;
    if (this.resumePromise) return this.resumePromise;
    const generation = this.connectionGeneration;
    this.resumePromise = (async () => {
      await delay(1_500);
      if (generation !== this.connectionGeneration || this.suspended) return;
      this.nextHealthAt = 0;
      if (this.state.status === "reconnecting") this.expediteRestore();
      else await this.verifyTunnelHealth(false, "resume");
    })().finally(() => { this.resumePromise = null; });
    return this.resumePromise;
  }

  /** Sleep explains drops that are not the server's fault. */
  recordPowerEvent(state: Extract<PowerState, "suspend" | "resume">): void {
    this.suspended = state === "suspend";
    this.healthEpoch++;
    this.tunnelHealthFailures = 0;
    this.invalidateRouteMeasurements();
    this.telemetry.record((session) => session.power(state));
    if (state === "suspend") void this.telemetry.persist();
  }

  private async pollLogin(challenge: AuthChallengeResponse, generation: number): Promise<void> {
    this.patch({ loginPending: true });
    try {
      await this.waitForLogin(challenge, generation);
    } finally {
      // The sign-in screen offers to start again once this attempt is over.
      if (generation === this.loginGeneration) this.patch({ loginPending: false });
    }
  }

  private async waitForLogin(challenge: AuthChallengeResponse, generation: number): Promise<void> {
    let intervalSeconds = clamp(challenge.pollIntervalSeconds, 2, 10);
    const expiresAt = Date.parse(challenge.expiresAt);
    while (generation === this.loginGeneration && Date.now() < expiresAt) {
      await delay(intervalSeconds * 1_000);
      if (generation !== this.loginGeneration) return;
      try {
        const status = await this.api.pollStatus(challenge.loginToken);
        intervalSeconds = clamp(status.pollIntervalSeconds ?? intervalSeconds, 2, 10);
        if (status.state === "pending") continue;
        if (status.state === "declined") {
          this.patch({ statusDetail: this.uiText("Вход отменён: выбрано другое число или нажато «Это не я»", "Sign-in was cancelled on the approving device.") });
          return;
        }
        if (status.state !== "authenticated" || !status.accessToken) {
          this.patch({ statusDetail: status.state === "denied" ? this.uiText("Вход отклонён", "Sign-in declined.") : this.uiText("Срок входа истёк", "The sign-in request expired.") });
          return;
        }
        await this.completeSignIn(status.accessToken, status.accountHint, generation);
        return;
      } catch (error) {
        this.addLog(`Ожидание входа: ${messageOf(error)}`);
      }
    }
    if (generation === this.loginGeneration) this.patch({ statusDetail: this.uiText("Срок входа истёк", "The sign-in request expired.") });
  }

  /** Stores the new session and loads the account, whichever way the sign-in came. */
  private async completeSignIn(accessToken: string, accountHint: unknown, generation: number): Promise<void> {
    if (accessToken.length < 32 || accessToken.length > 4_096) throw new Error(this.uiText("Некорректная сессия", "Invalid session."));
    await this.drop?.signedOut();
    await this.serviceRouteState.clear();
    this.xray.serviceRoutes?.stop();
    if (this.profile) delete this.profile.serviceRoutes;
    this.lastServiceRouteReport = null; this.lastServiceRouteReportAt = 0;
    this.patch({ serviceRoutes: null, serviceRouteDetails: [], serviceRouteNotice: null });
    if (generation !== this.loginGeneration) return;
    this.accessToken = accessToken;
    await this.secureStore.put("access_token", Buffer.from(accessToken));
    if (isAccountHint(accountHint)) await this.secureStore.put("account_hint", Buffer.from(accountHint));
    this.patch({ sessionAvailable: true, accessCheck: "loading", statusDetail: this.uiText("Проверяем доступ…", "Checking access…") });
    this.startLiveEvents();
    try {
      await this.refreshAccount();
    } catch (error) {
      if (!this.accessToken) throw error;
      this.addLog(`Синхронизация аккаунта: ${messageOf(error)}`);
    }
    this.refreshHomeRoadSoon();
    this.patch({ statusDetail: this.state.accessCheck === "accountError"
      ? this.uiText("Вход выполнен. Не удалось загрузить подписки", "Signed in. Could not load subscriptions.")
      : this.state.accessCheck === "profileError" || this.state.accessCheck === "deviceLimit" ? null : this.uiText("Вход выполнен", "Signed in.") });
  }

  private async loadTunnelProfile(subscriptionId: string, background = false): Promise<void> {
    const token = this.accessToken;
    const response = await this.withSession((accessToken) => this.api.tunnelProfile(accessToken, subscriptionId));
    if (this.guestConnection.active || this.accessToken !== token || this.state.selectedSubscriptionId !== subscriptionId) return;
    if (background && ["connecting", "reconnecting", "disconnecting"].includes(this.state.status)) return;
    if (this.routeProbeAbort || this.state.status === "connecting") this.cancelRouteProbes();
    const plaintext = decryptTunnelProfile(this.identity, response.profile);
    try {
      const profile = prepareTunnelProfile(plaintext, subscriptionId);
      if (this.profile?.subscriptionId !== profile.subscriptionId) this.externalSelected = null;
      retainExternalPool(profile, this.profile);
      this.externalProfileFetchedAt = Date.now();
      if (this.profile?.subscriptionId === profile.subscriptionId && this.profile.serviceRoutes) profile.serviceRoutes = this.profile.serviceRoutes;
      await this.applyTunnelProfile(profile);
    } finally {
      plaintext.fill(0);
    }
  }

  private async applyTunnelProfile(profile: PreparedTunnelProfile): Promise<void> {
    if (this.manualSwitchPending !== null) {
      this.cancelManualSwitch();
      await this.xray.serviceRoutes?.setAutomaticEnabled?.(this.state.settings.automaticServer);
    }
    if (profile.game?.enabled && profile.subscriptionExpiresAt && !(Date.parse(profile.subscriptionExpiresAt) > Date.now())) {
      profile = { ...profile, game: { ...profile.game, enabled: false } };
    }
    const oldGame = JSON.stringify(this.profile?.game ?? null);
    const gameTransportChanged = this.profile?.game?.enabled !== profile.game?.enabled
      || !sameServers(this.profile?.game?.servers ?? [], profile.game?.servers ?? [])
      || (this.profile?.game?.servers ?? []).some((server, index) => server.nodeId !== profile.game?.servers[index]?.nodeId);
    const runtime = this.xray.gameRuntimeSnapshot;
    if (gameTransportChanged && this.state.settings.gameEnabled && this.connectionRequested()
      && profile.game?.enabled && this.profile?.subscriptionId === profile.subscriptionId
      && (!profile.subscriptionExpiresAt || Date.parse(profile.subscriptionExpiresAt) > Date.now())
      && ((runtime?.activeFlowCount ?? 0) > 0 || runtime?.currentMatch || !this.xray.pauseNewGameFlowsIfIdle())) {
      this.pendingGameProfile = profile;
      this.gameValidatedAt = Date.now();
      const nodes = profile.game.nodes ?? [];
      const liveNodes = [...nodes, ...(this.profile.game?.nodes ?? []).filter((old) => !nodes.some((node) => node.nodeId === old.nodeId))
        .map((old) => ({ ...old, state: "draining" as const }))];
      if (this.profile.game) this.profile = { ...this.profile, subscriptionExpiresAt: profile.subscriptionExpiresAt,
        game: { ...this.profile.game, nodes: liveNodes } };
      this.xray.updateGameOptions({ nodes: liveNodes });
      await this.secureStore.put("tunnel_profile", Buffer.from(JSON.stringify(profile)));
      this.updateGame({ nodes: liveNodes.map(({ nodeId, name, countryCode, state }) => ({ nodeId, name, countryCode, state })),
        message: "Список игровых узлов обновлён. Новые подключения подготовятся после завершения текущих игровых потоков." });
      return;
    }
    this.pendingGameProfile = null;
    const replacingGame = this.connectionRequested() && this.state.settings.gameEnabled
      && gameTransportChanged;
    const replacementGeneration = this.connectionGeneration + 1;
    if (replacingGame) await this.stopTunnelForReplacement();
    this.adoptPingProfile(profile);
    this.profile = profile;
    this.gameValidatedAt = Date.now();
    await this.migrateGamePreference(profile);
    if (!replacingGame && this.state.settings.gameEnabled && this.xray.isRunning() && oldGame !== JSON.stringify(profile.game ?? null)) {
      this.xray.updateGameOptions({ nodes: profile.game?.nodes ?? [] });
    }
    const routeRemoved = this.state.settings.gameRouteId && !profile.game?.servers.some((server) => server.id === this.state.settings.gameRouteId || server.nodeId === this.state.settings.gameRouteId);
    if ((!profile.game?.enabled && this.state.settings.gameEnabled) || routeRemoved) {
      this.state.settings = { ...this.state.settings, gameEnabled: profile.game?.enabled === true && this.state.settings.gameEnabled === true, gameRouteId: null };
      await this.secureStore.put("settings", Buffer.from(JSON.stringify(serializeSettings(this.state.settings))));
    }
    this.updateGame({ available: profile.game?.enabled === true, only: profile.gameOnly === true,
      nodes: (profile.game?.nodes ?? []).map(({ nodeId, name, countryCode, state }) => ({ nodeId, name, countryCode, state })),
      routes: (profile.game?.servers ?? []).map((server) => ({ id: server.id, name: server.name, countryCode: server.countryCode, ...(server.nodeId ? { nodeId: server.nodeId } : {}) })),
      ...(gameTransportChanged ? { quality: {}, activeRouteId: null, recommendedRouteId: null, phase: "idle" as const } : {}),
    });
    const selected = this.state.selectedServerId;
    const serverId = profile.servers.some((item) => item.id === selected)
      ? selected
      : this.bestServer(profile.servers)?.id ?? null;
    await this.secureStore.put("tunnel_profile", Buffer.from(JSON.stringify(profile)));
    if (serverId) await this.persistSelectedServer(serverId, () => this.profile === profile);
    this.patch({ servers: profile.servers, serverLatencies: this.displayedRouteLatencies(this.endpointLatencies, profile.servers),
      selectedServerId: serverId, selectedSubscriptionId: profile.subscriptionId });
    await this.reconcileFavorites();
    void this.pingServers();
    if (replacingGame && this.connectionGeneration === replacementGeneration) await this.requestConnection("auto_connect", {});
  }

  private async backgroundTick(): Promise<void> {
    if (this.guestConnection.active) return;
    const now = Date.now();
    void this.endpointsStore.refresh(ENDPOINTS_REFRESH_MS).then(() => this.routingAssets.refresh());
    const stored = this.remoteStored;
    if (!stored || now - stored.fetchedAt >= stored.config.refreshAfterSeconds * 1_000) await this.refreshRemoteConfig();
    else await this.updateAnnouncements();
    if (!this.accessToken) return;
    if (this.state.settings.gameEnabled && this.state.selectedSubscriptionId && !this.state.busy) {
      await this.loadTunnelProfile(this.state.selectedSubscriptionId).catch(() => {});
    }
    if (!this.state.busy && this.state.selectedSubscriptionId && now - this.externalProfileFetchedAt >= 60 * 60_000) {
      await this.loadTunnelProfile(this.state.selectedSubscriptionId).catch(() => {});
    }
    if (now - this.lastAccountCheckAt >= ACCOUNT_CHECK_INTERVAL_MS) await this.checkAccount();
    if (!this.liveEvents?.active) this.startLiveEvents();
    if (now - this.lastHomeRoadAt >= HOME_ROAD_REFRESH_MS) this.refreshHomeRoadSoon();
    else this.recheckHomeRoad();
    if (Object.keys(this.pendingSync).length || now - this.lastSettingsSyncAt >= SETTINGS_SYNC_INTERVAL_MS) {
      await this.syncSettingsNow();
    }
  }

  private checkHomeSoon(): void {
    this.homeChain = this.homeChain.then(() => this.checkHome()).catch((error: unknown) => {
      this.addLog(`Levik Home: ${messageOf(error)}`);
    });
  }

  /**
   * Levik Home, docs/app-platform.md "Levik Home": tells the server that the
   * computer is at the account's home (it then takes no slot), and while the
   * home router's VPN protects the network, keeps the computer's VPN off
   * until it leaves.
   */
  private async checkHome(): Promise<void> {
    if (this.guestConnection.active) return;
    if (!this.accessToken) return;
    const now = Date.now();
    const asleep = this.homePolicy.asleep;
    const addresses = localAddresses().join(",");
    if (asleep && addresses !== this.homeAddresses) {
      await this.applyHome(this.homePolicy.left());
      return;
    }
    const connected = this.state.status === "connected";
    const interval = asleep ? HOME_TICK_MS : connected ? HOME_CONNECTED_SCAN_MS : HOME_IDLE_SCAN_MS;
    if (now - this.lastHomeScanAt < interval - 5_000 || !addresses) {
      await this.applyHome(this.homePolicy.silence(now));
      return;
    }
    this.lastHomeScanAt = now;
    const home = await this.listenForHome(now);
    await this.applyHome(this.homePolicy.heard(home, Date.now(), this.state.status === "connected", this.state.settings.sleepAtHome));
  }

  /** The account's home heard on this network, preferring one whose router protects it. */
  private async listenForHome(now: number): Promise<VerifiedHome | null> {
    const homes: VerifiedHome[] = [];
    for (const beacon of (await scanHomes()).filter((item) => beaconFresh(item, now))) {
      const home = await this.verifyHome(beacon);
      if (home) homes.push(home);
    }
    return homes.find(protects) ?? homes[0] ?? null;
  }

  /** One report per home and window: the answer does not change within it. */
  private async verifyHome(beacon: HomeBeacon): Promise<VerifiedHome | null> {
    const known = this.homeAnswers.get(beacon.homeId);
    if (known?.window === beacon.window) return known.home;
    let home: VerifiedHome | null;
    try {
      home = parseSighting(await this.withSession((token) => this.api.reportHomeSighting(token, beacon)));
    } catch (error) {
      this.addLog(`Levik Home: ${messageOf(error)}`);
      return null;
    }
    if (this.homeAnswers.size >= 16) this.homeAnswers.clear();
    this.homeAnswers.set(beacon.homeId, { window: beacon.window, home });
    return home;
  }

  private async applyHome(action: HomeAction): Promise<void> {
    if (this.guestConnection.active) return;
    if (action.kind === "sleep") {
      if (this.xray.serviceRoutes?.active) return;
      this.homeAddresses = localAddresses().join(",");
      this.addLog(`Levik Home: дома «${action.home}» VPN включён на роутере, Levik VPN отключается`);
      await this.stopConnection("system", "home");
      this.patch({ statusDetail: `Дома: «${action.home}» защищает VPN роутера. Levik VPN подключится, когда вы уйдёте` });
    } else if (action.kind === "wake") {
      this.homeAddresses = null;
      if (this.state.status !== "disconnected" || this.xray.isRunning()) return;
      this.addLog("Levik Home: вы ушли из дома, Levik VPN подключается");
      await this.connect("resume");
    }
  }

  /** «Пускать ко мне домой», docs/app-platform.md "Home road". */
  async setHomeRoad(enabled: boolean): Promise<void> {
    if (this.guestConnection.active) throw new Error(this.uiText("Сначала завершите гостевой режим.", "End guest mode first."));
    const task = this.homeRoadChain.then(async () => {
      const key = enabled ? (await this.homeRoadKey()).publicKey : null;
      const response = await this.withSession((token) => this.api.setRoadExit(token, key));
      await this.applyHomeRoad(response);
    });
    this.homeRoadChain = task.catch(() => {});
    await task;
  }

  private refreshHomeRoadSoon(): void {
    this.homeRoadChain = this.homeRoadChain.then(() => this.refreshHomeRoad()).catch((error: unknown) => {
      // The running exit keeps its token (valid for 30 days) until the website answers again.
      this.addLog(`Дорога домой: ${messageOf(error)}`);
    });
  }

  private async refreshHomeRoad(): Promise<void> {
    if (!this.accessToken) return;
    await this.applyHomeRoad(await this.withSession((token) => this.api.roadExit(token)));
  }

  private async applyHomeRoad(response: RoadExitResponse, rekeyed = false): Promise<void> {
    if (this.guestConnection.active) return;
    if (!this.accessToken) return;
    this.lastHomeRoadAt = Date.now();
    this.homeRoadAvailable = response.available === true;
    const hosts = new Set([...websiteHosts(), ...serviceEndpoints().apiOrigins.map((origin) => new URL(origin).hostname)]);
    const config = response.exit == null ? null : parseRoadExit(response.exit, hosts);
    if (response.exit != null && !config) this.addLog("Дорога домой: сайт прислал выход, который приложение не принимает");
    if (config && !rekeyed) {
      const key = await this.homeRoadKey();
      if (config.key !== key.publicKey) {
        // A new install or a new key: the website learns the public half, the devices' links follow.
        await this.applyHomeRoad(await this.withSession((token) => this.api.setRoadExit(token, key.publicKey)), true);
        return;
      }
    }
    await this.homeRoad.apply(config);
    this.patch({ homeRoad: this.homeRoadSnapshot() });
  }

  /** Another network may mean another interface for the «past the VPN» exit. */
  private recheckHomeRoad(): void {
    if (this.homeRoad.config?.mode !== "direct") return;
    this.homeRoadChain = this.homeRoadChain.then(async () => {
      const config = this.homeRoad.config;
      if (config?.mode === "direct") await this.homeRoad.apply(config);
    }).catch(() => {});
  }

  /** This computer's exit key: made once, kept in the secure store; the website gets the public half only. */
  private homeRoadKey(): Promise<RoadKey> {
    if (!this.homeRoadKeyPair) {
      const pair = (async () => {
        const stored = await this.secureStore.get("home_road_key");
        const restored = stored ? roadKeyFrom(stored.toString("utf8")) : null;
        if (restored) return restored;
        const created = createRoadKey();
        await this.secureStore.put("home_road_key", Buffer.from(created.privateKey));
        return created;
      })();
      this.homeRoadKeyPair = pair;
      pair.catch(() => {
        if (this.homeRoadKeyPair === pair) this.homeRoadKeyPair = null;
      });
    }
    return this.homeRoadKeyPair;
  }

  private homeRoadSnapshot(): HomeRoadSnapshot | null {
    if (!this.accessToken) return null;
    const config = this.homeRoad.config;
    return {
      available: this.homeRoadAvailable,
      enabled: config !== null,
      name: config?.name ?? null,
      mode: config?.mode ?? null,
      lanAccess: config?.lanAccess ?? false,
      status: this.homeRoad.status,
      detail: this.homeRoad.statusDetail,
    };
  }

  private async checkAccount(force = false): Promise<void> {
    if (!this.accessToken) return;
    if (!force && Date.now() - this.lastAccountCheckAt < 10_000) return;
    try {
      const response = await this.withSession((token) => this.api.account(token));
      this.lastAccountCheckAt = Date.now();
      this.patch({ account: mapAccount(response) });
      await this.checkExpiry();
    } catch (error) {
      this.addLog(`Проверка подписки: ${messageOf(error)}`);
    }
  }

  private startLiveEvents(): void {
    if (this.guestConnection.active) return;
    if (!this.accessToken) return;
    this.liveEvents?.start();
    // Signed in: this computer can receive files (docs/levik-drop.md "Platforms").
    void this.drop?.start();
  }

  /** docs/app-platform.md "Live events": every event names what to fetch again. */
  private handleLiveEvent(event: LiveEvent): void {
    if (this.guestConnection.active) return;
    switch (event) {
      case "ready":
      case "resync":
        void this.applyServiceRoutes().catch(() => {});
        this.runCommands();
        this.refreshNotices();
        this.refreshRemoteIfWatched();
        void this.refreshApprovals();
        void this.syncSettingsNow();
        void this.refreshRemoteConfig();
        void this.checkAccount();
        this.reportPresenceSoon(true);
        this.refreshHomeRoadSoon();
        this.drop?.refresh();
        break;
      case "drop":
        this.drop?.refresh();
        break;
      case "settings":
        void this.syncSettingsNow();
        break;
      case "config":
        void this.refreshRemoteConfig();
        break;
      case "devices":
        void this.checkAccount(true);
        this.drop?.refresh();
        this.refreshRemoteIfWatched();
        this.refreshHomeRoadSoon();
        break;
      case "road":
        this.refreshHomeRoadSoon();
        break;
      case "presence":
        this.refreshRemoteIfWatched();
        break;
      case "approvals":
        void this.refreshApprovals();
        break;
      case "commands":
        this.runCommands();
        this.refreshRemoteIfWatched();
        break;
      case "service_routes":
        void this.applyServiceRoutes().catch(() => this.patch({ serviceRouteNotice: "Новые маршруты сохранены, но пока не применены." }));
        break;
      case "rules":
        void this.applyAccountRules();
        break;
      case "notifications":
        this.refreshNotices();
        break;
    }
  }

  /**
   * The account's rules changed, docs/app-platform.md "Account rules". The
   * server folds them into the tunnel profile: fetch it and, while connected,
   * reconnect when the routing it carries changed.
   */
  private activeMainServer(): TunnelServer | null {
    if (!this.xray.serviceRoutes?.active) return this.selectedServer();
    const automaticId = this.xray.serviceRoutes.mainServerId;
    if (automaticId) return this.state.servers.find((server) => server.id === automaticId) ?? null;
    const exitId = this.xray.serviceRoutes.mainExitId;
    const pending = this.profile ? this.serviceRouteState.pending(this.profile.subscriptionId) : undefined;
    const policy = pending?.fingerprint === this.xray.serviceRoutes?.snapshot?.fingerprint ? pending : this.profile?.serviceRoutes;
    return policy && exitId ? this.profile!.servers.find((server) => serviceExitForServer(policy, server)?.exitId === exitId) ?? null : null;
  }

  private serviceConnectionDetail(server: TunnelServer | null): string {
    if (this.xray.serviceRoutes?.mainSelectionCertain === false) return this.uiText("VPN работает, но текущий маршрут не подтверждён.", "The VPN is active, but the current route is unconfirmed.");
    if (!this.xray.serviceRoutes?.active) return this.uiText(`Защищено через ${server?.name ?? "VPN"}`, `Protected through ${server?.name ?? "VPN"}`);
    const actual = this.activeMainServer();
    if (this.xray.serviceRoutes.smartAutoActive && !this.xray.serviceRoutes.policyActive) return this.uiText(`Защищено через ${actual?.name ?? server?.name ?? "VPN"}`, `Protected through ${actual?.name ?? server?.name ?? "VPN"}`);
    return actual ? this.uiText(`Основной VPN: ${actual.name}. Сервисные маршруты применяются отдельно.`, `Main VPN: ${actual.name}. Service routes apply separately.`)
      : this.uiText("Основной выход недоступен. Состояние отдельных маршрутов — в «Моих правилах».", "The main VPN exit is unavailable. Check My rules for individual routes.");
  }

  private disabledProtocols(): ReadonlySet<string> {
    const scoped = this.operatorProtocolRestrictions;
    return currentDisabledProtocols(this.remoteStored, scoped, scoped ? this.protocolHistory.networkKey() : null, Date.now());
  }

  private isProtocolDisabled(server: TunnelServer): boolean {
    return this.disabledProtocols().has(protocolOf(server));
  }

  private assertProtocolAllowed(server: TunnelServer): void {
    if (this.isProtocolDisabled(server)) throw new Error(PROTOCOL_RESTRICTED_MESSAGE);
  }

  private buildAllowedTunnelConfig(profile: PreparedTunnelProfile, server: TunnelServer, settings = this.state.settings): Record<string, unknown> {
    const disabled = this.disabledProtocols();
    const protocols = new Set<string>([protocolOf(server)]);
    // Game uses positional route IDs in the core and game agent. Keep the index
    // contract and refuse a tunnel when Game needs a disabled transport.
    if (settings.gameEnabled && profile.game?.enabled) {
      for (const game of profile.game.servers) protocols.add(protocolOf(game));
    }
    if ([...protocols].some((protocol) => disabled.has(protocol))) throw new Error(PROTOCOL_RESTRICTED_MESSAGE);
    const servers = profile.servers.filter((candidate) => !disabled.has(protocolOf(candidate)));
    const now = Date.now();
    const { fragmentSniHosts } = currentSniTransportHints(this.remoteStored, now);
    const config = buildXrayConfig({ ...profile, servers }, server, settings, this.gamePassword, this.routingAssets.russianCidrs(),
      currentXhttpMuxHosts(this.remoteStored, now), fragmentSniHosts);
    this.tunnelFragmentHosts.set(config, fragmentSniHosts);
    const candidates = compiledServiceRoutes(config)?.automatic?.candidates ?? [];
    const byId = new Map(servers.map((candidate) => [candidate.id, candidate]));
    for (const candidate of candidates) {
      const source = byId.get(candidate.id);
      if (source) protocols.add(protocolOf(source));
    }
    this.tunnelProtocols.set(config, protocols);
    return config;
  }

  private assertTunnelProtocols(config: Record<string, unknown>): void {
    const disabled = this.disabledProtocols();
    const protocols = this.tunnelProtocols.get(config);
    if (protocols && [...protocols].some((protocol) => disabled.has(protocol))) throw new Error(PROTOCOL_RESTRICTED_MESSAGE);
  }

  private async enforceProtocolRestrictions(): Promise<boolean> {
    if (this.protocolSwitching) return true;
    if (this.guestConnection.active || this.state.status !== "connected" || !this.lastConfig || !this.xray.isRunning()) return false;
    const disabled = this.disabledProtocols();
    const installed = this.tunnelProtocols.get(this.lastConfig);
    const active = this.activeMainServer() ?? this.selectedServer();
    const activeBlocked = active !== null && disabled.has(protocolOf(active));
    if (!activeBlocked && ![...(installed ?? [])].some((protocol) => disabled.has(protocol))) return false;
    const gameBlocked = this.state.settings.gameEnabled && this.profile?.game?.servers.some((server) => disabled.has(protocolOf(server)));
    const target = !activeBlocked && active ? active
      : this.state.settings.automaticServer ? this.bestServer(this.state.servers) : null;
    this.protocolSwitching = true;
    try {
      if (target && !gameBlocked) {
        await this.selectServer(target.id);
      } else {
        const replacement = this.stopTunnelForReplacement();
        const intent = this.connectionIntent;
        await replacement;
        if (this.connectionIntent !== intent) return true;
        this.lastConfig = null;
        void this.telemetry.finish("error", "protocol_disabled");
        this.patch({ status: "error", statusDetail: PROTOCOL_RESTRICTED_MESSAGE, sessionStartedAt: null, busy: false });
      }
    } catch (error) {
      this.addLog(`Отключение протокола: ${messageOf(error)}`);
    } finally {
      this.protocolSwitching = false;
    }
    return true;
  }

  private serviceProfileFor(server: TunnelServer): PreparedTunnelProfile {
    if (!this.profile) throw new Error(this.uiText("Профиль не загружен", "The VPN profile has not been loaded."));
    const profile = { ...this.profile };
    if (server.id.startsWith("external:")) { delete profile.serviceRoutes; return { ...profile, servers: [server] }; }
    if (!profile.serviceRoutes && !this.serviceRouteState.enrolled(profile.subscriptionId)) return profile;
    const key = serviceServerKey(server);
    const policy = key && !this.serviceRouteState.excluded(profile.subscriptionId, key)
      ? this.serviceRoutesRollback ? this.serviceRouteState.good(profile.subscriptionId) ?? profile.serviceRoutes
        : this.serviceRouteState.effective(profile.subscriptionId, key) ?? profile.serviceRoutes : undefined;
    if (policy && serviceExitForServer(policy, server)) profile.serviceRoutes = policy;
    else delete profile.serviceRoutes;
    return profile;
  }

  /** New resource failures preserve the last-good ordinary policy; protected connectivity remains independent. */
  private async refreshServiceRoutePolicy(server: TunnelServer): Promise<boolean> {
    const profile = this.profile;
    if (server.id.startsWith("external:")) return false;
    if (this.serviceRoutesRollback || !profile || !this.accessToken) return false;
    await this.serviceRouteState.load().catch(() => {});
    if (!profile.serviceRoutes && !this.serviceRouteState.enrolled(profile.subscriptionId)
      && !flagEnabled(this.remoteStored?.config ?? null, "service_routes", this.identity.deviceId())) return false;
    const endpoint = extractServerEndpoint(server.outbound); const key = serviceServerKey(server);
    if (!endpoint || !key) return false;
    const previous = this.serviceRouteState.good(profile.subscriptionId) ?? profile.serviceRoutes;
    const token = this.accessToken;
    const intent = this.connectionIntent;
    const isCurrent = (): boolean => this.profile === profile && this.accessToken === token
      && this.connectionIntent === intent && this.selectedServer()?.id === server.id && !this.guestConnection.active;
    try {
      const response = await this.api.serviceRouteProfile(token, profile.subscriptionId,
        { address: endpoint.host, port: endpoint.port,
          protocol: "tuic" in server && server.tuic ? "tuic" : String(server.outbound.protocol) });
      if (!isCurrent()) return false;
      if (response.ok !== true || typeof response.applicable !== "boolean") throw new Error(this.uiText("Некорректный ответ политики", "The server returned an invalid routing policy."));
      if (!response.applicable) {
        await this.serviceRouteState.classified(profile.subscriptionId, key, false);
        if (!isCurrent()) return false;
        this.xray.serviceRoutes?.setPolicySuspended(true);
        if (previous) this.serviceRouteStatusChanged({ revision: previous.revision, fingerprint: previous.fingerprint,
          state: "suspended", routes: [], detail: "excluded_mode" });
        this.patch({ serviceRouteNotice: profile.ltePersonal?.entry === endpoint.host && endpoint.port === 443
          ? this.uiText("На основном LTE действуют только правила выделенного IP из загруженной подписки.", "Metered LTE uses only the dedicated IP rules in the loaded subscription.")
          : "В текущем способе подключения сервисные маршруты не применяются." });
        return false;
      }
      const policy = parseServiceRoutePolicy(response.profile);
      if (!policy || !serviceExitForServer(policy, server)) throw new Error(this.uiText("Политика сервисных маршрутов не получена", "The server did not return the service routing policy."));
      await this.serviceRouteState.classified(profile.subscriptionId, key, true);
      if (!isCurrent()) return false;
      this.serviceRouteState.propose(profile.subscriptionId, policy);
      this.xray.serviceRoutes?.setPolicySuspended(false);
      // The live-events stream reopens every 14 minutes and each "ready" asks
      // again. A policy the running core already carries is not a change, even
      // when it was never acknowledged (Smart Auto without rules stays pending):
      // restarting for it dropped every connection, games included.
      const running = this.lastConfig ? compiledServiceRoutes(this.lastConfig)?.policy : undefined;
      const current = this.xray.isRunning()
        ? running?.fingerprint === policy.fingerprint
        : previous?.fingerprint === policy.fingerprint;
      if (current) this.xray.serviceRoutes?.acknowledgeRevision(policy);
      return !current;
    } catch {
      if (!isCurrent()) return false;
      this.patch({ serviceRouteNotice: previous
        ? "Новые настройки недоступны. Сохраняются последние рабочие маршруты."
        : "Сервисные маршруты ожидают загрузки; применение ещё не подтверждено." });
      return false;
    }
  }

  private serviceRouteStatusChanged(status: ServiceRouteStatus): void {
    if (this.guestConnection.active) return;
    const profile = this.profile; const token = this.accessToken;
    if (!profile || !token) return;
    const candidates = [this.serviceRouteState.pending(profile.subscriptionId), this.serviceRouteState.good(profile.subscriptionId), profile.serviceRoutes];
    const policy = candidates.find((item) => item?.fingerprint === status.fingerprint);
    if (!policy) return;
    const details = status.routes.map((route) => {
      const rule = policy?.rules.find((item) => item.id === route.id);
      const exit = policy?.exits.find((item) => item.exitId === route.exitId);
      return { label: rule?.label ?? "Сервисное правило", state: route.state,
        exitName: route.state === "blocked" || route.state === "unavailable" ? "Маршрут приостановлен"
          : exit ? `${exit.name} · ${exit.countryCode}` : rule?.route.kind === "direct" || route.state === "fallback"
            ? "Напрямую" : "По общему режиму" };
    });
    this.patch({ serviceRoutes: status, serviceRouteDetails: details,
      ...(this.state.status === "connected" && this.xray.serviceRoutes?.active ? { statusDetail: this.serviceConnectionDetail(this.selectedServer()) } : {}) });
    void (async () => {
      const applied = await this.serviceRouteState.acknowledge(profile.subscriptionId, status);
      if (this.profile !== profile || this.accessToken !== token) return;
      if (applied) { profile.serviceRoutes = applied; this.patch({ serviceRouteNotice: null }); }
      const serialized = JSON.stringify(status); const now = Date.now();
      if (serialized === this.lastServiceRouteReport && now - this.lastServiceRouteReportAt < 120000) return;
      this.lastServiceRouteReport = serialized; this.lastServiceRouteReportAt = now;
      // Best-effort receipt must not expire a different account after a late 401.
      try { await this.api.reportServiceRoutes(token, status); }
      catch { if (this.accessToken === token && this.lastServiceRouteReport === serialized) this.lastServiceRouteReport = null; }
    })().catch(() => {
      if (this.profile === profile && this.accessToken === token) this.patch({ serviceRouteNotice: "Маршруты работают, но сохранить подтверждение пока не удалось." });
    });
  }

  private applyServiceRoutes(): Promise<void> {
    if (this.guestConnection.active) return Promise.resolve();
    if (this.state.busy) {
      if (!this.serviceRoutesRetry) this.serviceRoutesRetry = setTimeout(() => {
        this.serviceRoutesRetry = null; void this.applyServiceRoutes().catch(() => {});
      }, 1000);
      return Promise.resolve();
    }
    this.serviceRoutesApplying ??= this.applyServiceRoutesOnce().finally(() => { this.serviceRoutesApplying = null; });
    return this.serviceRoutesApplying;
  }

  private async applyServiceRoutesOnce(): Promise<void> {
    if (this.guestConnection.active) return;
    const profile = this.profile;
    const token = this.accessToken;
    const intent = this.connectionIntent;
    if (!profile || !token) return;
    const server = this.selectedServer();
    if (!server) return;
    const changed = await this.refreshServiceRoutePolicy(server);
    const isCurrent = (): boolean => this.profile === profile && this.accessToken === token
      && this.connectionIntent === intent && this.selectedServer()?.id === server.id && !this.guestConnection.active;
    if (!isCurrent()) return;
    const candidateProfile = this.serviceProfileFor(server); const policy = candidateProfile.serviceRoutes;
    if (!changed || !policy || !serviceExitForServer(policy, server) || !this.xray.isRunning()) return;
    if (this.gameSessionActive()) {
      this.holdRestartForGame("serviceRoutes", "Новые сервисные маршруты");
      return;
    }
    const candidate = this.buildAllowedTunnelConfig(candidateProfile, server);
    const compiled = compiledServiceRoutes(candidate);
    if (compiled && ["unsupported", "error", "suspended"].includes(compiled.status.state)) {
      this.serviceRouteStatusChanged(compiled.status); this.serviceRouteState.discard(profile.subscriptionId);
      this.patch({ serviceRouteNotice: "Новые правила сохранены, но этот способ подключения пока не может их применить." });
      return;
    }
    try { await validateServiceRouteConfig(this.xray.executablePath(), candidate); }
    catch {
      this.serviceRouteStatusChanged({ revision: policy.revision, fingerprint: policy.fingerprint,
        state: "error", routes: [], detail: "config_invalid" });
      this.serviceRouteState.discard(profile.subscriptionId);
      this.patch({ serviceRouteNotice: "Новые правила не прошли проверку; сохранены предыдущие рабочие маршруты." });
      return;
    }
    if (!isCurrent() || !this.xray.isRunning()) return;
    const replacement = this.stopTunnelForReplacement();
    const replacementIntent = this.connectionIntent;
    await replacement;
    if (this.connectionIntent !== replacementIntent) return;
    const connecting = this.connect();
    const connectIntent = this.connectionIntent;
    try {
      await connecting;
      if (this.connectionIntent !== connectIntent) return;
      if (this.xray.serviceRoutes?.snapshot?.state === "error") throw new Error(this.uiText("API не подтвердил применение маршрутов", "The server did not confirm the new routes."));
    } catch (error) {
      if (this.connectionIntent !== connectIntent) return;
      this.serviceRouteState.discard(profile.subscriptionId);
      if (this.profile === profile) {
        const generation = this.connectionGeneration + (this.xray.isRunning() ? 1 : 0);
        if (this.xray.isRunning()) await this.stopTunnelForReplacement();
        if (generation !== this.connectionGeneration) return;
        this.serviceRoutesRollback = true;
        try { await this.requestConnection("auto_connect", {}); } finally { this.serviceRoutesRollback = false; }
      }
      this.patch({ serviceRouteNotice: "Новая конфигурация не запустилась; восстановлены предыдущие маршруты." });
      throw error;
    }
  }

  private async applyAccountRules(): Promise<void> {
    if (this.guestConnection.active) return;
    const subscriptionId = this.state.selectedSubscriptionId;
    if (!this.accessToken || !subscriptionId || this.state.busy) return;
    const before = ruleRoutingKey(this.profile);
    try {
      await this.loadTunnelProfile(subscriptionId);
      if (this.guestConnection.active) return;
      if (ruleRoutingKey(this.profile) === before || !this.xray.isRunning()) return;
      if (this.gameSessionActive()) {
        this.holdRestartForGame("accountRules", "Правила аккаунта изменились");
        return;
      }
      this.addLog("Правила аккаунта изменились: переподключение");
      const generation = this.connectionGeneration + 1;
      await this.stopTunnelForReplacement();
      if (generation === this.connectionGeneration) await this.requestConnection("auto_connect", {});
    } catch (error) {
      this.addLog(`Правила аккаунта: ${messageOf(error)}`);
    }
  }

  // LevikDrop, docs/levik-drop.md ------------------------------------------------------

  async refreshDrop(): Promise<void> {
    await this.drop?.refreshNow();
  }

  async sendDropFiles(deviceId: string, paths: readonly string[]): Promise<void> {
    if (!this.drop) throw new Error(this.uiText("Передача файлов ещё не готова", "File transfer is not ready yet."));
    await this.drop.send(deviceId, paths);
  }

  async answerDrop(transferId: string, answer: DropAnswer, code: string | null): Promise<void> {
    await this.drop?.answer(transferId, answer, code);
  }

  async controlDrop(transferId: string, action: DropControl): Promise<void> {
    await this.drop?.control(transferId, action);
  }

  setDropFolder(folder: string): void {
    if (this.drop) this.drop.folder = folder;
  }

  dropSavedFile(transferId: string): string | null {
    return this.drop?.savedFile(transferId) ?? null;
  }

  /** The website's LevikDrop routes for this session; withSession clears an expired one. */
  private dropApi(): DropApi {
    const request = async <Result>(operation: (token: string) => Promise<Result>): Promise<Result> => {
      const owner = this.requireToken();
      const result = await this.withSession(operation);
      if (this.accessToken !== owner) throw new Error(this.uiText("Сессия передачи файлов изменилась", "The file transfer session has changed."));
      return result;
    };
    return {
      presence: (key) => request((token) => this.api.dropPresence(token, key)),
      clearPresence: async () => {
        const token = this.accessToken;
        if (token) await this.api.clearDropPresence(token);
      },
      devices: () => request((token) => this.api.dropDevices(token)),
      transfers: () => request((token) => this.api.dropTransfers(token)),
      create: (offer) => request((token) => this.api.createDropTransfer(token, offer)),
      update: (step) => request((token) => this.api.updateDropTransfer(token, step)),
    };
  }

  /** The account's apps for the remote; events keep the list current for a while. */
  async refreshRemote(watch = true): Promise<void> {
    if (!this.accessToken) return;
    if (watch) this.remoteWatchedUntil = Date.now() + REMOTE_WATCH_MS;
    const response = await this.withSession((token) => this.api.remoteDevices(token));
    const commands = parseIssuedCommands(response.commands);
    const notes = { ...this.state.remote.notes };
    for (const command of commands) {
      const key = this.replyKeys.get(command.id);
      if (!key || !isFinalState(command.state)) continue;
      this.replyKeys.delete(command.id);
      const link = command.state === "done" && command.detail ? openReply(key, command.detail) : null;
      if (link) notes[command.id] = link;
    }
    this.patch({ remote: { devices: parseRemoteDevices(response.devices), commands, notes, loadedAt: Date.now() } });
  }

  private refreshRemoteIfWatched(): void {
    if (Date.now() >= this.remoteWatchedUntil) return;
    void this.refreshRemote(false).catch((error: unknown) => this.addLog(`Пульт: ${messageOf(error)}`));
  }

  /** Asks another app of the account to do something; there is no command to disconnect. */
  async sendRemoteCommand(deviceId: string, command: RemoteCommand): Promise<void> {
    if (!isRemoteCommand(command)) throw new Error("Неизвестная команда");
    if (!this.state.remote.devices.some((item) => item.deviceId === deviceId && item.remote)) {
      throw new Error(this.uiText("Устройство недоступно для пульта", "The device is unavailable for remote control."));
    }
    const reply = command === "collect_diagnostics" ? createReplyKey() : null;
    const response = await this.withSession((token) => this.api.issueCommand(token, deviceId, command, reply?.replyKey ?? null));
    const [issued] = parseIssuedCommands([response.command]);
    if (issued && reply) this.replyKeys.set(issued.id, reply.privateKey);
    await this.refreshRemote(false);
  }

  /** A diagnostics link opened with this app's key; nothing else can be opened this way. */
  remoteNote(commandId: string): string {
    const link = this.state.remote.notes[commandId];
    if (!link) throw new Error(this.uiText("Диагностика недоступна", "Diagnostics are unavailable."));
    return link;
  }

  /**
   * Takes the account's due notices, docs/app-platform.md "Notifications",
   * and shows each once. Taking them is what keeps Telegram from repeating them.
   */
  private refreshNotices(): void {
    this.noticeChain = this.noticeChain
      .then(() => this.takeNotices())
      .catch((error: unknown) => this.addLog(`Уведомления: ${messageOf(error)}`));
  }

  private async takeNotices(): Promise<void> {
    if (!this.accessToken) return;
    const response = await this.withSession((token) => this.api.takeNotifications(token));
    for (const notice of parseAccountNotices(response.notifications)) {
      if (this.shownNotices.has(notice.id)) continue;
      this.shownNotices.add(notice.id);
      if (this.shownNotices.size > MAX_HANDLED_COMMANDS) {
        const oldest = this.shownNotices.values().next().value;
        if (oldest !== undefined) this.shownNotices.delete(oldest);
      }
      this.emit("notify", { title: notice.title, body: notice.body, tab: "profile", cabinet: notice.cabinet });
    }
  }

  /** Runs the commands sent to this компьютер, one at a time, docs/app-platform.md "Remote". */
  private runCommands(): void {
    this.commandChain = this.commandChain
      .then(() => this.takeAndRunCommands())
      .catch((error: unknown) => this.addLog(`Пульт: ${messageOf(error)}`));
  }

  private async takeAndRunCommands(): Promise<void> {
    if (!this.accessToken) return;
    const response = await this.withSession((token) => this.api.takeCommands(token));
    for (const command of parseDeliveredCommands(response.commands)) {
      if (this.handledCommands.has(command.id)) continue;
      this.handledCommands.add(command.id);
      if (this.handledCommands.size > MAX_HANDLED_COMMANDS) {
        const oldest = this.handledCommands.values().next().value;
        if (oldest !== undefined) this.handledCommands.delete(oldest);
      }
      const outcome = await this.executeCommand(command);
      await this.withSession((token) => this.api.commandResult(token, command.id, outcome.result, outcome.detail))
        .catch((error: unknown) => this.addLog(`Пульт: ${messageOf(error)}`));
      const helped = command.fromFamily && outcome.result === "done" ? FAMILY_HELP_TEXT[command.command] : undefined;
      if (helped) this.emit("notify", { title: "Владелец семьи помог", body: helped, tab: "home" });
    }
  }

  private async executeCommand(command: DeliveredCommand): Promise<{ result: "done" | "failed" | "unsupported"; detail: string | null }> {
    // Only the fixed list runs; a disconnect or anything else is refused here too.
    if (!isRemoteCommand(command.command)) return { result: "unsupported", detail: null };
    if (command.fromFamily && !allowedFromFamily(command.command)) return { result: "unsupported", detail: null };
    this.addLog(`Пульт: ${REMOTE_COMMAND_LABELS[command.command]}`);
    try {
      switch (command.command) {
        case "connect":
          if (this.state.status === "connected" || this.state.status === "connecting" || this.xray.isRunning()) {
            return { result: "done", detail: "already_connected" };
          }
          if (this.state.busy) return { result: "failed", detail: "busy" };
          await this.connect("user");
          this.emit("notify", { title: "Levik VPN подключён", body: "Подключение включено с другого вашего устройства.", tab: "home" });
          return { result: "done", detail: null };
        case "auto_server": {
          const intent = this.connectionIntent, token = this.accessToken, profile = this.profile;
          const current = () => intent === this.connectionIntent && token === this.accessToken
            && profile === this.profile && this.state.settings.automaticServer && !this.guestConnection.active;
          if (!this.state.settings.automaticServer) await this.updateSettings({ automaticServer: true });
          if (!current()) return { result: "failed", detail: "cancelled" };
          if (this.xray.isRunning() && this.state.status === "connected") {
            await this.pingServers();
            if (!current() || !this.xray.isRunning() || this.state.status !== "connected") {
              return { result: "failed", detail: "cancelled" };
            }
            const best = this.bestServer(this.state.servers);
            if (best && best.id !== this.state.selectedServerId) await this.selectServer(best.id);
          }
          return { result: "done", detail: null };
        }
        case "refresh_profile":
          if (this.state.busy) return { result: "failed", detail: "busy" };
          await this.refreshAccount();
          return { result: "done", detail: null };
        case "check_update": {
          if (!this.updater) return { result: "unsupported", detail: null };
          await this.updater.check(false);
          const update = this.state.update;
          if ((update.status === "available" || update.status === "downloaded") && update.version) {
            return { result: "done", detail: `available:${update.version}` };
          }
          return update.status === "upToDate"
            ? { result: "done", detail: "up_to_date" }
            : { result: "failed", detail: "update_check_failed" };
        }
        case "collect_diagnostics": {
          if (!command.replyKey) return { result: "failed", detail: null };
          const link = await this.createSupportReport(false);
          this.emit("notify", {
            title: "Собрана диагностика",
            body: "Её запросили с другого вашего устройства. Отчёт зашифрован и откроется только там.",
            tab: "profile",
          });
          return { result: "done", detail: sealForReply(command.replyKey, link) };
        }
      }
    } catch (error) {
      this.addLog(`Пульт: ${messageOf(error)}`);
      return { result: "failed", detail: null };
    }
  }

  /** Fetches sign-ins waiting for approval; a new one also gets a notification. */
  private async refreshApprovals(): Promise<void> {
    if (!this.accessToken) return;
    if (this.approvalsTimer) clearTimeout(this.approvalsTimer);
    this.approvalsTimer = null;
    let approvals: PendingApproval[];
    try {
      approvals = parseApprovals((await this.withSession((token) => this.api.approvals(token))).approvals);
    } catch (error) {
      this.addLog(`Запросы на вход: ${messageOf(error)}`);
      return;
    }
    const known = new Set(this.state.pendingApprovals.map((approval) => approval.id));
    this.patch({ pendingApprovals: approvals });
    for (const approval of approvals) {
      if (known.has(approval.id)) continue;
      this.emit("notify", {
        title: "Подтвердите вход в Levik VPN",
        body: `${approval.platformLabel} · ${approval.deviceName}. Выберите число, которое показано на этом устройстве.`,
        tab: "home",
      });
    }
    // Drop each request when it expires, even without another event.
    const next = Math.min(...approvals.map((approval) => Date.parse(approval.expiresAt)));
    if (Number.isFinite(next)) {
      this.approvalsTimer = setTimeout(() => void this.refreshApprovals(), Math.max(1_000, next - Date.now() + 1_000));
    }
  }

  async answerApproval(id: string, number: number | null): Promise<ApprovalAnswerResult> {
    const approval = this.state.pendingApprovals.find((item) => item.id === id);
    if (!approval || !isApprovalAnswer(approval, number)) throw new Error(this.uiText("Запрос на вход уже обработан или истёк", "The sign-in request has already been answered or has expired."));
    try {
      const response = await this.withSession((token) => this.api.decideApproval(token, id, number));
      return response.state === "approved" ? "approved" : "declined";
    } catch (error) {
      if (error instanceof MobileApiError && error.status === 404) throw new Error(this.uiText("Запрос на вход уже обработан или истёк", "The sign-in request has already been answered or has expired."));
      throw error;
    } finally {
      this.patch({ pendingApprovals: this.state.pendingApprovals.filter((item) => item.id !== id) });
      void this.refreshApprovals();
    }
  }

  /** Coalesces state changes; "force" also repeats an unchanged report. */
  private reportPresenceSoon(force = false): void {
    if (this.guestConnection.active) return;
    // Only between initialize() and shutdown().
    if (!this.presenceKeepalive) return;
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    this.presenceTimer = setTimeout(() => {
      this.presenceTimer = null;
      this.presenceChain = this.presenceChain.then(() => this.sendPresence(force)).catch((error: unknown) => {
        this.addLog(`Статус устройства: ${messageOf(error)}`);
      });
    }, PRESENCE_DEBOUNCE_MS);
  }

  private async sendPresence(force: boolean): Promise<void> {
    if (this.guestConnection.active) return;
    if (!this.accessToken) return;
    if (!this.state.settings.sharePresence) {
      await this.withdrawPresence();
      return;
    }
    const report = presenceReport(this.state.status, this.activeMainServer());
    const fresh = Date.now() - this.sentPresenceAt < PRESENCE_REFRESH_MS - 10_000;
    if (!force && fresh && samePresence(this.sentPresence, report)) return;
    const result = await this.withSession((token) => this.api.reportPresence(token, report));
    this.sentPresence = result.shared ? report : null;
    this.sentPresenceAt = Date.now();
  }

  /** Best effort: the server forgets this computer on its own three minutes later. */
  private async withdrawPresence(): Promise<void> {
    const token = this.accessToken;
    if (!token || !this.sentPresence) return;
    this.sentPresence = null;
    await this.api.clearPresence(token).catch(() => {});
  }

  private stopPresence(): void {
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    this.presenceTimer = null;
    if (this.presenceKeepalive) clearInterval(this.presenceKeepalive);
    this.presenceKeepalive = null;
  }

  private refreshRemoteConfig(): Promise<void> {
    this.remoteRefresh ??= (async () => {
      const outside = !this.tunnelActive();
      const network = outside ? this.protocolHistory.networkKey() : null;
      const fetched = await this.remoteConfig.fetch();
      if (!fetched) return;
      const at = Date.now();
      const throughTunnel = !outside || this.tunnelActive();
      if (!throughTunnel && network && network === this.protocolHistory.networkKey()) {
        const protocols = fetched.config.disabledProtocols?.operator;
        this.operatorProtocolRestrictions = protocols?.length ? { network, fetchedAt: at, protocols } : null;
      }
      this.remoteStored = mergeFetched(this.remoteStored, fetched, at, throughTunnel);
      await this.enforceProtocolRestrictions();
      await this.remoteConfigStore.save(this.remoteStored);
      void this.applyServiceRoutes().catch(() => {});
      await this.updateAnnouncements();
      void this.checkMaintenance();
    })().catch((error: unknown) => {
      this.addLog(`Конфигурация приложения: ${messageOf(error)}`);
    }).finally(() => {
      this.remoteRefresh = null;
    });
    return this.remoteRefresh;
  }

  private tunnelActive(): boolean {
    return this.xray.isRunning() || this.killSwitch.isActive() ||
      ["connecting", "connected", "reconnecting", "disconnecting"].includes(this.state.status);
  }

  private announcements(): AppAnnouncement[] {
    return visibleAnnouncements(this.remoteStored?.config ?? null, this.notices.dismissed(), Date.now())
      .map((item) => item.linkUrl && !isAllowedExternalUrl(item.linkUrl) ? { ...item, linkUrl: null } : item);
  }

  private async updateAnnouncements(): Promise<void> {
    const visible = this.announcements();
    if (JSON.stringify(visible) !== JSON.stringify(this.state.announcements)) this.patch({ announcements: visible });
    const notified = this.notices.notified();
    const fresh = visible.filter((item) => item.notify && !notified.has(`announcement:${item.id}`));
    if (!fresh.length) return;
    await this.notices.remember(fresh.map((item) => `announcement:${item.id}`));
    for (const item of fresh) this.emit("notify", { title: item.title, body: item.body, tab: "home" });
  }

  private async checkExpiry(): Promise<void> {
    // Signed in, the account's reminders before the end come from the notification center.
    const due = expiryNotices(this.state.account?.subscriptions ?? [], this.notices.notified(), Date.now())
      .filter((item) => !this.accessToken || item.milestone === "expired");
    if (!due.length) return;
    await this.notices.remember(due.map((item) => item.key));
    for (const item of due) this.emit("notify", item.notice);
  }

  private async loadSyncState(): Promise<void> {
    const raw = await this.loadString("settings_sync");
    if (!raw) return;
    try {
      const value: unknown = JSON.parse(raw);
      const record = typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
      const revision = record.revision;
      this.settingsRevision = typeof revision === "number" && Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
      this.pendingSync = parsePending(record.pending);
      this.favoritesJoined = record.favoritesJoined === true;
      this.favoriteReconciledLocal = new Set(Array.isArray(record.favoriteLocal)
        ? record.favoriteLocal.filter((id): id is string => typeof id === "string").slice(0, 200)
        : []);
    } catch {
      await this.secureStore.remove("settings_sync");
    }
  }

  private async saveSyncState(): Promise<void> {
    await this.secureStore.put("settings_sync", Buffer.from(JSON.stringify({
      revision: this.settingsRevision,
      pending: this.pendingSync,
      favoritesJoined: this.favoritesJoined,
      favoriteLocal: [...this.favoriteReconciledLocal],
    })));
  }

  private async recordSyncedChanges(previous: AppSettings, next: AppSettings): Promise<void> {
    if (previous.syncSettings !== next.syncSettings) {
      // Turning sync on joins the account's settings; turning it off forgets unsent edits.
      this.settingsRevision = 0;
      this.pendingSync = {};
      this.favoritesJoined = false;
      await this.saveSyncState();
      this.patch({ settingsSyncedAt: null });
      if (next.syncSettings) void this.syncSettingsNow();
      return;
    }
    if (!next.syncSettings) return;
    const changes = syncedChanges(previous, next);
    // Until the first exchange joins them, favourites are not edits of the account's list.
    if (!this.favoritesJoined) delete changes.favoriteNodes;
    const dropPendingProvider = previous.dnsServer !== next.dnsServer && !dnsProviderFor(next.dnsServer) && this.pendingSync.dnsProvider !== undefined;
    if (!Object.keys(changes).length && !dropPendingProvider) return;
    this.pendingSync = { ...this.pendingSync, ...changes };
    if (dropPendingProvider) delete this.pendingSync.dnsProvider;
    await this.saveSyncState();
    if (this.settingsPushTimer) clearTimeout(this.settingsPushTimer);
    this.settingsPushTimer = setTimeout(() => {
      this.settingsPushTimer = null;
      void this.syncSettingsNow();
    }, SETTINGS_PUSH_DELAY_MS);
  }

  /** One exchange with the account at a time; failures wait for the next attempt. */
  private syncSettingsNow(): Promise<void> {
    this.settingsSyncChain = this.settingsSyncChain
      .then(() => this.exchangeSettings())
      .catch((error: unknown) => this.addLog(`Синхронизация настроек: ${messageOf(error)}`));
    return this.settingsSyncChain;
  }

  private async exchangeSettings(): Promise<void> {
    if (!this.state.settings.syncSettings || !this.accessToken) return;
    const config = this.remoteStored?.config;
    const releaseSupportsDns = config !== undefined && flagEnabled(config, "sync_dns_provider", this.identity.deviceId());
    const compatible = (settings: SyncedSettings): SyncedSettings => {
      const payload = { ...settings };
      if (!releaseSupportsDns) delete payload.dnsProvider;
      return payload;
    };
    const sent = compatible(this.pendingSync);
    let document = parseSettingsDocument(Object.keys(sent).length
      ? await this.withSession((token) => this.api.updateSettings(token, sent))
      : await this.withSession((token) => this.api.settings(token)));
    if (document?.revision === 0) {
      // Nothing saved for this account yet: this computer's settings become the shared ones.
      const seed = compatible(portableSettings(this.state.settings));
      document = parseSettingsDocument(await this.withSession((token) => this.api.updateSettings(token, seed)));
    }
    if (!document) throw new Error(this.uiText("Сервер вернул некорректные настройки", "The server returned invalid settings."));
    this.pendingSync = withoutConfirmed(this.pendingSync, sent);
    if (!this.favoritesJoined) await this.joinFavorites(document.settings.favoriteNodes ?? undefined);
    this.settingsRevision = document.revision;
    await this.saveSyncState();
    this.lastSettingsSyncAt = Date.now();
    if (!this.state.settings.syncSettings) return;
    const patch = remotePatch(this.state.settings, compatible(document.settings), this.pendingSync);
    if (Object.keys(patch).length) {
      this.addLog(`Настройки синхронизированы с аккаунтом: ${Object.keys(patch).join(", ")}`);
      await this.updateSettings(patch, "sync");
    }
    this.patch({ settingsSyncedAt: Date.now() });
    if (Object.keys(compatible(this.pendingSync)).length) this.schedulePushIfIdle();
  }

  /**
   * The first exchange that includes this computer's favourites keeps those of
   * both sides; before this computer has a list, the account's becomes its own.
   */
  private async joinFavorites(theirs: string | undefined): Promise<void> {
    const mine = this.state.settings.favoriteNodes;
    if (mine === null) {
      if (theirs !== undefined) await this.updateSettings({ favoriteNodes: theirs }, "sync");
      return;
    }
    const joined = theirs === undefined ? mine : unionNodeLists(mine, theirs);
    if (joined !== mine) await this.updateSettings({ favoriteNodes: joined }, "sync");
    if (joined !== theirs) this.pendingSync = { ...this.pendingSync, favoriteNodes: joined };
    this.favoritesJoined = true;
    await this.saveSyncState();
  }

  private schedulePushIfIdle(): void {
    if (this.settingsPushTimer) return;
    this.settingsPushTimer = setTimeout(() => {
      this.settingsPushTimer = null;
      void this.syncSettingsNow();
    }, SETTINGS_PUSH_DELAY_MS);
  }

  /** Brings this computer's favourites and the account's node list together (favoriteNodes.ts). */
  private async reconcileFavorites(): Promise<void> {
    if (this.reconcilingFavorites || !this.state.servers.length) return;
    this.reconcilingFavorites = true;
    try {
      const settings = this.state.settings;
      const result = reconcileFavorites(
        { nodes: parseNodeList(settings.favoriteNodes), reconciledLocal: this.favoriteReconciledLocal },
        new Set(settings.favoriteServerIds),
        serversByNode(this.state.servers),
      );
      const nodes = canonicalNodeList(result.nodes);
      const ids = [...result.local];
      this.favoriteReconciledLocal = result.local;
      await this.saveSyncState();
      const sameIds = ids.length === settings.favoriteServerIds.length && settings.favoriteServerIds.every((id) => result.local.has(id));
      if (nodes === settings.favoriteNodes && sameIds) return;
      await this.updateSettings({ favoriteServerIds: ids, favoriteNodes: nodes });
    } finally {
      this.reconcilingFavorites = false;
    }
  }

  private async loadIdentity(): Promise<DeviceIdentity> {
    const raw = await this.secureStore.get("device_identity");
    if (raw) {
      try {
        return DeviceIdentity.restore(JSON.parse(raw.toString("utf8")) as SerializedIdentity);
      } finally {
        raw.fill(0);
      }
    }
    const identity = DeviceIdentity.create();
    await this.secureStore.put("device_identity", Buffer.from(JSON.stringify(identity.serialize())));
    return identity;
  }

  private async loadProfile(): Promise<PreparedTunnelProfile | null> {
    await this.serviceRouteState.load().catch(() => {});
    const raw = await this.secureStore.get("tunnel_profile");
    if (!raw) return null;
    try {
      const value = JSON.parse(raw.toString("utf8")) as PreparedTunnelProfile;
      if (Array.isArray(value.servers) && removeDesktopExternalPool(value)) {
        await this.secureStore.put("tunnel_profile", Buffer.from(JSON.stringify(value)));
        const selected = await this.loadString("selected_server");
        if (selected === EXTERNAL_AUTO_ID || selected?.startsWith("external:")) await this.secureStore.remove("selected_server");
      }
      const serviceRoutes = parseServiceRoutePolicy(value.serviceRoutes);
      const good = this.serviceRouteState.good(value.subscriptionId) ?? serviceRoutes;
      if (good) value.serviceRoutes = good;
      return Array.isArray(value.servers) && typeof value.subscriptionId === "string" ? value : null;
    } catch {
      await this.secureStore.remove("tunnel_profile");
      return null;
    } finally {
      raw.fill(0);
    }
  }

  private async loadSettings(): Promise<AppSettings> {
    const raw = await this.secureStore.get("settings");
    if (!raw) return DEFAULT_SETTINGS;
    try {
      const persisted = JSON.parse(raw.toString("utf8")) as PersistedSettings;
      const migrated = persisted.settingsSchemaVersion === SETTINGS_SCHEMA_VERSION || persisted.settingsSchemaVersion === 2
        ? persisted
        : { ...persisted, routingMode: "global" as const };
      const settings = validateSettings({ ...DEFAULT_SETTINGS, ...migrated });
      if (persisted.settingsSchemaVersion !== SETTINGS_SCHEMA_VERSION) {
        await this.secureStore.put("settings", Buffer.from(JSON.stringify(serializeSettings(settings))));
      }
      return settings;
    } catch {
      return DEFAULT_SETTINGS;
    } finally {
      raw.fill(0);
    }
  }

  private async loadString(name: string): Promise<string | null> {
    const raw = await this.secureStore.get(name);
    if (!raw) return null;
    try {
      return raw.toString("utf8");
    } finally {
      raw.fill(0);
    }
  }

  private async clearLocalSession(statusDetail: string | null): Promise<void> {
    this.clearPause();
    this.cancelManualSwitch();
    this.cancelRouteProbes();
    this.invalidateRouteMeasurements();
    if (this.serviceRoutesRetry) clearTimeout(this.serviceRoutesRetry);
    this.serviceRoutesRetry = null;
    await this.serviceRouteState.clear();
    await this.drop?.signedOut();
    this.cancelGameProbes();
    this.gameValidatedAt = 0;
    this.updateGame({ available: false, routes: [], quality: {}, activeRouteId: null, recommendedRouteId: null });
    this.liveEvents?.stop();
    this.homeRoadAvailable = false;
    this.lastHomeRoadAt = 0;
    await this.homeRoad.stop();
    this.replyKeys.clear();
    this.remoteWatchedUntil = 0;
    if (this.approvalsTimer) clearTimeout(this.approvalsTimer);
    this.approvalsTimer = null;
    this.sentPresence = null;
    this.accessToken = null;
    this.adoptPingProfile(null);
    this.profile = null;
    this.externalSelected = null;
    this.lastServiceRouteReport = null;
    this.patch({ serviceRoutes: null, serviceRouteNotice: null, serviceRouteDetails: [] });
    this.lastConfig = null;
    this.lastTrustTunnel = undefined;
    this.lastTuic = undefined;
    this.settingsRevision = 0;
    this.pendingSync = {};
    // The next account's list takes over; favourites starred here join it as edits.
    this.favoritesJoined = false;
    this.favoriteReconciledLocal = new Set();
    if (this.state.settings.favoriteNodes !== null) {
      this.state.settings = { ...this.state.settings, favoriteNodes: null };
      await this.secureStore.put("settings", Buffer.from(JSON.stringify(serializeSettings(this.state.settings))));
    }
    if (this.settingsPushTimer) clearTimeout(this.settingsPushTimer);
    this.settingsPushTimer = null;
    // The next account's exit gets a key of its own.
    this.homeRoadKeyPair = null;
    await Promise.all([
      this.secureStore.remove("access_token"),
      this.secureStore.remove("home_road_key"),
      this.secureStore.remove("tunnel_profile"),
      this.secureStore.remove("selected_server"),
      this.secureStore.remove("settings_sync"),
    ]);
    this.cancelDiagnosis();
    this.lastDiagnosis = null;
    this.refreshOnReturn = false;
    this.refreshIpOnReturn = false;
    this.patch({
      settingsSyncedAt: null,
      pendingApprovals: [],
      remote: { devices: [], commands: [], notes: {}, loadedAt: null },
      loginPending: false,
      sessionAvailable: false,
      account: null,
      accessCheck: "ready",
      servers: [],
      serverLatencies: {},
      selectedServerId: null,
      selectedSubscriptionId: null,
      statusDetail: this.guestConnection.active ? this.state.statusDetail : statusDetail,
      homeRoad: null,
    });
  }

  private handleCoreLog(line: string): void {
    // Guest core diagnostics can contain local endpoints; never persist them or invitation credentials.
    if (this.guestConnection.active) return;
    this.addLog(line);
    const code = classifyCoreLogLine(line);
    if (!code) return;
    if (CORE_FAILURE_CODES.has(code)) this.coreFailure = code;
    this.telemetry.record((session) => session.coreLog(code));
  }

  private handleXrayExit(code: number | null, expected: boolean): void {
    if (this.guestConnection.active) {
      if (!expected) this.guestConnection.coreExited();
      return;
    }
    if (!expected) this.telemetry.record((session) => session.coreExit(code, false));
    // Startup/recovery failures are handled by the operation awaiting start().
    if (expected || this.state.status !== "connected" || !this.lastConfig) return;
    this.recoveryReason = "core_exited";
    this.beginTunnelRecovery(`Туннель остановлен (код ${code ?? "?"}). Восстановление…`);
  }

  /**
   * Some networks drop UDP, which TUIC and Hysteria2 need. With a manually
   * chosen server the app keeps the user's choice and only suggests another.
   */
  private suggestAlternativeServer(): void {
    const server = this.selectedServer();
    if (!server || this.state.settings.automaticServer || this.reconnectAttempts < 2) return;
    if (!UDP_PROTOCOLS.has(protocolOf(server))) {
      this.patch({ statusDetail: this.uiText("Повторяем подключение к выбранному серверу. Можно выбрать другой или включить автоматический выбор.",
        "Retrying the selected server. You can choose another one or switch to Auto.") });
      return;
    }
    const alternative = this.bestServer(this.state.servers.filter((candidate) => !UDP_PROTOCOLS.has(protocolOf(candidate))));
    this.patch({
      statusDetail: `${server.name} не отвечает: похоже, эта сеть блокирует UDP.${alternative ? ` Попробуйте сервер ${alternative.name}.` : " Попробуйте другой сервер."}`,
    });
  }

  private beginTunnelRecovery(detail: string, cause: AttemptCause | null = null): void {
    if (this.guestConnection.active) return;
    this.cancelManualSwitch();
    this.recoveryHeldForMatch = false;
    this.cancelGameProbes();
    this.recoveryCause = cause;
    // In-flight probes belong to the failed tunnel, not its replacement.
    this.connectionGeneration += 1;
    if (this.state.selectedServerId) this.failedServerIds.add(this.state.selectedServerId);
    this.patch({ status: "reconnecting", statusDetail: detail });
    this.scheduleTunnelRestore(1_000);
  }

  private scheduleTunnelRestore(delayMs: number): void {
    if (this.reconnectTimer) return;
    const generation = this.connectionGeneration;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.runTunnelOperation(async () => {
        if (generation !== this.connectionGeneration || this.state.status !== "reconnecting" || this.guestConnection.active) return;
        if (this.suspended || this.waitingForNetwork) {
          this.scheduleTunnelRestore(5_000);
          return;
        }
        const replacing = this.recoveryCause === "server_switch";
        if (!this.lastConfig && !replacing) return;
        let progress: AttemptProgress | null = null;
        try {
          // WFP retains the fail-closed boundary while the TUN is absent.
          // Starting a blackhole core here races Wintun teardown and resets TCP.
          await this.xray.stop();
          this.assertCurrentConnection(generation);
          if (!this.state.settings.autoReconnect) {
            this.patch({ status: "error", statusDetail: this.uiText("VPN-соединение потеряно. Подключитесь снова или нажмите Отключить, чтобы снять блокировку.", "The VPN connection was lost. Reconnect or choose Disconnect to unblock traffic."), sessionStartedAt: null });
            this.telemetry.record((session) => session.recovery(this.state.settings.killSwitch ? "lockdown" : "gave_up"));
            void this.telemetry.finish("error", this.recoveryReason === "core_exited" ? "core_exited" : "gave_up");
            return;
          }
          if (!this.hasReusableProfile() || !this.profile || (this.profile.gameOnly && !this.state.settings.gameEnabled)) {
            this.patch({ status: "error", statusDetail: this.uiText("Обновите профиль VPN и подключитесь снова.", "Refresh your VPN profile and reconnect."), sessionStartedAt: null });
            void this.telemetry.finish("error", "profile_expired");
            return;
          }
          const previousServerId = this.state.selectedServerId;
          let server = this.selectedServer();
          let rollback = false;
          if (this.state.settings.automaticServer) {
            // Re-evaluate the current policy before trying the last working exit.
            // Never revive an old config after account rules or settings changed.
            const allowed = this.automaticCandidates(this.state.servers);
            const previous = allowed.find((item) => item.id === this.rollbackServerId);
            this.rollbackServerId = null;
            if (previous && previous.id !== previousServerId) {
              server = previous;
              rollback = true;
            } else {
              await this.pingServers();
              this.assertCurrentConnection(generation);
              const pool = this.automaticCandidates(this.state.servers);
              let candidates = pool.filter((item) => !this.failedServerIds.has(item.id));
              if (!candidates.length) {
                this.failedServerIds.clear();
                candidates = pool;
              }
              const reachable = candidates.filter((item) => this.state.serverLatencies[item.id] != null);
              server = this.bestServer(reachable.length ? reachable : candidates);
            }
          }
          if (!server || (!this.state.settings.automaticServer && previousServerId !== EXTERNAL_AUTO_ID && server.id !== previousServerId)) {
            this.patch({ status: "error", statusDetail: this.uiText("Выберите доступный сервер.", "Choose an available server."), sessionStartedAt: null });
            void this.telemetry.finish("error", "server_unavailable");
            return;
          }
          const failover = this.state.settings.automaticServer && server.id !== previousServerId;
          this.telemetry.record((session) => session.recovery(rollback ? "rollback" : failover ? "failover" : "reconnect_same"));
          const cause = replacing ? "reconnect" : this.recoveryCause ?? "reconnect";
          progress = this.recordAttempt(server, rollback ? "rollback" : failover ? "failover" : cause);
          if (this.state.settings.automaticServer || replacing) {
            progress.reach("profile", "config_invalid");
            this.lastConfig = this.buildAllowedTunnelConfig(this.serviceProfileFor(server), server);
            this.lastTuic = server.tuic;
            this.lastTrustTunnel = server.trustTunnel;
            if (this.state.settings.automaticServer && server.id !== this.state.selectedServerId) {
              this.patch({ selectedServerId: server.id });
              await this.persistSelectedServer(server.id);
              this.assertCurrentConnection(generation);
            }
          }
          if (!this.lastConfig) throw new Error("Нет конфигурации VPN");
          progress.reach("tun", "helper_failed");
          if (this.state.settings.killSwitch) await this.killSwitch.enable();
          if (this.state.settings.preventDnsLeaks) await this.dnsLeakProtection.enable();
          progress?.reach("core", "core_start_failed");
          await this.startXray(this.lastConfig, generation);
          this.recordNetwork();
          progress?.reach("verify", "timeout");
          await this.verifyTunnelReadiness(generation, (codes) => progress?.reach("verify", codes[0] ?? "other"));
          this.assertCurrentConnection(generation);
          this.reconnectAttempts = 0;
          this.tunnelHealthFailures = 0;
          this.failedServerIds.clear();
          this.recoveryCause = null;
          this.patch({ status: "connected", statusDetail: this.connectedDetail(this.selectedServer()),
            sessionStartedAt: this.state.sessionStartedAt ?? Date.now() });
          this.recordConnected();
        } catch (error) {
          try {
            await this.xray.stop();
          } catch (stopError) {
            this.addLog(`Остановка туннеля: ${messageOf(stopError)}`);
          }
          if (generation !== this.connectionGeneration) return;
          progress?.fail();
          if (this.state.selectedServerId) this.failedServerIds.add(this.state.selectedServerId);
          this.addLog(`Переподключение: ${messageOf(error)}`);
          this.scheduleTunnelRestore(Math.min(30_000, 1_000 * 2 ** Math.min(++this.reconnectAttempts, 5)));
          this.suggestAlternativeServer();
        }
      }).catch((error: unknown) => this.addLog(`Восстановление туннеля: ${messageOf(error)}`));
    }, delayMs);
  }

  /** A match whose UDP crosses the game nodes: restarting or moving the tunnel would drop it. */
  private liveMatch(): boolean {
    return this.state.settings.gameEnabled === true && this.xray.isRunning() && this.xray.gameFallback !== "tunnel"
      && Boolean(this.xray.gameRuntimeSnapshot?.currentMatch);
  }

  /** A chosen game is running or a match is live: a core restart now would disconnect it. */
  private gameSessionActive(): boolean {
    return this.xray.isRunning() && ((this.state.settings.gameEnabled === true && this.gamePlaying) || this.liveMatch());
  }

  private holdRestartForGame(kind: "serviceRoutes" | "accountRules", what: string): void {
    const generation = this.connectionGeneration;
    if (this.heldRestart?.generation !== generation) this.heldRestart = { serviceRoutes: false, accountRules: false, generation };
    if (!this.heldRestart[kind]) this.addLog(`${what}: применим после игры, чтобы не разорвать матч`);
    this.heldRestart[kind] = true;
    this.heldRestartTimer ??= setInterval(() => void this.resumeHeldRestart(), HELD_RESTART_CHECK_MS);
  }

  private clearHeldRestart(): void {
    if (this.heldRestartTimer) clearInterval(this.heldRestartTimer);
    this.heldRestartTimer = null;
    this.heldRestart = null;
  }

  private async resumeHeldRestart(): Promise<void> {
    const held = this.heldRestart;
    if (!held) return this.clearHeldRestart();
    // A restart since then (server switch, recovery, reconnect) already built the new configuration.
    if (held.generation !== this.connectionGeneration || !this.xray.isRunning() || this.guestConnection.active) {
      return this.clearHeldRestart();
    }
    if (this.gameSessionActive() || this.state.busy || this.state.status !== "connected") return;
    this.clearHeldRestart();
    if (held.accountRules) {
      this.addLog("Игра завершена: применяем изменённые правила аккаунта");
      try {
        const generation = this.connectionGeneration + 1;
        await this.stopTunnelForReplacement();
        if (generation === this.connectionGeneration) await this.requestConnection("auto_connect", {});
      } catch (error) {
        this.addLog(`Правила аккаунта: ${messageOf(error)}`);
      }
      return;
    }
    this.addLog("Игра завершена: применяем новые сервисные маршруты");
    await this.applyServiceRoutes().catch(() => {});
  }

  private expediteRestore(): void {
    if (!this.reconnectTimer || this.waitingForNetwork || this.suspended) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.scheduleTunnelRestore(250);
  }

  // Local salted network keys exclude Levik's TUN. Only the transition and
  // interface type enter telemetry. A missing baseline is not proof of outage.
  private monitorTunnel(): void {
    if (this.suspended) return;
    const now = Date.now();
    if (this.guestConnection.active) {
      if (now >= this.nextHealthAt) {
        this.nextHealthAt = now + 15_000;
        void this.guestConnection.probe();
      }
      return;
    }
    if (this.state.status !== "connected" && this.state.status !== "reconnecting") return;
    let network: string | null;
    try { network = this.protocolHistory.networkKey(); } catch { network = this.observedNetwork; }
    const changed = this.observedNetwork !== network;
    if (changed) {
      const wasLost = this.networkLostAt !== null;
      this.networkLostAt = network === null ? now : null;
      this.observedNetwork = network;
      this.healthEpoch++;
      this.tunnelHealthFailures = 0;
      this.invalidateRouteMeasurements();
      const type = networkTypeOfInterface(this.xray.outboundInterfaceName ?? null);
      this.telemetry.record((session) => session.network(type, !network ? "lost" : wasLost ? "available" : "changed"));
      this.nextHealthAt = 0;
      if (network && this.state.status === "reconnecting") this.expediteRestore();
    }
    if (this.waitingForNetwork || this.state.status !== "connected" || this.tunnelHealthCheckRunning) return;
    if (!this.tunnelHealthFailures && now < this.nextHealthAt) return;
    this.nextHealthAt = now + 5_000;
    void this.verifyTunnelHealth(false, changed ? "network_change" : null);
  }

  private async verifyTunnelHealth(immediate = false, cause: AttemptCause | null = null): Promise<void> {
    if (this.guestConnection.active) return this.guestConnection.probe();
    if (this.tunnelHealthCheckRunning || this.state.status !== "connected" || this.suspended || this.waitingForNetwork) return;
    const generation = this.connectionGeneration, epoch = this.healthEpoch;
    if (cause) this.healthCause = cause;
    const selection = this.manualSwitchIntent, routes = this.xray.serviceRoutes, mainServerId = routes?.mainServerId;
    this.tunnelHealthCheckRunning = true;
    try {
      // Selection owns the live route while preparing/committing. A probe of
      // the previous target cannot authorize restarting its still-live core.
      // A dead process bypasses this guard and retains normal recovery.
      const deferToSelection = (): boolean => {
        if (epoch !== this.healthEpoch) return true;
        if (!this.xray.isRunning()) return false;
        if (this.manualSwitchPending !== null || selection !== this.manualSwitchIntent || routes?.mainServerId !== mainServerId) {
          this.tunnelHealthFailures = 0;
          return true;
        }
        return false;
      };
      if (deferToSelection()) return;
      if (this.xray.isRunning() && routes?.mainSelectionCertain === false) {
        this.tunnelHealthFailures = 0;
        this.uncertainSince ??= Date.now();
        this.patch({ statusDetail: this.uiText("VPN работает, но текущий маршрут не подтверждён.", "The VPN is active, but the current route is unconfirmed.") });
        if (Date.now() - this.uncertainSince < 15_000 || this.liveMatch() || !this.state.settings.autoReconnect) return;
        // Re-acknowledge the installed target first. Probing the last known
        // outbound alone cannot tell which route is actually carrying traffic.
        await routes.setAutomaticEnabled(this.state.settings.automaticServer).catch(() => false);
        if (generation !== this.connectionGeneration || this.state.status !== "connected" || deferToSelection()) return;
        if (!routes.mainSelectionCertain) {
          if (this.liveMatch() || !this.state.settings.autoReconnect) return;
          this.telemetry.record((session) => session.probeFailed(["route_uncertain"]));
          this.recoveryReason = "probe";
          this.beginTunnelRecovery(this.uiText("Восстанавливаем маршрут VPN…", "Restoring VPN route…"));
          return;
        }
        this.patch({ hotSwitch: null, statusDetail: this.connectedDetail(this.selectedServer()) });
      }
      this.uncertainSince = null;
      let codes = ["no_vpn_network"];
      let healthy = false, controlHealthy = true;
      if (this.xray.isRunning()) {
        // Stats availability does not decide whether a working tunnel is restarted.
        if (routes?.authentication && (routes.active || routes.smartAutoActive)) controlHealthy = await this.xray.isHealthy();
        if (generation !== this.connectionGeneration || this.state.status !== "connected" || deferToSelection()) return;
        if (routes?.authentication) {
          // This authenticated fixed-outbound proxy is independent of QueryStats.
          // An API reply alone also cannot prove that the data plane works.
          codes = ["route_probe"];
          healthy = await routes.probeCurrent((failures) => { codes = failures; }).catch(() => false);
          // The two fixed IPs may be filtered even though ordinary traffic
          // works. Cross-check through the installed main balancer before
          // replacing the tunnel. Never test a direct, non-VPN connection.
          if (!healthy && (immediate || this.tunnelHealthFailures >= 2)) {
            const current = () => generation === this.connectionGeneration && epoch === this.healthEpoch
              && this.xray.isRunning() && routes.mainSelectionCertain && routes.mainServerId === mainServerId;
            if (current()) {
              healthy = await isTunnelHealthy({ proxyAuthorization: this.xray.healthAuthorization, shouldContinue: current,
                onFailure: (failures) => { codes = [...codes, ...failures]; } });
            }
          }
        } else {
          healthy = await isTunnelHealthy({ proxyAuthorization: this.xray.healthAuthorization, onFailure: (failures) => { codes = failures; } });
        }
      }
      if (generation !== this.connectionGeneration || this.state.status !== "connected") return;
      if (deferToSelection() || (this.xray.isRunning() && routes?.mainSelectionCertain === false)) return;
      healthy = this.xray.isRunning() && healthy;
      this.tunnelHealthFailures = healthy ? 0 : this.tunnelHealthFailures + 1;
      this.telemetry.record((session) => {
        if (healthy) session.probeSucceeded();
        else session.probeFailed(codes);
      });
      if (healthy) this.healthCause = null;
      if (healthy && !controlHealthy && routes?.authentication) {
        this.patch({ statusDetail: routes.smartAutoActive
          ? this.uiText("Smart Auto временно недоступен. Текущее подключение сохранено.", "Smart Auto is temporarily unavailable. Your current connection stays active.")
          : "Управление маршрутами временно недоступно. Текущее подключение сохранено." });
        if (routes.smartAutoActive) void routes.refreshAutomatic();
        return;
      }
      if (!healthy && routes?.smartAutoActive && this.xray.isRunning()) void routes.refreshAutomatic();
      if (!healthy && (immediate || this.tunnelHealthFailures >= 3)) {
        // Recovery restarts the core and with it the game's paths: a match whose UDP
        // crosses the game nodes keeps them, and the tunnel recovers once it ends.
        if (this.liveMatch()) {
          if (!this.recoveryHeldForMatch) {
            this.recoveryHeldForMatch = true;
            this.addLog("VPN-сервер не передаёт трафик; матч идёт через игровые узлы, переподключение после матча");
            this.patch({ statusDetail: "Обычный VPN не отвечает. Переподключимся после матча: игра идёт через игровые узлы." });
          }
          return;
        }
        this.recoveryReason = "probe";
        this.beginTunnelRecovery("VPN-сервер перестал передавать трафик. Восстановление…", this.healthCause);
      } else if (healthy && this.recoveryHeldForMatch) {
        this.recoveryHeldForMatch = false;
        this.patch({ statusDetail: this.connectedDetail(this.selectedServer()) });
      }
    } catch (error) {
      this.addLog(`Проверка туннеля: ${messageOf(error)}`);
    } finally {
      this.tunnelHealthCheckRunning = false;
    }
  }

  private async verifyTunnelReadiness(generation: number, onFailure?: (codes: string[]) => void): Promise<void> {
    const routes = this.xray.serviceRoutes;
    if (routes?.authentication && await routes.probeCurrent().catch(() => false) && this.xray.isRunning()) return;
    let failures: string[] = [];
    const healthy = await isTunnelHealthy({
      proxyAuthorization: this.xray.healthAuthorization,
      startup: true,
      shouldContinue: () => generation === this.connectionGeneration && this.xray.isRunning(),
      onFailure: (codes) => { failures = codes; onFailure?.(codes); },
    });
    this.assertCurrentConnection(generation);
    if (healthy) return;
    // The core started, so these are this computer's problems, not the server's.
    if (!this.xray.isRunning()) {
      throw new CoreStartError("Ядро VPN завершилось сразу после запуска. Подключитесь снова; подробности — в журнале приложения.", false);
    }
    if (failures.length && failures.every((code) => code === "no_vpn_network")) {
      throw new CoreStartError("Ядро VPN запущено, но не принимает подключения на этом компьютере. Так бывает, когда его блокирует антивирус или файрвол: добавьте папку Levik VPN в исключения и подключитесь снова.", false);
    }
    throw new Error(this.uiText("Не удалось подтвердить доступ в интернет через VPN. Повторите подключение или выберите другой сервер.", "Could not confirm internet access through the VPN. Reconnect or choose another server."));
  }

  private runTunnelOperation(operation: () => Promise<void>): Promise<void> {
    const pending = this.tunnelOperation.then(operation);
    this.tunnelOperation = pending.catch(() => {});
    return pending;
  }

  private cancelTunnelRecovery(): void {
    this.cancelManualSwitch();
    this.cancelGameProbes();
    this.recoveryCause = null;
    this.rollbackServerId = null;
    this.networkLostAt = null;
    this.observedNetwork = null;
    this.uncertainSince = null;
    this.connectionGeneration += 1;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.tunnelHealthFailures = 0;
    this.failedServerIds.clear();
  }

  private assertCurrentConnection(generation: number): void {
    if (generation !== this.connectionGeneration) throw new Error("Подключение отменено");
  }

  private handleTrafficStats(downloadBytes: number, uploadBytes: number): void {
    if (this.guestConnection.active) {
      this.patch({ downloadBytes, uploadBytes });
      return;
    }
    if (this.state.settings.gameEnabled && this.profile?.subscriptionExpiresAt
      && !(Date.parse(this.profile.subscriptionExpiresAt) > Date.now()) && !this.enforcingGameExpiry) {
      this.enforcingGameExpiry = true;
      this.updateGame({ available: false, message: "Срок игрового доступа истёк. Game отключается." });
      void this.updateSettings({ gameEnabled: false }, "sync").catch(async () => {
        await this.xray.stop().catch(() => {});
        this.patch({ status: "error", statusDetail: this.uiText("Игровой доступ истёк. Обновите подписку и подключите VPN снова.", "Game access has expired. Refresh the subscription and reconnect.") });
      }).finally(() => { this.enforcingGameExpiry = false; });
    }
    if (this.state.settings.gameEnabled) {
      const runtime = this.xray.gameRuntimeSnapshot;
      const routeQualities = this.xray.gameRouteQualities;
      const quality = Object.fromEntries((this.profile?.game?.servers ?? []).flatMap((server, index) => {
        const measured = routeQualities?.[index]; return measured ? [[server.id, measured]] : [];
      }));
      if (this.pendingGameProfile && !this.applyingPendingGameProfile && !this.state.busy
        && (runtime?.activeFlowCount ?? 0) === 0 && !runtime?.currentMatch && this.xray.pauseNewGameFlowsIfIdle()) {
        const pending = this.pendingGameProfile; this.pendingGameProfile = null;
        this.applyingPendingGameProfile = true;
        void this.applyTunnelProfile(pending).catch(() => {
          this.xray.resumeNewGameFlows();
          this.updateGame({ message: "Не удалось применить обновлённый список игровых узлов. Переподключите VPN." });
        }).finally(() => { this.applyingPendingGameProfile = false; });
      }
      this.updateGame({ multipath: this.xray.gameMultipathStats, runtime: runtime ?? null, quality });
      this.recordGameSessions(runtime);
      void this.checkPlayingGames();
      if (runtime?.currentMatch && runtime.selectedExitId) {
        const gameId = runtime.gameId ?? this.currentGameId;
        const bestExitId = runtime.shadowAlternative?.nodeId ?? runtime.selectedExitId;
        const comparison = runtime.exits.find((exit) => exit.nodeId === bestExitId);
        const key = `${gameId}:${runtime.currentMatch.address}:${bestExitId}`;
        if (comparison && comparison.confidence !== "access" && comparison.confidence !== "unavailable" && key !== this.gameLastHistoryKey) {
          this.gameLastHistoryKey = key;
          void this.gameHistory.record(gameId, runtime.currentMatch.address, runtime.currentMatch.region, bestExitId).catch(() => {});
        }
      }
      const report = runtime?.matchReport;
      const region = runtime?.lastMatch?.region;
      if (app.isPackaged && this.state.settings.gameRegionTelemetry === true && report && report.endedAt > this.gameLastRegionReportAt
        && region && /^[A-Z]{2}$/.test(region)) {
        this.gameLastRegionReportAt = report.endedAt;
        void this.gameRegionTelemetry.sendGameRegions([{ region, matches: 1 }]);
      }
    }
    const downloaded = downloadBytes >= this.lastRawDownload ? downloadBytes - this.lastRawDownload : downloadBytes;
    const uploaded = uploadBytes >= this.lastRawUpload ? uploadBytes - this.lastRawUpload : uploadBytes;
    this.trafficHistory.record(downloaded, uploaded);
    if (downloadBytes < this.lastRawDownload) this.trafficDownloadOffset += this.lastRawDownload;
    if (uploadBytes < this.lastRawUpload) this.trafficUploadOffset += this.lastRawUpload;
    this.lastRawDownload = downloadBytes;
    this.lastRawUpload = uploadBytes;
    const totalDownload = this.trafficDownloadOffset + downloadBytes;
    const totalUpload = this.trafficUploadOffset + uploadBytes;
    this.idleMeter.record(totalDownload + totalUpload, Date.now());
    // A tunnel that sends but hardly receives: the same check as after connecting.
    if (this.state.status === "connected" && !this.state.settings.gameEnabled && this.freezeDetector.record(totalDownload, totalUpload, Date.now())) {
      this.addLog("Smart Auto: туннель отправляет, но почти не получает данные; проверяем трафик");
      this.launchTrafficCheck(0, true);
    }
    if (totalDownload !== this.state.downloadBytes || totalUpload !== this.state.uploadBytes) {
      this.patch({ downloadBytes: totalDownload, uploadBytes: totalUpload, trafficHistory: this.trafficHistory.history() });
    }
  }

  /**
   * Opens the boundary for the tunnel adapter. Should Windows refuse, the tunnel
   * runs without the Kill Switch: failing the connection would release the
   * boundary anyway and leave the traffic outside any VPN.
   */
  private async allowTunnelThroughKillSwitch(): Promise<void> {
    try {
      await this.killSwitch.allowTunnel();
      this.killSwitchFailure = null;
    } catch (error) {
      if (!(error instanceof KillSwitchError)) throw error;
      const code = `killswitch_${error.exitCode}`;
      this.telemetry.record((session) => session.coreLog(code));
      await this.killSwitch.disable();
      this.killSwitchFailure = `ошибка Windows ${error.exitCode}`;
      this.addLog(`${error.message}. VPN работает без Kill Switch`);
    }
  }

  private connectedDetail(server: TunnelServer | null): string {
    if (this.xray.serviceRoutes?.mainSelectionCertain === false) return this.uiText("VPN работает, но текущий маршрут не подтверждён.", "The VPN is active, but the current route is unconfirmed.");
    if (this.xray.serviceRoutes?.active) return this.serviceConnectionDetail(server);
    const name = server?.name ?? "VPN";
    return this.killSwitchFailure
      ? this.uiText(`Защищено через ${name}. Kill Switch не включился (${this.killSwitchFailure})`, `Protected through ${name}. Kill Switch could not turn on (${this.killSwitchFailure}).`)
      : this.uiText(`Защищено через ${name}`, `Protected through ${name}`);
  }

  private async startXray(config: Record<string, unknown>, generation: number): Promise<void> {
    this.assertTunnelProtocols(config);
    if (this.guestConnection.active) throw new Error("Гостевой режим уже управляет подключением.");
    this.assertCurrentConnection(generation);
    // Recovery can restart a retained config after its source profile changed.
    // Keep the original fingerprint for retained configs, capture new builds once.
    if (!this.installedMainSources.has(config)) this.rememberInstalledMainSources(config);
    const gameTuic = this.state.settings.gameEnabled && this.profile?.game?.enabled
      ? this.profile.game.servers.flatMap((server, index) => server.tuic ? [{ tag: gameTag(index), endpoint: server.tuic }] : []) : [];
    const current = (): boolean => generation === this.connectionGeneration;
    try {
      await this.xray.start(config, this.lastTuic, gameTuic, current, undefined, this.lastTrustTunnel);
    } catch (error) {
      // A core left from a crash holds the adapter or a port: it is always ours to end.
      if (!(error instanceof CoreStartError) || !error.retryable || !current() || !await this.stopLeftoverCores()) throw error;
      this.assertCurrentConnection(generation);
      this.assertTunnelProtocols(config);
      await this.xray.start(config, this.lastTuic, gameTuic, current, undefined, this.lastTrustTunnel);
    }
    // Internal retries can succeed. Preserve their core_log events without
    // labelling a later traffic check as another failure to start the core.
    this.coreFailure = null;
    try {
      this.assertTunnelProtocols(config);
      this.assertCurrentConnection(generation);
      await this.allowTunnelThroughKillSwitch();
      this.assertTunnelProtocols(config);
      this.assertCurrentConnection(generation);
      if (this.state.settings.gameEnabled) {
        this.cancelGameProbes();
        this.assertCurrentConnection(generation);
        if (this.gamePassword) {
          const quality = this.state.game?.quality ?? {};
          const candidates = (this.profile?.game?.servers ?? []).map((server, index) => ({ server, index }))
            .filter(({ server }) => ["hysteria", "tuic", "vless"].includes(String(server.outbound.protocol)))
            .sort((a, b) => (quality[a.server.id]?.latencyMs ?? Infinity) - (quality[b.server.id]?.latencyMs ?? Infinity))
            .map(({ server, index }) => ({ index, port: GAME_PROBE_PORT + index, ...(server.nodeId ? { nodeId: server.nodeId } : {}),
              reliable: streamTransport(server.outbound) }));
          const ids = this.state.settings.gameIds ?? [];
          const gameId = ids.length === 1 && !this.state.settings.gameProcesses?.length ? ids[0]! : "custom";
          this.currentGameId = gameId;
          const preference = this.state.settings.gameRouteId;
          const preferredExitId = this.profile?.game?.servers.find((server) => server.id === preference)?.nodeId ?? preference ?? null;
          try {
            const source = physicalGameSourceAddress(this.xray.outboundInterfaceName);
            await this.xray.connectGameMultipath(candidates, this.gamePassword, {
              nodes: this.profile?.game?.nodes ?? [], preferredExitId, protection: this.state.settings.gameProtection !== false,
              gameId, exitScope: gameExitScope(this.state.settings), history: this.gameHistory.snapshot(gameId),
              directSocksPort: GAME_DIRECT_PORT,
              ...(this.profile?.game?.relayToken ? { relayToken: this.profile.game.relayToken } : {}),
              ...(source ? { measureDirect: async (targets, signal): Promise<ProbeMeasurement[]> =>
                (await measureDirectGameTargets(targets, source, signal)).map(({ address, port, quality: measurement }) => ({
                  address, port, medianMs: measurement.latencyMs, p95Ms: measurement.p95Ms, jitterMs: measurement.jitterMs,
                  lossPercent: measurement.lossPercent, method: measurement.method === "unknown" ? "unavailable" : measurement.method === "echo" ? "icmp" : measurement.method,
                  sampleCount: measurement.samples, measuredAt: new Date(measurement.measuredAt).toISOString(),
                })) } : {}),
            });
            this.assertCurrentConnection(generation);
            const healthy = (this.profile?.game?.servers ?? []).flatMap((server, routeIndex) => {
              const measured = this.xray.gameRouteQualities[routeIndex];
              return measured?.latencyMs != null && measured.lossPercent <= 25
                && !this.profile?.game?.nodes?.some((node) => node.nodeId === server.nodeId && node.state !== "enabled")
                ? [{ routeIndex, latencyMs: measured.latencyMs }] : [];
            }).sort((a, b) => a.latencyMs - b.latencyMs);
            const exitPreference = preferredExitId ?? this.gameHistory.preferredExit(gameId);
            const primary = healthy.find((path) => this.profile?.game?.servers[path.routeIndex]?.nodeId === exitPreference) ?? healthy[0];
            if (!primary) throw new Error("No Game path");
            // Multipath's first exit. The game's TCP (login, lobby) is already on the ordinary tunnel.
            await this.xray.selectGameRoute(primary.routeIndex);
            this.updateGame({ activeRouteId: this.profile?.game?.servers[primary.routeIndex]?.id ?? null });
            const dataAbort = new AbortController();
            this.gameProbeAbort = dataAbort;
            const dataCheck = await measureGameDataRoute(GAME_DATA_PROBE_PORT, this.gamePassword,
              AbortSignal.any([dataAbort.signal, AbortSignal.timeout(12_000)])).finally(() => {
                if (this.gameProbeAbort === dataAbort) this.gameProbeAbort = null;
              });
            this.assertCurrentConnection(generation);
            if (dataCheck.latencyMs === null || dataCheck.lossPercent > 25) throw new Error("Game UDP validation failed");
            await this.xray.selectGameUdpRoute(null);
            this.updateGame({ phase: "ready", message: null });
          } catch {
            this.assertCurrentConnection(generation);
            // A game is never left without a network. The fallback holds until
            // reconnect, so a match that starts on it never changes its exit.
            await this.useGameFallback(generation);
          }
          this.assertCurrentConnection(generation);
          this.updateGame({ multipath: this.xray.gameMultipathStats, runtime: this.xray.gameRuntimeSnapshot ?? null });
          void this.checkPlayingGames(true);
        }
      }
    } catch (error) {
      await this.xray.stop();
      throw error;
    }
  }

  /** Keeps the running and finished match connections in the local session history. */
  private recordGameSessions(runtime: GameRuntimeSnapshot | undefined): void {
    const game = this.profile?.game;
    const records = ([[runtime?.liveMatchReport, true], [runtime?.matchReport, false]] as const).flatMap(([report, live]) => {
      if (!report) return [];
      const record = sessionRecord(report, live, (routeIndex, entryNodeId) => {
        const entry = game?.nodes?.find((node) => node.nodeId === entryNodeId)?.name ?? game?.servers[routeIndex]?.name ?? "Игровой путь";
        return entryNodeId && report.exitId && entryNodeId !== report.exitId ? `${entry} → ${report.exitName ?? "игровой выход"}` : entry;
      });
      return record ? [record] : [];
    });
    if (this.gameSessions.update(records)) this.updateGame({ sessions: this.gameSessions.snapshot() });
  }

  /** Multipath did not pass its check: game UDP joins its TCP on the ordinary VPN. A single
   * game node is never used unchecked, since one that answers echoes may still drop the match. */
  private async useGameFallback(generation: number): Promise<void> {
    try {
      await this.xray.routeGameThroughTunnel();
      this.assertCurrentConnection(generation);
      // Levik Game alone has no ordinary VPN: the fallback is the direct connection.
      const path = this.profile?.gameOnly ? "напрямую" : "через обычный VPN";
      this.addLog(`Game: игровой канал не прошёл проверку; игра идёт ${path}`);
      this.updateGame({ activeRouteId: null, phase: "degraded",
        message: `Игровой канал не прошёл проверку: игра идёт ${path} без игровой оптимизации. Переподключите VPN между матчами, чтобы попробовать снова.` });
    } catch {
      this.assertCurrentConnection(generation);
      this.updateGame({ phase: "degraded", message: "Не удалось подготовить игровой маршрут. Переподключите VPN." });
    }
  }

  private async checkPlayingGames(force = false): Promise<void> {
    if (process.platform !== "win32" || this.gameProcessCheckRunning || (!force && Date.now() - this.gameProcessCheckAt < 15_000)) return;
    this.gameProcessCheckAt = Date.now(); this.gameProcessCheckRunning = true;
    const generation = this.connectionGeneration;
    try {
      const selected = new Set(gameProcesses(this.state.settings).map((name) => name.toLowerCase()));
      const processes = await listWindowsProcesses();
      if (generation !== this.connectionGeneration || !this.state.settings.gameEnabled) return;
      const playing = processes.some((entry) => entry.running && selected.has(entry.name.toLowerCase()));
      const runningNames = new Set(processes.filter((entry) => entry.running).map((entry) => entry.name.toLowerCase()));
      const activeGames = GAMES.filter((game) => this.state.settings.gameIds?.includes(game.id)
        && game.processes.some((name) => runningNames.has(name.toLowerCase())));
      const customRunning = this.state.settings.gameProcesses?.some((name) => runningNames.has(name.toLowerCase()));
      const gameId = activeGames.length === 1 && !customRunning ? activeGames[0]!.id : "custom";
      if (gameId !== this.currentGameId) {
        this.currentGameId = gameId;
        this.xray.updateGameOptions({ gameId, history: this.gameHistory.snapshot(gameId) });
      }
      this.xray.setGamePlaying(playing);
      if (playing && !this.gamePlaying) void this.measureGameRoutes(true);
      this.gamePlaying = playing;
    } catch { /* Process list may be unavailable; traffic observation still works. */ }
    finally { this.gameProcessCheckRunning = false; }
  }

  private startKillSwitchHealthMonitor(): void {
    if (this.killSwitchHealthTimer) return;
    this.killSwitchHealthTimer = setInterval(() => void this.verifyKillSwitchBoundary(), 2_000);
  }

  private stopKillSwitchHealthMonitor(): void {
    if (this.killSwitchHealthTimer) clearInterval(this.killSwitchHealthTimer);
    this.killSwitchHealthTimer = null;
  }

  private async verifyKillSwitchBoundary(): Promise<void> {
    if (this.killSwitchHealthCheckRunning || !this.killSwitchProtectionRequired() || !this.killSwitch.isActive()) return;
    this.killSwitchHealthCheckRunning = true;
    try {
      const restored = await this.killSwitch.ensureActive(() => this.killSwitchProtectionRequired());
      if (!restored) return;
      if (!this.killSwitchProtectionRequired()) {
        await this.killSwitch.disable();
        return;
      }
      if (this.xray.isRunning()) await this.killSwitch.allowTunnel();
      this.addLog("Kill Switch: системная защита восстановлена");
    } catch (error) {
      this.addLog(`Проверка Kill Switch: ${messageOf(error)}`);
    } finally {
      this.killSwitchHealthCheckRunning = false;
    }
  }

  private killSwitchProtectionRequired(): boolean {
    return this.killSwitchHealthTimer !== null
      && (this.guestConnection.active || this.state.settings.killSwitch)
      && ["connecting", "connected", "reconnecting", "error"].includes(this.state.status);
  }

  private async stopTunnelForReplacement(): Promise<void> {
    if (this.guestConnection.active) throw new Error(this.uiText("Сначала завершите гостевой режим.", "End guest mode first."));
    this.cancelRouteProbes();
    this.cancelTunnelRecovery();
    this.nextAttemptCause = "server_switch";
    this.patch({ status: "reconnecting", statusDetail: this.uiText("Применение изменений соединения…", "Applying connection changes…") });
    const generation = this.connectionGeneration;
    try {
      await this.runTunnelOperation(() => this.xray.stop());
    } catch (error) {
      if (generation === this.connectionGeneration) {
        this.patch({ status: "error", statusDetail: messageOf(error), sessionStartedAt: null });
      }
      throw error;
    }
    if (generation !== this.connectionGeneration) return;
    this.lastConfig = null;
    this.lastTrustTunnel = undefined;
    this.lastTuic = undefined;
  }

  private connectionRequested(): boolean {
    if (this.guestConnection.active) return false;
    return this.xray.isRunning() || ["connecting", "connected", "reconnecting"].includes(this.state.status)
      || (this.state.status === "error" && this.killSwitch.isActive());
  }

  private resetTrafficStats(): void {
    this.idleMeter.reset();
    this.trafficDownloadOffset = 0;
    this.trafficUploadOffset = 0;
    this.lastRawDownload = 0;
    this.lastRawUpload = 0;
  }

  private externalSelected: TunnelServer | null = null;
  private externalProfileFetchedAt = 0;

  private async selectExternalRoute(): Promise<boolean> {
    const profile = this.profile;
    if (!profile || !profile.externalPool?.servers.length) throw new Error(this.uiText("Нет сохранённого списка безлимитных серверов. Обновите подписку при доступном интернете.", "No unlimited servers are saved. Refresh the subscription when you are online."));
    if (profile.subscriptionExpiresAt && Date.parse(profile.subscriptionExpiresAt) <= Date.now()) throw new Error(this.uiText("Срок подписки истёк", "The subscription has expired."));
    const abort = new AbortController();
    this.routeProbeAbort?.abort(); this.routeProbeAbort = abort;
    const intent = this.connectionIntent;
    const saved = this.externalSelected?.id;
    const servers = [...profile.externalPool.servers].sort((a, b) => Number(b.id === saved) - Number(a.id === saved));
    this.patch({ status: "connecting", busy: true, statusDetail: this.uiText("Проверяем интернет через безлимитные серверы…", "Checking connectivity through unlimited servers…") });
    try {
      const winner = await findExternalServer({ servers, signal: abort.signal,
        progress: (externalPoolProgress) => { if (!abort.signal.aborted) this.patch({ externalPoolProgress }); },
        verify: async (server, signal) => {
          const session = await openRouteProbe(this.xray.executablePath(), {
            id: server.id, routeKey: server.id, tag: server.tag,
            config: this.routeProbeSource(server),
          }, signal);
          try { return await session.verifyData?.() === true; } finally { await session.close(); }
        },
      });
      if (abort.signal.aborted || intent !== this.connectionIntent || profile !== this.profile) return false;
      if (!winner) throw new Error(this.uiText("Проверили сохранённые серверы: ни один не передаёт трафик. Обновите список или повторите позже.", "None of the saved servers can carry traffic. Refresh the list or try again later."));
      this.externalSelected = winner;
      return true;
    } catch (error) {
      if (abort.signal.aborted) return false;
      this.patch({ status: "error", statusDetail: messageOf(error) });
      throw error;
    } finally {
      if (this.routeProbeAbort === abort) {
        this.routeProbeAbort = null;
        this.patch({ externalPoolProgress: null, busy: false,
          ...(abort.signal.aborted && !this.xray.isRunning() ? { status: "disconnected" as const, statusDetail: null } : {}) });
      }
    }
  }

  private selectedServer(): TunnelServer | null {
    if (this.state.selectedServerId === EXTERNAL_AUTO_ID) return this.externalSelected;
    return this.state.servers.find((item) => item.id === this.state.selectedServerId)
      ?? this.bestServer(this.state.servers)
      ?? null;
  }

  private maintenanceWindows() {
    return this.remoteStored?.config.maintenance ?? [];
  }

  /** Node load by server id for the list; a full node shows as full. */
  private serverLoad(now: number): Record<string, number> {
    const view = this.loadView(now);
    const marked: Record<string, number> = {};
    if (view.ageMs >= LOAD_FORGET_MS) return marked;
    for (const server of this.state.servers) {
      const value = nodeLoadForServer(view.full, server) !== null ? 1 : nodeLoadForServer(view.load, server);
      if (value !== null) marked[server.id] = value;
    }
    return marked;
  }

  /**
   * The newest load the app has: the live answer, or the configuration's
   * when that came later (an older website has no live endpoint).
   */
  private loadView(now: number): {
    load: Record<string, number>;
    ageMs: number;
    full: Record<string, number>;
    quality: Record<string, number>;
  } {
    const live = this.liveLoad;
    const config = this.remoteStored;
    const useLive = live !== null && (config === null || live.fetchedAt >= config.fetchedAt);
    const fetchedAt = useLive ? live.fetchedAt : config?.fetchedAt ?? 0;
    const fullFresh = live !== null && now - live.fetchedAt < LOAD_FORGET_MS;
    return {
      load: useLive ? live.load : config?.config.nodeLoad ?? {},
      ageMs: now - fetchedAt,
      full: Object.fromEntries((fullFresh ? live.full : []).map((id) => [id, 1])),
      quality: currentQuality(live, now),
    };
  }

  /**
   * Asks for the live load when the last answer is older than [maxAgeMs] and
   * waits [waitMs] at most: a slow answer serves the next choice.
   */
  private async refreshLiveLoad(maxAgeMs = LIVE_LOAD_MAX_AGE_MS, waitMs = 1_500): Promise<void> {
    if (this.liveLoad && Date.now() - this.liveLoad.fetchedAt < maxAgeMs) return;
    this.liveLoadRefresh ??= (async () => {
      const throughTunnel = this.tunnelActive();
      const answer = await this.liveLoadClient.fetch(this.liveLoad?.etag ?? null);
      if (!answer) return;
      const now = Date.now();
      this.liveLoad = mergeLiveLoad(this.liveLoad, answer, now, throughTunnel);
      this.trackFullServers(now);
      const load = this.serverLoad(now);
      if (JSON.stringify(load) !== JSON.stringify(this.state.serverLoad)) this.patch({ serverLoad: load });
    })().catch(() => {}).finally(() => {
      this.liveLoadRefresh = null;
    });
    await Promise.race([this.liveLoadRefresh, delay(waitMs)]);
  }

  /** Remembers since when each server's node has been full; a node with room again is forgotten. */
  private trackFullServers(now: number): void {
    const full = this.loadView(now).full;
    for (const server of this.state.servers) {
      if (nodeLoadForServer(full, server) === null) this.fullSince.delete(server.id);
      else if (!this.fullSince.has(server.id)) this.fullSince.set(server.id, now);
    }
  }

  /**
   * Stage 4, docs/app-platform.md "Smart Auto": an automatic connection on a
   * node that stayed full moves, but only while it is idle, so nothing the
   * user does is cut, and at most every half hour.
   */
  private async checkOverload(current: TunnelServer, now: number): Promise<void> {
    if (this.xray.serviceRoutes?.smartAutoActive) return;
    if (this.overloadMoving || !this.state.settings.automaticServer || isHomeRoadServer(current.name) || current.tuic) return;
    const since = this.fullSince.get(current.id) ?? null;
    if (since === null) return;
    // Confirm with fresh readings while the node is full.
    void this.refreshLiveLoad(FULL_NODE_RECHECK_MS, 0);
    const due = (bestScore: number | null) => overloadMoveDue({
      fullSince: this.fullSince.get(current.id) ?? null,
      loadAgeMs: now - (this.liveLoad?.fetchedAt ?? 0),
      idle: this.idleMeter.idle(now),
      lastMoveAt: this.lastOverloadMoveAt,
      currentScore: this.currentScore(current, now),
      bestScore,
      now,
    });
    // Everything but the comparison first: pings cost something.
    if (!due(0)) return;
    this.overloadMoving = true;
    try {
      await this.pingServers();
      const others = this.automaticCandidates(this.state.servers.filter((item) => item.id !== current.id));
      const best = this.rankServers(others)[0];
      const target = best ? others.find((item) => item.id === best.id) : undefined;
      if (!best || !target || this.fullSince.has(target.id) || !due(best.score)) return;
      if (this.state.status !== "connected" || this.state.selectedServerId !== current.id) return;
      this.lastOverloadMoveAt = Date.now();
      this.addLog(`Smart Auto: сервер ${current.name} перегружен, переключение на ${target.name}`);
      this.nextAttemptCause = "server_switch";
      await this.selectServer(target.id);
      if (this.state.status === "connected") this.patch({ statusDetail: this.uiText(`Сервер «${current.name}» перегружен. Переключились на «${target.name}»`, `${current.name} is overloaded. Switched to ${target.name}.`) });
    } catch (error) {
      this.addLog(`Smart Auto: переключение с перегруженного сервера: ${messageOf(error)}`);
    } finally {
      this.overloadMoving = false;
    }
  }

  private currentScore(server: TunnelServer, now: number): number {
    const history = this.protocolHistory.current();
    const network = this.protocolHistory.networkKey();
    return smartScore(this.smartCandidate(server, this.loadView(now), now, history, network, this.serverRelayHosts()), currentAdvice(this.remoteStored, now));
  }

  /** Servers the list marks as under maintenance, with the end of the work. */
  private serverMaintenance(now: number): Record<string, number> {
    const marked: Record<string, number> = {};
    for (const server of this.state.servers) {
      const window = maintenanceFor(this.maintenanceWindows(), nodeIdForServer(server), now);
      if (window) marked[server.id] = window.endsAt;
    }
    return marked;
  }

  /**
   * Moves off a server before its maintenance starts: as soon as the connection
   * is idle, and two minutes before the start at the latest. docs/app-platform.md.
   */
  private async checkMaintenance(): Promise<void> {
    if (this.guestConnection.active) return;
    if (await this.enforceProtocolRestrictions()) return;
    const now = Date.now();
    const marked = this.serverMaintenance(now);
    if (JSON.stringify(marked) !== JSON.stringify(this.state.serverMaintenance)) this.patch({ serverMaintenance: marked });
    const load = this.serverLoad(now);
    if (JSON.stringify(load) !== JSON.stringify(this.state.serverLoad)) this.patch({ serverLoad: load });
    if (this.maintenanceMoving || this.state.busy || this.state.status !== "connected" || !this.xray.isRunning()) return;
    const current = this.selectedServer();
    if (!current) return;
    const move = maintenanceMove(maintenanceFor(this.maintenanceWindows(), nodeIdForServer(current), now), now);
    if (this.xray.serviceRoutes?.smartAutoActive) {
      if (now >= this.nextConnectedLoadAt) {
        this.nextConnectedLoadAt = now + LIVE_LOAD_CONNECTED_EVERY_MS / 2 + Math.floor(Math.random() * 5_000);
        void this.refreshLiveLoad(0, 0);
      }
      return;
    }
    if (move === "stay") {
      if (this.state.settings.automaticServer) {
        // Spread polling across installs; the 15s maintenance tick bounds the
        // interval to 30s, within the agents' 45s sample freshness window.
        if (now >= this.nextConnectedLoadAt) {
          this.nextConnectedLoadAt = now + LIVE_LOAD_CONNECTED_EVERY_MS / 2 + Math.floor(Math.random() * 5_000);
          void this.refreshLiveLoad(0, 0);
        }
        // A live match is never moved: its UDP crosses the game nodes.
        if (!this.gamePlaying && !this.liveMatch()) await this.checkOverload(current, now);
      }
      return;
    }
    // A running game is not idle. A live match is never moved, not even right before the work:
    // its UDP crosses the game nodes, and the tunnel recovers after the match.
    if ((move === "when-idle" && (!this.idleMeter.idle(now) || this.gamePlaying)) || this.liveMatch()) return;
    // The same country first, docs/app-platform.md "Server list".
    const others = this.state.servers.filter((item) => item.id !== current.id);
    const neighbours = countryServers(others, current.countryCode);
    const target = [neighbours, others]
      .map((pool) => this.bestServer(pool))
      .find((item) => item && !maintenanceFor(this.maintenanceWindows(), nodeIdForServer(item), now));
    if (!target) return;
    this.maintenanceMoving = true;
    try {
      this.addLog(`Обслуживание сервера ${current.name}: переключение на ${target.name}`);
      await this.selectServer(target.id);
      this.emit("notify", {
        title: `Сервер «${current.name}» уходит на обслуживание`,
        body: `Levik VPN заранее переключился на «${target.name}».`,
        tab: "home",
      });
    } catch (error) {
      this.addLog(`Переключение перед обслуживанием: ${messageOf(error)}`);
    } finally {
      this.maintenanceMoving = false;
    }
  }

  private trialContext(): SiteTrialContext | null {
    const token = this.accessToken, subscription = this.profile?.subscriptionId;
    if (!token || !subscription || this.guestConnection.active) return null;
    const generation = this.diagnosisGeneration, network = this.protocolHistory.networkKey();
    const sameSession = () => token === this.accessToken && !this.guestConnection.active;
    const current = () => sameSession() && generation === this.diagnosisGeneration &&
      this.profile?.subscriptionId === subscription && network === this.protocolHistory.networkKey();
    return {
      token, device: this.identity.deviceId(), locale: this.uiLocale(), sameSession, current,
      read: () => this.api.serviceRules(token),
      write: (change) => this.api.serviceRules(token, change),
      refresh: async () => {
        if (sameSession() && this.state.status === "connected" && this.xray.isRunning()) await this.applyServiceRoutes();
      },
      live: () => {
        const server = this.activeMainServer();
        if (!sameSession() || this.state.status !== "connected" || !this.xray.isRunning() || !server || this.state.busy
          || this.state.settings.splitTunnelMode !== "off" && this.state.settings.splitTunnelProcesses.length
          || this.state.hotSwitch?.phase === "preparing" || this.xray.serviceRoutes?.mainSelectionCertain === false
          || server.id.startsWith("external:") || isHomeRoadServer(server.name) || this.state.settings.gameEnabled) return null;
        return { policy: this.serviceProfileFor(server).serviceRoutes, status: this.xray.serviceRoutes?.snapshot,
          country: server.countryCode.toUpperCase() };
      },
      check: (site) => checkSite({ site }, publicIp, (url, init) => net.fetch(url, init)),
    };
  }

  async serviceTrial(action: SiteTrialAction, id: string): Promise<DiagnosisSummary> {
    const context = this.trialContext();
    if (!context || this.diagnosisPromise || this.lastDiagnosis?.summary.trial?.id !== id) {
      return repairResult("cancelled", this.uiLocale());
    }
    const generation = this.diagnosisGeneration;
    this.diagnosisPromise = this.routeTrial.execute(context, action, id).finally(() => { this.diagnosisPromise = null; });
    const result = await this.diagnosisPromise;
    if (generation === this.diagnosisGeneration && context.sameSession()) this.lastDiagnosis = { at: Date.now(), summary: result };
    return result;
  }

  private async runDiagnosis(site?: SiteRequest): Promise<DiagnosisSummary> {
    if (this.guestConnection.active || !this.accessToken) throw new Error(this.uiText("Войдите в аккаунт", "Sign in first"));
    const trial = this.trialContext();
    if (trial && !site) {
      const previous = await this.routeTrial.resume(trial);
      if (previous) return previous;
    }
    if (!site && this.state.status === "error" && this.killSwitchErrorCode !== null) {
      const code = this.killSwitchErrorCode;
      return {
        verdict: "KILL_SWITCH_ERROR", action: "support", actionLabel: this.uiText("Создать отчёт", "Create a report"),
        text: this.uiText(
          `Ошибка Kill Switch на этом компьютере (код ${code}). Создайте отчёт и отправьте его в поддержку.`,
          `Kill Switch failed on this computer (code ${code}). Create a report and send it to support.`,
        ),
      };
    }
    const token = this.accessToken, profile = this.profile, network = this.protocolHistory.networkKey();
    const vpn = vpnPhase(this.state.status);
    // Chromium's network stack follows the system's routing and proxy, as the user's apps do.
    const viaSystem = (url: string, init: RequestInit) => net.fetch(url, init);
    const online = net.isOnline();
    const [checks, captive, raw, selected] = await Promise.all([
      online ? checkServices(viaSystem) : Promise.resolve([]),
      online && vpn === "off" ? captivePortal(viaSystem, CAPTIVE_PROBE) : Promise.resolve(false),
      online ? this.remoteConfig.diagnose().catch(() => null) : Promise.resolve(null),
      site && online ? checkSite(site, publicIp, viaSystem) : null,
    ]);
    if (token !== this.accessToken || profile !== this.profile || network !== this.protocolHistory.networkKey()
      || vpn !== vpnPhase(this.state.status) || this.guestConnection.active) return repairResult("cancelled", this.uiLocale());
    const report = parseDiagnoseReport(raw);
    if (site && selected && !captive) {
      const result = serviceResult(site, selected, report, checks.some((item) => item.ok), this.uiLocale());
      result.route = routeExplanation(site, profile?.serviceRoutes, this.state.serviceRoutes, vpn === "connected",
        this.state.settings.splitTunnelMode !== "off", this.uiLocale());
      if (trial && site.site !== "custom" && vpn === "connected" && result.verdict === "SITE_FAILED" && checks.some((item) => item.ok)) {
        const offer = await this.routeTrial.propose(trial, site.site).catch(() => null);
        if (offer) result.trial = offer;
      }
      return result;
    }
    const server = this.activeMainServer() ?? this.selectedServer();
    const verdict = diagnosisVerdict({
      network: !online ? "none" : captive ? "captive" : "ok",
      cellular: false,
      vpn,
      serverCountry: server?.countryCode.toUpperCase() ?? null,
      serverNodeId: server ? nodeIdForServer(server) : null,
      protocol: server ? protocolOf(server) : null,
      failingServices: checks.filter((item) => !item.ok).map((item) => item.slug),
      anyServiceWorks: checks.some((item) => item.ok),
      report,
      now: Date.now(),
    });
    const summary = diagnosisSummary(verdict, { networkSettings: true, locale: this.uiLocale() });
    if (summary.action === "bestServer" && (site || vpn !== "connected")) {
      summary.action = "servers";
      summary.actionLabel = this.uiText("Выбрать сервер", "Choose a server");
    }
    if (summary.action === "connect" && accessView(this.state)) {
      summary.action = null;
      summary.actionLabel = null;
      summary.text = this.uiText("Проверьте доступ к подписке на главном экране.", "Check subscription access on the home screen.");
    }
    if (summary.action === "bestServer") {
      const currentId = this.activeMainServer()?.id;
      this.repairAllowed = () => token === this.accessToken && profile === this.profile
        && network === this.protocolHistory.networkKey() && currentId === this.activeMainServer()?.id;
    }
    this.addLog(`Диагностика: ${summary.verdict}`);
    return summary;
  }

  private async tryRepair(generation: number): Promise<DiagnosisSummary> {
    const locale = this.uiLocale();
    const routes = this.xray.serviceRoutes;
    const profile = this.profile, config = this.lastConfig, token = this.accessToken;
    const network = this.protocolHistory.networkKey(), intent = this.connectionIntent, selection = this.manualSwitchIntent;
    const automatic = this.state.settings.automaticServer;
    const ownsSession = () => this.connectionIntent === intent && this.manualSwitchIntent === selection
      && this.state.settings.automaticServer === automatic && this.state.status === "connected"
      && this.xray.isRunning() && this.xray.serviceRoutes === routes && this.lastConfig === config
      && this.accessToken === token && !this.guestConnection.active;
    const current = () => ownsSession() && this.profile === profile && generation === this.diagnosisGeneration
      && this.protocolHistory.networkKey() === network;
    if (!token || !profile || !routes?.mainSelectionCertain || !routes.mainServerId || this.state.busy
      || this.state.hotSwitch?.phase === "preparing" || !current()) return repairResult("none", locale);
    const target = this.bestServer(this.state.servers.filter((item) =>
      item.id !== routes.mainServerId && !isHomeRoadServer(item.name) && this.canManualHotSwitch(item.id)));
    if (!target) return repairResult("none", locale);
    this.repairTarget = target.id;
    try {
      return await tryAlternative({
        routes, id: target.id, current, locale, canRestoreAuto: () => automatic && ownsSession(),
        test: async () => {
          const checks = await checkServices((url, init) => net.fetch(url, init));
          return checks.some((item) => item.ok);
        },
      });
    } finally {
      this.repairTarget = null;
    }
  }

  private bestServer(servers: TunnelServer[], preferSni = false): TunnelServer | null {
    const eligible = this.automaticCandidates(servers);
    // Smart Auto: free, fast servers of protocols that carry traffic on this network.
    const best = this.rankServers(eligible, preferSni)[0];
    return eligible.find((item) => item.id === best?.id) ?? null;
  }

  /** Servers the automatic choice may take. */
  private automaticCandidates(servers: TunnelServer[]): TunnelServer[] {
    const disabled = this.disabledProtocols();
    servers = servers.filter((server) => !server.trustTunnel && server.id !== EXTERNAL_AUTO_ID && !disabled.has(protocolOf(server)));
    // A home exit («🏠») is only ever the user's own choice.
    const ordinary = servers.filter((item) => !isHomeRoadServer(item.name));
    const offered = ordinary.length ? ordinary : servers;
    // TUIC is an explicit per-server choice; automatic selection keeps Xray protocols.
    const xrayServers = offered.filter((item) => !item.tuic);
    const pool = xrayServers.length ? xrayServers : offered;
    const nonRussian = pool.filter((item) => item.countryCode.toUpperCase() !== "RU");
    // Servers going into maintenance are left out while others remain.
    return avoidMaintenance(nonRussian.length ? nonRussian : pool, this.maintenanceWindows(), nodeIdForServer, Date.now());
  }

  /** Best first, docs/app-platform.md "Smart Auto". */
  private rankServers(servers: readonly TunnelServer[], preferSni = false): RankedServer[] {
    const now = Date.now();
    const view = this.loadView(now);
    const history = this.protocolHistory.current();
    const network = this.protocolHistory.networkKey();
    const relays = this.serverRelayHosts();
    const disabled = this.disabledProtocols();
    const preferred = preferSni ? currentSniTransportHints(this.remoteStored, now).preferredSniHosts : [];
    const candidates = servers.filter((server) => !disabled.has(protocolOf(server))).map((server) => {
      const candidate = this.smartCandidate(server, view, now, history, network, relays);
      if (!candidate.full && !candidate.routeDegraded && candidate.verdict !== "blocked" && !server.tuic && !server.trustTunnel
        && transportSniMatches(server.outbound, preferred)) candidate.preferredSni = true;
      return candidate;
    });
    return rankSmart(candidates, currentAdvice(this.remoteStored, now), spreadSeed(this.protocolHistory.localSalt(), now), now);
  }

  private cancelRouteProbes(): void {
    this.connectionIntent++;
    this.routeProbeAbort?.abort();
  }

  private invalidateRouteMeasurements(): void {
    if (this.routeProbeAbort || this.state.status === "connecting") this.cancelRouteProbes();
    this.routeMeasurements = {}; this.routeMeasurementKeys = {}; this.routeMeasurementNetwork = null;
  }

  private routeProbeSource(server: TunnelServer): { config: Record<string, unknown>; tag: string } {
    const profile = { ...this.serviceProfileFor(server) }; delete profile.serviceRoutes;
    const config = this.buildAllowedTunnelConfig(profile, server, { ...this.state.settings, automaticServer: false });
    const tag = compiledServiceRoutes(config)?.automatic?.candidates.find((item) => item.id === server.id)?.tag ?? server.tag;
    return { config, tag };
  }

  private smartAutoLiveChanged(update: LiveAutoUpdate): void {
    if (!this.xray.serviceRoutes?.automaticAvailable || !this.xray.isRunning()) return;
    if (this.manualSwitchPending !== null) return;
    if (!this.state.settings.automaticServer && update.currentId !== this.xray.serviceRoutes.mainServerId) return;
    const server = this.state.servers.find((candidate) => candidate.id === update.currentId);
    if (!server) return;
    this.routeMeasurementNetwork = this.protocolHistory.networkKey();
    const installedFragmentHosts = this.lastConfig ? this.tunnelFragmentHosts.get(this.lastConfig) ?? [] : [];
    for (const [id, measurement] of Object.entries(update.measurements)) {
      const candidate = this.state.servers.find((item) => item.id === id);
      if (!candidate) continue;
      this.routeMeasurements[id] = measurement; this.routeMeasurementKeys[id] = this.routeMeasurementKey(candidate, installedFragmentHosts);
    }
    rememberAutomaticMain(this.lastConfig, server.id, this.state.settings.automaticServer);
    const changed = update.switched && this.state.selectedServerId !== server.id;
    if (changed) {
      this.state.selectedServerId = server.id;
      if (this.repairTarget !== server.id) void this.persistSelectedServer(server.id).catch(() => {});
      this.addLog(`Smart Auto: новые соединения направлены через ${server.name}`);
    }
    this.patch({ serverLatencies: this.displayedRouteLatencies(this.endpointLatencies),
      ...(this.state.status === "connected" ? { statusDetail: this.serviceConnectionDetail(server) } : {}) });
  }

  private routeResource(server: TunnelServer, now: number) {
    const endpoint = serverSyncEndpoint(server);
    return currentRouteResource(this.liveLoad, endpoint ? [
      endpoint.port === null ? null : nodeIdForEndpoint(endpoint.host, endpoint.port), nodeIdForHost(endpoint.host),
    ] : [], now);
  }

  private routeMeasurementKey(server: TunnelServer, fragmentHosts = currentSniTransportHints(this.remoteStored).fragmentSniHosts): string {
    const resource = this.routeResource(server, Date.now());
    const settings = this.state.settings;
    return createHash("sha256").update(JSON.stringify([resource?.id ?? null, this.profile?.profileId, this.profile?.subscriptionId,
      protocolOf(server), server.outbound, settings.antiDpiEnabled, settings.antiDpiPackets, settings.antiDpiLength,
      settings.antiDpiInterval, settings.useDoh, settings.dnsServer,
      !server.tuic && !server.trustTunnel && usesRemoteTlsFragment(server.outbound, fragmentHosts, settings.antiDpiEnabled),
    ])).digest("hex");
  }

  private measuredRoute(server: TunnelServer, now: number): RouteMeasurement | undefined {
    if (this.routeMeasurementNetwork !== this.protocolHistory.networkKey()
      || this.routeMeasurementKeys[server.id] !== this.routeMeasurementKey(server)) return undefined;
    const measurement = this.routeMeasurements[server.id];
    return measuredRouteUsable(measurement, now) ? measurement : undefined;
  }

  private adoptPingProfile(profile: PreparedTunnelProfile | null): void {
    this.pingPromise = null;
    this.endpointLatencies = profile && this.endpointNetwork === this.protocolHistory.networkKey()
      ? retainedEndpointPings(this.profile, profile, this.endpointLatencies) : {};
    if (!Object.keys(this.endpointLatencies).length) this.latenciesMeasuredAt = 0;
    if (profile?.subscriptionId !== this.profile?.subscriptionId) this.tunnelPings.clear();
    if (profile && profile.subscriptionId !== this.profile?.subscriptionId) this.invalidateRouteMeasurements();
  }

  private displayedRouteLatencies(endpointLatencies: Record<string, number | null>, servers = this.state.servers): Record<string, number | null> {
    const displayed = { ...endpointLatencies };
    for (const server of servers) {
      const route = this.measuredRoute(server, Date.now());
      if (route?.medianMs !== null && route?.medianMs !== undefined) displayed[server.id] = Math.round(route.medianMs);
    }
    return displayed;
  }

  /** Unprivileged sidecars run only before our TUN/firewall exists. They never
   * interrupt a running flow or report the current TUN's local accept as RTT. */
  private async refreshRouteMeasurements(): Promise<boolean> {
    if (!this.profile || this.profile.gameOnly || this.xray.isRunning()) return true;
    const network = this.protocolHistory.networkKey();
    const servers = this.automaticCandidates(this.state.servers).filter((server) => !server.tuic && serverSyncEndpoint(server)?.port != null);
    if (!servers.length) return true;
    if (network !== null && servers.every((server) => this.measuredRoute(server, Date.now()))) return true;
    this.routeProbeAbort?.abort();
    const abort = new AbortController(); this.routeProbeAbort = abort;
    const snapshot = [...this.state.servers];
    const profile = this.profile, token = this.accessToken, intent = this.connectionIntent;
    const keys: Record<string, string> = {};
    const candidates: RouteProbeCandidate[] = [];
    for (const server of servers) {
      const resource = this.routeResource(server, Date.now());
      const endpoint = serverSyncEndpoint(server)!;
      keys[server.id] = this.routeMeasurementKey(server);
      try {
        candidates.push({ id: server.id, routeKey: keys[server.id]!, ...this.routeProbeSource(server),
          path: resource?.path ?? [nodeIdForHost(endpoint.host)!],
          ...(resource?.path.at(-1) ? { exitId: resource.path.at(-1)! } : {}),
        });
      } catch { /* Unsupported candidates keep the established protocol fallback. */ }
    }
    this.patch({ status: "connecting", statusDetail: this.uiText("Smart Auto: проверяем маршруты…", "Smart Auto is checking routes…"), busy: true });
    try {
      const measurements = await measureRouteCandidates({ executable: this.xray.executablePath(), candidates, signal: abort.signal });
      if (abort.signal.aborted || this.xray.isRunning() || !sameServers(snapshot, this.state.servers)
        || network !== this.protocolHistory.networkKey() || profile !== this.profile || token !== this.accessToken || intent !== this.connectionIntent) return false;
      this.routeMeasurements = measurements; this.routeMeasurementKeys = keys; this.routeMeasurementNetwork = network;
      this.patch({ serverLatencies: this.displayedRouteLatencies(this.endpointLatencies) });
      return true;
    } catch {
      return !abort.signal.aborted;
    } finally {
      if (this.routeProbeAbort === abort) {
        this.routeProbeAbort = null;
        if ((abort.signal.aborted || network !== this.protocolHistory.networkKey() || !sameServers(snapshot, this.state.servers))
          && !this.xray.isRunning() && this.state.status === "connecting") {
          this.patch({ status: "disconnected", statusDetail: null, busy: false });
        }
      }
    }
  }

  /** Relay entries among the account's servers, see [relayHosts]. */
  private serverRelayHosts(): Set<string> {
    return relayHosts(this.state.servers.map((server) => ({
      host: extractServerEndpoint(server.outbound)?.host ?? null,
      countryCode: server.countryCode,
    })));
  }

  private smartCandidate(
    server: TunnelServer,
    view: ReturnType<AppController["loadView"]>,
    now: number,
    history: ProtocolHistory,
    network: string | null,
    relays: ReadonlySet<string>,
  ): SmartCandidate {
    const protocol = protocolOf(server);
    const nodeId = nodeIdForServer(server);
    const resource = this.routeResource(server, now);
    const route = this.measuredRoute(server, now);
    return {
      id: server.id,
      protocol,
      latencyMs: rankingLatency(Object.hasOwn(this.endpointLatencies, server.id)
        ? this.endpointLatencies[server.id] ?? null : this.state.serverLatencies[server.id] ?? null,
        relays.has(extractServerEndpoint(server.outbound)?.host.toLowerCase() ?? "")),
      silenceMeansDown: silenceMeansDown(server.outbound),
      load: resource ? resource.resourceLoad : agedLoad(nodeLoadForServer(view.load, server), view.ageMs),
      verdict: verdictOf(history, network, protocol, now),
      quality: nodeId ? view.quality[nodeId] ?? null : null,
      full: resource ? resource.state === "overloaded" : nodeLoadForServer(view.full, server) !== null,
      ...(route ? { route } : {}),
      resourceHeadroom: resource?.resourceHeadroom ?? null,
      routeDegraded: resource?.state === "degraded",
    };
  }

  /** Smart Auto's choice while no tunnel runs: the selection follows the best server. */
  private async followBestServer(servers: TunnelServer[], preferSni = false): Promise<void> {
    if (!this.state.settings.automaticServer || this.xray.isRunning()) return;
    const best = this.bestServer(servers, preferSni);
    if (!best || best.id === this.state.selectedServerId) return;
    this.state.selectedServerId = best.id;
    await this.persistSelectedServer(best.id);
    this.emitChanged();
  }

  /** After an automatic connection: does the tunnel carry a real download? */
  private startTrafficCheck(delayMs = TRAFFIC_CHECK_DELAY_MS): void {
    this.freezeDetector.reset();
    this.trafficCheck = null;
    this.launchTrafficCheck(delayMs);
  }

  private launchTrafficCheck(delayMs: number, alarm = false): void {
    if (this.xray.serviceRoutes?.smartAutoActive) { void this.xray.serviceRoutes.refreshAutomatic(true); return; }
    if (this.xray.serviceRoutes?.active) return;
    const server = this.selectedServer();
    if (!server || !this.state.settings.automaticServer || this.trafficCheck || isHomeRoadServer(server.name)) return;
    // A running match is never moved; the check waits for the next connection.
    if (this.gamePlaying) return;
    const generation = this.connectionGeneration;
    const current = (): boolean => generation === this.connectionGeneration
      && this.state.status === "connected" && this.state.selectedServerId === server.id;
    const check = Symbol("traffic-check");
    this.trafficCheck = check;
    void (async () => {
      await delay(delayMs);
      if (!current()) return;
      const elapsed = await measureTraffic(current, this.xray.healthAuthorization);
      const passed = elapsed !== null;
      if (!current()) return;
      const network = this.protocolHistory.networkKey();
      const protocol = protocolOf(server);
      const checkedNode = nodeIdForServer(server);
      if (passed && checkedNode) this.telemetry.record((session) => session.trafficCheck(checkedNode, elapsed, true));
      if (passed) {
        if (alarm) this.freezeDetector.checkPassed();
        this.smartLadder.reset();
        if (network) await this.protocolHistory.update((history) => recordSuccess(history, network, protocol, Date.now(), server.id));
        return;
      }
      // No handshake either: the tunnel is down, which the health check handles.
      // A handshake without a download is a throttled protocol.
      if (!await isTunnelHealthy({ shouldContinue: current, proxyAuthorization: this.xray.healthAuthorization }) || !current()) return;
      if (checkedNode) this.telemetry.record((session) => session.trafficCheck(checkedNode, FAILED_TRAFFIC_CHECK_MS, false));
      if (network) {
        const node = nodeIdForServer(server) ?? server.id;
        await this.protocolHistory.update((history) => recordFailure(history, network, protocol, node, Date.now(), server.id));
      }
      this.addLog(`Smart Auto: ${protocolLabel(protocol)} не передаёт трафик через ${server.name}`);
      // The next server gets its own check once it connects.
      if (this.trafficCheck === check) this.trafficCheck = null;
      await this.climbProtocolLadder(server, protocol);
    })().catch((error: unknown) => this.addLog(`Smart Auto: ${messageOf(error)}`))
      .finally(() => { if (this.trafficCheck === check) this.trafficCheck = null; });
  }

  /** The next rung: the best server of a protocol not tried yet, a few moves at most. */
  private async climbProtocolLadder(failed: TunnelServer, protocol: string): Promise<void> {
    if (this.xray.serviceRoutes?.smartAutoActive) { await this.xray.serviceRoutes.refreshAutomatic(); return; }
    // The check may have started before the game did; a running game is never moved.
    if (this.gamePlaying || this.liveMatch()) {
      this.addLog("Smart Auto: игра запущена, остаёмся на текущем сервере");
      return;
    }
    this.smartLadder.tried(failed.id, protocol);
    if (this.smartLadder.exhausted()) {
      this.addLog("Smart Auto: проверены несколько протоколов, остаёмся на текущем сервере");
      return;
    }
    const candidates = this.automaticCandidates(this.state.servers);
    const next = nextRung(this.rankServers(candidates), this.smartLadder.triedProtocols(), this.smartLadder.triedIds());
    if (!next || next.id === failed.id) return;
    this.smartLadder.climbed();
    this.climbingLadder = true;
    try {
      await this.selectServer(next.id);
    } finally {
      this.climbingLadder = false;
    }
    if (next.protocol !== protocol && this.state.status === "connected" && this.state.selectedServerId === next.id) {
      const notice = `${protocolLabel(protocol)} не работает в этой сети. Переключились на ${protocolLabel(next.protocol)}`;
      this.addLog(`Smart Auto: ${notice}`);
      this.patch({ statusDetail: notice });
    }
  }

  private requireToken(): string {
    if (!this.accessToken) throw new Error(this.uiText("Войдите в Levik Account", "Sign in to Levik Account."));
    return this.accessToken;
  }

  private async withSession<Result>(operation: (accessToken: string) => Promise<Result>): Promise<Result> {
    const token = this.requireToken();
    try {
      return await operation(token);
    } catch (error) {
      if (isAuthenticationRejected(error) && this.accessToken === token) {
        try {
          await this.stopConnection("error", "auth_deadline");
        } catch (cleanupError) {
          this.addLog(`Завершение истёкшей сессии: ${messageOf(cleanupError)}`);
        }
        if (this.accessToken === token) await this.clearLocalSession(this.uiText("Сессия истекла. Войдите снова.", "Your session expired. Sign in again."));
      }
      throw error;
    }
  }

  /** Records an attempt; the returned progress names the step that failed. */
  private recordAttempt(server: TunnelServer, cause: AttemptCause): AttemptProgress {
    this.telemetry.record((session) => session.attempt(server.name, protocolOf(server), cause));
    this.coreFailure = null;
    let stage: AttemptStage = "tun";
    let code = "helper_failed";
    // Why the core could not start or died, when it said so in its output.
    const detailed = () => stage !== "profile" && stage !== "tun" && this.coreFailure ? `${code}:${this.coreFailure}` : code;
    return {
      get code() { return detailed(); },
      reach: (nextStage, nextCode) => { stage = nextStage; code = nextCode; },
      fail: () => {
        this.diskLog?.write(`Сбой подключения: ${detailed()}`);
        this.telemetry.record((session) => session.attemptFailed(stage, detailed()));
      },
    };
  }

  private recordNetwork(): void {
    const type = networkTypeOfInterface(this.xray.outboundInterfaceName ?? null);
    this.telemetry.record((session) => session.setNetwork(type));
  }

  private recordConnected(): void {
    void this.pingInstalledRoutes();
    this.uncertainSince = null;
    this.healthCause = null;
    this.networkLostAt = null;
    this.nextHealthAt = Date.now() + 5_000;
    try { this.observedNetwork = this.protocolHistory.networkKey(); } catch { this.observedNetwork = null; }
    void this.xray.serviceRoutes?.setAutomaticEnabled?.(this.state.settings.automaticServer).catch(() => {});
    this.telemetry.record((session) => session.connected());
    // Reports leave through the working tunnel, after it has settled.
    this.telemetry.flushSoon();
    // A new network or server may not carry what worked before.
    this.startTrafficCheck();
    void this.applyServiceRoutes().catch(() => {});
  }

  /** Looks for other VPN clients, busy ports and a leftover core while no tunnel runs. */
  checkConflicts(): Promise<void> {
    if (this.conflictScan) return this.conflictScan;
    if (process.platform !== "win32" || this.xray.isRunning()) return Promise.resolve();
    this.patch({ conflicts: { ...this.state.conflicts, checking: true } });
    const scan = (async () => {
      try {
        this.detectedConflicts = await scanTunnelConflicts({
          ports: this.tunnelPorts(),
          ownExecutables: [process.execPath, windowsHelperPath()],
          coreExecutables: [this.xray.executablePath(), this.xray.tuicExecutablePath()],
          ownPid: process.pid,
        });
        this.lastConflictScanAt = Date.now();
        for (const { conflict } of this.detectedConflicts) this.addLog(`Конфликт: ${conflict.name} — ${conflict.detail}`);
      } catch (error) {
        this.addLog(`Проверка конфликтов: ${messageOf(error)}`);
      } finally {
        this.conflictScan = null;
        this.patch({ conflicts: { ...this.state.conflicts, items: this.detectedConflicts.map(({ conflict }) => conflict), checking: false } });
      }
    })();
    this.conflictScan = scan;
    return scan;
  }

  /** Closes what a fresh scan finds; returns how many conflicts are left that could have been closed. */
  async closeConflicts(): Promise<number> {
    if (this.state.conflicts.closing) throw new Error("Приложения уже закрываются");
    if (this.xray.isRunning()) throw new Error("Отключите VPN, чтобы закрыть мешающие приложения");
    this.patch({ conflicts: { ...this.state.conflicts, closing: true } });
    try {
      // Ids from the renderer are never trusted: the list is taken again right now.
      await this.checkConflicts();
      const targets = this.detectedConflicts.filter(({ conflict }) => conflict.closable);
      const pids = [...new Set(targets.flatMap(({ pids }) => pids))];
      if (!pids.length) return 0;
      this.addLog(`Закрываем мешающие приложения: ${targets.map(({ conflict }) => conflict.name).join(", ")}`);
      try {
        await closeConflictingProcesses(pids);
      } catch (error) {
        this.addLog(`Закрытие приложений: ${messageOf(error)}`);
      }
      await this.checkConflicts();
      const left = this.detectedConflicts.filter(({ conflict }) => conflict.closable).length;
      if (!left && this.state.status === "error" && !this.killSwitch.isActive()) {
        this.patch({ status: "disconnected", statusDetail: this.uiText("Мешающие приложения закрыты. Можно подключаться", "Conflicting apps are closed. You can connect now.") });
      }
      return left;
    } finally {
      this.patch({ conflicts: { ...this.state.conflicts, closing: false } });
    }
  }

  /** Ends Levik's own cores still running without a tunnel; they are always left from a crash. True when one was ended. */
  private async stopLeftoverCores(): Promise<boolean> {
    try {
      await Promise.race([this.checkConflicts(), delay(25_000)]);
      const pids = this.detectedConflicts.filter(({ conflict }) => conflict.kind === "orphan").flatMap(({ pids }) => pids);
      if (!pids.length || this.xray.isRunning()) return false;
      this.addLog("Останавливаем ядро Levik VPN, оставшееся от прошлого запуска");
      await closeConflictingProcesses(pids);
      await Promise.race([this.checkConflicts(), delay(25_000)]);
      return true;
    } catch (error) {
      this.addLog(`Остановка старого ядра: ${messageOf(error)}`);
      return false;
    }
  }

  private clearConflicts(): void {
    this.detectedConflicts = [];
    if (this.state.conflicts.items.length) this.patch({ conflicts: { ...this.state.conflicts, items: [] } });
  }

  /** A failed start names the apps in the way instead of a raw core error. */
  private async explainFailureByConflicts(generation: number, failure: unknown): Promise<void> {
    if (Date.now() - this.lastConflictScanAt >= CONFLICT_RESCAN_MS) {
      await Promise.race([this.checkConflicts(), delay(25_000)]);
    }
    if (generation !== this.connectionGeneration || this.state.status !== "error") return;
    const items = this.state.conflicts.items;
    if (!items.length) return;
    this.addLog(`Ошибка подключения: ${messageOf(failure)}`);
    const names = [...new Set(items.map((item) => item.name))].slice(0, 3).join(", ");
    const closable = items.some((item) => item.closable);
    this.patch({
      statusDetail: `Туннель не запустился. Мешает: ${names}.${closable ? " Закройте мешающие приложения кнопкой выше" : ""}`,
    });
  }

  /** The local ports Xray listens on for the current settings, as buildXrayConfig opens them. */
  private tunnelPorts(): number[] {
    const apiPort = Number(XRAY_STATS_ENDPOINT.split(":").pop());
    const games = this.state.settings.gameEnabled && this.profile?.game?.enabled ? this.profile.game.servers.length : 0;
    return [
      apiPort, TUNNEL_HEALTH_PORT,
      ...(games ? [GAME_DATA_PROBE_PORT, GAME_DIRECT_PORT, ...Array.from({ length: games }, (_item, index) => GAME_PROBE_PORT + index)] : []),
    ];
  }

  private addLog(line: string): void {
    const cleaned = line.replace(/[\r\n]/g, " ").slice(0, 1_000);
    this.diskLog?.write(cleaned);
    this.state.logs = [`${new Date().toLocaleTimeString("ru-RU")}  ${cleaned}`, ...this.state.logs].slice(0, 200);
    this.emitChanged();
  }

  private cancelManualSwitch(): void {
    this.manualSwitchIntent += 1;
    this.manualSwitchPending = null;
    this.state.hotSwitch = null;
  }

  /** SecureStore uses one temporary filename per key; selection writes must not overlap. */
  private persistSelectedServer(serverId: string, current = () => this.state.selectedServerId === serverId): Promise<void> {
    const write = this.selectedServerWriting.catch(() => {}).then(async () => {
      if (current()) await this.secureStore.put("selected_server", Buffer.from(serverId));
    });
    this.selectedServerWriting = write;
    return write;
  }

  private rememberInstalledMainSources(config: Record<string, unknown>): void {
    const installed = new Set(compiledServiceRoutes(config)?.automatic?.candidates.map((candidate) => candidate.id) ?? []);
    this.installedMainSources.set(config, new Map((this.profile?.servers ?? []).filter((server) => installed.has(server.id))
      .map((server) => [server.id, mainServerSourceKey(server)])));
  }

  private canManualHotSwitch(serverId: string): boolean {
    const server = this.state.servers.find((item) => item.id === serverId);
    if (!server || !this.lastConfig || this.profile?.gameOnly || isHomeRoadServer(server.name)) return false;
    return canManualHotSwitch(server, this.profile?.servers.find((item) => item.id === serverId),
      this.installedMainSources.get(this.lastConfig), this.xray.serviceRoutes);
  }

  private patch(patch: Partial<AppSnapshot>, cause?: unknown): void {
    if (patch.status !== undefined) {
      this.killSwitchErrorCode = cause instanceof KillSwitchError ? cause.exitCode : null;
    }
    const statusChanged = patch.status !== undefined && patch.status !== this.state.status;
    if (statusChanged && patch.status !== "connected") this.tunnelPings.clear();
    if (patch.status && statusChanged) {
      const detail = patch.statusDetail ?? null;
      this.diskLog?.write(`Состояние: ${patch.status}${detail ? ` — ${detail}` : ""}`);
    }
    this.state = { ...this.state, ...patch };
    this.emitChanged();
    if (statusChanged) this.reportPresenceSoon();
  }

  private emitChanged(): void {
    this.emit("changed", this.snapshot());
  }

  private applyLoginItemSettings(): void {
    if (process.platform === "win32") {
      app.setLoginItemSettings?.({ openAtLogin: this.state.settings.launchAtLogin });
    }
  }
}

interface AttemptProgress {
  readonly code: string;
  reach(stage: AttemptStage, code: string): void;
  fail(): void;
}

const UDP_PROTOCOLS: ReadonlySet<string> = new Set(["tuic", "hysteria2"]);
const CORE_FAILURE_CODES: ReadonlySet<string> = new Set(["port_unavailable", "tun_failed", "core_start", "core_panic"]);

// Development runs are the developer's tests, not users' connections.
function telemetryAllowed(settings: AppSettings): boolean {
  return app.isPackaged && settings.connectionTelemetry && settings.telemetryNoticeShown;
}

function sessionSettings(settings: AppSettings): SessionSettings {
  return {
    killSwitch: settings.killSwitch,
    autoRecovery: settings.autoReconnect,
    splitTunnel: settings.splitTunnelMode !== "off" || settings.routingMode !== "global",
  };
}

/** Windows 11 still reports 10.0; its builds start at 22000. */
function windowsMajorVersion(version: string): string {
  const [major, , build] = version.split(".").map(Number);
  if (major === 10 && (build ?? 0) >= 22_000) return "11";
  return Number.isInteger(major) ? String(major) : "unknown";
}

function serializeSettings(settings: AppSettings): AppSettings & { settingsSchemaVersion: number } {
  return { ...settings, settingsSchemaVersion: SETTINGS_SCHEMA_VERSION };
}

function mapAccount(response: MobileAccountResponse): AccountSummary {
  return {
    userLabel: response.user.userLabel,
    trialEligible: response.trial?.eligible === true,
    subscriptions: response.subscriptions.map((item) => ({
      uuid: item.uuid,
      ...personalFields(item.personalIp),
      title: item.title,
      status: item.status,
      expireAt: item.expireAt ?? null,
      traffic: item.traffic,
      ...(item.tariffId !== undefined && { tariffId: item.tariffId }),
      ...(item.lteStatus !== undefined && { lteStatus: item.lteStatus }),
      ...(item.devicesAvailable !== undefined && { devicesAvailable: item.devicesAvailable }),
      devices: item.devices,
      shield: { supported: Boolean(item.shield?.supported), enabled: Boolean(item.shield?.enabled) },
      actions: { renew: Boolean(item.actions?.renew), revokeDevice: Boolean(item.actions?.revokeDevice) },
    })),
  };
}

function validateSettings(value: AppSettings): AppSettings {
  if (!(["global", "bypassRu", "blockedOnly"] as const).includes(value.routingMode)) throw new Error("Некорректный режим маршрутизации");
  if (!(["system", "dark", "light", "amoled"] as const).includes(value.theme)) throw new Error("Некорректная тема");
  if (!isIPv4(value.dnsServer)) throw new Error("Некорректный DNS-сервер");
  return {
    language: value.language === "en" || value.language === "ru" ? value.language : "auto",
    updateChannel: value.updateChannel === "beta" ? "beta" : "stable",
    advancedMode: value.advancedMode === true,
    routingMode: value.routingMode,
    gameEnabled: value.gameEnabled === true,
    gameIds: normalizeGameIds(value.gameIds),
    gameProcesses: normalizeProcessSelection(value.gameProcesses).slice(0, 32),
    gameRouteId: typeof value.gameRouteId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value.gameRouteId) ? value.gameRouteId : null,
    gameMultipath: value.gameMultipath === true,
    gameProtection: value.gameProtection !== false,
    gameRegionTelemetry: value.gameRegionTelemetry === true,
    automaticServer: Boolean(value.automaticServer),
    autoReconnect: Boolean(value.autoReconnect),
    killSwitch: Boolean(value.killSwitch),
    useDoh: Boolean(value.useDoh),
    autoInstallUpdates: value.autoInstallUpdates === true,
    dnsServer: value.dnsServer,
    theme: value.theme,
    launchAtLogin: Boolean(value.launchAtLogin),
    autoConnectOnLaunch: Boolean(value.autoConnectOnLaunch),
    closeToTray: Boolean(value.closeToTray),
    preventDnsLeaks: Boolean(value.preventDnsLeaks),
    favoriteServerIds: [...new Set(value.favoriteServerIds.filter((id) => /^[a-f0-9]{64}$/.test(id)))].slice(0, 200),
    favoriteNodes: typeof value.favoriteNodes === "string" && isCanonicalNodeList(value.favoriteNodes) ? value.favoriteNodes : null,
    antiDpiEnabled: Boolean(value.antiDpiEnabled),
    antiDpiPackets: validateAntiDpi(value.antiDpiPackets, "tlshello"),
    antiDpiLength: validateAntiDpi(value.antiDpiLength, "100-200"),
    antiDpiInterval: validateAntiDpi(value.antiDpiInterval, "10-20"),
    splitTunnelMode: (["off", "bypass", "only"] as const).includes(value.splitTunnelMode) ? value.splitTunnelMode : "off",
    splitTunnelProcesses: normalizeProcessSelection(value.splitTunnelProcesses),
    connectionTelemetry: Boolean(value.connectionTelemetry),
    telemetryNoticeShown: Boolean(value.telemetryNoticeShown),
    syncSettings: Boolean(value.syncSettings),
    // Settings saved before this field existed mean "on".
    sharePresence: value.sharePresence !== false,
    sleepAtHome: value.sleepAtHome !== false,
  };
}

function affectsTunnel(before: AppSettings, after: AppSettings): boolean {
  if (before.gameEnabled !== after.gameEnabled) return true;
  return before.routingMode !== after.routingMode || before.killSwitch !== after.killSwitch || before.useDoh !== after.useDoh || before.dnsServer !== after.dnsServer || before.preventDnsLeaks !== after.preventDnsLeaks || before.antiDpiEnabled !== after.antiDpiEnabled || before.antiDpiPackets !== after.antiDpiPackets || before.antiDpiLength !== after.antiDpiLength || before.antiDpiInterval !== after.antiDpiInterval || before.splitTunnelMode !== after.splitTunnelMode || before.splitTunnelProcesses.join("\0") !== after.splitTunnelProcesses.join("\0");
}

function hasMeasuredLatency(latencies: Record<string, number | null>): boolean {
  return Object.values(latencies).some((latency) => latency !== null);
}

function sameServers(left: TunnelServer[], right: TunnelServer[]): boolean {
  return left.length === right.length && left.every((server, index) => server.id === right[index]?.id);
}

function validateAntiDpi(value: string, fallback: string): string {
  return /^[A-Za-z0-9,-]{1,32}$/.test(value) ? value : fallback;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Неизвестная ошибка";
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

/** A diagnosis older than this says little about the problem in the report. */
const DIAGNOSIS_REPORT_MS = 30 * 60_000;
/** The check Windows itself uses to find a sign-in page. */
const CAPTIVE_PROBE = { url: "http://www.msftconnecttest.com/connecttest.txt", expect: "Microsoft Connect Test" };

/** UDP inside a TCP/HTTP stream (VLESS over TCP, XHTTP, WS, gRPC) stalls on loss behind retransmission. */
function streamTransport(outbound: Record<string, unknown>): boolean {
  if (outbound.protocol !== "vless") return false;
  const stream = outbound.streamSettings;
  const network = stream && typeof stream === "object" ? (stream as Record<string, unknown>).network : undefined;
  return network !== "kcp";
}
