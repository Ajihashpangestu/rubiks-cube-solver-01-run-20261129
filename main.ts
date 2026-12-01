// Deterministic Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261129.
//
// Strategy: build Kociemba two-phase first solutions for the cube, its inverse, the other cube axes, and mirror
// views, then search those views for shorter solutions with several phase-1 move orderings, budgeted by nodes
// (never by the clock) so two executions write the same bytes. cube.mjs and twophase.mjs carry the cube model
// and two-phase tables (MIT; see NOTICE).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, FACES, moveName } from './cube.mjs';
import { initTables, solve as baseSolve } from './twophase.mjs';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const TOTAL_NODES = 82000000;
const STAGE1_NODES = 60000;
const CHUNK0 = 6000000;
const CHUNK_MAX = 128000000;
const DEEP_TASKS = [
  ['inv', 1], ['rl', 1], ['inv', 2], ['rlinv', 1], ['orig', 1], ['rl', 2], ['inv', 0], ['rl', 0],
  ['mirinv', 1], ['mirrl', 1], ['fb', 1], ['fbinv', 1], ['orig', 3], ['inv', 3], ['rl', 3], ['mir', 1],
  ['mirinv', 3], ['fb', 3], ['orig', 4], ['inv', 4], ['rlinv', 3], ['mirrl', 3], ['fbinv', 3], ['orig', 2],
  ['y90', 1], ['y270', 1], ['y180', 1], ['y90inv', 1], ['y270inv', 1], ['miry90', 1], ['y90', 0], ['y270', 0],
];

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
const R_MIR = [[-1, 0, 0], [0, 1, 0], [0, 0, 1]];
const R_Y90 = [[0, 0, -1], [0, 1, 0], [1, 0, 0]];
const R_Y180 = [[-1, 0, 0], [0, 1, 0], [0, 0, -1]];
const R_Y270 = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]];
function mapMovesMirror(moves, R) {
  const Rt = [[R[0][0], R[1][0], R[2][0]], [R[0][1], R[1][1], R[2][1]], [R[0][2], R[1][2], R[2][2]]];
  return moves.map((m) => {
    const g = FACES[(m / 3) | 0];
    const h = axisFace.get(matVec(Rt, faceAxis[g]).join(','));
    const p = m % 3;
    return FACES.indexOf(h) * 3 + (p === 1 ? 1 : p === 0 ? 2 : 0);
  });
}

function firstSolution(cube) {
  return baseSolve(cube.clone(), { maxLength: 22, first: true }).moves ?? baseSolve(cube.clone(), { maxLength: 30, first: true }).moves;
}

