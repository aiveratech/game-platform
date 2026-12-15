export type Tile = { id: string; color: string; number: number; kind: "normal" | "fake" };
export type BotDifficulty = "easy" | "normal" | "hard";
const colors = ["red", "blue", "black", "yellow"] as const;

export function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    const j = random[0] % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function createDeck(): Tile[] {
  const deck: Tile[] = [];
  for (const color of colors) {
    for (let number = 1; number <= 13; number++) {
      for (let copy = 0; copy < 2; copy++) deck.push({ id: crypto.randomUUID(), color, number, kind: "normal" });
    }
  }
  deck.push(
    { id: crypto.randomUUID(), color: "special", number: 0, kind: "fake" },
    { id: crypto.randomUUID(), color: "special", number: 0, kind: "fake" },
  );
  return shuffled(deck);
}

export function getJoker(indicator: Tile) {
  return { color: indicator.color, number: indicator.number === 13 ? 1 : indicator.number + 1 };
}

type Face = { color: string; number: number };
function choose<T>(items: T[], count: number, start = 0, picked: T[] = [], out: T[][] = []): T[][] {
  if (picked.length === count) { out.push(picked); return out; }
  for (let i = start; i <= items.length - (count - picked.length); i++) {
    choose(items, count, i + 1, [...picked, items[i]], out);
  }
  return out;
}

function isValidGroup(group: Tile[], indicator: Tile, joker: { color: string; number: number }): boolean {
  const wild = group.filter((tile) => tile.kind === "normal" && tile.color === indicator.color && tile.number === indicator.number).length;
  const fixed: Face[] = group.filter((tile) => !(tile.kind === "normal" && tile.color === indicator.color && tile.number === indicator.number))
    .map((tile) => tile.kind === "fake" ? joker : { color: tile.color, number: tile.number });
  const size = group.length;

  // Same-number set: three or four different colors.
  const setPossible = (() => {
    if (fixed.length === 0) return size <= 4;
    const number = fixed[0].number;
    if (!fixed.every((face) => face.number === number)) return false;
    const colorsUsed = new Set(fixed.map((face) => face.color));
    return colorsUsed.size === fixed.length && fixed.length + wild <= 4;
  })();
  if (setPossible) return true;

  // Same-color consecutive run, with no duplicate face and no wrap from 13 to 1.
  const runPossible = (() => {
    if (fixed.length === 0) return size <= 13;
    const color = fixed[0].color;
    if (!fixed.every((face) => face.color === color)) return false;
    const numbers = fixed.map((face) => face.number);
    if (new Set(numbers).size !== numbers.length) return false;
    const min = Math.min(...numbers);
    const max = Math.max(...numbers);
    const span = max - min + 1;
    return span <= size && min >= 1 && max <= 13 && size - fixed.length >= span - fixed.length;
  })();
  return runPossible;
}

