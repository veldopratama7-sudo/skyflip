[![make.fun](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![make.fun](https://make.fun/badge/make-minecraft-01/veldopratama7-sudo/skyflip/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![make.fun](https://make.fun/badge/make-minecraft-01/veldopratama7-sudo/skyflip/reward.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

# SKYFLIP: Pulau Terbalik

A 3D first-person voxel sandbox that runs in a desktop browser. You fly between
floating islands, mine and place blocks, and collect six Star Crystals. The twist
is the sky itself: every island is mirrored through a seam overhead, and pressing
**G** flips gravity, so the islands hanging upside down become the ground you walk
on and the ceiling you just stood on becomes the drop.

## Play it

```
node serve.ts --port 8099
```

Then open <http://localhost:8099> in a desktop browser.

- **WASD** walk, **Shift** run, **Space** jump, mouse to look
- **G** (or **F**) flip gravity
- **Left click** mine, **right click** place, **1-4** / wheel pick a block
- **M** mute, **Esc** pause, **R** restart
- Dig **Ember** and it burns a heart; fall out of the world and the void takes one

## Hand-in

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

This copies `game/` and `screenshots/` into `out/` and writes `out/dossier.json`.
The game is plain static files with no library and no network request, so it also
runs offline from the served folder.