function solveCube(facelets) {
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) return { moves: [], views: [], cube: null, bestLen: 0 };
  if (cube.isSolved()) return { moves: [], views: [], cube, bestLen: 0 };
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
  const mirFacelets = transform(facelets, R_MIR);
  addView('mir', Cube.fromFacelets(mirFacelets), (x) => mapMovesMirror(x, R_MIR));
  addView('mirinv', invCube(Cube.fromFacelets(mirFacelets)), (x) => mapMovesMirror(invMoves(x), R_MIR));
  addView('mirrl', Cube.fromFacelets(transform(mirFacelets, R_RL)), (x) => mapMovesMirror(mapMoves(x, R_RL), R_MIR));
  addView('mirrlinv', invCube(Cube.fromFacelets(transform(mirFacelets, R_RL))), (x) => mapMovesMirror(mapMoves(invMoves(x), R_RL), R_MIR));
  addView('mirfb', Cube.fromFacelets(transform(mirFacelets, R_FB)), (x) => mapMovesMirror(mapMoves(x, R_FB), R_MIR));
  addView('mirfbinv', invCube(Cube.fromFacelets(transform(mirFacelets, R_FB))), (x) => mapMovesMirror(mapMoves(invMoves(x), R_FB), R_MIR));
  addView('y90', Cube.fromFacelets(transform(facelets, R_Y90)), (x) => mapMoves(x, R_Y90));
  addView('y90inv', invCube(Cube.fromFacelets(transform(facelets, R_Y90))), (x) => mapMoves(invMoves(x), R_Y90));
  addView('y180', Cube.fromFacelets(transform(facelets, R_Y180)), (x) => mapMoves(x, R_Y180));
  addView('y180inv', invCube(Cube.fromFacelets(transform(facelets, R_Y180))), (x) => mapMoves(invMoves(x), R_Y180));
  addView('y270', Cube.fromFacelets(transform(facelets, R_Y270)), (x) => mapMoves(x, R_Y270));
  addView('y270inv', invCube(Cube.fromFacelets(transform(facelets, R_Y270))), (x) => mapMoves(invMoves(x), R_Y270));
  addView('miry90', Cube.fromFacelets(transform(mirFacelets, R_Y90)), (x) => mapMovesMirror(mapMoves(x, R_Y90), R_MIR));
  addView('miry90inv', invCube(Cube.fromFacelets(transform(mirFacelets, R_Y90))), (x) => mapMovesMirror(mapMoves(invMoves(x), R_Y90), R_MIR));
  addView('miry180', Cube.fromFacelets(transform(mirFacelets, R_Y180)), (x) => mapMovesMirror(mapMoves(x, R_Y180), R_MIR));
  addView('miry270', Cube.fromFacelets(transform(mirFacelets, R_Y270)), (x) => mapMovesMirror(mapMoves(x, R_Y270), R_MIR));
  addView('miry270inv', invCube(Cube.fromFacelets(transform(mirFacelets, R_Y270))), (x) => mapMovesMirror(mapMoves(invMoves(x), R_Y270), R_MIR));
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
  if (best === null) return { moves: firstSolution(cube) ?? [], views, cube, bestLen: 99 };

  for (const v of views) {
    v.nextD1 = 0;
    v.done = false;
    v.foundLen = 99;
  }
  return { moves: best, views, cube, bestLen };
}

function applyResult(rec, v, r) {
  v.leafCount = (v.leafCount ?? 0) + (r.leafCount ?? 0);
  v.nodesSpent = (v.nodesSpent ?? 0) + r.nodes;
  v.bestNextD1 = Math.max(v.bestNextD1 ?? 0, r.completedD1 + 1);
  if (r.exhausted) v.done = true;
  else v.nextD1 = Math.max(v.nextD1, r.completedD1 + 1);
  if (r.moves) {
    const mapped = v.map(r.moves);
    if (rec.cube.clone().apply(mapped).isSolved()) {
      if (mapped.length < v.foundLen) v.foundLen = mapped.length;
      if (mapped.length < rec.bestLen) {
        rec.moves = mapped;
        rec.bestLen = mapped.length;
      }
    }
  }
}

