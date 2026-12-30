import { describe, expect, it } from "vitest";
import { trialLabel } from "@/lib/trial-label";

describe("trialLabel", () => {
  it("usa horas até 3 dias e dias acima disso", () => {
    expect(trialLabel(1)).toBe("24 horas");
    expect(trialLabel(3)).toBe("72 horas");
    expect(trialLabel(7)).toBe("7 dias");
  });
  it("sem teste quando a duração é zero ou ausente", () => {
    expect(trialLabel(0)).toBeNull();
    expect(trialLabel(null)).toBeNull();
  });
});
