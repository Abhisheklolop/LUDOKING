export type PlayerColor =
  | 'blue'
  | 'red'
  | 'green'
  | 'yellow'
  | 'purple'
  | 'orange'
  | 'pink'
  | 'cyan';

export type GameType = 'ludo' | 'snakes';

export interface PlayerInfo {
  playerId: string;
  socketId: string | null;
  name: string;
  avatar: string;
  country: string;
  coins: number;
  color: PlayerColor;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  isMicOn: boolean;
  isSpeaking: boolean;
  isCameraOn?: boolean;
  missedTurns?: number;
  stakeCoins?: number;
  cuts?: number;
}

export interface ChatMessage {
  id: string;
  senderId?: string;
  senderName?: string;
  color?: PlayerColor;
  avatar?: string;
  text: string;
  quickChat?: boolean;
  system?: boolean;
  timestamp: number;
}

export interface GiftEvent {
  id: string;
  fromColor: PlayerColor;
  fromName: string;
  toColor: PlayerColor;
  emoji: string;
  label: string;
  timestamp: number;
}

export interface RoomState {
  code: string;
  mode: 'online' | 'friends' | 'computer' | 'passplay';
  gameType?: GameType;
  roomType?: 'standard' | 'video';
  challengeMode?: boolean;
  totalPot?: number;
  stakes?: Record<string, number>;
  tournamentId?: string | null;
  tournamentMatchId?: string | null;
  winRule?: string | null;
  themeId?: string;
  themeConfig?: {
    id: string;
    name?: string;
    emblem?: string;
    customBackdrop?: string;
    borderColor?: string;
    frameColor?: string;
  } | null;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
  activeColors: PlayerColor[];
  players: PlayerInfo[];
  tokens: Record<PlayerColor, number[]>;
  turnColor: PlayerColor;
  phase: 'ROLL' | 'MOVE' | 'ANIMATING';
  diceValue: number | null;
  consecutiveSixes: number;
  rankings: PlayerColor[];
  turnDeadline: number | null;
  turnDurationMs?: number;
  serverNow?: number;
  lastEvent?: Record<string, unknown> | null;
  chatHistory: ChatMessage[];
}

export interface StepAnimationState {
  color: PlayerColor;
  tokenIndex: number;
  stepPath: number[];
  currentStepIdx: number;
}

export const GIFT_OPTIONS = [
  { emoji: '👑', label: 'King Crown' },
  { emoji: '🌹', label: 'Rose' },
  { emoji: '🔥', label: 'On Fire' },
  { emoji: '😂', label: 'Haha!' },
  { emoji: '👏', label: 'Bravo' },
  { emoji: '❤️', label: 'Love' },
  { emoji: '🍅', label: 'Tomato!' },
  { emoji: '💣', label: 'Boom!' },
  { emoji: '😎', label: 'Boss' },
  { emoji: '🚀', label: 'Rocket' },
];

export const QUICK_CHATS = [
  'Nice move! 👏',
  'Hurry up! ⏳',
  'Need a 6! 🎲',
  'Oops! 😅',
  'Gotcha! 💥',
  'Good luck! 🍀',
  'Rematch! 🔥',
];
