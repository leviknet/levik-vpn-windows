import { describe, expect, it } from "vitest";
import { trafficHistoryMarkup, trafficStatsMarkup } from "../src/desktop-core/renderer/traffic";

const sample = [{ date: "2026-11-29", downloadBytes: 30, uploadBytes: 5 }];

describe("Traffic chart localization", () => {
  it("uses Russian by default", () => {
    expect(trafficStatsMarkup()).toEqual(trafficStatsMarkup("ru"));
    expect(trafficHistoryMarkup(sample, String)).toEqual(trafficHistoryMarkup(sample, String, "ru"));
    expect(trafficHistoryMarkup([], String)).toContain("Данные появятся после подключения и передачи трафика.");
  });

  it("shows English labels and date without changing the daily record", () => {
    expect(trafficStatsMarkup("en")).toContain("Connection speed");
    const history = trafficHistoryMarkup(sample, String, "en");
    expect(history).toContain('<th scope="col">Downloaded</th>');
    expect(history).toContain('<time datetime="2026-11-29">Nov 29</time>');
    expect(history).toContain('<td>30</td><td>5</td>');
    expect(trafficHistoryMarkup([], String, "en")).toContain("Traffic will appear here once you connect and transfer data.");
  });
});
