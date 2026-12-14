import { createDeck, getJoker } from "./engine.ts";

Deno.test("Okey deck contains 106 uniquely identified tiles", () => {
  const deck = createDeck();
  if (deck.length !== 106) throw new Error(`Expected 106 tiles, got ${deck.length}`);
  if (new Set(deck.map((tile) => tile.id)).size !== 106) throw new Error("Tile IDs must be unique");
});

Deno.test("Okey deck contains two copies of every colored number", () => {
  const deck = createDeck();
  for (const color of ["red", "blue", "black", "yellow"]) {
    for (let number = 1; number <= 13; number++) {
      const count = deck.filter((tile) => tile.color === color && tile.number === number && tile.kind === "normal").length;
      if (count !== 2) throw new Error(`Expected two ${color} ${number} tiles, got ${count}`);
    }
  }
});

Deno.test("Okey deck contains exactly two fake jokers", () => {
  const count = createDeck().filter((tile) => tile.kind === "fake").length;
  if (count !== 2) throw new Error(`Expected two fake jokers, got ${count}`);
});

Deno.test("Joker follows the indicator and wraps from 13 to 1", () => {
  const ordinary = getJoker({ id: "x", color: "blue", number: 8, kind: "normal" });
  const wrapped = getJoker({ id: "y", color: "yellow", number: 13, kind: "normal" });
  if (ordinary.color !== "blue" || ordinary.number !== 9) throw new Error("Incorrect ordinary joker");
  if (wrapped.color !== "yellow" || wrapped.number !== 1) throw new Error("Incorrect wrapped joker");
});

Deno.test("Okey winning hand accepts four complete groups", async () => {
  const { canWin } = await import("./engine.ts");
  const indicator = { id: "indicator", color: "black", number: 13, kind: "normal" as const };
  const joker = { color: "black", number: 1 };
  const hand = [
    ...[1, 2, 3, 4].map((number) => ({ id: `r${number}`, color: "red", number, kind: "normal" as const })),
    ...[5, 6, 7, 8].map((number) => ({ id: `b${number}`, color: "blue", number, kind: "normal" as const })),
    ...["red", "blue", "black"].map((color) => ({ id: `s9${color}`, color, number: 9, kind: "normal" as const })),
    ...["red", "blue", "yellow"].map((color) => ({ id: `s10${color}`, color, number: 10, kind: "normal" as const })),
  ];
  if (!canWin(hand, indicator, joker)) throw new Error("A valid 14-tile hand should win");
});

Deno.test("Okey winning hand rejects an ungroupable hand", async () => {
  const { canWin } = await import("./engine.ts");
  const indicator = { id: "indicator", color: "black", number: 13, kind: "normal" as const };
  const joker = { color: "black", number: 1 };
  const hand = [
    ...[1, 3, 5, 7, 9, 11, 13].map((number) => ({ id: `r${number}`, color: "red", number, kind: "normal" as const })),
    ...[2, 4, 6, 8, 10, 12].map((number) => ({ id: `b${number}`, color: "blue", number, kind: "normal" as const })),
    { id: "y1", color: "yellow", number: 1, kind: "normal" as const },
  ];
  if (canWin(hand, indicator, joker)) throw new Error("An invalid hand must not win");
});

Deno.test("Okey accepts seven pairs as a winning hand", async () => {
  const { canWin } = await import("./engine.ts");
  const indicator = { id: "indicator", color: "black", number: 13, kind: "normal" as const };
  const joker = { color: "black", number: 1 };
  const hand = [];
  for (let number = 1; number <= 7; number++) {
    hand.push({ id: `a${number}`, color: "red", number, kind: "normal" as const });
    hand.push({ id: `b${number}`, color: "red", number, kind: "normal" as const });
  }
  if (!canWin(hand, indicator, joker)) throw new Error("Seven pairs should be accepted");
});
