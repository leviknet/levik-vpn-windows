import type { DesktopLocale } from "../desktop-core/shared/locale";
import type { AppSnapshot } from "../shared/contracts";
import { GUEST_INVITE_MAX_LENGTH, WINDOWS_PROXY_STEPS } from "../shared/sharing";

type Action = (operation: () => Promise<void>) => Promise<unknown> | void;

const russian = {
  connected: "Интернет через телефон",
  connecting: "Подключение к телефону…",
  expired: "Время доступа закончилось",
  blocked: "Подключение приостановлено",
  title: "Получить интернет от телефона",
  phone: "Телефон:",
  until: "доступ до",
  protected: "Гостевой режим не переключается на вашу обычную VPN-подписку. Кнопка завершения снимет блокировку Levik и вернёт обычное подключение к интернету.",
  retry: "Повторить подключение",
  stop: "Завершить гостевой режим",
  intro: "Подключитесь через Android-телефон с работающим Levik VPN. Аккаунт и собственная подписка для гостевого режима не нужны.",
  service: "Служба Levik VPN недоступна. Повторите установку приложения для всех пользователей Windows.",
  admin: "Приложению нужны права администратора. Завершите его и запустите Levik VPN от имени администратора.",
  invite: "Гостевое приглашение",
  warning: "Приглашение содержит временный ключ доступа. Любой, кто получит его и подключится к сети телефона, сможет использовать доступ до окончания сеанса. Не публикуйте его.",
  connect: "Подключиться через телефон",
  file: "Выбрать файл приглашения",
  back: "Назад",
  proxyTitle: "Пошаговая инструкция: подключение через прокси",
  proxyIntro: "Для этого способа гостевой туннель Levik на компьютере включать не нужно. Через прокси работают браузер и совместимые приложения; остальной трафик может идти напрямую.",
  proxyHint: "Используйте только текущие адрес и порт с телефона: единого адреса для всех Android нет. Для HTTPS через этот прокси не нужно устанавливать сертификаты.",
  steps: [
    "На телефоне владельца включите VPN и точку доступа, затем откройте «Поделиться VPN → Через Levik».",
    "На компьютере подключитесь к Wi-Fi этого телефона. Отключите текущее VPN-подключение Levik, если оно включено.",
    "Попросите владельца скопировать приглашение с телефона. Передайте его лично или сохраните текстовым файлом. Вставьте приглашение ниже либо выберите файл.",
    "Нажмите «Подключиться через телефон». Windows-клиент должен быть запущен от имени администратора, чтобы создать системный туннель и защиту от прямого выхода.",
    "Дождитесь сообщения о подключении. Телефон должен оставаться рядом, с включёнными VPN и раздачей. При потере связи вернитесь к его Wi-Fi и нажмите «Повторить подключение».",
  ],
  proxySteps: WINDOWS_PROXY_STEPS as readonly string[],
};

const english: typeof russian = {
  connected: "Internet through a phone",
  connecting: "Connecting to the phone…",
  expired: "Access has expired",
  blocked: "Connection paused",
  title: "Use a phone for internet access",
  phone: "Phone:",
  until: "access until",
  protected: "Guest mode will not fall back to your regular VPN subscription. Ending guest mode removes the Levik network block and restores your regular internet connection.",
  retry: "Retry connection",
  stop: "End guest mode",
  intro: "Connect through an Android phone running Levik VPN. You do not need an account or your own subscription for guest mode.",
  service: "The Levik VPN service is unavailable. Reinstall the app for all Windows users.",
  admin: "Administrator access is required. Quit the app and run Levik VPN as administrator.",
  invite: "Guest invitation",
  warning: "The invitation contains a temporary access key. Anyone who has it and joins the phone’s network can use the connection until the session ends. Do not publish it.",
  connect: "Connect through the phone",
  file: "Choose an invitation file",
  back: "Back",
  proxyTitle: "How to connect through a proxy",
  proxyIntro: "You do not need to start the Levik guest tunnel on your computer. The proxy covers your browser and compatible apps. Other traffic may connect directly.",
  proxyHint: "Use the current address and port shown on the phone, which vary by device. HTTPS through this proxy does not require installing certificates.",
  steps: [
    "On the owner’s phone, turn on the VPN and hotspot, then open “Share VPN → With Levik”.",
    "Connect this computer to the phone’s Wi-Fi. Disconnect the current Levik VPN connection if it is active.",
    "Ask the owner to copy the invitation from the phone. Share it directly or save it as a text file. Paste it below or choose the file.",
    "Click “Connect through the phone”. The Windows app must run as administrator to establish the system tunnel and block direct access.",
    "Wait for the connection confirmation. Keep the phone nearby with its VPN and hotspot on. If the connection drops, reconnect to its Wi-Fi and click “Retry connection”.",
  ],
  proxySteps: [
    "On the owner’s phone, turn on Levik VPN and the hotspot, then choose “Share VPN → Without the app”.",
    "Connect this computer to the phone’s Wi-Fi. Keep the phone nearby and leave its hotspot on.",
    "Save your existing Windows proxy settings by taking a screenshot or writing them down. Ask for approval before changing a company proxy on a work computer.",
    "Open Settings → Network & internet → Proxy. In Manual proxy setup, select Set up.",
    "Turn on Use a proxy server. Enter the address shown on the phone without http:// and enter the port it shows. Select Save.",
    "Open the browser and run the connection check shown on the phone. Passing the check verifies that browser. Games and other apps may ignore the system proxy.",
    "If you cannot connect, check the address, port, the owner’s VPN, and that you are on the phone’s Wi-Fi. The address can change after a hotspot restart.",
    "When you finish, restore the previous proxy settings. Turn the proxy off if it was off before. Windows may keep the setting when you switch Wi-Fi networks.",
  ],
};

