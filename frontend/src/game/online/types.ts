import { Character, StanceType, Terrain, FlankTerrain, RoundResolutionResult, TurnPhase } from '../types';

export type OnlineRole = 'HOST' | 'GUEST';

export type OnlineConnectionStatus =
  | 'idle'
  | 'creating'
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error';

export type NetworkMessageType =
  | 'HELLO'
  | 'WELCOME'
  | 'ROUND_START'
  | 'SUBMIT_STANCE'
  | 'STANCE_PHASE_START'
  | 'SUBMIT_FLANKS'
  | 'FLANKS_RESOLVED'
  | 'CENTER_PHASE_START'
  | 'SUBMIT_CENTER'
  | 'DISCARD_REVEALED'
  | 'ROUND_RESOLVED'
  | 'REMATCH_REQUEST'
  | 'REMATCH_START'
  | 'PING'
  | 'PONG'
  | 'LEAVE';

export interface BaseNetworkMessage {
  type: NetworkMessageType;
  sender: OnlineRole;
  timestamp: number;
}

export interface HelloMessage extends BaseNetworkMessage {
  type: 'HELLO';
  name: string;
}

export interface WelcomeMessage extends BaseNetworkMessage {
  type: 'WELCOME';
  roomCode: string;
  hostName: string;
}

export interface RoundStartMessage extends BaseNetworkMessage {
  type: 'ROUND_START';
  roundNumber: number;
  laneConstraintId: string;
  terrains: Terrain[];
  flankTerrains: [FlankTerrain, FlankTerrain];
  guestHand: Character[];
  hostHp: number;
  guestHp: number;
  hostAtk: number;
  guestAtk: number;
  hostChargeStack: 0 | 1;
  guestChargeStack: 0 | 1;
  hostDiscardPile: Character[];
  guestDiscardPile: Character[];
  phaseDeadline: number;
}

export interface SubmitStanceMessage extends BaseNetworkMessage {
  type: 'SUBMIT_STANCE';
  stance: StanceType;
}

export interface StancePhaseStartMessage extends BaseNetworkMessage {
  type: 'STANCE_PHASE_START';
  phaseDeadline: number;
}

export interface SubmitFlanksMessage extends BaseNetworkMessage {
  type: 'SUBMIT_FLANKS';
  flanks: [Character, Character];
}

export interface FlanksResolvedMessage extends BaseNetworkMessage {
  type: 'FLANKS_RESOLVED';
  hostFlanks: [Character, Character];
  guestFlanks: [Character, Character];
  hostFlankScore: number;
  guestFlankScore: number;
  flankMargin: number;
  playerEnvironmentalDamage: number;
  enemyEnvironmentalDamage: number;
  terrainLogs: string[];
  phaseDeadline: number;
}

export interface CenterPhaseStartMessage extends BaseNetworkMessage {
  type: 'CENTER_PHASE_START';
  phaseDeadline: number;
}

export interface SubmitCenterMessage extends BaseNetworkMessage {
  type: 'SUBMIT_CENTER';
  centerCard: Character;
  discardCard?: Character;
}

export interface DiscardRevealedMessage extends BaseNetworkMessage {
  type: 'DISCARD_REVEALED';
  side: OnlineRole;
  card: Character;
}

export interface RoundResolvedMessage extends BaseNetworkMessage {
  type: 'ROUND_RESOLVED';
  hostDeployment: Character[];
  guestDeployment: Character[];
  hostDiscard?: Character;
  guestDiscard?: Character;
  result: RoundResolutionResult;
}

export interface RematchRequestMessage extends BaseNetworkMessage {
  type: 'REMATCH_REQUEST';
}

export interface RematchStartMessage extends BaseNetworkMessage {
  type: 'REMATCH_START';
}

export interface PingMessage extends BaseNetworkMessage {
  type: 'PING';
}

export interface PongMessage extends BaseNetworkMessage {
  type: 'PONG';
}

export interface LeaveMessage extends BaseNetworkMessage {
  type: 'LEAVE';
}

export type NetworkMessage =
  | HelloMessage
  | WelcomeMessage
  | RoundStartMessage
  | SubmitStanceMessage
  | StancePhaseStartMessage
  | SubmitFlanksMessage
  | FlanksResolvedMessage
  | CenterPhaseStartMessage
  | SubmitCenterMessage
  | DiscardRevealedMessage
  | RoundResolvedMessage
  | RematchRequestMessage
  | RematchStartMessage
  | PingMessage
  | PongMessage
  | LeaveMessage;

export interface OnlineMatchState {
  roomCode: string;
  role: OnlineRole;
  phase: TurnPhase;
  phaseSecondsRemaining: number;
  myStance: StanceType;
  opponentStance: StanceType | null;
  roundNumber: number;
  myHp: number;
  opponentHp: number;
  myAtk: number;
  opponentAtk: number;
  myHand: Character[];
  myDeployment: (Character | null)[];
  myDiscardPile: Character[];
  opponentDiscardPile: Character[];
  flankTerrains: [FlankTerrain, FlankTerrain];
  flankMargin: number | null;
  opponentReady: boolean;
  myReady: boolean;
  currentTerrains: Terrain[];
  laneConstraintId: string;
  isResolving: boolean;
  gameStatus: 'lobby' | 'playing' | 'game_over';
  winner: OnlineRole | null;
  rematchRequestedByMe: boolean;
  rematchRequestedByOpponent: boolean;
  pingMs: number;
}
