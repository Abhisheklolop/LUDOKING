# Ludo King Royale — Online Multiplayer With Friends

An online & local Ludo game built around the classic Ludo King lobby and board experience, designed for high replayability and smooth play with friends.

## Features Implemented
- **Ludo King Lobby & Game Modes**:
  - **Play Online** (quick matchmaking + bot backfill option)
  - **Play With Friends** (6-character private Room Code + shareable `?room=CODE` invite link)
  - **Computer** (2P / 3P / 4P vs strategic AI bots)
  - **Pass N Play** (2P / 3P / 4P local table)
- **Authentic 15×15 Board & Step-by-Step Cork Animation**:
  - Classic 52-cell track, 4 home stretches, 8 safe star/start cells, and center home triangles.
  - Corks animate **one box at a time** along every intermediate cell (`145ms` per step) with wooden hop audio — no direct jump.
- **15-Second Turn Timer**:
  - Circular SVG countdown ring + seconds badge on the active player's pod.
  - When 15 seconds expire without a move, the chance automatically passes to the next player.
- **Popping Emoji Gifts, Friends Chat & Live Voice Mic**:
  - **Gift Box (`🎁`)** on every player pod pops animated emoji gifts (`👑`, `🌹`, `🔥`, `😂`, `👏`, `❤️`, `🍅`, `💣`, `😎`, `🚀`).
  - **Friends Chat Drawer + Quick-Chat Bubbles** for real-time messaging and speech-bubble taunts.
  - **Live WebRTC Voice Mic** with echo cancellation, speaker mute toggle, and animated speaking rings.
- **Retention & Progression**:
  - 7-day Daily Login Rewards, Daily Lucky Spin Wheel, Coin & XP Level progression, Win Streaks, and unlockable Board Themes.

## Running Locally

```bash
# Development (runs Node/Socket.IO server on :3001 + Vite client on :5173)
npm run dev

# Production build + single-port server (http://localhost:3001)
npm run build
npm start

# Run automated tests
npm test
```
