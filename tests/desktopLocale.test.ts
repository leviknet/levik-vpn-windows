import { describe, expect, it } from "vitest";
import { desktopMessages } from "../src/desktop-core/renderer/locale";
import { resolveDesktopLocale } from "../src/desktop-core/shared/locale";

describe("Desktop renderer locale", () => {
  it("chooses the first supported primary language", () => {
    expect(resolveDesktopLocale(["de-DE", "en-GB", "ru-RU"])).toBe("en");
    expect(resolveDesktopLocale([" RU_ru ", "en-US"])).toBe("ru");
  });

  it("falls back to Russian for other languages and an empty preference list", () => {
    const copy = desktopMessages(resolveDesktopLocale(["uk-UA", "fr-FR", "eng", ""]));
    expect(copy.shell.home).toBe("Главная");
    expect(copy.status.disconnected).toBe("Не подключено");
    expect(copy.login.welcome).toBe("Добро пожаловать в Levik VPN");
    expect(resolveDesktopLocale([])).toBe("ru");
  });
});
