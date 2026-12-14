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