export function renderGuestScreen(root: HTMLElement, snapshot: AppSnapshot, run: Action, close: () => void, locale: DesktopLocale = "ru"): void {
  const guest = snapshot.guest;
  const copy = locale === "en" ? english : russian;
  const title = guest ? copy[guest.phase] : copy.title;
  const expiry = guest ? new Date(guest.expiresAt).toLocaleTimeString(locale === "en" ? "en-US" : "ru-RU", { hour: "2-digit", minute: "2-digit" }) : "";
  root.innerHTML = `<main class="login guest-page"><section class="card guest-card">
    <h1>${title}</h1>
    ${guest ? `<p>${copy.phone} <strong>${escape(guest.name)}</strong> · ${copy.until} ${escape(expiry)}</p>
      <p role="status" aria-live="polite">${escape(snapshot.statusDetail ?? "")}</p>
      <p>${copy.protected}</p>
      <div class="guest-actions">${guest.phase === "blocked" ? `<button class="button primary" id="guest-retry">${copy.retry}</button>` : ""}
      <button class="button" id="guest-stop">${copy.stop}</button></div>` : `
      <p>${copy.intro}</p>
      <ol class="guest-steps">
        ${copy.steps.map((step) => `<li>${escape(step)}</li>`).join("\n        ")}
      </ol>
      ${snapshot.networkService === "unavailable" ? `<p class="guest-hint" role="alert">${copy.service}</p>` : !snapshot.networkService && snapshot.elevated === false ? `<p class="guest-hint" role="alert">${copy.admin}</p>` : ""}
      <label class="guest-input-label" for="guest-invite">${copy.invite}</label>
      <textarea id="guest-invite" class="guest-invite" rows="3" maxlength="${GUEST_INVITE_MAX_LENGTH}" spellcheck="false" autocomplete="off" placeholder="levik-share://v1/…" ${snapshot.busy ? "disabled" : ""}></textarea>
      <p class="guest-hint">${copy.warning}</p>
      <div class="guest-actions"><button class="button primary" id="guest-connect" ${snapshot.busy ? "disabled" : ""}>${copy.connect}</button>
        <button class="button" id="guest-file" ${snapshot.busy ? "disabled" : ""}>${copy.file}</button>
        <button class="button" id="guest-back">${copy.back}</button></div>`}
    <details class="guest-proxy-help"><summary>${copy.proxyTitle}</summary>
      <p>${copy.proxyIntro}</p>
      <ol class="guest-steps">${copy.proxySteps.map((step) => `<li>${escape(step)}</li>`).join("")}</ol>
      <p>${copy.proxyHint}</p>
    </details>
  </section></main>`;
  root.querySelector("#guest-back")?.addEventListener("click", close);
  root.querySelector("#guest-stop")?.addEventListener("click", () => void run(async () => { await window.levik.disconnectGuest(); close(); }));
  root.querySelector("#guest-retry")?.addEventListener("click", () => void run(() => window.levik.connect()));
  root.querySelector("#guest-connect")?.addEventListener("click", () => {
    const input = root.querySelector<HTMLTextAreaElement>("#guest-invite");
    const invitation = input?.value.trim() ?? "";
    if (!invitation) { input?.focus(); return; }
    if (input) input.value = "";
    void run(() => window.levik.connectGuest(invitation));
  });
  root.querySelector("#guest-file")?.addEventListener("click", () => void run(() => window.levik.importGuestInvite()));
}

function escape(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}
