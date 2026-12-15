export type Tile = { id: string; color: string; number: number; kind: "normal" | "fake" };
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

/** Estimates how useful a tile is to retain in a bot hand. Higher is better. */
export function botTileValue(tile: Tile, hand: Tile[], joker: { color: string; number: number }): number {
  if (tile.kind === "fake" || (tile.color === joker.color && tile.number === joker.number)) return 100;
  const others = hand.filter((other) => other.id !== tile.id);
  const duplicate = others.some((other) => other.kind === "normal" && tile.kind === "normal" && other.color === tile.color && other.number === tile.number);
  const neighbors = others.filter((other) => other.kind === "normal" && other.color === tile.color && Math.abs(other.number - tile.number) <= 2).length;
  const sameNumber = others.filter((other) => other.kind === "normal" && other.number === tile.number && other.color !== tile.color).length;
  return (duplicate ? 5 : 0) + neighbors * 3 + sameNumber * 2;
}

/** Pick the least useful tile to discard from a hand. */
export function chooseBotDiscardIndex(hand: Tile[], joker: { color: string; number: number }): number {
  if (!hand.length) return -1;
  return hand.reduce((worst, tile, index, all) =>
    botTileValue(tile, all, joker) < botTileValue(all[worst], all, joker) ? index : worst, 0);
}

/** Take the top discard only when it improves on the bot's weakest tile. */
export function botShouldTakeDiscard(hand: Tile[], top: Tile | undefined, joker: { color: string; number: number }): boolean {
  if (!top || !hand.length) return false;
  const weakest = Math.min(...hand.map((tile) => botTileValue(tile, hand, joker)));
  return botTileValue(top, hand, joker) > weakest;
}
