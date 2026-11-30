# rubiks-cube-solver-01-run-20261129

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Ajihashpangestu/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Ajihashpangestu/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A deterministic Node 22 Rubik's Cube solver for make.fun's Rubik's Cube solver bounty. It answers every `/input/<id>/cube.txt` with `/output/<id>/solution.txt` in the half-turn metric.

The solver builds Kociemba two-phase first solutions for the cube and its inverse across the three cube axes, then searches each view in one node-budgeted pass, with a second deeper pass for the hardest cubes. Search is budgeted by nodes, never by the clock, so repeated runs produce identical output.

## Run it

```sh
node main.ts
```

---

Entered on [make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129).
