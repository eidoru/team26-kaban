import { describe, expect, it } from "vitest";
import { compareHomeGroups } from "./dashboard.js";

const g = (name: string, state: Parameters<typeof compareHomeGroups>[0]["state"], day: number, owed = 0) => ({
  name,
  state,
  owed,
  createdAt: new Date(Date.UTC(2026, 10, day)),
});

describe("home group order (R-DEC-52)", () => {
  it("lists running paluwagans above finished ones, newest first within each", () => {
    const groups = [
      g("done-old", "COMPLETED", 1),
      g("lobby", "LOBBY", 5),
      g("settled-debt-state", "COMPLETED_WITH_OUTSTANDING_DEBT", 9),
      g("active-old", "ACTIVE", 2),
      g("owing", "COMPLETED_WITH_OUTSTANDING_DEBT", 3, 50000),
      g("launched", "LAUNCHED", 4),
      g("active-new", "ACTIVE", 8),
      g("done-new", "COMPLETED", 7),
    ];
    expect(groups.sort(compareHomeGroups).map((x) => x.name)).toEqual([
      "active-new",
      "active-old",
      "launched",
      "lobby",
      "owing",
      "settled-debt-state",
      "done-new",
      "done-old",
    ]);
  });
});
