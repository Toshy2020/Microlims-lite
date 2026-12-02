import { describe, expect, it } from "vitest";
import { parseReadings, previewStatus, reportedAverage } from "./readings";

describe("plate readings", () => {
  it("parses separated readings and rejects text", () => {
    expect(parseReadings("12, 15")).toEqual([12, 15]);
    expect(parseReadings("12 15;3")).toEqual([12, 15, 3]);
    expect(parseReadings("TNTC")).toBeNull();
    expect(parseReadings("-1")).toBeNull();
    expect(parseReadings("")).toBeNull();
  });

  it("averages with the MicroLIMS <1 rule for EM / After Cleaning only", () => {
    expect(reportedAverage([20, 31], "EnvironmentalMonitoring")).toEqual({ average: 25.5, reported: "26" });
    expect(reportedAverage([0, 1], "AfterCleaning").reported).toBe("<1");
    expect(reportedAverage([0, 0.4], "Water").reported).toBe("0");
  });

  it("previews flags spec → action → alert", () => {
    expect(previewStatus(26, "25", "50", "100")).toBe("AlertLimitExceeded");
    expect(previewStatus(60, "25", "50", "100")).toBe("ActionLimitExceeded");
    expect(previewStatus(1500, "", "", "NMT 1,000")).toBe("OutOfSpecification");
    expect(previewStatus(900, "", "", "NMT 1,000")).toBe("WithinLimits");
    expect(previewStatus(5, "", "", "")).toBe("LimitsNotConfigured");
    expect(previewStatus(5, "10-50", "", "")).toBe("AlertLimitExceeded");
  });
});
