import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
type Tile = { id: string; color: string; number: number; kind: "normal" | "fake" };
type GameState = {
  phase: "playing";
  players: { userId: string; seat: number; username: string }[];
  hands: Record<string, Tile[]>;
  wall: Tile[];
  discard: Tile[];
  indicator: Tile;
  joker: { color: string; number: number };
  currentSeat: number;
  needsDiscard: boolean;
  turnNumber: number;
  startedAt: string;
};
const colors = ["red", "blue", "black", "yellow"];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    const j = random[0] % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function createDeck(): Tile[] {
  const deck: Tile[] = [];
  for (const color of colors) for (let number = 1; number <= 13; number++) {
    for (let copy = 0; copy < 2; copy++) deck.push({ id: crypto.randomUUID(), color, number, kind: "normal" });
  }
  deck.push(
    { id: crypto.randomUUID(), color: "special", number: 0, kind: "fake" },
    { id: crypto.randomUUID(), color: "special", number: 0, kind: "fake" },
  );
  return shuffled(deck);
}
function nextNumber(number: number) { return number === 13 ? 1 : number + 1; }
function publicView(state: GameState, userId: string) {
  const own = state.players.find((p) => p.userId === userId);
  return {
    phase: state.phase,
    players: state.players.map((p) => ({ userId: p.userId, seat: p.seat, username: p.username, tileCount: state.hands[p.userId]?.length ?? 0 })),
    hand: state.hands[userId] ?? [],
    wallCount: state.wall.length,
    discardTop: state.discard.at(-1) ?? null,
    discardCount: state.discard.length,
    indicator: state.indicator,
    joker: state.joker,
    currentSeat: state.currentSeat,
    isMyTurn: own?.seat === state.currentSeat,
    needsDiscard: state.needsDiscard,
    turnNumber: state.turnNumber,
    startedAt: state.startedAt,
  };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Server configuration missing" }, 500);
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const token = authHeader.slice(7);
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Invalid session" }, 401);
    const userId = authData.user.id;
    const body = await req.json();
    const sessionId = String(body.sessionId ?? "");
    const action = String(body.action ?? "");
    if (!sessionId || !["start", "state", "draw", "discard"].includes(action)) return json({ error: "Invalid command" }, 400);

    const { data: membership } = await admin.from("game_players").select("seat,left_at").eq("session_id", sessionId).eq("user_id", userId).is("left_at", null).maybeSingle();
    if (!membership) return json({ error: "You are not an active player in this game" }, 403);
    const { data: session, error: sessionError } = await admin.from("game_sessions").select("id,room_id,game_code,status,state_version").eq("id", sessionId).maybeSingle();
    if (sessionError || !session || session.game_code !== "okey") return json({ error: "Okey session not found" }, 404);

    const { data: roster, error: rosterError } = await admin.from("game_players").select("user_id,seat,profiles(username)").eq("session_id", sessionId).is("left_at", null).order("seat");
    if (rosterError) return json({ error: "Could not load table" }, 500);
    const players = (roster ?? []).map((p: any) => ({ userId: p.user_id, seat: p.seat, username: p.profiles?.username ?? "Oyuncu" }));
    if (players.length !== 4) return json({ error: "Okey requires exactly four active players", playersRequired: 4, playersPresent: players.length }, 409);

    const { data: stored, error: stateError } = await admin.from("okey_game_states").select("state,version").eq("session_id", sessionId).maybeSingle();
    if (stateError) return json({ error: "Game state unavailable" }, 500);
    let state = stored?.state as GameState | undefined;

    if (action === "start") {
      if (session.status !== "waiting" || state) return json({ error: "Game has already started" }, 409);
      if (players[0].userId !== userId) return json({ error: "Only the table owner may start the game" }, 403);
      const deck = createDeck();
      const indicatorIndex = deck.findIndex((t) => t.kind === "normal");
      const indicator = deck.splice(indicatorIndex, 1)[0];
      const joker = { color: indicator.color, number: nextNumber(indicator.number) };
      const hands: Record<string, Tile[]> = {};
      for (const p of players) hands[p.userId] = [];
      // Dealer is seat 1 and receives 15; the other three receive 14.
      for (let round = 0; round < 14; round++) for (const p of players) hands[p.userId].push(deck.pop()!);
      hands[players[0].userId].push(deck.pop()!);
      state = { phase: "playing", players, hands, wall: deck, discard: [], indicator, joker, currentSeat: 1, needsDiscard: true, turnNumber: 1, startedAt: new Date().toISOString() };
      const { error: insertError } = await admin.from("okey_game_states").insert({ session_id: sessionId, state, version: 1 });
      if (insertError) return json({ error: "Could not initialize game state" }, 500);
      const { error: updateError } = await admin.from("game_sessions").update({ status: "active", started_at: state.startedAt, state_version: 1 }).eq("id", sessionId).eq("status", "waiting");
      if (updateError) return json({ error: "Could not activate game session" }, 500);
      return json({ state: publicView(state, userId) });
    }

    if (!state) return json({ error: "Game has not started" }, 409);
    if (action === "state") return json({ state: publicView(state, userId) });
    const current = state.players.find((p) => p.seat === state!.currentSeat);
    if (!current || current.userId !== userId) return json({ error: "It is not your turn" }, 403);

    if (action === "draw") {
      if (state.needsDiscard) return json({ error: "Discard a tile before drawing again" }, 409);
      const source = body.source === "discard" ? "discard" : "wall";
      const tile = source === "discard" ? state.discard.pop() : state.wall.pop();
      if (!tile) return json({ error: source === "discard" ? "Discard pile is empty" : "Tile wall is empty" }, 409);
      state.hands[userId].push(tile);
      state.needsDiscard = true;
    } else if (action === "discard") {
      if (!state.needsDiscard) return json({ error: "Draw a tile before discarding" }, 409);
      const tileId = String(body.tileId ?? "");
      const index = state.hands[userId].findIndex((tile) => tile.id === tileId);
      if (index < 0) return json({ error: "Tile does not belong to your hand" }, 400);
      const [tile] = state.hands[userId].splice(index, 1);
      state.discard.push(tile);
      state.needsDiscard = false;
      state.currentSeat = state.currentSeat === 4 ? 1 : state.currentSeat + 1;
      state.turnNumber += 1;
    }

    const nextVersion = Number(stored.version) + 1;
    const { data: updated, error: updateStateError } = await admin.from("okey_game_states")
      .update({ state, version: nextVersion, updated_at: new Date().toISOString() })
      .eq("session_id", sessionId).eq("version", stored.version).select("version").maybeSingle();
    if (updateStateError || !updated) return json({ error: "Game changed concurrently; refresh the table" }, 409);
    await admin.from("game_sessions").update({ state_version: nextVersion }).eq("id", sessionId);
    return json({ state: publicView(state, userId) });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Unexpected server error" }, 500);
  }
});
