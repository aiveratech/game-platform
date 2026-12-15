import { createClient } from "npm:@supabase/supabase-js@2";
import { canWin, createDeck, getJoker, type Tile } from "./engine.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
}
function publicView(state: GameState, userId: string) {
  const own = state.players.find((p) => p.userId === userId);
  return {
    phase: state.phase,
    players: state.players.map((p: any) => ({ userId: p.userId, seat: p.seat, username: p.username, isBot: p.isBot === true, tileCount: state.hands[p.userId]?.length ?? 0 })),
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
    winnerId: state.winnerId ?? null,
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
    if (action === "start" && players.length !== 1) return json({ error: "Botlu oyun için masada yalnızca bir gerçek oyuncu olmalı", playersRequired: 1, playersPresent: players.length }, 409);

    const { data: stored, error: stateError } = await admin.from("okey_game_states").select("state,version").eq("session_id", sessionId).maybeSingle();
    if (stateError) return json({ error: "Game state unavailable" }, 500);
    let state = stored?.state as GameState | undefined;

    if (action === "start") {
      if (session.status !== "waiting" || state) return json({ error: "Game has already started" }, 409);
      if (players[0].userId !== userId) return json({ error: "Only the table owner may start the game" }, 403);
      const tablePlayers = [players[0], ...["Mavi Bot", "Usta Bot", "Zeki Bot"].map((username, index) => ({ userId: `bot-${sessionId}-${index + 2}`, seat: index + 2, username, isBot: true }))];
      const deck = createDeck();
      const indicatorIndex = deck.findIndex((t) => t.kind === "normal");
      const indicator = deck.splice(indicatorIndex, 1)[0];
      const joker = getJoker(indicator);
      const hands: Record<string, Tile[]> = {};
      for (const p of tablePlayers) hands[p.userId] = [];
      // Dealer is seat 1 and receives 15; the other three receive 14.
      for (let round = 0; round < 14; round++) for (const p of tablePlayers) hands[p.userId].push(deck.pop()!);
      hands[tablePlayers[0].userId].push(deck.pop()!);
      state = { phase: "playing", players: tablePlayers, hands, wall: deck, discard: [], indicator, joker, currentSeat: 1, needsDiscard: true, turnNumber: 1, startedAt: new Date().toISOString() };
      const { error: insertError } = await admin.from("okey_game_states").insert({ session_id: sessionId, state, version: 1 });
      if (insertError) return json({ error: "Could not initialize game state" }, 500);
      const { error: updateError } = await admin.from("game_sessions").update({ status: "active", started_at: state.startedAt, state_version: 1 }).eq("id", sessionId).eq("status", "waiting");
      if (updateError) return json({ error: "Could not activate game session" }, 500);
      return json({ state: publicView(state, userId) });
    }

    if (!state) return json({ error: "Game has not started" }, action === "state" ? 200 : 409);
    if (action === "state") {
      // Recover/advance bot turns whenever a player refreshes the table.
      let advanced = false;
      let botSafety = 0;
      while (state.phase === "playing" && botSafety++ < 3) {
        const bot: any = state.players.find((p: any) => p.seat === state!.currentSeat);
        if (!bot?.isBot) break;
        const hand: Tile[] = state.hands[bot.userId] ?? [];
        const score = (tile: Tile) => {
          if (tile.kind === "fake" || (tile.color === state!.joker.color && tile.number === state!.joker.number)) return 100;
          const others = hand.filter((other) => other.id !== tile.id);
          const duplicate = others.some((other) => other.kind === "normal" && tile.kind === "normal" && other.color === tile.color && other.number === tile.number);
          const neighbors = others.filter((other) => other.kind === "normal" && other.color === tile.color && Math.abs(other.number - tile.number) <= 2).length;
          const sameNumber = others.filter((other) => other.kind === "normal" && other.number === tile.number && other.color !== tile.color).length;
          return (duplicate ? 5 : 0) + neighbors * 3 + sameNumber * 2;
        };
        const top = state.discard.at(-1);
        const weakest = hand.length ? Math.min(...hand.map(score)) : -1;
        const takeDiscard = Boolean(top && score(top) > weakest);
        const drawn = takeDiscard ? state.discard.pop() : state.wall.pop();
        if (!drawn) {
          state.phase = "finished";
          state.winnerId = null;
          advanced = true;
          break;
        }
        hand.push(drawn);
        const discardIndex = hand.reduce((worst, tile, index, all) =>
          score(tile) < score(all[worst]) ? index : worst, 0);
        const [discarded] = hand.splice(discardIndex, 1);
        state.discard.push(discarded);
        advanced = true;
        if (canWin(hand, state.indicator, state.joker)) {
          state.phase = "finished";
          state.winnerId = bot.userId;
          break;
        }
        state.currentSeat = state.currentSeat === 4 ? 1 : state.currentSeat + 1;
        state.turnNumber += 1;
      }
      if (advanced) {
        const nextVersion = Number(stored.version) + 1;
        const { data: updated, error: saveError } = await admin.from("okey_game_states")
          .update({ state, version: nextVersion, updated_at: new Date().toISOString() })
          .eq("session_id", sessionId).eq("version", stored.version).select("version").maybeSingle();
        if (saveError || !updated) return json({ error: "Bot hamlesi eşzamanlı değişiklik nedeniyle kaydedilemedi; yenileyin." }, 409);
        await admin.from("game_sessions").update(state.phase === "finished"
          ? { status: "finished", finished_at: new Date().toISOString(), state_version: nextVersion }
          : { state_version: nextVersion }).eq("id", sessionId);
      }
      return json({ state: publicView(state, userId) });
    }
    if (state.phase === "finished") return json({ error: "Game has finished", state: publicView(state, userId) }, 409);
    const current = state.players.find((p: any) => p.seat === state!.currentSeat);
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
      if (canWin(state.hands[userId], state.indicator, state.joker)) {
        state.phase = "finished";
        state.winnerId = userId;
      } else {
        state.currentSeat = state.currentSeat === 4 ? 1 : state.currentSeat + 1;
        state.turnNumber += 1;
        let botSafety = 0;
        while (state.phase === "playing" && botSafety++ < 3) {
          const bot: any = state.players.find((p: any) => p.seat === state.currentSeat);
          if (!bot?.isBot) break;
          const botHand: Tile[] = state.hands[bot.userId] ?? [];
          const tileValue = (tile: Tile, hand: Tile[]) => {
            if (tile.kind === "fake" || (tile.color === state!.joker.color && tile.number === state!.joker.number)) return 100;
            const others = hand.filter((other) => other.id !== tile.id);
            const duplicate = others.some((other) => other.kind === "normal" && tile.kind === "normal" && other.color === tile.color && other.number === tile.number);
            const neighbors = others.filter((other) => other.kind === "normal" && other.color === tile.color && Math.abs(other.number - tile.number) <= 2).length;
            const sameNumber = others.filter((other) => other.kind === "normal" && other.number === tile.number && other.color !== tile.color).length;
            return (duplicate ? 5 : 0) + neighbors * 3 + sameNumber * 2;
          };
          const discardCandidate = state.discard.at(-1);
          const weakestCurrent = botHand.length
            ? Math.min(...botHand.map((tile) => tileValue(tile, botHand)))
            : -1;
          const takeDiscard = Boolean(discardCandidate && tileValue(discardCandidate, botHand) > weakestCurrent);
          const drawn = takeDiscard ? state.discard.pop() : state.wall.pop();
          if (!drawn) {
            // The wall is exhausted: end the hand instead of leaving the turn stuck on a bot.
            state.phase = "finished";
            state.winnerId = null;
            break;
          }
          botHand.push(drawn);
          const discardIndex = botHand.reduce((worst, tile, index, all) =>
            tileValue(tile, all) < tileValue(all[worst], all) ? index : worst, 0);
          const [botDiscard] = botHand.splice(discardIndex, 1);
          state.discard.push(botDiscard);
          if (canWin(botHand, state.indicator, state.joker)) {
            state.phase = "finished";
            state.winnerId = bot.userId;
            break;
          }
          state.currentSeat = state.currentSeat === 4 ? 1 : state.currentSeat + 1;
          state.turnNumber += 1;
        }
      }
    }

    const nextVersion = Number(stored.version) + 1;
    const { data: updated, error: updateStateError } = await admin.from("okey_game_states")
      .update({ state, version: nextVersion, updated_at: new Date().toISOString() })
      .eq("session_id", sessionId).eq("version", stored.version).select("version").maybeSingle();
    if (updateStateError || !updated) return json({ error: "Game changed concurrently; refresh the table" }, 409);
    await admin.from("game_sessions").update(state.phase === "finished"
      ? { status: "finished", finished_at: new Date().toISOString(), state_version: nextVersion }
      : { state_version: nextVersion }).eq("id", sessionId);
    return json({ state: publicView(state, userId) });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Unexpected server error" }, 500);
  }
});
