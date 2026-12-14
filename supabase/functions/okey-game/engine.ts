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
