import { Card, FlankTerrain, LaneConstraint, Stance, StanceType } from './types';
import { calculateProjectedScore } from './engine';
import { STANDARD_CARDS } from './registry/characters';

export type AiFlanks = [Card, Card];

export interface AiFlankDecision {
  /** Cards assigned in left, right order. */
  flanks: AiFlanks;
  /** Cards not assigned to the flank lanes; normally two cards. */
  remaining: Card[];
  projectedFlankScore: number;
}

export interface AiCenterDecision {
  center: Card;
  discard: Card;
  projectedWinProbability: number;
}

export interface AiStanceContext {
  aiHp: number;
  playerHp: number;
  aiChargeStack: 0 | 1;
  playerChargeStack: 0 | 1;
  roundNumber: number;
  /** Estimated probability the AI wins the full three-lane score comparison. */
  projectedWinProbability?: number;
}

const getLevel = (card: Card): number => card.base_level ?? card.level ?? 1;
const getTraitId = (card: Card): string | undefined => card.trait?.id;

function estimateTraitBonus(card: Card, laneIndex: 0 | 1 | 2, opponentLevel = 2.5): number {
  switch (getTraitId(card)) {
    case 'scout_flank':
      return laneIndex === 0 || laneIndex === 2 ? 1 : 0;
    case 'assassin_core':
      return laneIndex === 1 ? 1 : 0;
    case 'trapper_snare':
      // The opposing card is unknown at decision time; estimate its -1 effect.
      return opponentLevel > 0 ? 0.75 : 0;
    case 'Dark knight':
      // Defensive trait activates against a stronger opposing base level.
      return opponentLevel > getLevel(card) ? 0.5 : 0;
    default:
      return 0;
  }
}

function estimateFlankScore(
  card: Card,
  terrain: FlankTerrain,
  laneIndex: 0 | 2,
  resonanceCanTrigger: boolean
): number {
  const baseLevel = getLevel(card);
  const effective = baseLevel + estimateTraitBonus(card, laneIndex);

  switch (terrain.id) {
    case 'muddy':
      // Reverse the normal ranking: a lower level receives a higher score.
      return baseLevel === 1 ? effective : Math.floor(effective / 2);
    case 'vanguard':
      return effective + (baseLevel <= 2 ? 2 : 0);
    case 'fortress':
      // Expected net value for a level 4 card: +1 on a win, -1 HP on a loss.
      return effective + (baseLevel === 4 ? 0.25 : 0);
    case 'mirror':
      // The terrain copies the opponent's base level, so preserve our stronger card.
      return 2.5 + estimateTraitBonus(card, laneIndex);
    case 'resonance':
      // Tie-breaker lane: slightly higher priority to secure advantage in case of an overall draw.
      return effective + 0.5;
    case 'siphon':
      // The extra center point depends on winning this lane while declaring CHARGE.
      return effective + 0.5;
    case 'meat_grinder':
    case 'wasteland':
    default:
      return effective;
  }
}

function canMakeConsecutiveThree(flanks: AiFlanks, remaining: Card[]): boolean {
  if (remaining.length === 0) return false;
  const flankLevels = [getLevel(flanks[0]), getLevel(flanks[1])];
  return remaining.some(center => {
    const levels = [...flankLevels, getLevel(center)].sort((a, b) => a - b);
    return levels[1] === levels[0] + 1 && levels[2] === levels[1] + 1;
  });
}

/**
 * Pick left/right cards jointly, retaining the best future center options.
 * Enumeration order is stable; randomness is deliberately reserved for stance.
 */
export function chooseAiFlanks(
  hand: Card[],
  _constraint: LaneConstraint,
  terrains: [FlankTerrain, FlankTerrain]
): AiFlankDecision {
  if (hand.length < 2) {
    throw new Error('AI needs at least two cards to fill the flank lanes.');
  }

  let best: AiFlankDecision | null = null;
  let bestValue = -Infinity;

  for (let leftIndex = 0; leftIndex < hand.length; leftIndex += 1) {
    for (let rightIndex = 0; rightIndex < hand.length; rightIndex += 1) {
      if (leftIndex === rightIndex) continue;

      const flanks: AiFlanks = [hand[leftIndex], hand[rightIndex]];
      const remaining = hand.filter((_, index) => index !== leftIndex && index !== rightIndex);
      const resonanceCanTrigger = canMakeConsecutiveThree(flanks, remaining);
      const projectedFlankScore =
        estimateFlankScore(flanks[0], terrains[0], 0, resonanceCanTrigger) +
        estimateFlankScore(flanks[1], terrains[1], 2, resonanceCanTrigger);

      // Keep high-value cards available for the ×2 center unless flank terrain rewards them.
      const centerReserveValue = remaining.reduce((sum, card) => sum + getLevel(card) * 0.18, 0);
      const value = projectedFlankScore + centerReserveValue;
      if (value > bestValue) {
        bestValue = value;
        best = { flanks, remaining, projectedFlankScore };
      }
    }
  }

  // The loops above always produce a pair when hand.length >= 2.
  return best!;
}

