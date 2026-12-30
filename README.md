# NovaTrack

**NovaTrack** (by **The Light**) is a community modification of **PolyTrack** (by [Kodub](https://www.kodub.com/)), built directly on top of **[CWCTrack](https://github.com/cwcinc/cwctrack)** by **[cwcinc](https://cwcinc.dev/)**. This mod is not officially endorsed by Kodub.

## Credits & Acknowledgments

- **[Kodub](https://www.kodub.com/)** — Creator of **PolyTrack** (`0.6.1`), the core game, physics engine, track editor, and graphics that everything runs on.
- **[cwcinc](https://cwcinc.dev/)** — Creator of **[CWCTrack](https://github.com/cwcinc/cwctrack)**, which provides the foundational mod architecture and the majority of the core gameplay/QoL features in NovaTrack (including the minimap, proximity chat, rank badges, track sorting, saved prefabs/schems, compressed track codes, car trail hitbox visualizer, realistic lighting/crashing, track export bookmarklet, and more). NovaTrack wouldn't exist without cwcinc's incredible work!
- **The Light** — NovaTrack branding, warm gold-forward UI overhaul, Color Theme Switcher & Dark/Light Mode, Garage AI Car Designer, Account Slot Replace flow, Editor UX polish, and iPadOS/mobile web app improvements.

## Play Online

- **Web Version:** https://thelightnecrozma.github.io/NovaTrack/
- **Releases:** [Latest Release](https://github.com/thelightnecrozma/NovaTrack/releases/latest)

## Features

### NovaTrack Additions & UI Polish

- **Warm Gold-Forward Theme & Color Theme Switcher**
  - 6 built-in accent presets (**Nova Gold**, **CWC Purple**, **PolyTrack Blue**, **Crimson**, **Emerald**, **Monochrome**) plus a custom hex color picker
  - **Dark & Light Mode** toggle persisted in `localStorage`
  - Dynamically tinted NovaTrack logo and cohesive styling across Main Menu, Map Picker, Leaderboard, Garage, Settings, and Editor
- **Garage Upgrades**
  - **AI Car Designer** — Top-bar button opening a compact corner panel where you enter a vibe (e.g. `"sunset racing"`, `"stealth matte gold"`) and AI picks cohesive paint colors, pattern, rims, and exhaust
  - **Choose Account Slot on Import** — Pick Slot 1, Slot 2, or Slot 3 (with overwrite confirmation) when importing an account token
- **Editor & Mobile Polish**
  - Horizontally scrollable Editor top toolbar, non-overlapping minimap with working reference image upload, toggleable Saved Schems red delete mode, aligned Height controls, and automatic iPadOS Home Screen web app scale recovery
- **In-Game Update Log** — Collapsible changelog right at the bottom of Settings

### Core Features from CWCTrack (by cwcinc)

- **Minimap** — Visible while driving any track (with multiplayer car dots) and in the Editor with reference image / thumbnail art import
- **Proximity Chat** — Voice chat with mute/unmute in multiplayer rooms
- **Custom Hide and Seek Room Type** — Hides car nametags and disables minimap for all players
- **Ranking Symbol (Grade)** — Displays a letter grade (`S+` to `F-`) after personal bests based on proximity to WR
- **Track Sorting & Folders** — Sort by Save Time, Name, Author, Last Modified, Environment, or ID, plus drag-to-reorder custom tracks
- **Saved Schems (Prefabs)** — Save and reuse copied block selections in the Editor
- **Car Trail Hitbox Visualizer** — Accurate hitbox trail after testing in the Editor with configurable spacing
- **Compressed Track Codes** — Reduces track code size by ~50% (compatible with CWCTrack)
- **Track Export Bookmarklet** — Export tracks from PolyTrack `0.6.1` into NovaTrack or other versions
- **Racing & QoL Settings** — Live input visualizer, offroad particles/skidmarks, realistic lighting (night mode + headlights), realistic crashing, local car horn, backwards camera & toggle ghost keybinds, max ghost opacity, speedometer decimals, fixed camera slider, FOV multiplier, leaderboard record timestamps, disable italics option, and DevTools (`F12`) support
