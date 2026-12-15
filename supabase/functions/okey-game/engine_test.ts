import { botHandStrength, botShouldTakeDiscard, botTileValue, chooseBotDiscardIndex, createDeck, getJoker, opponentThreatFaces, type Tile } from "./engine.ts";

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


Deno.test("Indicator tiles are not wild in seven-pairs evaluation", async () => {
  const { canWin } = await import("./engine.ts");
  const indicator: Tile = { id: "indicator", color: "blue", number: 5, kind: "normal" };
  const joker = { color: "blue", number: 6 };
  const hand: Tile[] = [];
  for (const [color, number] of [["red", 1], ["red", 3], ["red", 7], ["red", 9], ["yellow", 2]] as const) {
    hand.push(
      { id: `a-${color}-${number}`, color, number, kind: "normal" },
      { id: `b-${color}-${number}`, color, number, kind: "normal" },
    );
  }
  hand.push(
    { id: "indicator-a", color: "blue", number: 5, kind: "normal" },
    { id: "indicator-b", color: "blue", number: 5, kind: "normal" },
    { id: "single-yellow", color: "yellow", number: 12, kind: "normal" },
    { id: "single-black", color: "black", number: 11, kind: "normal" },
  );
  if (canWin(hand, indicator, joker)) throw new Error("Indicator tiles must not act as wild jokers");
});

Deno.test("Fake okey tiles represent the current okey face but are not wild", async () => {
  const { canWin } = await import("./engine.ts");
  const indicator: Tile = { id: "indicator", color: "blue", number: 5, kind: "normal" };
  const joker = { color: "blue", number: 6 };
  const validHand: Tile[] = [];
  for (const number of [1, 3, 5, 7, 9, 11]) {
    validHand.push(
      { id: `red-a-${number}`, color: "red", number, kind: "normal" },
      { id: `red-b-${number}`, color: "red", number, kind: "normal" },
    );
  }
  validHand.push(
    { id: "fake-a", color: "special", number: 0, kind: "fake" },
    { id: "fake-b", color: "special", number: 0, kind: "fake" },
  );
  if (!canWin(validHand, indicator, joker)) {
    throw new Error("Two fake okey tiles should form a pair of the represented face");
  }

  const invalidHand: Tile[] = [];
  for (const number of [1, 3, 5, 7, 9]) {
    invalidHand.push(
      { id: `pair-a-${number}`, color: "red", number, kind: "normal" },
      { id: `pair-b-${number}`, color: "red", number, kind: "normal" },
    );
  }
  invalidHand.push(
    { id: "fake-a", color: "special", number: 0, kind: "fake" },
    { id: "fake-b", color: "special", number: 0, kind: "fake" },
    { id: "single-yellow", color: "yellow", number: 12, kind: "normal" },
    { id: "single-black", color: "black", number: 11, kind: "normal" },
  );
  if (canWin(invalidHand, indicator, joker)) {
    throw new Error("Fake okey tiles must not substitute for arbitrary singleton faces");
  }
});

Deno.test("Actual okey, not indicator, completes a run in bot meld evaluation", () => {
  const indicator: Tile = { id: "indicator", color: "blue", number: 5, kind: "normal" };
  const joker = { color: "blue", number: 6 };
  const actualOkeyHand: Tile[] = [
    { id: "r1", color: "red", number: 1, kind: "normal" },
    { id: "r2", color: "red", number: 2, kind: "normal" },
    { id: "okey", color: "blue", number: 6, kind: "normal" },
  ];
  const indicatorHand: Tile[] = [
    { id: "r1", color: "red", number: 1, kind: "normal" },
    { id: "r2", color: "red", number: 2, kind: "normal" },
    { id: "indicator", color: "blue", number: 5, kind: "normal" },
  ];
  if (botHandStrength(actualOkeyHand, indicator, joker) < 300) {
    throw new Error("Actual okey should complete the three-tile run");
  }
  if (botHandStrength(indicatorHand, indicator, joker) >= 300) {
    throw new Error("Indicator must not be evaluated as a wildcard");
  }
});

