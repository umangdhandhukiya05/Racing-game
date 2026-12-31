# ZIG RACE

A 3D street racing game that runs in the browser on desktop, phone and tablet. Built with React,
three.js (through React Three Fiber) and Rapier physics.

- **Modes:** Race (against 4 rivals), Wrong Side, Highway Traffic Rush
- **Tracks:** Classic City, Tunnel Hairpin, Sakura Blossom
- Cars unlocked and repainted with credits earned by racing

## Run it

Needs Node.js 22.12 or newer.

```bash
npm install
npm run dev              # local development
npm run dev -- --host    # also reachable from a phone on the same Wi-Fi
npm run build            # type check, then build into dist/
npm run preview          # serve the built game
```

`dist/` is build output and is not kept in git. Build it on the machine or service that deploys.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Accelerate | W / Up | RT or A |
| Brake, reverse | S / Down | LT or X |
| Steer | A, D / Left, Right | Left stick or D-pad |
| Drift | Space | B or RB |
| Nitro | Shift | Y or LB |
| Camera | C | |
| Reset car | R | |
| Pause | Esc | |
| Sound on/off | M | |

**Phones and tablets** show on-screen buttons. Braking while steering above about 40 km/h drifts.
Hold the phone sideways. iPhone Safari cannot go full screen, so use Share, then "Add to Home
Screen".

## Settings

Open from the main menu or the pause menu. Saved in the browser.

- **Graphics:** Low, Medium, High (sharpness and shadows)
- **Sound:** on/off, and master, music and effects volume
- **Controls (touch screens):** righty or lefty layout, button size, auto gas

## Layout

| Path | What is there |
|---|---|
| `src/App.tsx` | Screens, menus and the race HUD |
| `src/components/GameScene.tsx` | The player's car and the game loop |
| `src/components/scene/` | Maps, traffic, road sampling, effects used by the game scene |
| `src/components/` | Menus, HUD widgets, on-screen controls |
| `src/utils/` | Driving input, handling, nitro, combos, audio, saved data |
| `src/data/` | Cars, tracks, engine recordings |
| `public/assets/` | 3D models, sky images, sounds |

`THREEJS_CONCEPTS.md` explains the 3D techniques used.

## Credits

The engine and tyre sounds are licensed CC BY 3.0, which requires credit wherever the game is
published. The full list is in [public/assets/audio/CREDITS.txt](public/assets/audio/CREDITS.txt).
