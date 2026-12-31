# RC Track Designer

A web application for designing and saving RC car racing track layouts.

## Planned features

- User registration and login
- Save and edit track layouts
- Named club track-piece sets
- Straight and oval-end track pieces
- Configurable track dimensions
- 1 metre grid
- Rostrum positioning
- 45-degree rotation
- Smart piece-length labels
- Firebase authentication and Firestore storage
- Vercel deployment

## Technology

- Next.js
- TypeScript
- React
- Firebase
- Vercel

## Official tracks and club representatives

- Administrators can create clubs in `/admin`.
- Administrators can assign a `clubRep` profile to exactly one club.
- A Club Rep can only publish an official track for their assigned club.
- Administrators can publish official tracks for any club.
- Marking a track as an official track automatically makes it public.
- Official tracks display an `OFFICIAL TRACK` badge in the public track browser and designer.
- The official-track fields stored on `trackDesigns` are `officialClubTrack`, `officialClubId`, `officialClubName`, `officialClubTrackBy` and `officialClubTrackAt`.

### Firestore rules

The project includes `firestore.rules` and `firebase.json`. Deploy these rules to Firebase before using the official-track permissions in production; the UI restrictions are not the security boundary.

If you use the Firebase CLI from the project directory, deploy the Firestore rules with:

```bash
firebase deploy --only firestore:rules
```

## Hall requests

Clubs send the sizes and pictures of their indoor track from `/hall-request`; administrators see, download and delete
them in `/admin`. They are kept on Cloudflare: see `tools/hall_requests_server/README.md`.

## Drive mode (3D / VR simulator)

This is a separate copy of RC Track Designer with a **Drive Track** button in the
designer. It opens the current layout in a three.js scene with a simulated 1/10
touring car.

The **Sim** link in the header opens `/sim`, a main menu like the game's:
**Single player** (pick a sample, own, public or official club track; Open or
Timed practice, or a race against one to five computer cars; car class), **Multiplayer** (host a room, or host a race meeting,
which opens straight into meeting setup; either can have a password; or join
one from the list of rooms open now, `components/RoomBrowser.tsx`), **Results**, **Options** (camera, livery, picture quality,
VR anti-aliasing and resolution, volume and voices, racing line, keys, setup
sheet, controllers) and **Track designer**. It works signed out with a sample track
(`components/drive/sampleTrack.json`). Code: `components/sim/SimHome.tsx`;
saved choices: `components/drive/simPrefs.ts`. Closing a drive returns to the menu.

- Code: `components/drive/` (`TrackDriveSim.tsx`, `carPhysics.ts`, `trackGeometry.ts`)
- Graphics: `hallScene.ts` builds an indoor sports hall (blockwork walls, wooden
  floor, lights, race carpet, foil-wrapped barrier pipes, rostrum) and
  `carModel.ts` loads the touring car (`public/models/touring_car.glb`, the
  blue and white #22, converted by `tools/blender/convert_touring_car.py`: the
  other liveries are its body texture hue-shifted, `public/models/livery/`) with
  the sim's own wheels at its wheel points; the older code-built car stands in
  if it can't load. All textures
  are drawn in code, so nothing is downloaded
- Computer opponents (`aiDriver.ts`, the same as the game's
  `scripts/ai_driver.gd`): they follow the racing line in the same car physics
  as yours, with a spread of abilities within Easy, Medium and Hard, and make
  mistakes. You start at the back of the grid; the race waits while a window is
  open. `node tools/aiRaceCheck.mjs [track.json] [laps] [class]` races them
  without a browser and prints their lap times
- Ghost car (`ghost.ts`): in practice, a see-through replay of your best lap on
  this layout in this car class, kept in the browser (turn it off on the Single
  player page). Change the layout and it starts again