Deno.test("Bot discards an isolated tile before a connected sequence", () => {
  const joker = { color: "black", number: 13 };
  const hand: Tile[] = [
    { id: "r4", color: "red", number: 4, kind: "normal" },
    { id: "r5", color: "red", number: 5, kind: "normal" },
    { id: "r6", color: "red", number: 6, kind: "normal" },
    { id: "b12", color: "blue", number: 12, kind: "normal" },
  ];
  const index = chooseBotDiscardIndex(hand, joker);
  if (hand[index]?.id !== "b12") throw new Error("Bot should keep the connected red run");
});

Deno.test("Bot protects fake okey and real joker from discard", () => {
  const joker = { color: "black", number: 8 };
  const hand: Tile[] = [
    { id: "fake", color: "special", number: 0, kind: "fake" },
    { id: "joker", color: "black", number: 8, kind: "normal" },
    { id: "lonely", color: "blue", number: 1, kind: "normal" },
  ];
  const index = chooseBotDiscardIndex(hand, joker);
  if (hand[index]?.id !== "lonely") throw new Error("Bot must preserve both joker tiles");
});

Deno.test("Bot takes a discard that connects to its hand", () => {
  const joker = { color: "black", number: 13 };
  const hand: Tile[] = [
    { id: "r5", color: "red", number: 5, kind: "normal" },
    { id: "r6", color: "red", number: 6, kind: "normal" },
    { id: "b12", color: "blue", number: 12, kind: "normal" },
  ];
  const top: Tile = { id: "r7", color: "red", number: 7, kind: "normal" };
  if (!botShouldTakeDiscard(hand, top, joker)) throw new Error("Bot should take a useful connected discard");
});


Deno.test("Bot evaluates complete melds before choosing a discard", () => {
  const indicator: Tile = { id: "ind", color: "yellow", number: 13, kind: "normal" };
  const joker = { color: "yellow", number: 1 };
  const hand: Tile[] = [
    { id: "r4", color: "red", number: 4, kind: "normal" },
    { id: "r5", color: "red", number: 5, kind: "normal" },
    { id: "r6", color: "red", number: 6, kind: "normal" },
    { id: "b12", color: "blue", number: 12, kind: "normal" },
  ];
  const index = chooseBotDiscardIndex(hand, joker, indicator);
  if (hand[index]?.id !== "b12") throw new Error("Whole-hand evaluator should preserve the completed run");
  if (botHandStrength(hand.filter((tile) => tile.id !== "b12"), indicator, joker) < 300) {
    throw new Error("A complete three-tile run should receive meld value");
  }
});

Deno.test("Bot prefers preserving a pair over an isolated single tile", () => {
  const indicator: Tile = { id: "ind", color: "yellow", number: 13, kind: "normal" };
  const joker = { color: "yellow", number: 1 };
  const hand: Tile[] = [
    { id: "r5a", color: "red", number: 5, kind: "normal" },
    { id: "r5b", color: "red", number: 5, kind: "normal" },
    { id: "b12", color: "blue", number: 12, kind: "normal" },
  ];
  const index = chooseBotDiscardIndex(hand, joker, indicator);
  if (hand[index]?.id !== "b12") throw new Error("Bot should retain the matching pair");
});

Deno.test("Bot rejects a discard that does not improve its best hand", () => {
  const indicator: Tile = { id: "ind", color: "yellow", number: 13, kind: "normal" };
  const joker = { color: "yellow", number: 1 };
  const hand: Tile[] = [
    { id: "r5", color: "red", number: 5, kind: "normal" },
    { id: "r6", color: "red", number: 6, kind: "normal" },
    { id: "b12", color: "blue", number: 12, kind: "normal" },
  ];
  const useless: Tile = { id: "y3", color: "yellow", number: 3, kind: "normal" };
  if (botShouldTakeDiscard(hand, useless, joker, indicator)) {
    throw new Error("Bot should not take a discard that leaves the best hand unchanged");
  }
});


