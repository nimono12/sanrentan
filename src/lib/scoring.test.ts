import { describe, expect, it } from "vitest";
import { calculateScore, type Ranking } from "./scoring";

const answer: Ranking = [0, 1, 2];

describe("calculateScore", () => {
  it.each([
    { guess: [0, 1, 2], role: "sanrentan", name: "サンレンタン", points: 6 },
    { guess: [2, 0, 1], role: "sanrenpuku", name: "サンレンプク", points: 4 },
    { guess: [0, 1, 5], role: "nirenTan", name: "ニレンタン", points: 3 },
    { guess: [1, 0, 5], role: "pukupuku", name: "プクプク", points: 2 },
    { guess: [0, 4, 5], role: "tan", name: "タン", points: 1 },
    { guess: [3, 4, 5], role: "miss", name: "ハズレ", points: 0 },
  ] as const)("$name を判定する", ({ guess, role, name, points }) => {
    expect(calculateScore(answer, guess)).toEqual({ role, name, points });
  });

  it("出題者には得点を付与しない", () => {
    expect(calculateScore(answer, [0, 1, 2], true)).toEqual({
      role: "setter",
      name: "出題者",
      points: 0,
    });
  });
});
