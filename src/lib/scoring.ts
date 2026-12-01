export const SCORING_ROLES = {
  sanrentan: { name: "サンレンタン", points: 6 },
  sanrenpuku: { name: "サンレンプク", points: 4 },
  nirenTan: { name: "ニレンタン", points: 3 },
  pukupuku: { name: "プクプク", points: 2 },
  tan: { name: "タン", points: 1 },
} as const;

export type Ranking = readonly [number, number, number];
export type ScoringRole = keyof typeof SCORING_ROLES | "miss" | "setter";

export type ScoreResult = {
  role: ScoringRole;
  name: string;
  points: number;
};

const NO_SCORE: Record<"miss" | "setter", ScoreResult> = {
  miss: { role: "miss", name: "ハズレ", points: 0 },
  setter: { role: "setter", name: "出題者", points: 0 },
};

function resultFor(role: keyof typeof SCORING_ROLES): ScoreResult {
  return { role, ...SCORING_ROLES[role] };
}

export function calculateScore(
  answer: Ranking,
  guess: Ranking,
  isSetter = false,
): ScoreResult {
  if (isSetter) return NO_SCORE.setter;

  if (answer.every((option, rank) => option === guess[rank])) {
    return resultFor("sanrentan");
  }

  if (answer.every((option) => guess.includes(option))) {
    return resultFor("sanrenpuku");
  }

  if (answer[0] === guess[0] && answer[1] === guess[1]) {
    return resultFor("nirenTan");
  }

  const firstTwoMatch = answer
    .slice(0, 2)
    .every((option) => guess.slice(0, 2).includes(option));
  if (firstTwoMatch) return resultFor("pukupuku");

  if (answer[0] === guess[0]) return resultFor("tan");

  return NO_SCORE.miss;
}
