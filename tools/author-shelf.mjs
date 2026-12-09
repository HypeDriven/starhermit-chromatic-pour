import { writeFileSync } from 'node:fs';
import * as rules from '../js/rules.js';
import { createRng } from '../js/rng.js';

// Progression across batches: fewer staging vessels, deeper mixtures, then more colors.
const batches = [
  [3, 2, 12, 4, [3, 4, 3, 1]],
  [4, 2, 15, 5, [3, 3, 5, 1]],
  [4, 1, 16, 6, [4, 3, 2, 1]],
  [5, 2, 18, 7, [2, 4, 4, 2]],
  [5, 1, 19, 8, [4, 3, 1, 1]],
  [6, 2, 21, 9, [2, 2, 5, 3]],
  [6, 1, 22, 10, [5, 3, 1, 1]],
  [7, 2, 24, 11, [1, 3, 5, 3]],
  [7, 1, 26, 12, [5, 2, 3, 1]],
  [8, 2, 27, 14, [4, 3, 3, 2]],
  [9, 2, 30, 17, [3, 4, 2, 2]],
  [10, 2, 33, 19, [4, 3, 3, 1]],
];

const capacity = 4;
const size = 200;
const top = (vessel) => vessel.at(-1);
const save = (vessels) => vessels.map((row) => row.join('')).join('|');

function rankShape(vessels, colors) {
  const shapes = Array.from({ length: colors }, (_, color) => vessels.flatMap((row) =>
    row.flatMap((unit, index) => unit === color ? [row.length * 10 + index] : [])).sort().join(','));
  const labels = [...new Set(shapes)].sort();
  return vessels.map((row) => row.map((color) => labels.indexOf(shapes[color])).join('')).sort().join('|');
}

function backwards(vessels, preferences) {
  const choices = [];
  for (const [to, glass] of vessels.entries()) {
    if (!glass.length) continue;
    const color = top(glass);
    let run = 1;
    while (glass[glass.length - 1 - run] === color) run++;
    for (const [from, source] of vessels.entries()) {
      if (from === to || (top(source) === color && glass.length !== capacity)) continue;
      for (let count = 1; count <= Math.min(run, capacity - source.length); count++) {
        if (count === run && count !== glass.length) continue;
        if (count === glass.length && !source.length) continue;
        const weight = preferences[count - 1] + (source.length && top(source) !== color ? 4 : 0);
        choices.push({ from, to, count, weight });
      }
    }
  }
  return choices;
}

function puzzle(colors, spare, steps, minMixes, preferences, seed) {
  const rng = createRng(seed);
  let vessels = rng.shuffle(Array.from({ length: colors + spare }, (_, index) => index < colors ? Array(capacity).fill(index) : []));
  const history = new Set([rankShape(vessels, colors)]);
  const reversed = [];
  for (let step = 0; step < steps; step++) {
    const choices = backwards(vessels, preferences);
    let advanced = false;
    while (choices.length) {
      let ticket = rng.int(1, choices.reduce((odds, choice) => odds + choice.weight, 0));
      const selected = choices.findIndex(({ weight }) => (ticket -= weight) <= 0);
      const [{ from, to, count }] = choices.splice(selected, 1);
      const next = vessels.map((glass) => glass.slice());
      next[from].push(...next[to].splice(-count));
      const layout = rankShape(next, colors);
      if (history.has(layout)) continue;
      history.add(layout);
      reversed.unshift([from, to]);
      vessels = next;
      advanced = true;
      break;
    }
    if (!advanced) break;
  }
  const mixes = vessels.reduce((total, row) => total + row.filter((color, index) => index && color !== row[index - 1]).length, 0);
  if (mixes < minMixes) return null;
  const start = rules.createGame({ seed, colorCount: colors, vessels });
  const solved = rules.solve(start, { exact: false, maxNodes: 1800 });
  const proof = solved.solvable && solved.moves.length < reversed.length ? solved.moves : reversed;
  let state = start;
  for (const [index, [from, to]] of proof.entries()) {
    const move = rules.applyCommand(state, { id: String(index), type: 'pour', from, to });
    if (move.error) return null;
    state = move.state;
  }
  if (state.status !== 'complete') return null;
  return [save(vessels), proof.map(([from, to]) => from.toString(36) + to.toString(36)).join('')];
}

const published = new Set();
const archive = batches.map(([colors, spare, steps, minMixes, preferences], batch) => {
  const boards = [];
  for (let trial = 0; trial < 16000 && boards.length < size; trial++) {
    const data = puzzle(colors, spare, steps, minMixes, preferences, `shelf-${batch + 1}-${trial}`);
    if (!data) continue;
    const geometry = data[0].split('|').map((glass) => Array.from(glass, Number));
    const key = `${colors}/${spare}/${rankShape(geometry, colors)}`;
    if (published.has(key)) continue;
    published.add(key);
    boards.push(data);
  }
  if (boards.length !== size) throw new Error(`Batch ${batch + 1} has only ${boards.length} verified boards`);
  boards.sort((left, right) => left[1].length - right[1].length);
  console.log(`Batch ${batch + 1}: ${boards.length} verified boards`);
  return { colors, spare, boards };
});

const rows = archive.map(({ colors, spare, boards }) =>
  `  { colors: ${colors}, spare: ${spare}, boards: [\n${boards.map((board) => `    ${JSON.stringify(board)},`).join('\n')}\n  ] },`);
writeFileSync(new URL('../js/shelf.js', import.meta.url),
  `// Fixed Chromatic Pour boards and verified solution routes. See tools/author-shelf.mjs.\nexport const SHELF = [\n${rows.join('\n')}\n];\n`);
