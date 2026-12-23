# Fare Frenzy

An arcade cab game for the browser: yellow convertibles, a hilly seaside city, punk rock and
very little regard for lane markings. It is drawn like a printed poster: ink outlines, shadows made of dots,
a cut-paper sky, murals on the walls and paint on the road. Built with Three.js. Every model, texture, sound and
song is generated in code, so there are no asset files. There is also a [PS5 homebrew version](#ps5-homebrew).

## Play

Download `FareFrenzy-web.zip` from the [latest release](https://github.com/roieeedouek/fare-frenzy/releases/latest) and open `index.html` in a browser. Or run it from source:

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # one self-contained file: dist/index.html
npm test         # end-to-end checks against the build
```

| Key | Move |
| --- | --- |
| WASD / arrows | Drive, brake, reverse |
| Space | Drift. Also the trick button |
| Shift | Dash |
| E | Hop |
| F | Frenzy mode, when the meter is full |
| H, R, C | Horn, back to the road, camera |
| N, M, Esc | Next song, mute, pause |

Gamepads and touch screens also work.

## Tricks

**Stunt school** on the title screen teaches all fifteen, one short lesson each: the instructor shows the
trick while the buttons light up, then you do it twice. The last lesson strings five together.

| Trick | How |
| --- | --- |
| Slide boost | Hold Drift and steer until the tyres glow, then let go. Longer slides give a bigger kick |
| Double dash | Press Dash again when the Dash bar flashes, up to three in a row |
| Hot launch | Hold Gas and Brake standing still, then let go of Brake. Works during the countdown |
| Front flip, back flip | Hop, then tap Drift. Hold Brake for a back flip |
| Whirl | Hop, then steer and tap Drift. Hold Drift off a big ramp to keep going |
| Barrel roll | Hop, then steer and press Dash |
| Meteor slam | In the air, hold Brake and press Hop. Tosses nearby cars |
| Wheelie | Drive straight, hold Drift and press Dash |
| Two-wheeler | Press Hop in a drift and keep holding Drift |
| Switchback | In a drift, steer hard the other way |
| Reverse flick | Drive backwards fast, hold Drift and steer |
| Backfire | Hold Brake and press Dash standing still |
| Wall kick | Press Hop while you slide along a wall |
| Slipstream | Tuck in close behind a moving car |

Tricks pay tips, fill the Frenzy meter and build the combo. Repeating the same one pays less each time.
Landing halfway through a flip is a wipeout and ends the combo.

## PS5 homebrew

`ps5/` is a native C++ version for jailbroken consoles, with the same city, handling, tricks,
stunt school, fares, trials and songs. It draws with OpenGL through the ps5-payload-dev port of Mesa. The art is
exported from the browser game, so the two stay in step.

![The game on a PS5](ps5/screens.jpg)

It runs at a steady 60 frames a second in native 4K on a PS5 with firmware 13.60, the only console it has been tried on.

**Install.** You need the usual jailbreak with
[ShadowMountPlus](https://github.com/drakmor/ShadowMountPlus) and an ELF loader on port 9021. Either

- run `python3 ps5/tools/install.py <console ip>` after building, or
- unzip `FareFrenzy-PS5.zip` from the [latest release](https://github.com/roieeedouek/fare-frenzy/releases/latest) and copy the folder to `/data/homebrew/PPSA96284`.

About 20 seconds later Fare Frenzy appears on the home screen. Open it like any other game. The ELF loader
has to be running each time. The websrv launcher cannot start it: on this firmware the console's graphics
library refuses to work in the app that launcher borrows.

**If it does not start,** the console shows a notification and the reason is in
`farefrenzy.log` in the game folder. Saves are in `farefrenzy.sav` beside it.

| DualSense | Move |
| --- | --- |
| R2 / L2 | Drive / brake and reverse |
| Left stick or d-pad left and right | Steer |
| Square or R1 | Drift. Also the trick button |
| Circle | Dash |
| Cross | Hop |
| Triangle | Frenzy mode, when the meter is full |
| L1, L3, touchpad | Camera, horn, back to the road |
| D-pad up, Options | Next song, pause |

Graphics starts on Auto, which begins at 4K and lowers the 3D resolution if the frame rate drops. It can be
fixed at 4K, 1440p or Fast under Controls and options.

**Build.** You need the PS5 payload SDK with the SDL2 and Mesa packages from
[pacbrew-repo](https://github.com/ps5-payload-dev/pacbrew-repo), and `PS5_PAYLOAD_SDK` set.

```sh
npm install
node ps5/tools/bake.mjs   # exports the art to ps5/app/assets.bin
make -C ps5 check         # headless test run on a PC, needs SDL2 and OpenGL
make -C ps5 package       # ps5/dist/PPSA96284 and ps5/dist/FareFrenzy.zip
```

How it starts: `eboot.bin` (`ps5/title/host.c`) is a tiny real title, so the console sets up its graphics
library properly. It sends `start.elf` (`ps5/title/start.c`) to the ELF loader, which puts the game,
`eboot.elf`, into that title. `make -C ps5 build/ps5test/eboot.elf` builds a version that plays
`test.txt` from its own folder (see `ps5/test/console.txt`), times the frames and takes screenshots.

## Where things live

- `src/world/layout.js`: the city plan. Street grid, curved avenues, hill heights, districts, landmarks.
- `src/world/paint.js`: cuts and paints the avenues where they cross the grid.
- `src/world/surface.js`: shader touches for steady shadows, window reflections and ground variation.
- `src/world/art.js`, `decor.js`: murals, road paintings, rooftop sculptures and bunting.
- `src/core/post.js`: ink outlines, bloom, colour and speed effects.
- `src/world/city.js`, `landmarks.js`, `props.js`: turn the plan into geometry and colliders.
- `src/entities/taxi.js`: handling and tricks. Per-driver stats are in `src/game/drivers.js`.
- `src/game/tricks.js`, `school.js`: the trick book (names, pay, lesson texts, demos) and the stunt school.
- `src/game/session.js`: fares, clock, tips, combos and licence grades.
- `src/game/challenges.js`: the six stunt trials.
- `src/core/music.js`: the songs, written as chord charts and riffs.
- `test/tricks.mjs`: runs the instructor's demos in every cab.
- `test/balance.mjs`: the computer driver plays shifts and prints earnings and lengths, for tuning.
- `test/stability.mjs`: measures shadow crawl and flicker in one or more builds.
- `test/shot.mjs`, `shots.mjs`: screenshot any game state from the command line (needs the dev server on port 5199).

## Licence

Fare Frenzy is under the [MIT licence](LICENSE), except for the parts that start it as a PS5 title. Those come from
other projects and are GPL-3.0-or-later: `ps5/title/start.c`, `ps5/title/loader/` and `ps5/third_party/native_title/`.
The other bundled libraries are listed in [THIRD_PARTY.txt](ps5/app/THIRD_PARTY.txt), with their licence texts in
`ps5/app/licenses/`.
