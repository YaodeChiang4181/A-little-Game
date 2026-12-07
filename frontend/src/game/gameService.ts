import { Card, Stance, StanceType, LaneConstraint, RoundResolutionResult, FlankTerrain } from './types';
import { createStandardDeck } from './registry/characters';
import { drawRandomLaneConstraint } from './registry/laneConstraints';
import { resolveRound, resolveStagedRound, calculateFlankSummary, RoundHistoryEntry } from './engine';
import { chooseAiCenter, chooseAiFlanks, chooseAiStance, chooseAiDeploymentAndStance } from './aiAgent';
import { getWallet } from './economy/wallet';
import { getAllCharacters, shuffleDeck, cloneCard } from './registry/characters';
import { drawUniqueFlankTerrains } from './registry/terrains';

export function buildPlayerBattleDeck(): Card[] {
  const wallet = getWallet();
  const allChars = getAllCharacters();
  const deckIds = Object.values(wallet.activeDeck); // 取得 1~9 號槽位的角色 ID
  let rawDeck = deckIds
    .map(id => allChars.find(c => c.id === id))
    .filter((c): c is Card => Boolean(c));

  if (rawDeck.length < 9) {
    const fallback = allChars.filter(c => !c.isShopExclusive && c.price === undefined).slice(0, 9);
    rawDeck = [...rawDeck, ...fallback].slice(0, 9);
  }

  const cloned = rawDeck.map((c, idx) => cloneCard(c, `player_${idx}`));
  return shuffleDeck(cloned);
}
// 1. 建立敵方標準 9 張牌庫（排除商城限定角色）
export function buildEnemyBattleDeck(): Card[] {
  const rawDeck = getAllCharacters()
    .filter(c => !c.isShopExclusive && c.price === undefined)
    .slice(0, 9);

  const cloned = rawDeck.map((c, idx) => cloneCard(c, `enemy_${idx}`));
  return shuffleDeck(cloned);
}

export const HAND_DRAW_SIZE = 4;
export const DEPLOY_SIZE = 3;

/**
 * Draw a complete hand, reshuffling the deck's original card pool whenever
 * the remaining pile runs out. A card can only appear once in a single hand.
 */
export function drawFromCyclingDeck(
  remainingDeck: Card[],
  count: number,
  recyclePool: Card[]
): { hand: Card[]; deck: Card[] } {
  let deck = [...remainingDeck];
  const hand: Card[] = [];
  const selectedIds = new Set<string>();

  while (hand.length < count) {
    if (deck.length === 0) {
      deck = shuffleDeck(recyclePool.filter(card => !selectedIds.has(card.id)));
      if (deck.length === 0) break;
    }
    const nextCard = deck.shift()!;
    if (!selectedIds.has(nextCard.id)) {
      hand.push(nextCard);
      selectedIds.add(nextCard.id);
    }
  }

  return { hand, deck };
}

/**
 * 從指定角色池隨機抽取 N 張手牌
 */
export function drawHand(count: number = HAND_DRAW_SIZE, pool: Card[] = []): Card[] {
  const shuffled = [...pool].sort(() => 0.5 - Math.random());
  return shuffled.slice(0, count);
}

export interface GameSession {
  gameId: string;
  roundNumber: number;
  playerHp: number;
  enemyHp: number;
  playerAtk: number;
  enemyAtk: number;
  playerDeck: Card[];           // 牌庫剩餘卡牌
  enemyDeck: Card[];            // 敵方牌庫剩餘卡牌
  playerDeckPool: Card[];       // 牌庫循環時重新洗入的完整卡池
  enemyDeckPool: Card[];
  playerHand: Card[];           // 本回合手牌 (固定 4 張，選 2 側翼、選 1 中路、棄 1)
  enemyHand: Card[];            // 敵方手牌 (固定 4 張)
  currentConstraint: LaneConstraint;
  leftTerrain: FlankTerrain;
  rightTerrain: FlankTerrain;
  playerChargeStack: 0 | 1;
  enemyChargeStack: 0 | 1;
  playerDiscardPile: Card[];
  enemyDiscardPile: Card[];
  turnPhase: 'STANCE_SELECT' | 'PHASE1_FLANKS' | 'PHASE1_REVEAL' | 'PHASE2_CENTER' | 'PHASE2_REVEAL';
  roundHistory: RoundHistoryEntry[];
  // 相容舊介面屬性
  playerRole?: 'ODD' | 'EVEN';
  enemyRole?: 'EVEN' | 'ODD';
  currentTerrains?: any[];
  roundPool?: Card[];
}

/**
 * 啟動新對局：雙方各自配置 9 張牌庫，每回合抽滿 4 張；牌庫不足時循環洗牌。
 */
