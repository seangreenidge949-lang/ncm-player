# ncm-player

Terminal TUI music player for NetEase Cloud Music, built on [ncm-cli](https://developer.music.163.com).

```
------------------------------------------------
  ~ Loading daily playlist...
  
 << PREV   >> PLAY   NEXT >>   LOOP [ ]
  
  >> Playing  1:23 / 4:56  [3/30]
  Space:play/pause  <-/->:prev/next  l:loop  q:quit
------------------------------------------------
```

## Features

- Mouse-clickable buttons (PREV / PLAY-PAUSE / NEXT / LOOP)
- Keyboard shortcuts (Space, arrow keys, l, q)
- Auto-loads daily recommended playlist on startup
- Real-time progress display
- Single-track loop mode
- Three-layer IPC architecture for instant response:
  - **mpv IPC socket** (~1ms) for pause/resume + status polling
  - **ncm-cli daemon socket** (~1-5ms) for next/prev
  - **ncm-cli CLI** (slow path) only for API calls (daily playlist, queue add)

## Prerequisites

```bash
# 1. Install ncm-cli
npm install -g @music163/ncm-cli

# 2. Install mpv
brew install mpv

# 3. Configure
ncm-cli configure   # Set App ID + Private Key
ncm-cli login       # QR code login

# 4. Set player to mpv
ncm-cli config set player mpv
```

Get your App ID and Private Key from [NetEase Cloud Music Open Platform](https://developer.music.163.com).

## Usage

```bash
node ~/projects/ncm-player/ncm-player.js
```

Or add an alias to your shell config:

```bash
echo 'alias music="node ~/projects/ncm-player/ncm-player.js"' >> ~/.zshrc
source ~/.zshrc
music
```

## Controls

| Input | Action |
|-------|--------|
| Space | Play / Pause |
| Left arrow | Previous track |
| Right arrow | Next track |
| l | Toggle loop |
| q / Ctrl+C | Quit |
| Mouse click | Click any button block |

## How It Works

1. **Startup**: Fetches daily recommended playlist (30 songs) via `ncm-cli recommend daily`
2. **Playback**: First song starts playing immediately, remaining songs are queued in the background
3. **Controls**: Pause/resume goes directly to mpv's IPC socket for instant response; next/prev goes through ncm-cli's daemon socket which handles audio URL fetching
4. **Keep-alive**: Pings the daemon socket every 15s to prevent its 30s inactivity timeout
5. **Status**: Polls mpv IPC every 1.5s for current track title, progress, and play state

## Requirements

- Node.js >= 18
- mpv
- macOS (tested) / Linux (should work)
- A terminal with mouse support (iTerm2, Terminal.app, VS Code terminal, etc.)

## Known Limitations

- First launch requires ~5s for daemon cold start (subsequent operations are instant)
- ncm-cli daemon has a 30s inactivity timeout — the keep-alive ping mitigates this but if the script crashes without cleanup, you may need to manually kill stale processes: `pkill -f "ncm-cli|mpv"`
- Some songs may be unavailable due to licensing restrictions

## License

MIT