- Replays (`replay.ts`, `replayStore.ts`, `ReplayBar.tsx`): every session is
  recorded (every car, 20 times a second, and their laps) and saved in the
  browser (IndexedDB): the last 10, and any you keep. Watch one from the pause
  menu, its results, or **Replays** on the sim's menu. The Godot game's
  `scripts/replay.gd` does the same; `node tools/replayCheck.mjs [replay.json]`
  checks it and writes a replay for the game's `tools/replay_test.gd`
- Marshal and spectator points (`lib/viewPoints.ts`, `viewPoints` on a track):
  put round a track in the designer's settings; ↑/↓ switches between them and
  the rostrum while watching a race in a room or a replay
- Lap records (`lib/lapRecords.ts`): signed in, your best lap on a website
  track goes on its leaderboard (Single player → Leaderboard), shared with the
  game; one Firestore write, only when you beat your own record. Cut laps, laps
  in rooms and a race's first lap from a grid past the line don't count
- Cameras: rostrum, chase, onboard and top-down (`C` to cycle)
- Racing line (`L` to show or hide; the colour is chosen in Options):
  the cheapest way round on a 10 cm grid, pulled tight in the lane, then
  shaped for the quickest lap (wide entries, late apexes), coloured from a
  speed plan for the car's class and setup (red brake, green power including
  part throttle through corners, blue only for the short coast into a slow
  corner after a long run on power) or in one colour. Same method as the
  Godot game's computer drivers. Code: `components/drive/racingLine.ts`
