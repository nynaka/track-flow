import { describe, expect, it } from "vitest";
import { computeRiskSeverity } from "../../src/frontend/src/utils/ledger";

describe("ledger utils", () => {
  it("computes risk severity correctly from probability and impact", () => {
    expect(computeRiskSeverity("low", "low")).toMatchObject({ score: 1, label: "軽微" });
    expect(computeRiskSeverity("low", "medium")).toMatchObject({ score: 2, label: "軽微" });
    expect(computeRiskSeverity("medium", "medium")).toMatchObject({ score: 4, label: "注意" });
    expect(computeRiskSeverity("low", "high")).toMatchObject({ score: 3, label: "注意" });
    expect(computeRiskSeverity("high", "medium")).toMatchObject({ score: 6, label: "重大" });
    expect(computeRiskSeverity("high", "high")).toMatchObject({ score: 9, label: "重大" });
  });
});
