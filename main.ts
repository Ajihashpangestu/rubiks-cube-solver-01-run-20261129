// Deterministic Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261129.
//
// Strategy: build Kociemba two-phase first solutions for the cube and its inverse across the three cube axes,
// then repeatedly search those views for a shorter solution. Search is budgeted by nodes, never by the clock,
// so two executions write the same bytes. cube.mjs and twophase.mjs carry the cube model and two-phase tables
// (MIT; see NOTICE).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, FACES, moveName } from './cube.mjs';
import { initTables, solve as baseSolve } from './twophase.mjs';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const PER_CUBE_BUDGET = 80000000;
const PER_CALL_CAP = 5000000;

function invCube(c) {
  const inv = new Cube();
  for (let i = 0; i < 8; i++) {
    inv.cp[c.cp[i]] = i;
    inv.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    inv.ep[c.ep[i]] = i;
    inv.eo[c.ep[i]] = c.eo[i];
  }
  return inv;
}
function invMoves(moves) {
  return moves.slice().reverse().map((m) => {
    const f = (m / 3) | 0;
    const p = m % 3;
    return f * 3 + (p === 1 ? 1 : p === 0 ? 2 : 0);
  });
}

const faceAxis = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] };
const axisFace = new Map(Object.entries(faceAxis).map(([f, a]) => [a.join(','), f]));
function faceletGeom() {
  const g = [];
  for (const face of FACES) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        let v;
        if (face === 'U') v = [c - 1, 1, r - 1];
        else if (face === 'D') v = [c - 1, -1, 1 - r];
        else if (face === 'F') v = [c - 1, 1 - r, 1];
        else if (face === 'B') v = [1 - c, 1 - r, -1];
        else if (face === 'R') v = [1, 1 - r, 1 - c];
        else v = [-1, 1 - r, c - 1];
        g.push({ v, n: faceAxis[face] });
      }
    }
  }
  return g;
}
const geom = faceletGeom();
const geomIndex = new Map(geom.map((x, i) => [x.v.join(',') + '|' + x.n.join(','), i]));
function matVec(R, v) {
  return [0, 1, 2].map((i) => R[i][0] * v[0] + R[i][1] * v[1] + R[i][2] * v[2]);
}
function transform(s, R) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) {
    const v = matVec(R, geom[i].v);
    const n = matVec(R, geom[i].n);
    const j = geomIndex.get(v.join(',') + '|' + n.join(','));
    out[j] = axisFace.get(matVec(R, faceAxis[s[i]]).join(','));
  }
  return out.join('');
}
function mapMoves(moves, R) {
  const Rt = [[R[0][0], R[1][0], R[2][0]], [R[0][1], R[1][1], R[2][1]], [R[0][2], R[1][2], R[2][2]]];
  return moves.map((m) => {
    const g = FACES[(m / 3) | 0];
    const h = axisFace.get(matVec(Rt, faceAxis[g]).join(','));
    return FACES.indexOf(h) * 3 + (m % 3);
  });
}
const R_RL = [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
const R_FB = [[1, 0, 0], [0, 0, -1], [0, 1, 0]];

function firstSolution(cube) {
  return baseSolve(cube.clone(), { maxLength: 22, first: true }).moves ?? baseSolve(cube.clone(), { maxLength: 30, first: true }).moves;
}

function solveCube(facelets) {
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) return [];
  if (cube.isSolved()) return [];
  const views = [];
  const addView = (label, vc, map) => {
    if (!vc) return;
    const first = firstSolution(vc);
    if (first) views.push({ label, vc, map, first, firstLen: first.length });
  };
  addView('orig', cube.clone(), (x) => x);
  addView('inv', invCube(cube), invMoves);
  addView('rl', Cube.fromFacelets(transform(facelets, R_RL)), (x) => mapMoves(x, R_RL));
  addView('rlinv', invCube(Cube.fromFacelets(transform(facelets, R_RL))), (x) => mapMoves(invMoves(x), R_RL));
  addView('fb', Cube.fromFacelets(transform(facelets, R_FB)), (x) => mapMoves(x, R_FB));
  addView('fbinv', invCube(Cube.fromFacelets(transform(facelets, R_FB))), (x) => mapMoves(invMoves(x), R_FB));
  views.sort((a, b) => a.firstLen - b.firstLen || a.label.localeCompare(b.label));

  let best = null;
  let bestLen = 99;
  for (const v of views) {
    const mapped = v.map(v.first);
    if (cube.clone().apply(mapped).isSolved() && mapped.length < bestLen) {
      best = mapped;
      bestLen = mapped.length;
    }
  }
  if (best === null) return firstSolution(cube) ?? [];

  let spent = 0;
  for (const v of views) {
    while (spent < PER_CUBE_BUDGET && bestLen > 15) {
      const cap = Math.min(PER_CUBE_BUDGET - spent, PER_CALL_CAP);
      const r = baseSolve(v.vc.clone(), { maxLength: bestLen - 1, nodes: cap });
      spent += r.nodes;
      if (!r.moves) break;
      const mapped = v.map(r.moves);
      if (cube.clone().apply(mapped).isSolved() && mapped.length < bestLen) {
        best = mapped;
        bestLen = mapped.length;
      } else {
        break;
      }
    }
  }
  return best;
}

initTables();
for (const id of readdirSync(INPUT_DIR).sort()) {
  const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  const moves = solveCube(facelets);
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