export function initGameSession(playerHp: number = 3, enemyHp: number = 3): GameSession {
  const fullPlayerDeck = buildPlayerBattleDeck();
  const fullEnemyDeck = buildEnemyBattleDeck();

  const playerDraw = drawFromCyclingDeck([], HAND_DRAW_SIZE, fullPlayerDeck);
  const enemyDraw = drawFromCyclingDeck([], HAND_DRAW_SIZE, fullEnemyDeck);

  const currentConstraint = drawRandomLaneConstraint();
  const [leftTerrain, rightTerrain] = drawUniqueFlankTerrains();

  return {
    gameId: `game_${Date.now()}`,
    roundNumber: 1,
    playerHp,
    enemyHp,
    playerAtk: 1,
    enemyAtk: 1,
    playerDeck: playerDraw.deck,
    enemyDeck: enemyDraw.deck,
    playerDeckPool: fullPlayerDeck,
    enemyDeckPool: fullEnemyDeck,
    playerHand: playerDraw.hand,
    enemyHand: enemyDraw.hand,
    currentConstraint,
    leftTerrain,
    rightTerrain,
    playerChargeStack: 0,
    enemyChargeStack: 0,
    playerDiscardPile: [],
    enemyDiscardPile: [],
    turnPhase: 'STANCE_SELECT',
    roundHistory: []
  };
}

export interface PreparedAiFlanks {
  enemyFlanks: [Card, Card];
  enemyRemaining: Card[];
  enemyStance: StanceType;
  flankSummary: ReturnType<typeof calculateFlankSummary>;
}

/** Phase 1: choose the opponent stance and reveal its two flank cards. */
export function prepareAiFlanks(
  session: GameSession,
  playerFlanks: [Card, Card],
  playerStance: StanceType
): PreparedAiFlanks {
  const terrains: [FlankTerrain, FlankTerrain] = [session.leftTerrain, session.rightTerrain];
  const ai = chooseAiFlanks(session.enemyHand, session.currentConstraint, terrains);
  const enemyStance = chooseAiStance({
    aiHp: session.enemyHp,
    playerHp: session.playerHp,
    aiChargeStack: session.enemyChargeStack,
    playerChargeStack: session.playerChargeStack,
    roundNumber: session.roundNumber
  });
  const flankSummary = calculateFlankSummary(
    playerFlanks,
    ai.flanks,
    terrains,
    playerStance,
    enemyStance,
    session.roundNumber
  );
  return { enemyFlanks: ai.flanks, enemyRemaining: ai.remaining, enemyStance, flankSummary };
}

export function resolveStagedTurn(
  session: GameSession,
  playerDeployment: [Card, Card, Card],
  playerStance: StanceType,
  playerDiscard: Card,
  preparedAi?: PreparedAiFlanks
): {
  result: RoundResolutionResult;
  enemyDeployment: [Card, Card, Card];
  enemyDiscard: Card;
  enemyStance: StanceType;
  nextSession?: GameSession;
} {
  const terrains: [FlankTerrain, FlankTerrain] = [session.leftTerrain, session.rightTerrain];
  const aiFlanks = preparedAi
    ? { flanks: preparedAi.enemyFlanks, remaining: preparedAi.enemyRemaining }
    : chooseAiFlanks(session.enemyHand, session.currentConstraint, terrains);
  const preliminaryStance = preparedAi?.enemyStance ?? chooseAiStance({
    aiHp: session.enemyHp,
    playerHp: session.playerHp,
    aiChargeStack: session.enemyChargeStack,
    playerChargeStack: session.playerChargeStack,
    roundNumber: session.roundNumber
  });
  const flankSummary = calculateFlankSummary(
    [playerDeployment[0], playerDeployment[2]], aiFlanks.flanks,
    terrains, playerStance, preliminaryStance, session.roundNumber
  );
  const aiCenter = chooseAiCenter(
    aiFlanks.remaining,
    session.currentConstraint,
    -flankSummary.flankMargin,
    session.playerDiscardPile
  );
  const enemyDeployment: [Card, Card, Card] = [aiFlanks.flanks[0], aiCenter.center, aiFlanks.flanks[1]];
  const enemyDiscard = aiCenter.discard;
  const enemyStance = preparedAi?.enemyStance ?? chooseAiStance({
    aiHp: session.enemyHp,
    playerHp: session.playerHp,
    aiChargeStack: session.enemyChargeStack,
    playerChargeStack: session.playerChargeStack,
    roundNumber: session.roundNumber,
    projectedWinProbability: aiCenter.projectedWinProbability
  });
  const result = resolveStagedRound({
    playerDeployment,
    enemyDeployment,
    playerStance,
    enemyStance,
    laneConstraint: session.currentConstraint,
    flankTerrains: terrains,
    roundNumber: session.roundNumber,
    playerHp: session.playerHp,
    enemyHp: session.enemyHp,
    playerChargeStack: session.playerChargeStack,
    enemyChargeStack: session.enemyChargeStack,
    previousRoundsHistory: session.roundHistory,
    playerDiscard,
    enemyDiscard,
    playerDiscardPile: [...session.playerDiscardPile, playerDiscard],
    enemyDiscardPile: [...session.enemyDiscardPile, enemyDiscard]
  });
  let nextSession: GameSession | undefined;
  if (!result.gameOver && session.roundNumber < 5) {
    const playerDraw = drawFromCyclingDeck(session.playerDeck, HAND_DRAW_SIZE, session.playerDeckPool);
    const enemyDraw = drawFromCyclingDeck(session.enemyDeck, HAND_DRAW_SIZE, session.enemyDeckPool);
    nextSession = {
      ...session,
      roundNumber: session.roundNumber + 1,
      playerHp: result.playerHpAfter,
      enemyHp: result.enemyHpAfter,
      playerAtk: result.playerAtkAfter,
      enemyAtk: result.enemyAtkAfter,
      playerChargeStack: result.playerChargeStackAfter ?? session.playerChargeStack,
      enemyChargeStack: result.enemyChargeStackAfter ?? session.enemyChargeStack,
      playerDeck: playerDraw.deck,
      enemyDeck: enemyDraw.deck,
      playerHand: playerDraw.hand,
      enemyHand: enemyDraw.hand,
      currentConstraint: drawRandomLaneConstraint(),
      playerDiscardPile: [...session.playerDiscardPile, playerDiscard],
      enemyDiscardPile: [...session.enemyDiscardPile, enemyDiscard],
      turnPhase: 'STANCE_SELECT',
      roundHistory: [...session.roundHistory, {
        round: session.roundNumber,
        playerTotalScore: result.playerTotalScore,
        enemyTotalScore: result.enemyTotalScore
      }]
    };
  }
  return { result, enemyDeployment, enemyDiscard, enemyStance, nextSession };
}