Deno.test("Bot reduces run potential when all connecting copies are visible in discards", () => {
  const joker = { color: "black", number: 13 };
  const tile: Tile = { id: "r5", color: "red", number: 5, kind: "normal" };
  const hand: Tile[] = [tile];
  const visible: Tile[] = [];
  for (const number of [3, 4, 6, 7]) {
    visible.push(
      { id: `seen-${number}-a`, color: "red", number, kind: "normal" },
      { id: `seen-${number}-b`, color: "red", number, kind: "normal" },
    );
  }
  const withoutMemory = botTileValue(tile, hand, joker);
  const withMemory = botTileValue(tile, hand, joker, visible);
  if (withoutMemory <= withMemory) {
    throw new Error(`Expected visible discards to reduce tile potential, got ${withoutMemory} and ${withMemory}`);
  }
});


Deno.test("Easy bot uses a simpler local tile heuristic", () => {
  const joker = { color: "black", number: 13 };
  const hand: Tile[] = [
    { id: "r5a", color: "red", number: 5, kind: "normal" },
    { id: "r5b", color: "red", number: 5, kind: "normal" },
    { id: "b12", color: "blue", number: 12, kind: "normal" },
  ];
  const easyIndex = chooseBotDiscardIndex(hand, joker, undefined, [], "easy");
  const normalIndex = chooseBotDiscardIndex(hand, joker, undefined, [], "normal");
  if (hand[easyIndex]?.id !== "b12" || hand[normalIndex]?.id !== "b12") {
    throw new Error("Both levels should preserve a pair in this clear-cut hand");
  }
});

Deno.test("Hard bot consults visible discard memory when breaking ties", () => {
  const indicator: Tile = { id: "ind", color: "yellow", number: 13, kind: "normal" };
  const joker = { color: "yellow", number: 1 };
  const hand: Tile[] = [
    { id: "r5", color: "red", number: 5, kind: "normal" },
    { id: "b5", color: "blue", number: 5, kind: "normal" },
    { id: "y5", color: "yellow", number: 5, kind: "normal" },
    { id: "b12", color: "blue", number: 12, kind: "normal" },
  ];
  const seen: Tile[] = [
    { id: "seen-r4a", color: "red", number: 4, kind: "normal" },
    { id: "seen-r4b", color: "red", number: 4, kind: "normal" },
  ];
  const index = chooseBotDiscardIndex(hand, joker, indicator, seen, "hard");
  if (hand[index]?.id !== "b12") throw new Error("Hard bot should preserve the strongest set");
});


Deno.test("Hard bot avoids feeding a face already picked up by an opponent", () => {
  const joker = { color: "black", number: 13 };
  const hand: Tile[] = [
    { id: "r5a", color: "red", number: 5, kind: "normal" },
    { id: "r5b", color: "red", number: 5, kind: "normal" },
    { id: "b12", color: "blue", number: 12, kind: "normal" },
  ];
  const tile: Tile = { id: "r5c", color: "red", number: 5, kind: "normal" };
  const safeValue = botTileValue(tile, hand, joker);
  const riskyValue = botTileValue(tile, hand, joker, [], ["red:5"]);
  if (riskyValue <= safeValue) throw new Error("Known opponent pickup should increase discard risk");
});


Deno.test("Opponent pickup memory covers plausible run and set connections", () => {
  const picked: Tile = { id: "r7", color: "red", number: 7, kind: "normal" };
  const faces = opponentThreatFaces([picked]);
  for (const face of ["red:5", "red:6", "red:7", "red:8", "red:9", "blue:7", "black:7", "yellow:7"]) {
    if (!faces.includes(face)) throw new Error(`Expected opponent threat face ${face}`);
  }
  if (faces.includes("red:13") || faces.includes("red:0")) {
    throw new Error("Run threat expansion must not wrap around the tile range");
  }
});
