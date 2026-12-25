import { describe, expect, it } from "vitest";
import { dropAmountText, dropDeviceStatus, dropFilesText } from "../src/renderer/dropUi";
import { dropFileCount, dropStatusText, formatDropBytes, type DropDevice, type DropTransfer } from "../src/shared/drop";

const transfer: DropTransfer = {
  id: "fixture-transfer", role: "sender", peerDeviceId: "fixture-pc", peerName: "Studio PC", peerPlatform: "windows",
  state: "active", reason: null, fileCount: 4, totalBytes: 2_048, files: null, doneBytes: 1_536, bytesPerSecond: 512,
  path: "lan", link: "session", prompt: null, folder: null, saved: false, createdAt: 0, finishedAt: null,
};
const device: DropDevice = { deviceId: "fixture-pc", name: "Studio PC", tag: "#AWTB3S", platform: "windows", ready: true, supported: true };

describe("Levik Drop display locale", () => {
  it("keeps default and explicit Russian units, plural forms, and progress text", () => {
    expect(formatDropBytes(1_536)).toBe("1,5 КБ");
    expect(formatDropBytes(1_536, "ru")).toBe("1,5 КБ");
    expect(dropFileCount(21)).toBe("21 файл");
    expect(dropAmountText(transfer)).toBe("1,5 КБ из 2 КБ · 512 Б/с");
    expect(dropFilesText(transfer)).toBe("4 файла, 2 КБ");
  });

  it("shows the same file sizes, counts and progress in English", () => {
    expect(formatDropBytes(1_536, "en")).toBe("1.5 KB");
    expect(dropFileCount(1, "en")).toBe("1 file");
    expect(dropFileCount(21, "en")).toBe("21 files");
    expect(dropAmountText(transfer, "en")).toBe("1.5 KB of 2 KB · 512 B/s");
    expect(dropFilesText(transfer, "en")).toBe("4 files, 2 KB");
    const names = ["снимок.png", "notes.txt", "archive.zip", "table.csv"];
    expect(dropFilesText({ ...transfer, files: names.map((name) => ({ name, size: 512 })) }, "en"))
      .toBe("снимок.png, notes.txt, archive.zip and 1 more");
  });

  it("keeps verification, offline, pause and error states distinct in both locales", () => {
    const verify: DropTransfer = { ...transfer, prompt: { kind: "confirm", code: "123 456", trust: "new" } };
    expect(dropStatusText(verify)).toBe("Сверьте код на обоих устройствах");
    expect(dropStatusText(verify, "en")).toBe("Compare the code on both devices");
    expect(dropStatusText({ ...transfer, link: "waiting" }, "en")).toContain("Studio PC");
    expect(dropStatusText({ ...transfer, state: "paused", reason: "quota" }, "en")).toContain("daily relay transfer limit");
    expect(dropStatusText({ ...transfer, state: "failed", reason: "integrity" }, "en")).toBe("Failed: the file was corrupted in transit");
    expect(dropStatusText({ ...transfer, state: "failed", reason: null }, "en")).toBe("Failed: transfer error");
    expect(dropDeviceStatus(device, true)).toBe("Готово, когда закончится текущая передача");
    expect(dropDeviceStatus(device, true, "en")).toBe("Ready after the current transfer");
    expect(dropDeviceStatus({ ...device, ready: false, platform: "android" }, false, "en")).toBe("Open Levik on the phone");
  });
});