/**
 * 結算當前回合
 */
export function resolveTurn(
  session: GameSession,
  playerDeployment: Card[],
  playerStance: Stance
): {
  result: RoundResolutionResult;
  enemyDeployment: Card[];
  enemyStance: Stance;
  nextSession?: GameSession;
} {
  // 1. AI 決策：三路排位與姿態宣告
  const aiDecision = chooseAiDeploymentAndStance(
    session.enemyHand,
    session.currentConstraint,
    session.roundNumber,
    session.enemyHp,
    session.playerHp,
    session.enemyAtk,
    session.playerAtk
  );

  // 2. 核心引擎執行 Phase 1 ~ 5
  const result = resolveRound(
    playerDeployment,
    aiDecision.deployment,
    playerStance,
    aiDecision.stance,
    session.currentConstraint,
    session.roundNumber,
    session.playerHp,
    session.enemyHp,
    session.playerAtk,
    session.enemyAtk,
    session.roundHistory
  );

  let nextSession: GameSession | undefined = undefined;

  // 3. 若未結束且回合 < 5，推進回合並發牌
  if (!result.gameOver && session.roundNumber < 5) {
    const nextPlayerDraw = drawFromCyclingDeck(session.playerDeck, HAND_DRAW_SIZE, session.playerDeckPool);
    const nextEnemyDraw = drawFromCyclingDeck(session.enemyDeck, HAND_DRAW_SIZE, session.enemyDeckPool);

    const nextConstraint = drawRandomLaneConstraint();

    const currentHistoryEntry: RoundHistoryEntry = {
      round: session.roundNumber,
      playerTotalScore: result.playerTotalScore,
      enemyTotalScore: result.enemyTotalScore
    };

    nextSession = {
      gameId: session.gameId,
      roundNumber: session.roundNumber + 1,
      playerHp: result.playerHpAfter,
      enemyHp: result.enemyHpAfter,
      playerAtk: result.playerAtkAfter,
      enemyAtk: result.enemyAtkAfter,
      playerDeck: nextPlayerDraw.deck,
      enemyDeck: nextEnemyDraw.deck,
      playerDeckPool: session.playerDeckPool,
      enemyDeckPool: session.enemyDeckPool,
      playerHand: nextPlayerDraw.hand,
      enemyHand: nextEnemyDraw.hand,
      currentConstraint: nextConstraint,
      leftTerrain: session.leftTerrain,
      rightTerrain: session.rightTerrain,
      playerChargeStack: session.playerChargeStack,
      enemyChargeStack: session.enemyChargeStack,
      playerDiscardPile: session.playerDiscardPile,
      enemyDiscardPile: session.enemyDiscardPile,
      turnPhase: 'STANCE_SELECT',
      roundHistory: [...session.roundHistory, currentHistoryEntry]
    };
  }

  return {
    result,
    enemyDeployment: aiDecision.deployment,
    enemyStance: aiDecision.stance,
    nextSession
  };
}

export interface RosterTierGroup {
  level: number;
  characters: Card[];
}

export function groupRosterByTier(pool: Card[]): RosterTierGroup[] {
  const map = new Map<number, Card[]>();
  for (const c of pool) {
    const lvl = c.base_level || c.level || 1;
    const list = map.get(lvl) || [];
    list.push(c);
    map.set(lvl, list);
  }
  const result: RosterTierGroup[] = [];
  for (let lvl = 1; lvl <= 4; lvl++) {
    const list = map.get(lvl);
    if (list && list.length > 0) {
      result.push({ level: lvl, characters: list });
    }
  }
  return result;
}