function estimateOpponentLevelDistribution(publicPlayerDiscardPile: Card[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const card of STANDARD_CARDS) {
    const level = getLevel(card);
    counts.set(level, (counts.get(level) ?? 0) + 1);
  }

  // The pile persists across reshuffles. Use only its newest 15 cards as a
  // rough current-cycle sample so old cycles do not drive counts below zero.
  const recentDiscards = publicPlayerDiscardPile.slice(-STANDARD_CARDS.length);
  for (const card of recentDiscards) {
    const level = getLevel(card);
    counts.set(level, Math.max(0, (counts.get(level) ?? 0) - 1));
  }

  // If this sample exhausted the estimated deck, fall back to the known standard mix.
  if ([...counts.values()].every(count => count === 0)) {
    for (const card of STANDARD_CARDS) {
      const level = getLevel(card);
      counts.set(level, (counts.get(level) ?? 0) + 1);
    }
  }
  return counts;
}

function estimateCenterScore(card: Card, constraint: LaneConstraint): number {
  if (!constraint.check(card)) return 0;
  return getLevel(card) + estimateTraitBonus(card, 1);
}

/**
 * Choose which of the two remaining cards to put in the ×2 center and which
 * to discard. flankMargin is AI flank score minus the player's flank score.
 */
export function chooseAiCenter(
  remaining: Card[],
  constraint: LaneConstraint,
  flankMargin: number,
  publicPlayerDiscardPile: Card[]
): AiCenterDecision {
  if (remaining.length === 0) {
    throw new Error('AI needs a remaining card to fill the center lane.');
  }

  const opponentLevelCounts = estimateOpponentLevelDistribution(publicPlayerDiscardPile);
  const opponentCards = STANDARD_CARDS.filter(card => (opponentLevelCounts.get(getLevel(card)) ?? 0) > 0);
  const standardCountByLevel = new Map<number, number>();
  for (const card of STANDARD_CARDS) {
    const level = getLevel(card);
    standardCountByLevel.set(level, (standardCountByLevel.get(level) ?? 0) + 1);
  }
  const opponentWeightTotal = opponentCards.reduce(
    (sum, card) => sum + (opponentLevelCounts.get(getLevel(card)) ?? 0) /
      (standardCountByLevel.get(getLevel(card)) ?? 1),
    0
  );
  const opponentOptions = opponentWeightTotal > 0
    ? opponentCards
    : STANDARD_CARDS;

  let bestCenter = remaining[0];
  let bestWinProbability = -1;
  let bestExpectedMargin = -Infinity;

  for (const candidate of remaining) {
    const aiCenterScore = estimateCenterScore(candidate, constraint);
    let wins = 0;
    let ties = 0;
    let totalWeight = 0;

    for (const opponent of opponentOptions) {
      const weight = (opponentLevelCounts.get(getLevel(opponent)) ?? 0) /
        (standardCountByLevel.get(getLevel(opponent)) ?? 1);
      const opponentScore = estimateCenterScore(opponent, constraint);
      const margin = flankMargin + (aiCenterScore - opponentScore) * 2;
      totalWeight += weight;
      if (margin > 0) wins += weight;
      else if (margin === 0) ties += weight;
    }

    const winProbability = totalWeight > 0 ? (wins + ties * 0.5) / totalWeight : 0.5;
    const averageOpponentScore = opponentOptions.reduce(
      (sum, opponent) => sum + estimateCenterScore(opponent, constraint),
      0
    ) / Math.max(1, opponentOptions.length);
    const expectedMargin = flankMargin + (aiCenterScore - averageOpponentScore) * 2;

    if (winProbability > bestWinProbability ||
      (winProbability === bestWinProbability && expectedMargin > bestExpectedMargin)) {
      bestCenter = candidate;
      bestWinProbability = winProbability;
      bestExpectedMargin = expectedMargin;
    }
  }

  const discard = remaining.find(card => card !== bestCenter) ?? remaining[0];
  return {
    center: bestCenter,
    discard,
    projectedWinProbability: bestWinProbability
  };
}