function improveAll(records) {
  let spent = 0;
  for (const rec of records) {
    rec.taskState = new Map();
    for (const v of rec.views) {
      if (spent >= TOTAL_NODES || rec.bestLen <= 15) break;
      const r = baseSolve(v.vc.clone(), { maxLength: rec.bestLen - 1, nodes: Math.min(STAGE1_NODES, TOTAL_NODES - spent), minD1: v.nextD1, stopAt: 15 });
      spent += r.nodes;
      applyResult(rec, v, r);
    }
  }
  const buildTasks = (rec) => {
    const tasks = [];
    for (const [label, om] of DEEP_TASKS) {
      const v = rec.views.find((x) => x.label === label);
      if (v) tasks.push({ key: label + ':' + om, make: () => v.vc.clone(), map: { fn: v.map }, om, chunk0: CHUNK0 });
    }
    return tasks;
  };
  for (const rec of records) rec.tasks = buildTasks(rec);
  const runTask = (rec, task, stopAt) => {
    const st = rec.taskState.get(task.key) ?? { nextD1: 0, done: false, chunk: task.chunk0 };
    if (st.done || spent >= TOTAL_NODES) return false;
    const budget = Math.min(st.chunk, TOTAL_NODES - spent);
    const r = baseSolve(task.make(), { maxLength: rec.bestLen - 1 - (task.map.pre ?? 0), nodes: budget, minD1: st.nextD1, stopAt: stopAt - (task.map.pre ?? 0), orderMode: task.om });
    spent += r.nodes;
    const tv = rec.views.find((x) => x.label === task.key.split(':')[0]);
    if (tv) {
      tv.leafCount = (tv.leafCount ?? 0) + (r.leafCount ?? 0);
      tv.bestNextD1 = Math.max(tv.bestNextD1 ?? 0, r.completedD1 + 1);
    }
    if (r.exhausted) st.done = true;
    else {
      if (r.completedD1 < st.nextD1) st.chunk = Math.min(st.chunk * 2, CHUNK_MAX);
      st.nextD1 = Math.max(st.nextD1, r.completedD1 + 1);
    }
    rec.taskState.set(task.key, st);
    if (r.moves) {
      const full = task.map.pre ? [task.map.preMove, ...r.moves] : r.moves;
      const mapped = task.map.fn(full);
      if (rec.cube.clone().apply(mapped).isSolved() && mapped.length < rec.bestLen) {
        rec.moves = mapped;
        rec.bestLen = mapped.length;
      }
    }
    return true;
  };
  while (spent < TOTAL_NODES) {
    let hard = records.filter((r) => r.bestLen >= 18).sort((a, b) => b.bestLen - a.bestLen || a.id.localeCompare(b.id));
    let stopAt = 17;
    if (hard.length === 0) {
      hard = records.filter((r) => r.bestLen >= 17).sort((a, b) => b.bestLen - a.bestLen || a.id.localeCompare(b.id));
      stopAt = 16;
    }
    if (hard.length === 0) {
      hard = records.filter((r) => r.bestLen >= 16).sort((a, b) => b.bestLen - a.bestLen || a.id.localeCompare(b.id));
      stopAt = 15;
    }
    if (hard.length === 0) break;
    let progressed = false;
    const taskCount = Math.max(...hard.map((r) => r.tasks.length));
    for (let ti = 0; ti < taskCount; ti++) {
      for (let k = 0; k < hard.length; k++) {
        const rec = hard[(ti + k) % hard.length];
        if (spent >= TOTAL_NODES) break;
        if (rec.bestLen <= stopAt) continue;
        const task = rec.tasks[ti];
        if (task && runTask(rec, task, stopAt)) progressed = true;
      }
      if (spent >= TOTAL_NODES) break;
    }
    if (!progressed) break;
  }
  return spent;
}

