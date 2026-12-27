import Peer, { type DataConnection } from 'peerjs';
import {
  TURN_DURATION_MS,
  chooseBestBotMove,
  createInitialTokens,
  getActiveColorsForCount,
  getMovableTokenIds,
  getNextTurnColor,
  resolveMove,
  rollDiceWithYardAssist,
} from '../../shared/ludoCore.js';
import {
  canSnakePlayerMove,
  chooseBestSnakeBotMove,
  createInitialSnakeTokens,
  resolveSnakeMove,
} from '../../shared/snakesLaddersCore.js';
import type { ChatMessage, GameType, PlayerColor, PlayerInfo, RoomState } from '../types/game';

type Listener = (...args: any[]) => void;

const PEER_PREFIX = 'ludoking-royale-v1-';
const STEP_MS = 145;
const STATIC_VIDEO_KEY = ['2', '0', '0', '7'].join('');

const PEER_CONFIG = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
  },
};

function genRoomCode() {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function genToken() {
  return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

/**
 * Serverless PeerJS WebRTC DataChannel adapter implementing the Socket.IO
 * client contract so static GitHub Pages hosts full multiplayer, chat, gifts,
 * 15s turn timers, and WebRTC signaling across devices without a Node backend.
 */
export class P2PRoomClient {
  public id = '';
  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private guestConns = new Map<string, DataConnection>();
  private listeners = new Map<string, Set<Listener>>();

  private isHost = false;
  private hostedRoom: (RoomState & { seatTokens: Map<string, string> }) | null = null;
  private turnTimer: number | null = null;
  private botTimer: number | null = null;
  private animTimer: number | null = null;
  private yardDryRolls: Record<string, number> = {};

  public on(event: string, fn: Listener) {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn);
    return this;
  }

  public off(event: string, fn: Listener) {
    this.listeners.get(event)?.delete(fn);
    return this;
  }

  private dispatchLocal(event: string, ...args: any[]) {
    this.listeners.get(event)?.forEach((fn) => {
      try {
        fn(...args);
      } catch {
        // ignore listener errors
      }
    });
  }

  private clearTimers() {
    if (this.turnTimer) {
      window.clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    if (this.botTimer) {
      window.clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    if (this.animTimer) {
      window.clearTimeout(this.animTimer);
      this.animTimer = null;
    }
  }

  private resetPeer() {
    this.clearTimers();
    this.guestConns.forEach((c) => c.close());
    this.guestConns.clear();
    if (this.hostConn) {
      this.hostConn.close();
      this.hostConn = null;
    }
    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }
    this.hostedRoom = null;
    this.isHost = false;
    this.id = '';
  }

  private broadcastFromHost(event: string, payload: any) {
    const serialized = event === 'room_state' ? this.serializeHostedRoom() : payload;
    this.dispatchLocal(event, serialized);
    this.guestConns.forEach((conn) => {
      if (conn.open) {
        conn.send({ __evt: event, payload: serialized });
      }
    });
  }

  private sendToPeer(targetSocketId: string, event: string, payload: any) {
    if (targetSocketId === this.id) {
      this.dispatchLocal(event, payload);
      return;
    }
    const conn = this.guestConns.get(targetSocketId);
    if (conn && conn.open) {
      conn.send({ __evt: event, payload });
    }
  }

  private serializeHostedRoom(): RoomState | null {
    if (!this.hostedRoom) return null;
    const { seatTokens: _st, preAnimTokens, ...rest } = this.hostedRoom as RoomState & {
      seatTokens: Map<string, string>;
      preAnimTokens?: Record<PlayerColor, number[]> | null;
    };
    return {
      ...rest,
      tokens: rest.phase === 'ANIMATING' && preAnimTokens ? preAnimTokens : rest.tokens,
      players: rest.players.map((p) => ({ ...p })),
      serverNow: Date.now(),
      chatHistory: rest.chatHistory.slice(-40),
    };
  }

  private scheduleHostTurn() {
    this.clearTimers();
    const room = this.hostedRoom;
    if (!room || room.status !== 'playing') return;

    const activePlayer = room.players.find((p) => p.color === room.turnColor);
    if (!activePlayer) return;

    room.turnDeadline = Date.now() + TURN_DURATION_MS;
    this.broadcastFromHost('room_state', null);

    this.turnTimer = window.setTimeout(() => {
      const curr = this.hostedRoom;
      if (!curr || curr.status !== 'playing' || curr.phase === 'ANIMATING') return;

      const curP = curr.players.find((p) => p.color === curr.turnColor);
      if (curP) curP.missedTurns = (curP.missedTurns || 0) + 1;

      const nextColor = getNextTurnColor(curr.activeColors, curr.turnColor, curr.rankings) as PlayerColor;
      const nextP = curr.players.find((p) => p.color === nextColor);

      const evt = {
        type: 'TURN_TIMEOUT',
        timedOutColor: curr.turnColor,
        timedOutName: curP?.name || curr.turnColor,
        nextColor,
        nextName: nextP?.name || nextColor,
        at: Date.now(),
      };
      curr.lastEvent = evt;
      curr.turnColor = nextColor;
      curr.phase = 'ROLL';
      curr.diceValue = null;
      curr.consecutiveSixes = 0;

      this.broadcastFromHost('turn_timed_out', evt);
      this.scheduleHostTurn();
    }, TURN_DURATION_MS);

    if (activePlayer.isBot) {
      this.botTimer = window.setTimeout(() => {
        const curr = this.hostedRoom;
        if (!curr || curr.status !== 'playing' || curr.turnColor !== activePlayer.color) return;
        if (curr.phase === 'ROLL') {
          this.hostRoll(activePlayer.color);
        } else if (curr.phase === 'MOVE' && curr.diceValue) {
          const isSnakes = curr.gameType === 'snakes';
          const best = isSnakes
            ? chooseBestSnakeBotMove({ tokens: curr.tokens, color: activePlayer.color, diceValue: curr.diceValue })
            : chooseBestBotMove({
                activeColors: curr.activeColors,
                tokens: curr.tokens,
                color: activePlayer.color,
                diceValue: curr.diceValue,
              });
          if (best !== null) this.hostMove(activePlayer.color, best);
        }
      }, 850);
    }
  }

  private hostRoll(actorColor: PlayerColor) {
    const room = this.hostedRoom;
    if (!room || room.status !== 'playing' || room.phase !== 'ROLL') return;
    if (room.turnColor !== actorColor) return;

    this.clearTimers();
    const { roll, nextDryRolls } = rollDiceWithYardAssist({
      colorTokens: room.tokens[actorColor],
      dryRolls: this.yardDryRolls[actorColor] || 0,
      consecutiveSixes: room.consecutiveSixes,
    });
    this.yardDryRolls[actorColor] = nextDryRolls;
    const isSnakes = room.gameType === 'snakes';
    const nextSixes = !isSnakes && roll === 6 ? room.consecutiveSixes + 1 : 0;
    room.diceValue = roll;
    room.consecutiveSixes = nextSixes;

    this.broadcastFromHost('dice_rolled', {
      color: actorColor,
      value: roll,
      consecutiveSixes: nextSixes,
    });

    if (!isSnakes && nextSixes >= 3) {
      room.phase = 'ANIMATING';
      this.broadcastFromHost('room_state', null);
      this.animTimer = window.setTimeout(() => {
        if (!this.hostedRoom) return;
        this.hostedRoom.turnColor = getNextTurnColor(
          this.hostedRoom.activeColors,
          actorColor,
          this.hostedRoom.rankings
        ) as PlayerColor;
        this.hostedRoom.phase = 'ROLL';
        this.hostedRoom.diceValue = null;
        this.hostedRoom.consecutiveSixes = 0;
        this.scheduleHostTurn();
      }, 1050);
      return;
    }

    const movable = isSnakes
      ? (canSnakePlayerMove(room.tokens[actorColor], roll) ? [0] : [])
      : getMovableTokenIds(room.tokens[actorColor], roll);
    if (movable.length === 0) {
      room.phase = 'ANIMATING';
      this.broadcastFromHost('room_state', null);
      this.animTimer = window.setTimeout(() => {
        if (!this.hostedRoom) return;
        this.hostedRoom.turnColor = getNextTurnColor(
          this.hostedRoom.activeColors,
          actorColor,
          this.hostedRoom.rankings
        ) as PlayerColor;
        this.hostedRoom.phase = 'ROLL';
        this.hostedRoom.diceValue = null;
        this.hostedRoom.consecutiveSixes = 0;
        this.scheduleHostTurn();
      }, 900);
      return;
    }

    room.phase = 'MOVE';
    if (movable.length === 1) {
      this.broadcastFromHost('room_state', null);
      this.animTimer = window.setTimeout(() => {
        if (this.hostedRoom?.status === 'playing' && this.hostedRoom.turnColor === actorColor && this.hostedRoom.phase === 'MOVE') {
          this.hostMove(actorColor, movable[0]);
        }
      }, 520);
      return;
    }

    this.scheduleHostTurn();
  }

  private hostMove(actorColor: PlayerColor, tokenIndex: number) {
    const room = this.hostedRoom;
    if (!room || room.status !== 'playing' || room.phase !== 'MOVE' || !room.diceValue) return;
    if (room.turnColor !== actorColor) return;

    const isSnakes = room.gameType === 'snakes';
    const movable = isSnakes
      ? (canSnakePlayerMove(room.tokens[actorColor], room.diceValue) ? [0] : [])
      : getMovableTokenIds(room.tokens[actorColor], room.diceValue);
    if (!movable.includes(tokenIndex)) return;

    this.clearTimers();

    const transition: any = isSnakes
      ? resolveSnakeMove({
          activeColors: room.activeColors,
          tokens: room.tokens,
          color: actorColor,
          diceValue: room.diceValue,
          rankings: room.rankings,
        })
      : resolveMove({
          activeColors: room.activeColors,
          tokens: room.tokens,
          color: actorColor,
          tokenIndex,
          diceValue: room.diceValue,
          consecutiveSixes: room.consecutiveSixes,
          rankings: room.rankings,
        });

    const preAnimTokens = JSON.parse(JSON.stringify(room.tokens || {}));
    (room as any).preAnimTokens = preAnimTokens;
    room.tokens = transition.tokens as unknown as Record<PlayerColor, number[]>;
    room.rankings = transition.rankings as PlayerColor[];
    room.phase = 'ANIMATING';

    const movedEvt = {
      type: 'TOKEN_MOVED',
      gameType: room.gameType || 'ludo',
      color: actorColor,
      tokenIndex: isSnakes ? 0 : tokenIndex,
      fromProgress: transition.fromProgress,
      toProgress: transition.toProgress,
      stepPath: transition.stepPath,
      captures: transition.captures || [],
      jumpType: transition.jumpType || null,
      jumpFrom: transition.jumpFrom || null,
      jumpTo: transition.jumpTo || null,
      reachedHome: transition.reachedHome,
      grantsBonusTurn: transition.grantsBonusTurn,
      diceValue: room.diceValue,
      at: Date.now(),
    };
    room.lastEvent = movedEvt;

    // Emit token_moved only at t=0 so animated movement never snaps back from an immediate room_state
    this.broadcastFromHost('token_moved', movedEvt);

    const animDuration =
      Math.max(1, transition.stepPath.length) * STEP_MS +
      ((transition.captures || []).length > 0 ? 450 : 180) +
      (transition.jumpType ? 380 : 0) +
      (transition.reachedHome ? 320 : 0);

    this.animTimer = window.setTimeout(() => {
      const curr = this.hostedRoom;
      if (!curr) return;
      (curr as any).preAnimTokens = null;
      if (transition.gameOver) {
        curr.status = 'finished';
        curr.phase = 'ROLL';
        curr.diceValue = null;
        curr.turnDeadline = null;
        this.broadcastFromHost('room_state', null);
        return;
      }

      curr.turnColor = transition.nextTurnColor as PlayerColor;
      curr.phase = 'ROLL';
      curr.diceValue = null;
      curr.consecutiveSixes = transition.nextConsecutiveSixes;
      this.scheduleHostTurn();
    }, animDuration);
  }

  private handleHostAction(senderSocketId: string, event: string, payload: any, ack?: (res: any) => void) {
    const room = this.hostedRoom;
    if (!room) {
      ack?.({ ok: false, error: 'Room closed.' });
      return;
    }

    const player = room.players.find((p) => p.socketId === senderSocketId && p.connected);

    if (event === 'start_match') {
      if (!player || (!player.isHost && room.mode !== 'online')) {
        ack?.({ ok: false, error: 'Only the room host can start.' });
        return;
      }
      const fillWithBots = payload?.fillWithBots === true;
      const validMax = room.gameType === 'snakes' ? [2, 3, 4] : [2, 3, 4, 6, 8];
      const targetCount = validMax.includes(Number(room.maxPlayers)) ? Number(room.maxPlayers) : 4;
      let activeColors = getActiveColorsForCount(targetCount) as PlayerColor[];

      if (fillWithBots) {
        const botNames = ['Aarav Bot', 'Maya Bot', 'Kabir Bot', 'Zoya Bot', 'Rohan Bot', 'Naina Bot', 'Vikram Bot'];
        const botAvatars = ['🦁', '🦊', '🐼', '🐯', '🦅', '🐺', '🐲'];
        let bIdx = 0;
        while (room.players.length < targetCount) {
          const seatIdx = room.players.length;
          room.players.push({
            playerId: `bot_${room.code}_${seatIdx}`,
            socketId: null,
            name: botNames[bIdx % botNames.length],
            avatar: botAvatars[bIdx % botAvatars.length],
            country: 'IN',
            coins: 2500 + bIdx * 1100,
            color: activeColors[seatIdx],
            isBot: true,
            isHost: false,
            connected: true,
            isMicOn: false,
            isSpeaking: false,
            isCameraOn: false,
          });
          bIdx += 1;
        }
      } else if (room.players.length < 2) {
        ack?.({ ok: false, error: 'Need at least 2 players.' });
        return;
      } else {
        activeColors = getActiveColorsForCount(room.players.length) as PlayerColor[];
      }

      room.activeColors = activeColors;
      room.players.forEach((p, idx) => {
        p.color = activeColors[idx];
      });
      room.tokens = (
        room.gameType === 'snakes'
          ? createInitialSnakeTokens(activeColors)
          : createInitialTokens(activeColors)
      ) as unknown as Record<PlayerColor, number[]>;
      room.status = 'playing';
      room.turnColor = activeColors[0];
      room.phase = 'ROLL';
      room.diceValue = null;
      room.consecutiveSixes = 0;
      room.rankings = [];
      this.scheduleHostTurn();
      ack?.({ ok: true });
      return;
    }

    if (!player) return;

    if (event === 'roll_dice') {
      this.hostRoll(player.color);
    } else if (event === 'move_token') {
      this.hostMove(player.color, Number(payload?.tokenIndex));
    } else if (event === 'send_chat') {
      const clean = String(payload?.text || '').trim().slice(0, 180);
      if (!clean) return;
      const msg: ChatMessage = {
        id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        senderId: player.playerId,
        senderName: player.name,
        color: player.color,
        avatar: player.avatar,
        text: clean,
        quickChat: Boolean(payload?.quickChat),
        timestamp: Date.now(),
      };
      room.chatHistory.push(msg);
      if (room.chatHistory.length > 80) room.chatHistory = room.chatHistory.slice(-80);
      this.broadcastFromHost('chat_message', msg);
    } else if (event === 'send_gift') {
      const giftEvt = {
        id: `gift_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fromColor: player.color,
        fromName: player.name,
        toColor: room.activeColors.includes(payload?.toColor) ? payload.toColor : player.color,
        emoji: String(payload?.emoji || '🎁').slice(0, 8),
        label: String(payload?.label || 'Gift').slice(0, 24),
        timestamp: Date.now(),
      };
      this.broadcastFromHost('gift_popped', giftEvt);
    } else if (event === 'mic_state') {
      if (typeof payload?.isMicOn === 'boolean') player.isMicOn = payload.isMicOn;
      if (typeof payload?.isSpeaking === 'boolean') player.isSpeaking = payload.isSpeaking;
      this.broadcastFromHost('peer_mic_update', {
        playerId: player.playerId,
        socketId: senderSocketId,
        color: player.color,
        isMicOn: player.isMicOn,
        isSpeaking: player.isSpeaking,
      });
    } else if (event === 'camera_state') {
      if (room.roomType !== 'video') return;
      player.isCameraOn = Boolean(payload?.isCameraOn);
      this.broadcastFromHost('peer_camera_update', {
        playerId: player.playerId,
        socketId: senderSocketId,
        color: player.color,
        isCameraOn: player.isCameraOn,
      });
    } else if (event === 'webrtc_offer' || event === 'webrtc_answer' || event === 'webrtc_ice') {
      const targetId = payload?.targetSocketId;
      if (!targetId) return;
      const target = room.players.find((p) => p.socketId === targetId && !p.isBot && p.connected);
      if (!target || target.socketId === senderSocketId) return;
      this.sendToPeer(targetId, event, {
        fromSocketId: senderSocketId,
        sdp: payload?.sdp,
        candidate: payload?.candidate,
        code: room.code,
      });
    } else if (event === 'request_rematch') {
      if (room.status !== 'finished') return;
      this.clearTimers();
      room.tokens = (
        room.gameType === 'snakes'
          ? createInitialSnakeTokens(room.activeColors)
          : createInitialTokens(room.activeColors)
      ) as unknown as Record<PlayerColor, number[]>;
      room.status = 'playing';
      room.turnColor = room.activeColors[0];
      room.phase = 'ROLL';
      room.diceValue = null;
      room.consecutiveSixes = 0;
      room.rankings = [];
      this.scheduleHostTurn();
    } else if (event === 'leave_room') {
      if (senderSocketId === this.id) {
        this.resetPeer();
      } else {
        this.guestConns.get(senderSocketId)?.close();
        this.guestConns.delete(senderSocketId);
        if (room.status === 'waiting') {
          room.players = room.players.filter((p) => p.socketId !== senderSocketId);
        } else {
          player.connected = false;
          player.isMicOn = false;
          player.isSpeaking = false;
          player.isCameraOn = false;
        }
        this.broadcastFromHost('room_state', null);
      }
    }
  }

  private startAsHost(payload: any, mode: 'friends' | 'online', ack?: (res: any) => void) {
    this.resetPeer();
    const roomType = payload?.roomType === 'video' ? 'video' : 'standard';
    if (roomType === 'video' && String(payload?.passkey || '').trim() !== STATIC_VIDEO_KEY) {
      ack?.({ ok: false, requiresPasskey: true, error: 'Invalid passkey for Video Call Room.' });
      return;
    }

    const code = genRoomCode();
    const hostPeerId = `${PEER_PREFIX}${code}`;
    const peer = new Peer(hostPeerId, PEER_CONFIG);
    this.peer = peer;
    this.isHost = true;

    peer.on('open', (assignedId) => {
      this.id = assignedId;
      const gameType: GameType = payload?.gameType === 'snakes' ? 'snakes' : 'ludo';
      const validCounts = gameType === 'snakes' ? [2, 3, 4] : [2, 3, 4, 6, 8];
      const maxPlayers = validCounts.includes(Number(payload?.maxPlayers)) ? Number(payload.maxPlayers) : 4;
      const activeColors = getActiveColorsForCount(maxPlayers) as PlayerColor[];
      const seatToken = genToken();

      const hostPlayer: PlayerInfo = {
        playerId: String(payload?.playerId || assignedId),
        socketId: assignedId,
        name: String(payload?.name || 'Host').slice(0, 18),
        avatar: String(payload?.avatar || '😎'),
        country: String(payload?.country || 'IN'),
        coins: Number(payload?.coins ?? 2500),
        color: activeColors[0],
        isBot: false,
        isHost: true,
        connected: true,
        isMicOn: false,
        isSpeaking: false,
        isCameraOn: false,
      };

      const seatTokens = new Map<string, string>();
      seatTokens.set(hostPlayer.playerId, seatToken);

      this.hostedRoom = {
        code,
        mode,
        gameType,
        roomType,
        themeId: String(payload?.themeId || 'classic').toLowerCase(),
        maxPlayers,
        status: 'waiting',
        activeColors,
        players: [hostPlayer],
        tokens: (
          gameType === 'snakes'
            ? createInitialSnakeTokens(activeColors)
            : createInitialTokens(activeColors)
        ) as unknown as Record<PlayerColor, number[]>,
        turnColor: activeColors[0],
        phase: 'ROLL',
        diceValue: null,
        consecutiveSixes: 0,
        rankings: [],
        turnDeadline: null,
        chatHistory: [
          {
            id: `sys_${Date.now()}`,
            system: true,
            text:
              roomType === 'video'
                ? `Video Call Room ${code} ready! Share the Invite Link with friends.`
                : `Room ${code} ready! Share the Invite Link or code with friends.`,
            timestamp: Date.now(),
          },
        ],
        seatTokens,
      };

      this.dispatchLocal('connect');
      ack?.({ ok: true, room: this.serializeHostedRoom(), seatToken });
    });

    peer.on('connection', (conn) => {
      conn.on('data', (raw: any) => {
        if (!raw || typeof raw !== 'object') return;
        const { __type, payload: p } = raw;

        if (__type === 'join_request') {
          const room = this.hostedRoom;
          if (!room) {
            conn.send({ __type: 'join_response', payload: { ok: false, error: 'Room not found.' } });
            return;
          }
          const existing = room.players.find((pl) => pl.playerId === p?.playerId && !pl.isBot);
          if (existing) {
            const expected = room.seatTokens.get(existing.playerId);
            if (!expected || expected !== p?.seatToken) {
              conn.send({ __type: 'join_response', payload: { ok: false, error: 'Unauthorized seat token.' } });
              return;
            }
            existing.socketId = conn.peer;
            existing.connected = true;
            this.guestConns.set(conn.peer, conn);
            conn.send({
              __type: 'join_response',
              payload: { ok: true, room: this.serializeHostedRoom(), seatToken: expected },
            });
            this.broadcastFromHost('room_state', null);
            return;
          }

          if (room.roomType === 'video') {
            const entered = String(p?.passkey || '').trim();
            if (!entered) {
              conn.send({
                __type: 'join_response',
                payload: { ok: false, requiresPasskey: true, error: 'This Video Call Room requires a passkey.' },
              });
              return;
            }
            if (entered !== STATIC_VIDEO_KEY) {
              conn.send({
                __type: 'join_response',
                payload: { ok: false, requiresPasskey: true, error: 'Incorrect passkey.' },
              });
              return;
            }
          }

          if (room.status !== 'waiting') {
            conn.send({ __type: 'join_response', payload: { ok: false, error: 'Match already started.' } });
            return;
          }
          if (room.players.length >= room.maxPlayers) {
            conn.send({ __type: 'join_response', payload: { ok: false, error: 'Room is full.' } });
            return;
          }

          const seatColor = room.activeColors[room.players.length];
          const guestToken = genToken();
          const guestName = String(p?.name || `Friend ${room.players.length + 1}`).slice(0, 18);
          const guestPlayer: PlayerInfo = {
            playerId: String(p?.playerId || conn.peer),
            socketId: conn.peer,
            name: guestName,
            avatar: String(p?.avatar || '😄'),
            country: String(p?.country || 'IN'),
            coins: Number(p?.coins ?? 2500),
            color: seatColor,
            isBot: false,
            isHost: false,
            connected: true,
            isMicOn: false,
            isSpeaking: false,
            isCameraOn: false,
          };

          room.players.push(guestPlayer);
          room.seatTokens.set(guestPlayer.playerId, guestToken);
          room.chatHistory.push({
            id: `sys_${Date.now()}`,
            system: true,
            text: `${guestName} joined the table!`,
            timestamp: Date.now(),
          });

          this.guestConns.set(conn.peer, conn);
          conn.send({
            __type: 'join_response',
            payload: { ok: true, room: this.serializeHostedRoom(), seatToken: guestToken },
          });
          this.broadcastFromHost('room_state', null);
          return;
        }

        if (__type === 'action') {
          this.handleHostAction(conn.peer, p?.event, p?.data);
        }
      });

      conn.on('close', () => {
        this.guestConns.delete(conn.peer);
        const room = this.hostedRoom;
        if (!room) return;
        const pl = room.players.find((item) => item.socketId === conn.peer);
        if (pl) {
          if (room.status === 'waiting') {
            room.players = room.players.filter((item) => item.socketId !== conn.peer);
          } else {
            pl.connected = false;
            pl.isMicOn = false;
            pl.isSpeaking = false;
            pl.isCameraOn = false;
          }
          this.broadcastFromHost('room_state', null);
        }
      });
    });

    peer.on('error', (err) => {
      if (err?.type === 'unavailable-id') {
        this.startAsHost(payload, mode, ack);
      } else {
        ack?.({ ok: false, error: 'Could not connect to peer signaling network.' });
      }
    });
  }

  private joinAsGuest(code: string, payload: any, ack?: (res: any) => void) {
    this.resetPeer();
    const cleanCode = String(code || '').trim().toUpperCase();
    const targetHostId = `${PEER_PREFIX}${cleanCode}`;
    const peer = new Peer(PEER_CONFIG);
    this.peer = peer;
    this.isHost = false;

    let settled = false;
    const failTimeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        ack?.({ ok: false, error: `Room "${cleanCode}" not found or host offline.` });
      }
    }, 9000);

    peer.on('open', (myId) => {
      this.id = myId;
      const conn = peer.connect(targetHostId, { reliable: true });
      this.hostConn = conn;

      conn.on('open', () => {
        conn.send({ __type: 'join_request', payload });
      });

      conn.on('data', (raw: any) => {
        if (!raw || typeof raw !== 'object') return;
        if (raw.__type === 'join_response') {
          window.clearTimeout(failTimeout);
          if (!settled) {
            settled = true;
            ack?.(raw.payload);
          }
          return;
        }
        if (raw.__evt) {
          this.dispatchLocal(raw.__evt, raw.payload);
        }
      });

      conn.on('close', () => {
        this.dispatchLocal('connect_error');
      });
    });

    peer.on('error', () => {
      window.clearTimeout(failTimeout);
      if (!settled) {
        settled = true;
        ack?.({ ok: false, error: `Room "${cleanCode}" not found or unreachable.` });
      }
    });
  }

  public emit(event: string, payload: any = {}, ack?: (res: any) => void) {
    if (event === 'verify_video_passkey') {
      const ok = String(payload?.passkey || '').trim() === STATIC_VIDEO_KEY;
      ack?.(ok ? { ok: true } : { ok: false, error: 'Incorrect passkey.' });
      return;
    }

    if (event === 'create_room') {
      this.startAsHost(payload, payload?.mode === 'online' ? 'online' : 'friends', ack);
      return;
    }

    if (event === 'find_online_match') {
      // On static GitHub Pages without central matchmaking server, host an online room ready for friends or bots
      this.startAsHost({ ...payload, roomType: 'standard' }, 'online', ack);
      return;
    }

    if (event === 'join_room') {
      this.joinAsGuest(payload?.code, payload, ack);
      return;
    }

    if (this.isHost) {
      this.handleHostAction(this.id, event, payload, ack);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ __type: 'action', payload: { event, data: payload } });
      if (event === 'leave_room') {
        this.resetPeer();
      }
      ack?.({ ok: true });
    }
  }

  public disconnect() {
    this.resetPeer();
  }
}
