import { describe, expect, it } from "vitest";
import {
  actionToPulseHref,
  normalizeUiAction,
  parsePulseHref,
} from "../../src/shared/pulse-href";

describe("pulse-href", () => {
  it("round-trips navigate actions", () => {
    const href = actionToPulseHref({
      tool: "navigate",
      params: { nav: "github" },
    });
    expect(href).toBe("pulse://nav/github");
    expect(parsePulseHref(href!)).toEqual({
      tool: "navigate",
      params: { nav: "github" },
    });
  });

  it("normalizes pulse_open tool", () => {
    expect(
      normalizeUiAction({
        tool: "pulse_open",
        params: { href: "pulse://overlay/search" },
      }),
    ).toEqual({ tool: "open_search", params: {} });
  });
});
