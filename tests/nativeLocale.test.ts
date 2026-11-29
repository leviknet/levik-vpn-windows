import { describe, expect, it } from "vitest";
import { resolveDesktopLocale } from "../src/desktop-core/shared/locale";
import { nativeMessages } from "../src/desktop-core/shared/nativeLocale";

describe("Native desktop locale", () => {
  it("keeps Russian labels when system languages are unsupported", () => {
    const copy = nativeMessages(resolveDesktopLocale(["fr-FR", "uk-UA"]));
    expect(copy.tray.connect).toBe("Подключить");
    expect(copy.tray.pausedUntil("16:00")).toBe("Пауза до 16:00");
    expect(copy.dialog.guestInviteFilter).toBe("Приглашение Levik");
  });

  it("localizes tray status, routing choices, and native file pickers from the same preference", () => {
    const copy = nativeMessages(resolveDesktopLocale(["fr-FR", "en-GB", "ru-RU"]));
    expect(copy.tray.status.connected).toBe("connected");
    expect(copy.tray.routing.bypassRu).toBe("Sites outside Russia");
    expect(copy.tray.pausedUntil("4:00 PM")).toBe("Paused until 4:00 PM");
    expect(copy.dialog.selectLinuxApp).toBe("Choose a Linux application");
    expect(copy.dialog.windowsAppsFilter).toBe("Windows applications");
  });
});
