# Corgi Astronaut Slurping Ramen in Zero Gravity

A cheerful corgi in a tiny astronaut spacesuit, floating in zero gravity
beside a round cabin window overlooking Earth, trying to eat instant ramen
with chopsticks while the noodles, broth droplets, a half egg and a
narutomaki all escape in different directions.

The whole picture is painted by `main.ts` with a small hand-rolled
rasterizer (filled ellipses, capsules, bezier strokes, gradients and a
tiny bitmap font, supersampled 2x for smooth edges) and a from-scratch
PNG encoder. Node 22 standard library only: no dependencies, no network.

## How to run

```sh
node main.ts
```

This writes a 1024x1024 PNG to `/output/entry.png`. Set
`MAKEFUN_OUTPUT_DIR` to write it somewhere else:

```sh
MAKEFUN_OUTPUT_DIR=./out node main.ts
```

[![make.fun · u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8](https://make.fun/badge/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8.svg)](https://make.fun/c/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8)
[![rank](https://make.fun/badge/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8/Jhoni1098/makefun-corgi-astronaut-f73bc4e8/rank.svg)](https://make.fun/c/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8)
[![reward](https://make.fun/badge/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8/Jhoni1098/makefun-corgi-astronaut-f73bc4e8/reward.svg)](https://make.fun/c/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8)