- Grip is set for club carpet: about 2.1 g steady cornering (with club
  punch, an expert's 8.7 s on Frome Track 4 needs that). Off power the car
  stays settled rather than snapping round; on power the front gives up
  some grip so it runs wide on exit; a 0.10 s/60° servo steers it
  (`carSetup.ts`, `carPhysics.ts`, matching the Godot game)
- Setup sheet (🔧 Setup): ride height, downstops, camber, toe, caster, track width,
  roll centres, wheelbase, anti-dive/squat, springs, shock oil, pistons, shock
  positions, anti-roll bars, diffs, weight balance, tyres, carpet grip, FDR and
  ESC settings. `carSetup.ts` defines the settings and their effects (based on
  the HUDY set-up book); `carPhysics.ts` is a 3D rigid body on four sprung wheels
  (it pitches, rolls, can flip and land on its roof), with load-sensitive tyres and camber, plus per-phase handling modifiers. Setups are
  saved in the browser and can be exported/imported as JSON
- The car has throttle and brake only (no reverse). Space is the marshal: it puts
  the car back in the middle of the lane, facing the way the race goes
  (`laneLine.ts`). `R` resets to the start line
- A lap only counts if it goes all the way round (`lapGates.ts`, the game's
  `lap_gates.gd`). Miss part of the track out and it says so at once; the marshal
  then puts the car back where it left the track, with the clock still running
- A race information board (`infoBoard.ts`) and a TV (`raceTv.ts`) hang on the
  walls where the track's settings put them (`lib/hallBoards.ts`). Race meetings
  run themselves on a countdown, with an announcer (`lib/online/announcer.ts`,
  `raceVoice.ts`) speaking in one of the browser's voices
- In VR, Esc (or the left controller's Y button) opens an in-headset menu
- Lap timing uses the race-direction arrow as the start/finish line
- Esc, the pause key or a gamepad's Start opens a pause menu
  (`components/drive/PauseMenu.tsx`). On your own everything waits while it or
  any other window is open; a room carries on
- Saved setups are kept with your account as well as in the browser
  (`lib/setupSync.ts`, `setups/{uid}`), shared with the game
- VR anti-aliasing (`components/drive/vrAntialias.ts`): 4× is the browser's
  own; Off, 2× and 8× are drawn into a picture of our own and copied to the
  headset's. VR resolution is WebXR's framebuffer scale, set on entering VR
- Controls: keyboard (by default W/A/S/D, ←/→ move along the rostrum, `R` reset;
  each action's two keys are chosen in Options), gamepads, and
  WebXR controllers in VR (right trigger throttle, left trigger brake,
  thumbstick steer, A reset, B camera)
- VR needs HTTPS, so use the deployed site in the headset's browser
- USB controllers (RC transmitter dongles, wheels, pedals, joysticks): click
  **🎮 Controllers** in drive mode and follow the steps. Setups are saved per
  device in the browser (`components/drive/controllerConfig.ts`). Standard
  gamepads work without setup. USB controllers also work while in VR.

### Ready to race (online rooms)

Everyone in a room sees who's ready (`ReadyPanel.tsx`, the **I'm ready** button
or Enter). A race, heat or final due to start while a driver isn't ready waits,
and the host is told who: it starts by itself once they are, or the host races
without them or removes them from the room. Drivers on an older version, which
can't say, aren't waited for. `node tools/readyCheck.mjs` checks it.

### Race events (online rooms)

In an online room the host can run a race meeting (**Set up a race event** in
the 🌐 Online race panel): qualifying heats of up to 6 (host-allocated,
random, or set by an optional seeding run), qualifying ranked by split (best
laps plus time) or round by round (position points, best N count), then A to
Z finals from the lowest up, with optional bump-ups and A-final legs, and an
optional timed comfort break. Races in an event are timed: when the time is
up each driver finishes the lap they're on ("18 laps in 5:03.45"). Drivers
not in a race watch it (the camera follows the leader).

Cars knock into each other with a two-body impulse (`collideCars` in
`components/drive/carPhysics.ts`, the same as the Godot game's): equal and
opposite, from the relative speed at the contact between their collision
spheres, with the spin it gives each car in all three axes (a hard T-bone can
roll a car over) and a soft bounce (0.2); each game moves only its own car,
by its share, using the other car's speed from its packets. Packets carry
height, roll and pitch, so other drivers' cars tip and roll on your screen
too. A car still on its side or roof after 3 s is put back on its wheels
where it is (a marshal); Space / reset does it at once.

The car weighs 1.3 kg. Classes are set by motor kV on a 2S LiPo: Beginner
2300kV, Club 3450kV, Modified 5000kV; top speed is the motor's no-load speed
through the setup sheet's final drive on a loaded pack (Club at 5.5:1 is
about 58 km/h; it reaches 5 m/s in about 0.45 s and 45 km/h in 18 m).

Starts are as at a club meeting (`components/drive/startSpots.ts`, the same
as the Godot game's `start_spots.gd`): in seeding and qualifying the heat
lines up in two rows of three behind a release line at the exit of the corner
before the timing line (front row 10 cm behind it, the second row 20 cm
behind that) and is sent off a car a second; each car's run starts when it
first crosses the timing line. Finals (and plain races) start from a grid past
the line, each car 1.5 m behind the one ahead on alternate sides, timed from
the start signal, so the first crossing completes lap 1.

- Rules: `lib/online/raceEvent.ts`; room messages: `components/drive/onlineRace.ts`;
  panel: `components/drive/EventPanel.tsx`
- The host saves the event to `raceEvents/{id}` after qualifying and at the end
  (`lib/online/raceEventStore.ts`); the **Results** page (`/results`) lists them.
  Needs the `raceEvents` rule in `firestore.rules` deployed
- The Godot game (rc-track-sim-godot) has the same rules and messages, so
  events work across the website and the game. Checks:
  `node tools/raceEventCheck.mjs` (rules against the game's test cases) and
  `node tools/eventCrossCheck.mjs` (room messages against the game's, see the
  file)

### Separate infrastructure

This project is deliberately independent from the original designer:

- GitHub: `JoeK1973/rc-track-sim` (private)
- Vercel project: `rc-track-sim`
- Firebase project: `rc-track-sim-2519` (its own users, tracks and track sets)

## Models and pictures in `public/`

Vercel keeps a full copy of `public/` for every deployment, so its files are kept small. After adding or
changing a model or picture there (the game's tools write `.jpg`, `.png` and plain `.glb`), run
`node tools/shrink.mjs`, and load it as `.webp`. Models go through `modelLoader()`.
