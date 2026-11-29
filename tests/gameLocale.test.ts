import { describe, expect, it } from "vitest";
import { gameMessages, localizeGameRuntimeText } from "../src/renderer/gameLocale";

describe("Game locale", () => {
  it("keeps runtime values and unknown notes in their original text", () => {
    const reason = "Выход выбран вручную при открытии UDP-потока";
    expect(localizeGameRuntimeText(reason, "ru")).toBe(reason);
    expect(localizeGameRuntimeText("Server-defined note", "en")).toBe("Server-defined note");
  });

  it("translates the built-in route selection and restart reasons", () => {
    const reason = "Узел выхода перезапустился; поток открыт заново. Выход выбран вручную при открытии UDP-потока";
    expect(localizeGameRuntimeText(reason, "en")).toBe("The exit node restarted, so the app reopened the flow. You selected the exit when the UDP flow opened");
  });

  it("uses locale-aware labels and preserves the game genre vocabulary", () => {
    expect(gameMessages("en").game.ms).toBe(" ms");
    expect(gameMessages("ru").game.ms).toBe(" мс");
    expect(gameMessages("en").genres["Королевская битва"]).toBe("Battle royale");
    expect(gameMessages("ru").insights.smallLoss).toBe("< 0,1%");
  });
});