initTables();
const records = [];
for (const id of readdirSync(INPUT_DIR).sort()) {
  const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  records.push({ id, ...solveCube(facelets) });
}
improveAll(records);
{
  // Concentrated phase. Pass 1: each hard record gets one chunk on its deepest-progressed view
  // (cheapest route to the next length down). Pass 2: fresh-probe the core views, rank by leaf
  // density, and pour budget into the top views in level-sized chunks, prioritizing views that
  // completed a phase-1 level with their last chunk.
  let conc = 40000000;
  const CORE = ['orig', 'inv', 'rl', 'rlinv', 'fb', 'fbinv', 'mir', 'mirinv', 'mirrl', 'mirrlinv', 'mirfb', 'mirfbinv'];
  const applyConc = (rec, v, r) => {
    v.leafCount = (v.leafCount ?? 0) + (r.leafCount ?? 0);
    v.nodesSpent = (v.nodesSpent ?? 0) + r.nodes;
    v.bestNextD1 = Math.max(v.bestNextD1 ?? 0, r.completedD1 + 1);
    if (r.moves) {
      const mapped = v.map(r.moves);
      if (rec.cube.clone().apply(mapped).isSolved() && mapped.length < rec.bestLen) {
        rec.moves = mapped;
        rec.bestLen = mapped.length;
      }
    }
  };
  const runConc = (rec, v, budget, maxLength, stopAt) => {
    if (conc <= 0 || rec.bestLen <= stopAt) return { nodes: 0, progressed: false };
    const before = v.bestNextD1 ?? 0;
    const r = baseSolve(v.vc.clone(), { maxLength, nodes: Math.min(budget, conc), minD1: before, stopAt, orderMode: 0 });
    conc -= r.nodes;
    applyConc(rec, v, r);
    return { nodes: r.nodes, progressed: (v.bestNextD1 ?? 0) > before };
  };
  const hardRecs = records.filter((r) => r.bestLen >= 18).sort((a, b) => b.bestLen - a.bestLen || a.id.localeCompare(b.id));
  for (const rec of hardRecs) {
    const v = rec.views.filter((x) => CORE.includes(x.label)).sort((a, b) => (b.bestNextD1 ?? 0) - (a.bestNextD1 ?? 0) || a.firstLen - b.firstLen || a.label.localeCompare(b.label))[0];
    if (v) runConc(rec, v, 5000000, rec.bestLen - 1, rec.bestLen - 1);
    if (conc <= 0) break;
  }
  const probed = new Map();
  const probeRec = (rec) => {
    if (probed.has(rec.id)) return probed.get(rec.id);
    const dens = new Map();
    for (const label of CORE) {
      const v = rec.views.find((x) => x.label === label);
      if (!v || conc <= 0) continue;
      const r = baseSolve(v.vc.clone(), { maxLength: 17, nodes: Math.min(300000, conc), orderMode: 5, stopAt: 17 });
      conc -= r.nodes;
      dens.set(label, r.leafCount / Math.max(1, r.nodes));
      applyConc(rec, v, r);
    }
    const ranked = CORE.filter((l) => dens.has(l)).sort((a, b) => dens.get(b) - dens.get(a) || a.localeCompare(b));
    const out = { dens, ranked, maxDens: ranked.length ? dens.get(ranked[0]) : 0 };
    probed.set(rec.id, out);
    return out;
  };
  // Pass 2a: records still at 19+ get a probe plus one improvement chunk on the top-ranked view
  // (any shorter solution, not only the tier target), so a reachable 18 is not skipped.
  for (const rec of records.filter((r) => r.bestLen >= 19).sort((a, b) => b.bestLen - a.bestLen || a.id.localeCompare(b.id))) {
    const { ranked } = probeRec(rec);
    const v = rec.views.find((x) => x.label === ranked[0]);
    if (v && rec.bestLen >= 19) runConc(rec, v, 6000000, rec.bestLen - 1, rec.bestLen - 1);
    if (conc <= 0) break;
  }
  // Pass 2b: hunt the tier target with progress-priority chunks on the top-ranked views.
  for (const [minLen, stopAt] of [[18, 17], [17, 16], [16, 15]]) {
    const tier = records.filter((r) => r.bestLen >= minLen).sort((a, b) => b.bestLen - a.bestLen || a.id.localeCompare(b.id));
    for (const rec of tier) {
      const { dens, ranked } = probeRec(rec);
      const cands = ranked.slice(0, 3).map((l) => rec.views.find((x) => x.label === l)).filter(Boolean);
      const prog = new Map(cands.map((v) => [v.label, false]));
      while (conc > 0 && rec.bestLen > stopAt && cands.length > 0) {
        cands.sort((a, b) => (prog.get(b.label) - prog.get(a.label)) || (dens.get(b.label) - dens.get(a.label)) || a.label.localeCompare(b.label));
        const v = cands[0];
        if ((v.bestNextD1 ?? 0) > 14) {
          cands.splice(0, 1);
          continue;
        }
        const res = runConc(rec, v, (v.bestNextD1 ?? 0) >= 14 ? 20000000 : 10000000, stopAt, stopAt);
        prog.set(v.label, res.progressed);
        if (res.nodes === 0) break;
      }
      if (conc <= 0) break;
    }
    if (conc <= 0) break;
  }
}
for (const rec of records) {
  mkdirSync(join(OUTPUT_DIR, rec.id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, rec.id, 'solution.txt'), rec.moves.map(moveName).join(' ') + '\n');
}