/** Three-state stance policy. Only the stance choice uses randomness. */
export function chooseAiStance(context: AiStanceContext): StanceType {
  const {
    aiHp,
    playerHp,
    aiChargeStack,
    playerChargeStack,
    roundNumber,
    projectedWinProbability = 0.5
  } = context;

  // A ready charge is the strongest conversion; preserve it if the board is poor.
  if (aiChargeStack === 1 && playerHp <= 3 && projectedWinProbability >= 0.4) {
    return Math.random() < 0.8 ? 'CHARGE' : 'PIERCE';
  }

  // Protect a low-health AI against a primed opponent charge.
  if (aiHp <= 2 && playerChargeStack === 1) {
    return Math.random() < 0.75 ? 'DEFEND' : 'PIERCE';
  }

  // A confirmed lethal line favors a fast piercing hit; a charged stack still
  // prefers CHARGE because its next successful use deals three damage.
  if (playerHp <= 1 && projectedWinProbability >= 0.45) {
    return aiChargeStack === 1 ? 'CHARGE' : (Math.random() < 0.85 ? 'PIERCE' : 'CHARGE');
  }

  if (aiChargeStack === 1) {
    return Math.random() < (projectedWinProbability >= 0.55 ? 0.72 : 0.45)
      ? 'CHARGE'
      : 'DEFEND';
  }

  if (aiHp <= 1 && roundNumber >= 3) {
    return Math.random() < 0.65 ? 'DEFEND' : 'CHARGE';
  }

  if (roundNumber <= 2 || projectedWinProbability < 0.4) {
    return Math.random() < 0.75 ? 'CHARGE' : 'PIERCE';
  }

  return Math.random() < 0.6 ? 'CHARGE' : Math.random() < 0.5 ? 'PIERCE' : 'DEFEND';
}

/**
 * Legacy helper: return every ordering of a three-card deployment.
 */
export function getThreeCardPermutations(cards: Card[]): Card[][] {
  if (cards.length !== 3) return [cards];
  const [a, b, c] = cards;
  return [
    [a, b, c],
    [a, c, b],
    [b, a, c],
    [b, c, a],
    [c, a, b],
    [c, b, a]
  ];
}

export interface AiDecision {
  deployment: Card[];
  stance: Stance;
  projectedScore: number;
}

/** Backwards-compatible single-phase AI API for remaining callers. */
export function chooseAiDeploymentAndStance(
  aiHand: Card[],
  laneConstraint: LaneConstraint,
  roundNumber: number,
  aiHp: number = 3,
  playerHp: number = 3,
  aiAtk: number = 1,
  playerAtk: number = 1
): AiDecision {
  if (aiHand.length === 0) {
    return { deployment: [], stance: 'CHARGE', projectedScore: 0 };
  }

  const permutations = getThreeCardPermutations(aiHand.slice(0, 3));
  let bestDeployment = permutations[0];
  let bestScore = -Infinity;
  for (const deployment of permutations) {
    const { total, violations } = calculateProjectedScore(deployment, laneConstraint);
    const score = total - (violations[1] ? 4 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestDeployment = deployment;
    }
  }

  const modernStance = chooseAiStance({
    aiHp,
    playerHp,
    aiChargeStack: aiAtk > 1 ? 1 : 0,
    playerChargeStack: playerAtk > 1 ? 1 : 0,
    roundNumber,
    projectedWinProbability: 0.5
  });
  // The legacy one-phase resolver understands only ODD/EVEN. New staged
  // callers use chooseAiStance directly and never pass through this adapter.
  const stance: Stance = modernStance === 'CHARGE' ? 'ODD' : 'EVEN';

  return {
    deployment: bestDeployment,
    stance,
    projectedScore: calculateProjectedScore(bestDeployment, laneConstraint).total
  };
}

// 相容舊介面簽名
export function chooseBestDeployment(
  aiHand: Card[],
  _terrains?: any,
  _roundNumber: number = 1,
  _playerHp: number = 3,
  _aiHp: number = 3
): Card[] {
  if (aiHand.length <= 3) return aiHand;
  return aiHand.slice(0, 3);
}