function canWinPairs(hand: Tile[], indicator: Tile, joker: { color: string; number: number }): boolean {
  const counts = new Map<string, number>();
  let wildCount = 0;
  for (const tile of hand) {
    if (tile.kind === "normal" && tile.color === indicator.color && tile.number === indicator.number) {
      wildCount++;
      continue;
    }
    const face = tile.kind === "fake" ? joker : { color: tile.color, number: tile.number };
    const key = `${face.color}:${face.number}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const oddGroups = [...counts.values()].filter((count) => count % 2 === 1).length;
  return oddGroups <= wildCount && (wildCount - oddGroups) % 2 === 0;
}

export function canWin(hand: Tile[], indicator: Tile, joker: { color: string; number: number }): boolean {
  if (hand.length !== 14) return false;
  if (canWinPairs(hand, indicator, joker)) return true;
  const memo = new Map<number, boolean>();
  const fullMask = (1 << hand.length) - 1;
  const solve = (mask: number): boolean => {
    if (mask === 0) return true;
    const cached = memo.get(mask);
    if (cached !== undefined) return cached;
    let first = 0;
    while ((mask & (1 << first)) === 0) first++;
    const remaining: number[] = [];
    for (let i = first + 1; i < hand.length; i++) if (mask & (1 << i)) remaining.push(i);
    for (const size of [3, 4]) {
      if (size - 1 > remaining.length) continue;
      for (const rest of choose(remaining, size - 1)) {
        const indices = [first, ...rest];
        const group = indices.map((index) => hand[index]);
        if (!isValidGroup(group, indicator, joker)) continue;
        const nextMask = indices.reduce((value, index) => value & ~(1 << index), mask);
        if (solve(nextMask)) { memo.set(mask, true); return true; }
      }
    }
    memo.set(mask, false);
    return false;
  };
  return solve(fullMask);
}

/** Builds a memoized whole-hand evaluator shared across candidate discards. */
function createHandEvaluator(
  hand: Tile[],
  indicator: Tile,
  joker: { color: string; number: number },
): (mask: number) => number {
  const memo = new Map<number, number>();
  const isWild = (tile: Tile) =>
    tile.kind === "normal" && tile.color === indicator.color && tile.number === indicator.number;
  const faceKey = (tile: Tile) => {
    const face = tile.kind === "fake" ? joker : tile;
    return `${face.color}:${face.number}`;
  };
  const solve = (mask: number): number => {
    if (mask === 0) return 0;
    const cached = memo.get(mask);
    if (cached !== undefined) return cached;
    let first = 0;
    while ((mask & (1 << first)) === 0) first++;
    const withoutFirst = mask & ~(1 << first);
    let best = solve(withoutFirst);
    for (let i = first + 1; i < hand.length; i++) {
      if (!(mask & (1 << i))) continue;
      const a = hand[first], b = hand[i];
      if (isWild(a) || isWild(b) || faceKey(a) === faceKey(b)) {
        best = Math.max(best, 42 + solve(withoutFirst & ~(1 << i)));
      }
    }
    const remaining: number[] = [];
    for (let i = first + 1; i < hand.length; i++) if (mask & (1 << i)) remaining.push(i);
    for (const size of [3, 4]) {
      if (size - 1 > remaining.length) continue;
      for (const rest of choose(remaining, size - 1)) {
        const indices = [first, ...rest];
        if (!isValidGroup(indices.map((index) => hand[index]), indicator, joker)) continue;
        const nextMask = indices.reduce((value, index) => value & ~(1 << index), mask);
        best = Math.max(best, size * 100 + solve(nextMask));
      }
    }
    memo.set(mask, best);
    return best;
  };
  return solve;
}

/** Expands tiles opponents deliberately picked from the discard pile into plausible meld-interest faces. */
export function opponentThreatFaces(pickedTiles: Tile[]): string[] {
  const faces = new Set<string>();
  const colors = ["red", "blue", "black", "yellow"];
  for (const tile of pickedTiles) {
    if (tile.kind !== "normal") continue;
    faces.add(`${tile.color}:${tile.number}`);
    for (const delta of [-2, -1, 1, 2]) {
      const number = tile.number + delta;
      if (number >= 1 && number <= 13) faces.add(`${tile.color}:${number}`);
    }
    for (const color of colors) {
      if (color !== tile.color) faces.add(`${color}:${tile.number}`);
    }
  }
  return [...faces];
}

/** Scores the best non-overlapping meld and pair arrangement in a hand. */
export function botHandStrength(
  hand: Tile[],
  indicator: Tile,
  joker: { color: string; number: number },
): number {
  return createHandEvaluator(hand, indicator, joker)((1 << hand.length) - 1);
}

/** Estimates how useful a tile is to retain in a bot hand. Higher is better. */
export function botTileValue(
  tile: Tile,
  hand: Tile[],
  joker: { color: string; number: number },
  seenDiscards: Tile[] = [],
  opponentPickupFaces: string[] = [],
): number {
  if (tile.kind === "fake" || (tile.color === joker.color && tile.number === joker.number)) return 100;
  const others = hand.filter((other) => other.id !== tile.id);
  const faceKey = (color: string, number: number) => `${color}:${number}`;
  const discarded = new Map<string, number>();
  for (const seen of seenDiscards) {
    if (seen.kind === "normal") {
      const key = faceKey(seen.color, seen.number);
      discarded.set(key, (discarded.get(key) ?? 0) + 1);
    }
  }
  const copiesAvailable = (color: string, number: number) =>
    Math.max(0, 2 - (discarded.get(faceKey(color, number)) ?? 0) -
      others.filter((other) => other.kind === "normal" && other.color === color && other.number === number).length);
  const duplicate = others.some((other) => other.kind === "normal" && tile.kind === "normal" && other.color === tile.color && other.number === tile.number);
  const liveNeighbors = tile.kind === "normal"
    ? [-2, -1, 1, 2].filter((delta) => tile.number + delta >= 1 && tile.number + delta <= 13 &&
      copiesAvailable(tile.color, tile.number + delta) > 0).length
    : 0;
  const liveSetFaces = tile.kind === "normal"
    ? ["red", "blue", "black", "yellow"].filter((color) => color !== tile.color &&
      copiesAvailable(color, tile.number) > 0).length
    : 0;
  const pickupRisk = tile.kind === "normal" && opponentPickupFaces.includes(faceKey(tile.color, tile.number)) ? 8 : 0;
  return (duplicate ? 5 : 0) + liveNeighbors * 3 + liveSetFaces * 2 + pickupRisk;
}

/** Selects the discard that leaves the strongest combination of melds and pairs. */
export function chooseBotDiscardIndex(
  hand: Tile[],
  joker: { color: string; number: number },
  indicator: Tile = { id: "unknown-indicator", color: "special", number: -1, kind: "fake" },
  seenDiscards: Tile[] = [],
  difficulty: BotDifficulty = "normal",
  opponentPickupFaces: string[] = [],
): number {
  if (!hand.length) return -1;
  if (difficulty === "easy") {
    return hand.reduce((best, tile, index) =>
      botTileValue(tile, hand, joker) < botTileValue(hand[best], hand, joker) ? index : best, 0);
  }
  const memory = difficulty === "hard" ? seenDiscards : [];
  let bestIndex = 0;
  let bestStrength = Number.NEGATIVE_INFINITY;
  let bestTieBreak = Number.NEGATIVE_INFINITY;
  const evaluate = createHandEvaluator(hand, indicator, joker);
  const fullMask = (1 << hand.length) - 1;
  for (let index = 0; index < hand.length; index++) {
    const strength = evaluate(fullMask & ~(1 << index));
    const tieBreak = -botTileValue(hand[index], hand, joker, memory, difficulty === "hard" ? opponentPickupFaces : []);
    if (strength > bestStrength || (strength === bestStrength && tieBreak > bestTieBreak)) {
      bestStrength = strength;
      bestTieBreak = tieBreak;
      bestIndex = index;
    }
  }
  return bestIndex;
}

/** Take a discard only when the best resulting hand is stronger than the current hand. */
export function botShouldTakeDiscard(
  hand: Tile[],
  top: Tile | undefined,
  joker: { color: string; number: number },
  indicator: Tile = { id: "unknown-indicator", color: "special", number: -1, kind: "fake" },
  seenDiscards: Tile[] = [],
  difficulty: BotDifficulty = "normal",
): boolean {
  if (!top || !hand.length) return false;
  const expanded = [...hand, top];
  if (difficulty === "easy") return botTileValue(top, expanded, joker) > 0;
  const currentStrength = botHandStrength(hand, indicator, joker);
  const bestIndex = chooseBotDiscardIndex(expanded, joker, indicator, seenDiscards, difficulty);
  const improvedHand = expanded.filter((_, index) => index !== bestIndex);
  return botHandStrength(improvedHand, indicator, joker) > currentStrength;
}
