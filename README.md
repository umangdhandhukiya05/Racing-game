# ZIG RACE

A 3D street racing game that runs in the browser on desktop, phone and tablet. Built with React,
three.js (through React Three Fiber) and Rapier physics.

## Game modes

| Mode | What you do |
|---|---|
| Race | Race 4 rivals on a track you pick |
| Wrong Side | Dodge fast oncoming traffic |
| Highway Traffic Rush | Weave through dense traffic |

## Tracks

| Track | Length | Race type | Level |
|---|---|---|---|
| Classic City Circuit | 1.55 km | 3 laps | Medium |
| Tunnel Hairpin Circuit | 3.0 km | 3 laps | Hard |
| Sakura Blossom Sprint | 3.0 km | Start to finish, once | Medium |

Before a race you also choose how strong the rivals are: **Easy**, **Normal** or **Hard**.

## How to drive

- **Brake before sharp bends.** The faster you go, the wider the car turns. Holding the gas all the
  way will put you in the wall.
- **Drift** to get the nose round a tight corner. It costs some speed.
- **Nitro** gives a burst of speed. It refills over time, and drifting and near misses fill it faster.
  Boost pads on the road give a free burst.
- **Crashes damage the car.** Too much damage wrecks it and ends the run.
- **Stuck?** Reset the car back onto the road.

A short tutorial shows these controls on your first run. To see it again, open Settings and choose
**Show again**.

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

There are three camera views: chase, wide and cockpit.

## Playing on a phone or tablet

- The game shows on-screen buttons for steering, accelerate, brake and nitro.
- **To drift,** hold brake and an arrow while going faster than about 40 km/h.
- **Hold the phone sideways** to race. The race waits while the phone is upright.
- The pause menu has resume, restart, camera, settings and quit.

### Full screen on iPhone

iPhone Safari cannot hide its bars for a website. Add the game to the Home Screen instead:

1. Open the game in Safari.
2. Tap **Share** (it may be inside the **•••** menu).
3. Choose **Add to Home Screen** and keep **Open as Web App** on.
4. Open ZIG RACE from the Home Screen and turn the phone sideways.

The Home Screen version keeps its own progress, so credits and cars from Safari do not move over.

## Credits and cars

You start with 500 CR and four free cars.

**Race prize:**

| Place | 1st | 2nd | 3rd | 4th | 5th |
|---|---|---|---|---|---|
| Credits | 1,800 | 1,100 | 650 | 320 | 150 |

A finished race also pays up to 900 CR for skilful driving and 250 CR for a new best time on the
track. The other two modes pay for score, distance and near misses. Rival level does not change the
prize.

| Car | Speed | Handling | Drift | Price |
|---|---|---|---|---|
| Stock Pickup Racer | 62 | 56 | 60 | Free |
| Rallycross Car | 66 | 72 | 68 | Free |
| Race Pace Car | 74 | 70 | 66 | Free |
| Touring Race Sedan | 78 | 76 | 70 | Free |
| Drift Missile | 88 | 86 | 98 | 15,000 CR |
| Pro Drift Coupe | 92 | 94 | 96 | 35,000 CR |
| Oval Stock Car | 99 | 89 | 90 | 65,000 CR |

The **Inventory** screen is where you unlock, choose and repaint cars. Each paint colour costs
100 CR, and the factory colour is free.

## Play with friends

Up to 5 players race on the same track in a private room.

1. Choose **Play with Friends** in the main menu, type your name and create a room.
2. Send the 4-letter code or the invite link to your friends.
3. When everyone is ready, the host picks the track and starts. Computer cars can fill the empty places.

The race does not stop when you open the menu. If a player is gone for 20 seconds, a computer drives
their car. Crashes between players can look slightly different on each screen.

**On one Wi-Fi:** run `npm run dev -- --host` and have everyone, you included, open the "Network"
address. An invite link made from `localhost` only works on that computer.

**Online:** the rooms need a small server that keeps running, separate from the game's website.

- Host the `server/` folder on a service that runs Node.js, such as Render. Build command
  `npm install`, start command `npm start`. Set `ALLOWED_ORIGIN` to the game's address.
- Build the game with `VITE_ROOM_SERVER_URL` set to the server's address.

## Settings

Open from the main menu or the pause menu. Settings and progress are saved in the browser.

- **Graphics:** Low, Medium, High (sharpness and shadows). Try Low if the game is not smooth.
- **Frame rate (touch screens):** 30 keeps the phone cooler, 60 is smoother. 30 is the default.
- **Sound:** on/off, and master, music and effects volume
- **Driving help:** Easy follows the road and slows for bends, Medium helps a little in bends, Off
  leaves it all to you. Medium is the default on touch screens, Off on computers.
- **Controls (touch screens):** righty or lefty layout, button size, auto gas
- **Help:** show the tutorial again

## Run it

Needs Node.js 22.12 or newer.

```bash
npm install
npm run dev              # local development
npm run dev -- --host    # also reachable from a phone on the same Wi-Fi
npm run build            # type check, then build into dist/
npm run preview          # serve the built game
npm test                 # test the room server
npm run server           # room server by itself; dev and preview already include it
```

`dist/` is build output and is not kept in git. Build it on the machine or service that deploys.

## Project layout

| Path | What is there |
|---|---|
| `src/App.tsx` | Screens, menus and the race HUD |
| `src/components/GameScene.tsx` | The player's car and the game loop |
| `src/components/scene/` | Maps, traffic and rivals, road sampling, effects |
| `src/components/` | Menus, HUD widgets, on-screen controls, inventory showroom |
| `src/utils/` | Driving input, handling, nitro, combos, audio, saved data |
| `src/net/friends.ts` | Racing with friends: connection, room and car positions |
| `server/` | The room server |
| `src/data/` | Cars, tracks, engine recordings |
| `public/assets/` | 3D models, sky images, sounds |
| `public/assets/phone/` | Lighter copies of the models and sky, loaded on phones and tablets |
| `scripts/build-phone-assets.mjs` | Makes those lighter copies |
| `public/icons/` | App icons for the Home Screen |

To change how the car corners and steers, edit `src/utils/carHandling.ts`.

After changing a car, driver, track or day sky file in `public/assets/`, build its phone copy again, or phones keep
showing the old one. The steps are at the top of `scripts/build-phone-assets.mjs`.

## Known limits

- The game is a large download: about 25 to 45 MB by the first race on a phone and 55 to 115 MB on a
  computer, depending on the track. The first load is slow on mobile data.
- It does not work offline.

## Sound credits

The engine and tyre sounds are licensed CC BY 3.0, which requires credit wherever the game is
published. The full list is in [public/assets/audio/CREDITS.txt](public/assets/audio/CREDITS.txt).
