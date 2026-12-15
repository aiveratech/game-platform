import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  Bell, ChevronRight, CircleHelp, Crown, Gamepad2, LogOut, Menu,
  Search, ShieldCheck, Sparkles, Users, X, UserRound, LockKeyhole
} from "lucide-react";
import { supabase, supabaseConfigured } from "./lib/supabase";

type Game = {
  id: string;
  name: string;
  description: string;
  players: string;
  category: "Masa Oyunları" | "Kart Oyunları" | "Zekâ Oyunları";
  symbol: string;
  status: "Yakında" | "Hazırlanıyor";
};

type Profile = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
};

type PlatformRole = "guest" | "player" | "moderator" | "admin" | "super_admin";
type AuthMode = "login" | "signup" | "reset" | "update";
type ManagedProfile = { id: string; username: string; display_name: string | null; roles: PlatformRole[] };
type ReportRow = { id: string; reporter_id: string; reported_user_id: string | null; category: string; details: string | null; status: string; created_at: string };
type OwnReportRow = { id: string; category: string; details: string | null; status: string; created_at: string; resolved_at: string | null };
type FriendshipRow = { requester_id: string; addressee_id: string; status: string; created_at: string };
type FriendView = FriendshipRow & { id: string; other_id: string; username: string; display_name: string | null };
type FriendSearchTarget = { id: string; username: string; display_name: string | null };
type DirectMessage = { id: string; sender_id: string; recipient_id: string; body: string; created_at: string; read_at: string | null };
type MessageSummary = { lastMessage: string; lastAt: string; unreadCount: number };
type LobbyRoom = { room_id: string; game_code: string; game_name: string; room_name: string; is_private: boolean; created_by: string; session_id: string; session_status: string; player_count: number; max_players: number };
type MyGameSession = { session_id: string; room_id: string; room_name: string; game_code: string; game_name: string; session_status: string; created_by: string; player_count: number; max_players: number; my_seat: number; state_version: number };
type RoomInvite = { id: string; room_id: string; inviter_id: string; status: string; created_at: string };
type OkeyTile = { id: string; color: string; number: number; kind: "normal" | "fake" };
type OkeyView = { phase: string; winnerId?: string | null; players: { userId: string; seat: number; username: string; tileCount: number }[]; hand: OkeyTile[]; wallCount: number; discardTop: OkeyTile | null; discardCount: number; indicator: OkeyTile; joker: { color: string; number: number }; currentSeat: number; isMyTurn: boolean; needsDiscard: boolean; turnNumber: number; startedAt: string };
type OkeyMeldType = "pair" | "run" | "set";
type OkeyMeld = { id: string; type: OkeyMeldType; tileIds: string[] };

function sortOkeyHand(hand: OkeyTile[], sort: "color" | "number"): OkeyTile[] {
  return [...hand].sort((a, b) => sort === "color"
    ? a.color.localeCompare(b.color) || a.number - b.number
    : a.number - b.number || a.color.localeCompare(b.color));
}

function reconcileOkeyHandOrder(hand: OkeyTile[], sort: "color" | "number", previous: string[]): string[] {
  const sortedIds = sortOkeyHand(hand, sort).map(tile => tile.id);
  const available = new Set(sortedIds);
  const preserved = previous.filter((id, index) => available.has(id) && previous.indexOf(id) === index);
  return [...preserved, ...sortedIds.filter(id => !preserved.includes(id))];
}

function moveOkeyTileRelative(ids: string[], movingId: string, targetId: string, after: boolean): string[] {
  if (movingId === targetId || !ids.includes(movingId) || !ids.includes(targetId)) return ids;
  const next = ids.filter(id => id !== movingId);
  const targetIndex = next.indexOf(targetId);
  next.splice(targetIndex + (after ? 1 : 0), 0, movingId);
  return next;
}

function moveOkeyMeldRelative(ids: string[], meldTileIds: string[], direction: -1 | 1): string[] {
  const members = new Set(meldTileIds);
  const orderedMembers = ids.filter(id => members.has(id));
  if (!orderedMembers.length) return ids;
  const first = ids.indexOf(orderedMembers[0]);
  const last = ids.lastIndexOf(orderedMembers[orderedMembers.length - 1]);
  const neighbor = direction < 0 ? ids[first - 1] : ids[last + 1];
  if (!neighbor) return ids;
  const next = ids.filter(id => !members.has(id));
  const neighborIndex = next.indexOf(neighbor);
  next.splice(neighborIndex + (direction > 0 ? 1 : 0), 0, ...orderedMembers);
  return next;
}

function moveOkeyMeldToTarget(ids: string[], movingIds: string[], targetIds: string[], after: boolean): string[] {
  const moving = new Set(movingIds);
  const target = new Set(targetIds);
  if (!moving.size || [...moving].some(id => target.has(id))) return ids;
  const orderedMoving = ids.filter(id => moving.has(id));
  const remaining = ids.filter(id => !moving.has(id));
  const targetIndexes = remaining.map((id, index) => target.has(id) ? index : -1).filter(index => index >= 0);
  if (!targetIndexes.length) return ids;
  const insertionIndex = after ? Math.max(...targetIndexes) + 1 : Math.min(...targetIndexes);
  remaining.splice(insertionIndex, 0, ...orderedMoving);
  return remaining;
}

function moveOkeyTileInMelds(melds: OkeyMeld[], movingId: string, targetId: string, after: boolean): OkeyMeld[] {
  const targetMeld = melds.find(meld => meld.tileIds.includes(targetId));
  return melds.map(meld => {
    const tileIds = meld.tileIds.filter(id => id !== movingId);
    if (targetMeld?.id === meld.id) {
      const targetIndex = tileIds.indexOf(targetId);
      tileIds.splice(targetIndex + (after ? 1 : 0), 0, movingId);
    }
    return { ...meld, tileIds };
  }).filter(meld => meld.tileIds.length > 0);
}

function isOkeyMeldValid(tiles: OkeyTile[], type: OkeyMeldType, joker: { color: string; number: number }): boolean {
  if (type === "pair" && tiles.length !== 2) return false;
  if (type === "run" && (tiles.length < 3 || tiles.length > 13)) return false;
  if (type === "set" && (tiles.length < 3 || tiles.length > 4)) return false;
  // Only a normal tile matching the current okey face is wild.
  // A fake okey represents the current okey face and must match it normally.
  const isWild = (tile: OkeyTile) =>
    tile.kind === "normal" && tile.color === joker.color && tile.number === joker.number;
  const wild = tiles.filter(isWild).length;
  const fixed = tiles.filter(tile => !isWild(tile)).map(tile =>
    tile.kind === "fake" ? joker : { color: tile.color, number: tile.number },
  );
  if (type === "pair") {
    return wild > 0 || (fixed.length === 2 && fixed[0].color === fixed[1].color && fixed[0].number === fixed[1].number);
  }
  if (type === "set") {
    if (fixed.length && fixed.some(tile => tile.number !== fixed[0].number)) return false;
    if (new Set(fixed.map(tile => tile.color)).size !== fixed.length) return false;
    return true;
  }
  if (fixed.length && fixed.some(tile => tile.color !== fixed[0].color)) return false;
  const numbers = fixed.map(tile => tile.number).sort((a,b) => a-b);
  if (new Set(numbers).size !== numbers.length) return false;
  if (numbers.length < 2) return true;
  const span = numbers[numbers.length - 1] - numbers[0] + 1;
  return span <= tiles.length && numbers.length + wild >= span;
}

type AuditRow = { id: number; actor_id: string | null; action: string; target_type: string; target_id: string | null; metadata: Record<string, unknown>; created_at: string };

const games: Game[] = [
  { id: "okey", name: "Okey", description: "Klasik dört kişilik masa keyfi.", players: "2–4 oyuncu", category: "Masa Oyunları", symbol: "🀄", status: "Hazırlanıyor" },
  { id: "101", name: "101 Okey", description: "Seri ve çift açma heyecanı.", players: "2–4 oyuncu", category: "Masa Oyunları", symbol: "🎴", status: "Yakında" },
  { id: "batak", name: "Batak", description: "Eşli veya bireysel kart mücadelesi.", players: "4 oyuncu", category: "Kart Oyunları", symbol: "♠", status: "Yakında" },
  { id: "tavla", name: "Tavla", description: "Strateji ve şans aynı masada.", players: "2 oyuncu", category: "Masa Oyunları", symbol: "🎲", status: "Yakında" },
  { id: "pisti", name: "Pişti", description: "Hızlı, eğlenceli kart oyunu.", players: "2–4 oyuncu", category: "Kart Oyunları", symbol: "🂡", status: "Yakında" },
  { id: "chess", name: "Satranç", description: "Hamlelerini planla, rakibini geç.", players: "2 oyuncu", category: "Zekâ Oyunları", symbol: "♟", status: "Yakında" },
];

const filters = ["Tümü", "Masa Oyunları", "Kart Oyunları", "Zekâ Oyunları"] as const;
const tileColorLabels: Record<string, string> = { red: "KIRMIZI", blue: "MAVİ", black: "SİYAH", yellow: "SARI", special: "SAHTE OKEY" };

const roleLabels: Record<PlatformRole, string> = {
  guest: "Misafir",
  player: "Oyuncu",
  moderator: "Moderatör",
  admin: "Admin",
  super_admin: "Super Admin",
};

export default function App() {
  const [filter, setFilter] = useState<(typeof filters)[number]>("Tümü");
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [role, setRole] = useState<PlatformRole>("guest");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [profileEditing, setProfileEditing] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileNotice, setProfileNotice] = useState("");
  const [roleSearch, setRoleSearch] = useState("");
  const [roleResults, setRoleResults] = useState<ManagedProfile[]>([]);
  const [roleSelection, setRoleSelection] = useState<"player" | "moderator" | "admin" | "super_admin">("moderator");
  const [roleBusy, setRoleBusy] = useState(false);
  const [roleMessage, setRoleMessage] = useState("");
  const [roleError, setRoleError] = useState("");
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState("");
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [ownReports, setOwnReports] = useState<OwnReportRow[]>([]);
  const [ownReportsError, setOwnReportsError] = useState("");
  const [friendSearch, setFriendSearch] = useState("");
  const [friendSearchResults, setFriendSearchResults] = useState<FriendSearchTarget[]>([]);
  const [friendships, setFriendships] = useState<FriendView[]>([]);
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendMessage, setFriendMessage] = useState("");
  const [friendError, setFriendError] = useState("");
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<DirectMessage[]>([]);
  const [messageDraft, setMessageDraft] = useState("");
  const [messageBusy, setMessageBusy] = useState(false);
  const [messageError, setMessageError] = useState("");
  const [messageSummaries, setMessageSummaries] = useState<Record<string, MessageSummary>>({});
  const [lobbyRooms, setLobbyRooms] = useState<LobbyRoom[]>([]);
  const [myGameSessions, setMyGameSessions] = useState<MyGameSession[]>([]);
  const [roomInvites, setRoomInvites] = useState<RoomInvite[]>([]);
  const [roomName, setRoomName] = useState("");
  const [roomGame, setRoomGame] = useState("okey");
  const [roomPrivate, setRoomPrivate] = useState(false);
  const [roomBusy, setRoomBusy] = useState(false);
  const [roomError, setRoomError] = useState("");
  const [roomNotice, setRoomNotice] = useState("");
  const [activeOkeySession, setActiveOkeySession] = useState<string | null>(null);
  const [okeyView, setOkeyView] = useState<OkeyView | null>(null);
  const [selectedOkeyTileId, setSelectedOkeyTileId] = useState<string | null>(null);
  const [okeyHandSort, setOkeyHandSort] = useState<"color" | "number">("color");
  const [okeyHandOrder, setOkeyHandOrder] = useState<string[]>([]);
  const [draggingOkeyTileId, setDraggingOkeyTileId] = useState<string | null>(null);
  const [dragOverOkeyTileId, setDragOverOkeyTileId] = useState<string | null>(null);
  const [dragOverOkeyMeldId, setDragOverOkeyMeldId] = useState<string | null>(null);
  const [draggingOkeyMeldId, setDraggingOkeyMeldId] = useState<string | null>(null);
  const okeyDragOriginRef = useRef<{ x: number; y: number } | null>(null);
  const [okeyDragOffset, setOkeyDragOffset] = useState<{ x: number; y: number } | null>(null);
  const suppressOkeyClickRef = useRef(false);
  const [selectedOkeyTileIds, setSelectedOkeyTileIds] = useState<string[]>([]);
  const [okeyMelds, setOkeyMelds] = useState<OkeyMeld[]>([]);
  const [okeyBusy, setOkeyBusy] = useState(false);
  const [okeyError, setOkeyError] = useState("");
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [reportCategory, setReportCategory] = useState("Uygunsuz davranış");
  const [reportDetails, setReportDetails] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportNotice, setReportNotice] = useState("");
  const [reportError, setReportError] = useState("");

  const visibleGames = useMemo(
    () => games.filter((game) =>
      (filter === "Tümü" || game.category === filter) &&
      game.name.toLocaleLowerCase("tr").includes(query.toLocaleLowerCase("tr"))
    ),
    [filter, query],
  );

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    client.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = client.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === "PASSWORD_RECOVERY") {
        setAuthMode("update");
        setAuthOpen(true);
        setAuthError("");
        setAuthNotice("");
      }
      if (!nextSession) {
        setProfile(null);
        setRole("guest");
        setProfileEditing(false);
      }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user.id) return;
    const client = supabase;
    let active = true;
    const loadAccount = async () => {
      const [profileResult, roleResult] = await Promise.all([
        client.from("profiles").select("id,username,display_name,avatar_url,bio").eq("id", session.user.id).maybeSingle(),
        client.from("user_roles").select("role").eq("user_id", session.user.id),
      ]);
      if (!active) return;
      if (profileResult.data) {
        setProfile(profileResult.data as Profile);
        setUsername(profileResult.data.username);
        setDisplayName(profileResult.data.display_name ?? "");
      }
      if (roleResult.data?.length) {
        const priority: PlatformRole[] = ["super_admin", "admin", "moderator", "player", "guest"];
        const assigned = roleResult.data.map((item) => item.role as PlatformRole);
        setRole(priority.find((item) => assigned.includes(item)) ?? "guest");
      }
      if (profileResult.error) setProfileError("Profil bilgileri alınamadı. Lütfen yeniden deneyin.");
    };
    void loadAccount();
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    if (!supabase || !session?.user.id) { setOwnReports([]); return; }
    let active = true;
    supabase.from("reports").select("id,category,details,status,created_at,resolved_at")
      .eq("reporter_id", session.user.id).order("created_at", { ascending: false }).limit(20)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setOwnReportsError("Bildirim geçmişi yüklenemedi.");
        else { setOwnReportsError(""); setOwnReports((data ?? []) as OwnReportRow[]); }
      });
    return () => { active = false; };
  }, [session]);

  const loadLobby = async () => {
    if (!supabase || !session?.user.id) { setLobbyRooms([]); setRoomInvites([]); return; }
    const [roomsResult, invitesResult] = await Promise.all([
      supabase.rpc("list_lobby_rooms"),
      supabase.from("room_invites").select("id,room_id,inviter_id,status,created_at").eq("invitee_id", session.user.id).eq("status", "pending").order("created_at", { ascending: false }),
    ]);
    if (roomsResult.error) setRoomError("Oda listesi yüklenemedi: " + roomsResult.error.message); else setLobbyRooms((roomsResult.data ?? []) as LobbyRoom[]);
    if (invitesResult.error) setRoomError("Oda davetleri yüklenemedi."); else setRoomInvites((invitesResult.data ?? []) as RoomInvite[]);
  };

  const loadMyGameSessions = async () => {
    if (!supabase || !session?.user.id) { setMyGameSessions([]); return; }
    const { data, error } = await supabase.rpc("list_my_game_sessions");
    if (error) setRoomError("Devam eden masalar yüklenemedi: " + error.message);
    else {
      const rows = (data ?? []) as MyGameSession[];
      setMyGameSessions(rows);
      if (!activeOkeySession && rows.length) void loadOkeyState(rows[0].session_id);
    }
  };

  const createRoom = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!supabase || !session) return;
    setRoomBusy(true); setRoomError(""); setRoomNotice("");
    const { error } = await supabase.rpc("create_game_room", { _game_code: roomGame, _name: roomName.trim(), _is_private: roomPrivate });
    if (error) setRoomError(error.message); else { setRoomName(""); setRoomNotice("Oyun odan oluşturuldu."); await loadLobby(); }
    setRoomBusy(false);
  };

  const joinRoom = async (roomId: string, inviteId?: string) => {
    if (!supabase) return; setRoomBusy(true); setRoomError(""); setRoomNotice("");
    const { data, error } = await supabase.rpc("join_game_room", { _room_id: roomId, ...(inviteId ? { _invite_id: inviteId } : {}) });
    if (error) setRoomError(error.message); else { setRoomNotice("Odaya katıldın."); setActiveOkeySession(data); await loadOkeyState(data); }
    await loadLobby(); setRoomBusy(false);
  };

  const loadOkeyState = async (sessionId: string) => {
    if (!supabase) return; setOkeyBusy(true); setOkeyError("");
    const { data, error } = await supabase.functions.invoke("okey-game", { body: { sessionId, action: "state" } });
    if (data?.error === "Game has not started" || data?.error === "Okey requires exactly four active players") { setActiveOkeySession(sessionId); setOkeyView(null); setOkeyError(""); }
    else if (error || data?.error) setOkeyError(data?.error ?? error?.message ?? "Oyun durumu alınamadı.");
    else { setActiveOkeySession(sessionId); setOkeyView(data.state as OkeyView); }
    setOkeyBusy(false);
  };

  const runOkeyAction = async (action: "start" | "draw" | "discard", extra: Record<string, string> = {}) => {
    if (!supabase || !activeOkeySession) return; setOkeyBusy(true); setOkeyError("");
    const { data, error } = await supabase.functions.invoke("okey-game", { body: { sessionId: activeOkeySession, action, ...extra } });
    if (error || data?.error) setOkeyError(data?.error ?? error?.message ?? "Hamle gerçekleştirilemedi.");
    else setOkeyView(data.state as OkeyView);
    setOkeyBusy(false);
  };
  const inviteFriendToRoom = async (roomId: string, friendId: string) => {
    if (!supabase || !friendId) return; setRoomBusy(true); setRoomError(""); setRoomNotice("");
    const { error } = await supabase.rpc("invite_friend_to_room", { _room_id: roomId, _invitee_id: friendId });
    if (error) setRoomError(error.message); else setRoomNotice("Arkadaşına oda daveti gönderildi.");
    await loadLobby(); setRoomBusy(false);
  };
  const loadFriendships = async () => {
    if (!supabase || !session?.user.id) return;
    const { data, error } = await supabase.from("friendships").select("requester_id,addressee_id,status,created_at").or(`requester_id.eq.${session.user.id},addressee_id.eq.${session.user.id}`).order("created_at", { ascending: false }).limit(100);
    if (error) { setFriendError("Arkadaş listesi yüklenemedi: " + error.message); return; }
    const rows = (data ?? []) as FriendshipRow[];
    const ids = [...new Set(rows.map((row) => row.requester_id === session.user.id ? row.addressee_id : row.requester_id))];
    if (!ids.length) { setFriendships([]); return; }
    const { data: profiles, error: profileError } = await supabase.from("profiles").select("id,username,display_name").in("id", ids);
    if (profileError) { setFriendError("Kullanıcı bilgileri yüklenemedi."); return; }
    setFriendships(rows.map((row) => {
      const other_id = row.requester_id === session.user.id ? row.addressee_id : row.requester_id;
      const p = (profiles ?? []).find((item) => item.id === other_id);
      return { ...row, id: other_id, other_id, username: p?.username ?? "kullanıcı", display_name: p?.display_name ?? null };
    }));
  };

  useEffect(() => { if (session?.user.id) void loadFriendships(); else setFriendships([]); }, [session]);

  useEffect(() => { if (session?.user.id) { void loadLobby(); void loadMyGameSessions(); } else { setLobbyRooms([]); setRoomInvites([]); setMyGameSessions([]); setActiveOkeySession(null); setOkeyView(null); } }, [session]);

  useEffect(() => {
    if (!supabase || !session?.user.id || !activeOkeySession) return;
    const client = supabase;
    const channel = client.channel("okey-session-" + activeOkeySession)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "game_sessions", filter: "id=eq." + activeOkeySession }, () => {
        void loadOkeyState(activeOkeySession);
        void loadMyGameSessions();
      })
      .subscribe();
    // Poll as a fallback: bot turns must progress even if realtime events are missed.
    const pollId = window.setInterval(() => {
      void loadOkeyState(activeOkeySession);
    }, 2500);
    return () => {
      window.clearInterval(pollId);
      void client.removeChannel(channel);
    };
  }, [session?.user.id, activeOkeySession]);

  const searchFriends = async () => {
    if (!supabase || !session) return;
    const term = friendSearch.trim().replace(/^@/, "").toLowerCase();
    if (term.length < 3) { setFriendError("En az 3 karakterlik kullanıcı adı gir."); return; }
    setFriendBusy(true); setFriendError(""); setFriendMessage("");
    const { data, error } = await supabase.from("profiles").select("id,username,display_name").ilike("username", `%${term}%`).neq("id", session.user.id).limit(10);
    if (error) setFriendError("Kullanıcı araması başarısız: " + error.message);
    else setFriendSearchResults(data ?? []);
    setFriendBusy(false);
  };

  const runFriendAction = async (action: "request_friend" | "respond_friend_request" | "cancel_friend_request", target: FriendView | FriendSearchTarget, accept?: boolean) => {
    if (!supabase || !session) return;
    setFriendBusy(true); setFriendError(""); setFriendMessage("");
    let error = null;
    if (action === "request_friend") ({ error } = await supabase.rpc("request_friend", { _addressee_id: target.id }));
    if (action === "respond_friend_request") ({ error } = await supabase.rpc("respond_friend_request", { _requester_id: (target as FriendView).requester_id, _accept: Boolean(accept) }));
    if (action === "cancel_friend_request") ({ error } = await supabase.rpc("cancel_friend_request", { _addressee_id: target.id }));
    if (error) setFriendError(error.message);
    else { setFriendMessage("İşlem tamamlandı."); await loadFriendships(); }
    setFriendBusy(false);
  };

  const loadChatMessages = async (friendId: string) => {
    if (!supabase || !session?.user.id) return;
    const me = session.user.id;
    const filter = "and(sender_id.eq." + me + ",recipient_id.eq." + friendId + "),and(sender_id.eq." + friendId + ",recipient_id.eq." + me + ")";
    const { data, error } = await supabase.from("messages").select("id,sender_id,recipient_id,body,created_at,read_at").or(filter).order("created_at", { ascending: true }).limit(100);
    if (error) { setMessageError("Mesajlar yüklenemedi: " + error.message); return; }
    setChatMessages((data ?? []) as DirectMessage[]);
    const unreadIds = (data ?? []).filter((item) => item.recipient_id === me && !item.read_at).map((item) => item.id);
    if (unreadIds.length) {
      const readAt = new Date().toISOString();
      const { error: readError } = await supabase.from("messages").update({ read_at: readAt }).in("id", unreadIds);
      if (readError) setMessageError("Okundu bilgisi güncellenemedi.");
      else setChatMessages((current) => current.map((item) => unreadIds.includes(item.id) ? { ...item, read_at: readAt } : item));
    }
  };

  const loadMessageSummaries = async () => {
    if (!supabase || !session?.user.id) return;
    const me = session.user.id;
    const { data, error } = await supabase.from("messages").select("sender_id,recipient_id,body,created_at,read_at").or("sender_id.eq." + me + ",recipient_id.eq." + me).order("created_at", { ascending: false }).limit(500);
    if (error) { setMessageError("Konuşma listesi yüklenemedi."); return; }
    const next: Record<string, MessageSummary> = {};
    for (const message of data ?? []) {
      const otherId = message.sender_id === me ? message.recipient_id : message.sender_id;
      if (!next[otherId]) next[otherId] = { lastMessage: message.body, lastAt: message.created_at, unreadCount: 0 };
      if (message.recipient_id === me && !message.read_at) next[otherId].unreadCount += 1;
    }
    setMessageSummaries(next);
  };
  const sendDirectMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = messageDraft.trim();
    if (!supabase || !session || !activeChat || !body || body.length > 2000) return;
    setMessageBusy(true); setMessageError("");
    const { error } = await supabase.from("messages").insert({ sender_id: session.user.id, recipient_id: activeChat, body });
    if (error) setMessageError(error.message);
    else { setMessageDraft(""); await loadChatMessages(activeChat); }
    setMessageBusy(false);
  };
  useEffect(() => {
    if (!supabase || !session?.user.id) { setMessageSummaries({}); return; }
    const client = supabase;
    void loadMessageSummaries();
    const channel = client.channel("direct-messages-" + session.user.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, (payload) => {
        const row = (payload.new && "sender_id" in payload.new ? payload.new : payload.old) as Partial<DirectMessage>;
        if (row.sender_id !== session.user.id && row.recipient_id !== session.user.id) return;
        void loadMessageSummaries();
        if (activeChat && (row.sender_id === activeChat || row.recipient_id === activeChat)) void loadChatMessages(activeChat);
      })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [session, activeChat]);
  const openAuth = (mode: AuthMode = "login") => {
    setAuthMode(mode);
    setAuthError("");
    setAuthNotice("");
    setAuthOpen(true);
  };

  const handleAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase) return;
    setAuthLoading(true);
    setAuthError("");
    setAuthNotice("");
    try {
      if (authMode === "signup") {
        if (!/^[a-z0-9_]{3,24}$/.test(username.trim().toLowerCase())) {
          setAuthError("Kullanıcı adı 3–24 karakter olmalı; yalnızca küçük harf, rakam ve alt çizgi kullanılabilir.");
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { username: username.trim().toLowerCase(), display_name: displayName.trim() } },
        });
        if (error) throw error;
        if (data.session) {
          setAuthNotice("Hesabın oluşturuldu. Hoş geldin!");
          setAuthOpen(false);
        } else {
          setAuthNotice("Kayıt alındı. E-posta adresine gönderilen doğrulama bağlantısını açarak hesabını etkinleştir.");
        }
      } else if (authMode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        setAuthOpen(false);
      } else if (authMode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).toString(),
        });
        if (error) throw error;
        setAuthNotice("Şifre yenileme bağlantısı e-posta adresine gönderildiyse kısa süre içinde ulaşacaktır.");
      } else {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setAuthNotice("Şifren başarıyla güncellendi.");
        setAuthOpen(false);
      }
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "İşlem tamamlanamadı. Lütfen tekrar deneyin.");
    } finally {
      setAuthLoading(false);
    }
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || !session) return;
    setProfileSaving(true);
    setProfileError("");
    setProfileNotice("");
    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
      setProfileError("Kullanıcı adı 3–24 karakter olmalı; küçük harf, rakam ve alt çizgi kullanılabilir.");
      setProfileSaving(false);
      return;
    }
    const { data, error } = await supabase.from("profiles")
      .update({ username: cleanUsername, display_name: displayName.trim() || null, updated_at: new Date().toISOString() })
      .eq("id", session.user.id)
      .select("id,username,display_name,avatar_url,bio")
      .single();
    if (error) {
      setProfileError(error.code === "23505" ? "Bu kullanıcı adı başka bir hesap tarafından kullanılıyor." : error.message);
    } else {
      setProfile(data as Profile);
      setProfileEditing(false);
      setProfileNotice("Profilin güncellendi.");
    }
    setProfileSaving(false);
  };

  const submitReport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || !session) return;
    const details = reportDetails.trim();
    if (details.length < 10) { setReportError("Lütfen en az 10 karakterlik açıklama yaz."); return; }
    setReportSubmitting(true); setReportError(""); setReportNotice("");
    const { error } = await supabase.from("reports").insert({ reporter_id: session.user.id, category: reportCategory, details });
    if (error) setReportError("Şikâyet gönderilemedi: " + error.message);
    else { setReportDetails(""); setReportNotice("Şikâyetin alındı. Moderasyon ekibi tarafından incelenecek."); }
    setReportSubmitting(false);
  };

  const searchRoleTargets = async () => {
    if (!supabase || role !== "super_admin") return;
    const term = roleSearch.trim().replace(/^@/, "");
    if (term.length < 3) {
      setRoleError("En az 3 karakterlik kullanıcı adı gir.");
      setRoleResults([]);
      return;
    }
    setRoleBusy(true);
    setRoleError("");
    setRoleMessage("");
    const { data, error } = await supabase.from("profiles")
      .select("id,username,display_name")
      .ilike("username", `%${term}%`)
      .limit(10);
    if (error) {
      setRoleError("Kullanıcılar aranamadı: " + error.message);
      setRoleBusy(false);
      return;
    }
    const profiles = data ?? [];
    const ids = profiles.map((item) => item.id);
    const { data: assignments, error: roleLoadError } = ids.length
      ? await supabase.from("user_roles").select("user_id,role").in("user_id", ids)
      : { data: [], error: null };
    if (roleLoadError) {
      setRoleError("Rol bilgileri alınamadı: " + roleLoadError.message);
    } else {
      setRoleResults(profiles.map((item) => ({
        ...item,
        roles: (assignments ?? []).filter((entry) => entry.user_id === item.id).map((entry) => entry.role as PlatformRole),
      })));
      if (!profiles.length) setRoleMessage("Bu kullanıcı adına uygun hesap bulunamadı.");
    }
    setRoleBusy(false);
  };

  const changeManagedRole = async (target: ManagedProfile, enabled: boolean) => {
    if (!supabase || role !== "super_admin") return;
    setRoleBusy(true);
    setRoleError("");
    setRoleMessage("");
    const { error } = await supabase.rpc("set_user_role", {
      _target_user_id: target.id,
      _role: roleSelection,
      _enabled: enabled,
    });
    if (error) {
      setRoleError(error.message.includes("last super administrator")
        ? "Son Super Admin kaldırılamaz."
        : error.message.includes("Only super administrators")
          ? "Bu işlem için Super Admin yetkisi gerekir."
          : "Rol güncellenemedi: " + error.message);
    } else {
      setRoleMessage(`${target.username} hesabı için ${roleLabels[roleSelection]} ${enabled ? "tanımlandı" : "kaldırıldı"}.`);
      await searchRoleTargets();
      if (target.id === session?.user.id) {
        const { data: refreshed } = await supabase.from("user_roles").select("role").eq("user_id", target.id);
        const assigned = (refreshed ?? []).map((item) => item.role as PlatformRole);
        const priority: PlatformRole[] = ["super_admin", "admin", "moderator", "player", "guest"];
        setRole(priority.find((item) => assigned.includes(item)) ?? "guest");
      }
    }
    setRoleBusy(false);
  };

  const loadStaffData = async () => {
    if (!supabase || !["moderator", "admin", "super_admin"].includes(role)) return;
    setStaffLoading(true); setStaffError("");
    const reportRequest = supabase.from("reports").select("id,reporter_id,reported_user_id,category,details,status,created_at").order("created_at", { ascending: false }).limit(50);
    const auditRequest = role === "admin" || role === "super_admin" ? supabase.from("audit_logs").select("id,actor_id,action,target_type,target_id,metadata,created_at").order("created_at", { ascending: false }).limit(50) : Promise.resolve({ data: [], error: null });
    const [reportResult, auditResult] = await Promise.all([reportRequest, auditRequest]);
    if (reportResult.error) setStaffError("Şikâyetler yüklenemedi: " + reportResult.error.message); else setReports((reportResult.data ?? []) as ReportRow[]);
    if (auditResult.error) setStaffError("Denetim kayıtları yüklenemedi: " + auditResult.error.message); else setAuditRows((auditResult.data ?? []) as AuditRow[]);
    setStaffLoading(false);
  };

  const updateReportStatus = async (reportId: string, status: "reviewing" | "resolved" | "dismissed") => {
    if (!supabase || !["moderator", "admin", "super_admin"].includes(role)) return;
    setStaffLoading(true); setStaffError("");
    const { error } = await supabase.from("reports").update({ status, resolved_at: status === "resolved" || status === "dismissed" ? new Date().toISOString() : null }).eq("id", reportId);
    if (error) setStaffError("Şikâyet durumu güncellenemedi: " + error.message);
    await loadStaffData(); setStaffLoading(false);
  };
  useEffect(() => {
    if (profileEditing && ["moderator", "admin", "super_admin"].includes(role)) void loadStaffData();
  }, [profileEditing, role]);


  useEffect(() => {
    if (!okeyView) {
      setOkeyHandOrder([]);
      setOkeyMelds([]);
      setSelectedOkeyTileIds([]);
      setSelectedOkeyTileId(null);
      return;
    }
    const handIds = new Set(okeyView.hand.map(tile => tile.id));
    setOkeyHandOrder(current => {
      const next = reconcileOkeyHandOrder(okeyView.hand, okeyHandSort, current);
      return current.length === next.length && current.every((id, index) => id === next[index]) ? current : next;
    });
    setOkeyMelds(current => {
      const next = current.map(meld => ({ ...meld, tileIds: meld.tileIds.filter(id => handIds.has(id)) }))
        .filter(meld => meld.tileIds.length > 0);
      return next.length === current.length && next.every((meld, index) =>
        meld.id === current[index].id && meld.tileIds.length === current[index].tileIds.length &&
        meld.tileIds.every((id, tileIndex) => id === current[index].tileIds[tileIndex])
      ) ? current : next;
    });
    setSelectedOkeyTileIds(current => current.filter(id => handIds.has(id)));
    setSelectedOkeyTileId(current => current && handIds.has(current) ? current : null);
  }, [okeyView?.hand, okeyHandSort]);

  const signOut = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) setProfileError(error.message);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Ana sayfa">
          <span className="brand-mark"><Gamepad2 size={23} /></span>
          <span>GAME<span className="brand-accent">VERSE</span><small>OYUNUN BULUŞMA NOKTASI</small></span>
        </a>
        <nav className={menuOpen ? "nav-links open" : "nav-links"}>
          <a href="#games" onClick={() => setMenuOpen(false)}>Oyunlar</a>
          <a href="#community" onClick={() => setMenuOpen(false)}>Topluluk</a>
          <a href="#about" onClick={() => setMenuOpen(false)}>Hakkımızda</a>
        </nav>
        <div className="top-actions">
          <span className="role-chip">{roleLabels[role]}</span>
          <button className="icon-button" aria-label="Bildirimler" title="Bildirimler" disabled><Bell size={18} /></button>
          {session ? (
            <button className="login-button" onClick={() => setProfileEditing(!profileEditing)}>
              <UserRound size={15} /> Hesabım
            </button>
          ) : (
            <button className="login-button" onClick={() => openAuth("login")}>Giriş yap</button>
          )}
          <button className="mobile-menu" onClick={() => setMenuOpen(!menuOpen)} aria-label="Menüyü aç/kapat">
            {menuOpen ? <X /> : <Menu />}
          </button>
        </div>
      </header>

      {!supabaseConfigured && (
        <div className="config-notice">
          <LockKeyhole size={17} /> Üyelik sistemini etkinleştirmek için <code>apps/web/.env</code> dosyasına Supabase proje URL'si ve publishable key eklenmelidir.
        </div>
      )}

      {profileEditing && session && (
        <section className="account-panel">
          <div className="account-heading">
            <div><span className="eyebrow">HESAP MERKEZİ</span><h2>Profilin</h2><p>{session.user.email}</p></div>
            <button className="icon-button" onClick={() => setProfileEditing(false)} aria-label="Profili kapat"><X size={18} /></button>
          </div>
          {profile ? (
            <form className="profile-form" onSubmit={saveProfile}>
              <label>Kullanıcı adı<input value={username} onChange={(e) => setUsername(e.target.value)} minLength={3} maxLength={24} required /></label>
              <label>Görünen ad<input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={40} /></label>
              {profileError && <p className="form-error">{profileError}</p>}
              {profileNotice && <p className="form-success">{profileNotice}</p>}
              <div className="profile-actions"><button className="primary-cta compact" type="submit" disabled={profileSaving}>{profileSaving ? "Kaydediliyor..." : "Değişiklikleri kaydet"}</button><button className="text-action" type="button" onClick={() => void signOut()}><LogOut size={15} /> Çıkış yap</button></div>
            </form>
          ) : <p className="muted">Profil bilgileri yükleniyor...</p>}
          <section className="report-form-section">
            <div className="role-manager-heading"><span className="eyebrow">TOPLULUK GÜVENLİĞİ</span><h3>Şikâyet ve destek bildirimi</h3><p>Uygunsuz davranışları veya platform sorunlarını ekibe bildir.</p></div>
            <form className="report-form" onSubmit={submitReport}>
              <label>Konu<select value={reportCategory} onChange={(e) => setReportCategory(e.target.value)}><option>Uygunsuz davranış</option><option>Hile veya oyun suistimali</option><option>Rahatsız etme veya taciz</option><option>Teknik sorun</option><option>Hesap güvenliği</option><option>Diğer</option></select></label>
              <label>Açıklama<textarea value={reportDetails} onChange={(e) => setReportDetails(e.target.value)} minLength={10} maxLength={2000} rows={4} placeholder="Sorunu ve varsa ilgili kullanıcı adını açıklayın..." required /></label>
              {reportError && <p className="form-error" role="alert">{reportError}</p>}
              {reportNotice && <p className="form-success" role="status">{reportNotice}</p>}
              <button className="primary-cta compact" type="submit" disabled={reportSubmitting}>{reportSubmitting ? "Gönderiliyor..." : "Bildirimi gönder"}</button>
            </form>
          </section>
          <section className="friends-panel">
            <div className="role-manager-heading"><span className="eyebrow">TOPLULUK</span><h3>Arkadaşlar</h3><p>Kullanıcı adıyla oyuncu bul, istek gönder ve gelen istekleri yönet.</p></div>
            <div className="role-search-row"><input value={friendSearch} onChange={(e) => setFriendSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void searchFriends(); } }} placeholder="Kullanıcı adı ara..." /><button className="primary-cta compact" type="button" onClick={() => void searchFriends()} disabled={friendBusy}>{friendBusy ? "Aranıyor..." : "Ara"}</button></div>
            {friendError && <p className="form-error" role="alert">{friendError}</p>}{friendMessage && <p className="form-success" role="status">{friendMessage}</p>}
            {friendSearchResults.map((target) => <div className="friend-row" key={target.id}><div><strong>@{target.username}</strong><small>{target.display_name || "Oyuncu"}</small></div><button type="button" disabled={friendBusy} onClick={() => void runFriendAction("request_friend", target)}>Arkadaş ekle</button></div>)}
            <div className="friend-list-heading">Arkadaşlık istekleri ve bağlantılar</div>
            {friendships.length === 0 ? <p className="muted">Henüz arkadaşlık bağlantın yok.</p> : friendships.map((item) => <div className="friend-row" key={item.requester_id + item.addressee_id}><div><strong>@{item.username}</strong><small>{item.status === "accepted" ? "Arkadaş" : item.status === "pending" && item.addressee_id === session?.user.id ? "Gelen istek" : item.status === "pending" ? "Gönderilen istek" : item.status === "declined" ? "Reddedildi" : "Engellendi"}</small></div>{item.status === "accepted" && messageSummaries[item.other_id] && <small className="friend-last-message">{messageSummaries[item.other_id].lastMessage.slice(0, 64)} · {new Date(messageSummaries[item.other_id].lastAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</small>}
              {item.status === "pending" && item.addressee_id === session?.user.id ? <div className="friend-actions"><button type="button" disabled={friendBusy} onClick={() => void runFriendAction("respond_friend_request", item, true)}>Kabul et</button><button type="button" disabled={friendBusy} onClick={() => void runFriendAction("respond_friend_request", item, false)}>Reddet</button></div> : item.status === "pending" ? <button type="button" disabled={friendBusy} onClick={() => void runFriendAction("cancel_friend_request", { id: item.addressee_id, username: item.username, display_name: item.display_name })}>İsteği iptal et</button> : null}
               {item.status === "accepted" && <button type="button" className="friend-chat-button" onClick={() => { setActiveChat(item.other_id); setMessageError(""); void loadChatMessages(item.other_id); }}>{messageSummaries[item.other_id]?.unreadCount ? <span className="unread-count">{messageSummaries[item.other_id].unreadCount > 99 ? "99+" : messageSummaries[item.other_id].unreadCount}</span> : null}Mesajlaş</button>}
            </div>)}
            {activeChat && friendships.some((item) => item.other_id === activeChat && item.status === "accepted") && <section className="direct-chat">
<div className="chat-heading"><div className="friend-list-heading">Özel mesajlaşma</div><button type="button" className="chat-close" onClick={() => setActiveChat(null)}>Kapat</button></div>
<div className="chat-messages" aria-live="polite">
{chatMessages.length === 0 ? <p className="muted">Henüz mesaj yok. İlk mesajı sen gönder.</p> : chatMessages.map((message) => <article className={message.sender_id === session?.user.id ? "chat-message mine" : "chat-message"} key={message.id}><p>{message.body}</p><small>{new Date(message.created_at).toLocaleString("tr-TR")}{message.sender_id === session?.user.id && message.read_at ? " · Okundu" : ""}</small></article>)}
</div>
{messageError && <p className="form-error" role="alert">{messageError}</p>}
<form className="chat-compose" onSubmit={sendDirectMessage}><textarea value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} maxLength={2000} rows={2} placeholder="Mesajını yaz..." required /><button className="primary-cta compact" type="submit" disabled={messageBusy || !messageDraft.trim()}>{messageBusy ? "Gönderiliyor..." : "Gönder"}</button></form>
</section>}
<button className="friend-refresh" type="button" onClick={() => void loadFriendships()} disabled={friendBusy}>Listeyi yenile</button>
          </section>
          <section className="own-reports">
            <div className="role-manager-heading"><span className="eyebrow">BİLDİRİM TAKİBİ</span><h3>Gönderdiğim bildirimler</h3><p>Şikâyetlerinin inceleme durumunu buradan takip edebilirsin.</p></div>
            {ownReportsError && <p className="form-error" role="alert">{ownReportsError}</p>}
            {ownReports.length === 0 ? <p className="muted">Henüz gönderilmiş bir bildirimin yok.</p> : ownReports.map((item) => <article className="own-report-row" key={item.id}><div><strong>{item.category}</strong><span className={"report-status status-" + item.status}>{item.status === "open" ? "Alındı" : item.status === "reviewing" ? "İnceleniyor" : item.status === "resolved" ? "Sonuçlandı" : "Kapatıldı"}</span></div><p>{item.details || "Açıklama yok."}</p><small>{new Date(item.created_at).toLocaleString("tr-TR")}</small></article>)}
          </section>
          {role === "super_admin" && (
            <div className="role-manager">
              <div className="role-manager-heading"><span className="eyebrow">YETKİ YÖNETİMİ</span><h3>Platform rolleri</h3><p>Rol atama ve kaldırma işlemleri kayıt altına alınır.</p></div>
              <div className="role-search-row">
                <input value={roleSearch} onChange={(e) => setRoleSearch(e.target.value)} placeholder="Kullanıcı adı ara..." onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void searchRoleTargets(); } }} />
                <button className="primary-cta compact" type="button" onClick={() => void searchRoleTargets()} disabled={roleBusy}>{roleBusy ? "Aranıyor..." : "Ara"}</button>
              </div>
              <label className="role-select-label">Atanacak rol
                <select value={roleSelection} onChange={(e) => setRoleSelection(e.target.value as typeof roleSelection)}>
                  <option value="player">Oyuncu</option><option value="moderator">Moderatör</option><option value="admin">Admin</option><option value="super_admin">Super Admin</option>
                </select>
              </label>
              {roleError && <p className="form-error" role="alert">{roleError}</p>}
              {roleMessage && <p className="form-success" role="status">{roleMessage}</p>}
              <div className="role-results">
                {roleResults.map((target) => <div className="role-result" key={target.id}>
                  <div><strong>@{target.username}</strong><span>{target.display_name || "Görünen ad yok"}</span><small>{target.roles.length ? target.roles.map((item) => roleLabels[item]).join(" · ") : "Rol ataması yok"}</small></div>
                  <div className="role-result-actions">
                    <button type="button" disabled={roleBusy || target.roles.includes(roleSelection)} onClick={() => void changeManagedRole(target, true)}>Ata</button>
                    <button type="button" disabled={roleBusy || !target.roles.includes(roleSelection)} onClick={() => void changeManagedRole(target, false)}>Kaldır</button>
                  </div>
                </div>)}
              </div>
              <p className="role-manager-footnote">Misafir rolü otomatik tanımlanır. Son Super Admin yetkisi kaldırılamaz.</p>
            </div>
          )}
          {["moderator", "admin", "super_admin"].includes(role) && (
            <section className="staff-console">
              <div className="role-manager-heading"><span className="eyebrow">GÜVENLİK VE DENETİM</span><h3>{role === "moderator" ? "Moderatör çalışma alanı" : "Yönetim çalışma alanı"}</h3><p>{role === "moderator" ? "Topluluk şikâyetlerini incele ve sonuçlandır." : "Şikâyetleri ve platform denetim kayıtlarını takip et."}</p></div>
              <div className="staff-toolbar"><strong>Şikâyetler ({reports.length})</strong><button type="button" onClick={() => void loadStaffData()} disabled={staffLoading}>{staffLoading ? "Yükleniyor..." : "Yenile"}</button></div>
              {staffError && <p className="form-error" role="alert">{staffError}</p>}
              {reports.length === 0 ? <p className="muted">Henüz görüntülenecek şikâyet bulunmuyor.</p> : reports.map((report) => (
                <article className="staff-report" key={report.id}><div className="staff-report-top"><strong>{report.category}</strong><span>{report.status}</span></div><p>{report.details || "Açıklama eklenmemiş."}</p><small>Bildiren: {report.reporter_id.slice(0, 8)} · {new Date(report.created_at).toLocaleString("tr-TR")}</small>
                  <div className="staff-report-actions"><button type="button" disabled={staffLoading || report.status === "reviewing"} onClick={() => void updateReportStatus(report.id, "reviewing")}>İncelemede</button><button type="button" disabled={staffLoading || report.status === "resolved"} onClick={() => void updateReportStatus(report.id, "resolved")}>Çözüldü</button><button type="button" disabled={staffLoading || report.status === "dismissed"} onClick={() => void updateReportStatus(report.id, "dismissed")}>Reddet</button></div>
                </article>
              ))}
              {(role === "admin" || role === "super_admin") && <div className="staff-audit"><div className="staff-toolbar"><strong>Denetim kayıtları ({auditRows.length})</strong></div>
                {auditRows.length === 0 ? <p className="muted">Henüz denetim kaydı bulunmuyor.</p> : auditRows.map((entry) => <div className="staff-audit-row" key={entry.id}><strong>{entry.action}</strong><span>{entry.target_type}{entry.target_id ? " · " + entry.target_id : ""}</span><small>{new Date(entry.created_at).toLocaleString("tr-TR")}</small></div>)}
              </div>}
            </section>
          )}
        </section>
      )}

      <main>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow"><Sparkles size={14} /> YENİ NESİL SOSYAL OYUN PLATFORMU</div>
            <h1>Oyun senin.<br /><span>Masa senin.</span></h1>
            <p>Sevdiğin oyunlarda yerini al, arkadaşlarınla buluş ve rekabetin keyfini çıkar.</p>
            <a className="primary-cta" href="#games">Oyunları keşfet <ChevronRight size={18} /></a>
            <div className="hero-trust"><ShieldCheck size={16} /> Güvenli oyun deneyimi için tasarlanıyor</div>
          </div>
          <div className="hero-art" aria-label="Oyun kartları illüstrasyonu">
            <div className="orbit orbit-one" /><div className="orbit orbit-two" />
            <div className="floating-card card-one">🀄<small>OKEY</small></div>
            <div className="floating-card card-two">♠<small>BATAK</small></div>
            <div className="floating-card card-three">♟<small>SATRANÇ</small></div>
            <div className="hero-center"><Gamepad2 size={66} /><span>OYUN<br />ZAMANI</span></div>
            <div className="spark spark-a">✦</div><div className="spark spark-b">✧</div>
          </div>
        </section>

        <section className="stats-strip" id="community">
          <div><Users /><strong>Birlikte oyna</strong><span>Arkadaşlarınla aynı masada</span></div>
          <div><Crown /><strong>Rekabet et</strong><span>Ligler ve başarımlar yolda</span></div>
          <div><ShieldCheck /><strong>Adil oyun</strong><span>Sunucu doğrulamalı oyun kuralları</span></div>
        </section>

        {session && activeOkeySession && <section className="okey-table-section" aria-label="Okey oyun masası">
          <div className="okey-topbar">
            <div><div className="eyebrow">GAMEVERSE · CANLI OYUN</div><h2>Okey masası</h2><p>Hamleler güvenli oyun sunucusunda doğrulanır.</p></div>
            <button type="button" className="okey-refresh" onClick={() => void loadOkeyState(activeOkeySession)} disabled={okeyBusy}>↻ <span>Yenile</span></button>
          </div>
          {okeyError && <p className="form-error" role="alert">{okeyError}</p>}
          {!okeyView ? <div className="okey-lobby-board">
            <div className="okey-waiting-copy"><span className="okey-live-dot" /> MASA HAZIRLANIYOR</div>
            <h3>Dört kişilik masa</h3>
            <p>Tek başına oyna: masaya üç yapay zekâ rakip katılacak.</p>
            <div className="okey-empty-seats">{[1,2,3,4].map((seat) => <div className="okey-empty-seat" key={seat}><span>＋</span><small>{seat}. KOLTUK</small></div>)}</div>
            {lobbyRooms.some((room) => room.session_id === activeOkeySession && room.created_by === session.user.id) && <button className="okey-primary-action" type="button" onClick={() => void runOkeyAction("start")} disabled={okeyBusy}>Botlarla oyna <span>→</span></button>}
          </div> : <>
            <div className="okey-game-meta">
              <span><i className="okey-live-dot" /> {okeyView.phase === "finished" ? "OYUN TAMAMLANDI" : "CANLI OYUN"}</span>
              <span>EL #{okeyView.turnNumber}</span><span>{okeyView.wallCount} taş destede</span>
            </div>
            <div className="okey-board">
              {okeyView.players.map((p) => <div className={`okey-player okey-player-${p.seat} ${okeyView.phase !== "finished" && p.seat === okeyView.currentSeat ? "is-current" : ""}`} key={p.userId}>
                <div className="okey-avatar">{p.username.slice(0,1).toLocaleUpperCase("tr-TR")}</div>
                <div className="okey-player-copy"><strong>{p.username}</strong><small>{(p as any).isBot ? (okeyView.phase !== "finished" && p.seat === okeyView.currentSeat ? "DÜŞÜNÜYOR" : "YAPAY ZEKÂ") : p.seat === okeyView.currentSeat ? "HAMLE SIRASI" : `${p.tileCount} TAŞ`}</small></div>
                <span className="okey-player-count">{p.tileCount}</span>
              </div>)}
              <div className="okey-board-center">
                <div className="okey-center-label">GÖSTERGE</div>
                <div className="okey-center-tiles">
                  <div className={`okey-mini-tile tile-${okeyView.indicator.color}`}><strong>{okeyView.indicator.number}</strong><small>{tileColorLabels[okeyView.indicator.color] ?? ""}</small></div>
                  <div className={`okey-mini-tile tile-${okeyView.joker.color}`}><strong>{okeyView.joker.number}</strong><small>OKEY</small></div>
                </div>
                <div className="okey-discard-pile"><span>SON ATILAN</span><strong className={okeyView.discardTop ? `tile-${okeyView.discardTop.color}` : ""}>{okeyView.discardTop ? (okeyView.discardTop.kind === "fake" ? "★" : okeyView.discardTop.number) : "—"}</strong><small>{okeyView.discardTop ? (okeyView.discardTop.kind === "fake" ? "Sahte Okey" : tileColorLabels[okeyView.discardTop.color] ?? "") : "Taş bekleniyor"}</small></div>
              </div>
            </div>
            <div className={`okey-turn-banner ${okeyView.phase === "finished" ? "is-finished" : ""}`}>{okeyView.phase === "finished" ? <><span className="okey-turn-pulse is-muted" /> EL TAMAMLANDI <small>{okeyView.winnerId ? `${okeyView.players.find((p) => p.userId === okeyView.winnerId)?.username ?? "Oyuncu"} kazandı.` : "Deste tükendi. El berabere bitti."}</small></> : okeyView.isMyTurn ? <><span className="okey-turn-pulse" /> SIRA SENDE <small>{okeyView.needsDiscard ? "Bir taş seçerek at." : "Desteden veya yerden taş çek."}</small></> : <> <span className="okey-turn-pulse is-muted" /> {okeyView.players.find((p) => p.seat === okeyView.currentSeat)?.username ?? "Oyuncu"} oynuyor <small>Hamle sırası bekleniyor</small></>}</div>
            <div className="okey-action-row">
              <button className="okey-primary-action" type="button" disabled={okeyBusy || !okeyView.isMyTurn || okeyView.needsDiscard} onClick={() => void runOkeyAction("draw", { source: "wall" })}>Desteden taş çek</button>
              <button className="okey-secondary-action" type="button" disabled={okeyBusy || !okeyView.isMyTurn || okeyView.needsDiscard || !okeyView.discardTop} onClick={() => void runOkeyAction("draw", { source: "discard" })}>Yerden taşı al</button>
            </div>
            <div className="okey-hand-panel"><div className="okey-hand-heading"><div><span>OYUNCU ALANI</span><strong>Taşların <small>{okeyView.hand.length} / 15</small></strong></div><small>{!okeyView.isMyTurn ? "Sıra sende değil" : okeyView.needsDiscard ? "Bir taş seç, ardından at" : "Önce taş çekmelisin"}</small></div>
              <div className="okey-hand-tools">
                <div className="okey-sort-controls" aria-label="Taşları sırala">
                  <button type="button" className={okeyHandSort === "color" ? "active" : ""} onClick={() => { setOkeyHandSort("color"); setOkeyHandOrder([]); }}>Renge göre</button>
                  <button type="button" className={okeyHandSort === "number" ? "active" : ""} onClick={() => { setOkeyHandSort("number"); setOkeyHandOrder([]); }}>Sayıya göre</button>
                </div>
                <div className="okey-meld-controls" aria-label="Per ve çift düzenleme">
                  <span>{selectedOkeyTileIds.length} taş seçili</span>
                  <button type="button" disabled={!okeyView || !isOkeyMeldValid(okeyView.hand.filter(t => selectedOkeyTileIds.includes(t.id)), "pair", okeyView.joker)} onClick={() => { if (!okeyView) return; const tiles = okeyView.hand.filter(t => selectedOkeyTileIds.includes(t.id)); if (!isOkeyMeldValid(tiles, "pair", okeyView.joker)) return; setOkeyMelds(current => [...current.map(meld => ({ ...meld, tileIds: meld.tileIds.filter(id => !tiles.some(tile => tile.id === id)) })).filter(meld => meld.tileIds.length > 0), { id: crypto.randomUUID(), type: "pair", tileIds: tiles.map(t => t.id) }]); setSelectedOkeyTileIds([]); }}>Çift yap</button>
                  <button type="button" disabled={!okeyView || !isOkeyMeldValid(okeyView.hand.filter(t => selectedOkeyTileIds.includes(t.id)), "run", okeyView.joker)} onClick={() => { if (!okeyView) return; const tiles = okeyView.hand.filter(t => selectedOkeyTileIds.includes(t.id)); if (!isOkeyMeldValid(tiles, "run", okeyView.joker)) return; setOkeyMelds(current => [...current.map(meld => ({ ...meld, tileIds: meld.tileIds.filter(id => !tiles.some(tile => tile.id === id)) })).filter(meld => meld.tileIds.length > 0), { id: crypto.randomUUID(), type: "run", tileIds: tiles.map(t => t.id) }]); setSelectedOkeyTileIds([]); }}>Seri yap</button>
                  <button type="button" disabled={!okeyView || !isOkeyMeldValid(okeyView.hand.filter(t => selectedOkeyTileIds.includes(t.id)), "set", okeyView.joker)} onClick={() => { if (!okeyView) return; const tiles = okeyView.hand.filter(t => selectedOkeyTileIds.includes(t.id)); if (!isOkeyMeldValid(tiles, "set", okeyView.joker)) return; setOkeyMelds(current => [...current.map(meld => ({ ...meld, tileIds: meld.tileIds.filter(id => !tiles.some(tile => tile.id === id)) })).filter(meld => meld.tileIds.length > 0), { id: crypto.randomUUID(), type: "set", tileIds: tiles.map(t => t.id) }]); setSelectedOkeyTileIds([]); }}>Per yap</button>
                  <button type="button" disabled={!selectedOkeyTileIds.length} onClick={() => { const ids = selectedOkeyTileIds; setOkeyMelds(current => current.filter(m => !m.tileIds.some(id => ids.includes(id)))); setSelectedOkeyTileIds([]); }}>Grubu çöz</button>
                </div>
                <div className="okey-manual-controls" aria-label="Seçili taşı elle taşı">
                  <button type="button" disabled={!selectedOkeyTileId} onClick={() => setOkeyHandOrder((current) => { const base = [...okeyView.hand].sort((x,y) => okeyHandSort === "color" ? x.color.localeCompare(y.color) || x.number-y.number : x.number-y.number || x.color.localeCompare(y.color)); const ids = current.length === base.length ? [...current] : base.map(tile => tile.id); const at = ids.indexOf(selectedOkeyTileId!); if (at > 0) [ids[at-1], ids[at]] = [ids[at], ids[at-1]]; return ids; })}>← Sola taşı</button>
                  <button type="button" disabled={!selectedOkeyTileId} onClick={() => setOkeyHandOrder((current) => { const base = [...okeyView.hand].sort((x,y) => okeyHandSort === "color" ? x.color.localeCompare(y.color) || x.number-y.number : x.number-y.number || x.color.localeCompare(y.color)); const ids = current.length === base.length ? [...current] : base.map(tile => tile.id); const at = ids.indexOf(selectedOkeyTileId!); if (at >= 0 && at < ids.length-1) [ids[at], ids[at+1]] = [ids[at+1], ids[at]]; return ids; })}>Sağa taşı →</button>
                </div>
                <button type="button" className="okey-discard-selected" disabled={okeyBusy || !okeyView.isMyTurn || !okeyView.needsDiscard || !selectedOkeyTileId} onClick={() => { const tileId = selectedOkeyTileId; if (tileId) { setSelectedOkeyTileId(null); void runOkeyAction("discard", { tileId }); } }}>Seçili taşı at</button>
              </div>
              {okeyMelds.length > 0 && <div className="okey-meld-list">{okeyMelds.map(meld => <div className={`okey-meld-group ${dragOverOkeyMeldId === meld.id ? "is-drop-target" : ""} ${draggingOkeyMeldId === meld.id ? "is-dragging" : ""}`} key={meld.id} data-okey-meld-id={meld.id} style={draggingOkeyMeldId === meld.id && okeyDragOffset ? { transform: `translate3d(${okeyDragOffset.x}px, ${okeyDragOffset.y}px, 0)`, zIndex: 20, position: "relative" } : undefined}><strong className="okey-meld-drag-handle" title="Grubun tamamını sürükle" onPointerDown={(event) => { setDraggingOkeyMeldId(meld.id); okeyDragOriginRef.current = { x: event.clientX, y: event.clientY }; setOkeyDragOffset({ x: 0, y: 0 }); setDragOverOkeyMeldId(null); event.currentTarget.setPointerCapture?.(event.pointerId); }} onPointerMove={(event) => { if (draggingOkeyMeldId !== meld.id) return; const origin = okeyDragOriginRef.current; if (origin) setOkeyDragOffset({ x: event.clientX-origin.x, y: event.clientY-origin.y }); const hit = document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>("[data-okey-meld-id]"); setDragOverOkeyMeldId(hit?.dataset.okeyMeldId ?? null); }} onPointerUp={(event) => { if (draggingOkeyMeldId !== meld.id) return; const origin = okeyDragOriginRef.current; const moved = !!origin && Math.hypot(event.clientX-origin.x,event.clientY-origin.y)>6; if (moved) { const hit = document.elementFromPoint(event.clientX,event.clientY); const targetTile = hit?.closest<HTMLElement>("[data-okey-tile-id]"); const targetGroup = hit?.closest<HTMLElement>("[data-okey-meld-id]"); const targetTileId = targetTile?.dataset.okeyTileId; const targetGroupId = targetGroup?.dataset.okeyMeldId; const targetMeld = okeyMelds.find(item => item.id === (targetGroupId && targetGroupId !== meld.id ? targetGroupId : targetTileId ? okeyMelds.find(group => group.tileIds.includes(targetTileId))?.id : null)); const targetIds = targetMeld?.tileIds ?? (targetTileId ? [targetTileId] : []); if (targetIds.length) { const rect = targetTile?.getBoundingClientRect() ?? targetGroup?.getBoundingClientRect(); const after = rect ? event.clientX > rect.left + rect.width/2 : false; setOkeyHandOrder(current => moveOkeyMeldToTarget(reconcileOkeyHandOrder(okeyView.hand, okeyHandSort, current), meld.tileIds, targetIds, after)); } } setDraggingOkeyMeldId(null); setDragOverOkeyMeldId(null); setOkeyDragOffset(null); okeyDragOriginRef.current=null; }} onPointerCancel={() => { setDraggingOkeyMeldId(null); setDragOverOkeyMeldId(null); setOkeyDragOffset(null); okeyDragOriginRef.current=null; }}><span className="okey-meld-type">{meld.type === "pair" ? "ÇİFT" : meld.type === "run" ? "SERİ" : "PER"}</span><span className="okey-meld-tiles">{meld.tileIds.map(id => { const tile = okeyView.hand.find(t => t.id === id); return tile ? `${tile.kind === "fake" ? "★" : tile.number} ${tile.kind === "fake" ? "JOKER" : tileColorLabels[tile.color] ?? tile.color}` : ""; }).filter(Boolean).join(" · ")}</span></strong><button type="button" aria-label="Grubu sola taşı" title="Grubu sola taşı" onClick={() => setOkeyHandOrder(current => moveOkeyMeldRelative(reconcileOkeyHandOrder(okeyView.hand, okeyHandSort, current), meld.tileIds, -1))}>←</button><button type="button" aria-label="Grubu sağa taşı" title="Grubu sağa taşı" onClick={() => setOkeyHandOrder(current => moveOkeyMeldRelative(reconcileOkeyHandOrder(okeyView.hand, okeyHandSort, current), meld.tileIds, 1))}>→</button><button type="button" aria-label="Grubu çöz" onClick={() => setOkeyMelds(current => current.filter(item => item.id !== meld.id))}>×</button></div>)}</div>}
              <div className="okey-tiles">{(() => { const sorted = sortOkeyHand(okeyView.hand, okeyHandSort); const ids = reconcileOkeyHandOrder(okeyView.hand, okeyHandSort, okeyHandOrder); const byId = new Map(sorted.map(tile => [tile.id, tile])); const handTiles = ids.map(id => byId.get(id)!).filter(Boolean); const emittedMelds = new Set<string>(); const emittedTiles = new Set<string>(); const rackTiles: typeof handTiles = []; for (const tile of handTiles) { const meld = okeyMelds.find(item => item.tileIds.includes(tile.id)); if (!meld) { rackTiles.push(tile); continue; } if (emittedMelds.has(meld.id)) continue; emittedMelds.add(meld.id); for (const id of meld.tileIds) { const member = byId.get(id); if (member && !emittedTiles.has(id)) { rackTiles.push(member); emittedTiles.add(id); } } } return rackTiles; })().map((tile) => <button type="button" key={tile.id} disabled={okeyBusy} aria-pressed={selectedOkeyTileId === tile.id} className={`okey-tile tile-${tile.color} ${selectedOkeyTileIds.includes(tile.id) || selectedOkeyTileId === tile.id ? "is-selected" : ""} ${dragOverOkeyTileId === tile.id && draggingOkeyTileId !== tile.id ? "is-drop-target" : ""} ${draggingOkeyTileId === tile.id ? "is-dragging" : ""} ${okeyMelds.some(meld => meld.tileIds.includes(tile.id)) ? "is-melded" : ""} ${okeyMelds.some(meld => meld.tileIds[0] === tile.id) ? "is-meld-start" : ""}`} onClick={() => { if (suppressOkeyClickRef.current) { suppressOkeyClickRef.current = false; return; } setSelectedOkeyTileId(tile.id); setSelectedOkeyTileIds(current => current.includes(tile.id) ? current.filter(id => id !== tile.id) : [...current, tile.id]); }} data-okey-tile-id={tile.id} onPointerDown={(event) => { suppressOkeyClickRef.current = false; okeyDragOriginRef.current = { x: event.clientX, y: event.clientY }; setOkeyDragOffset({ x: 0, y: 0 }); setDraggingOkeyTileId(tile.id); setDragOverOkeyTileId(null); setDragOverOkeyMeldId(null); event.currentTarget.setPointerCapture?.(event.pointerId); }} onPointerMove={(event) => { if (!draggingOkeyTileId) return; const origin = okeyDragOriginRef.current; if (origin) setOkeyDragOffset({ x: event.clientX - origin.x, y: event.clientY - origin.y }); const target = document.elementFromPoint(event.clientX, event.clientY); const tileHit = target?.closest<HTMLElement>("[data-okey-tile-id]"); const meldHit = target?.closest<HTMLElement>("[data-okey-meld-id]"); setDragOverOkeyTileId(tileHit?.dataset.okeyTileId ?? null); setDragOverOkeyMeldId(meldHit?.dataset.okeyMeldId ?? null); }} onPointerUp={(event) => {
                  const dragOrigin = okeyDragOriginRef.current;
                  const didMove = !!dragOrigin && Math.hypot(event.clientX - dragOrigin.x, event.clientY - dragOrigin.y) > 6;
                  if (didMove) suppressOkeyClickRef.current = true;
                  if (draggingOkeyTileId) {
                    const target = document.elementFromPoint(event.clientX, event.clientY);
                    const meldHit = target?.closest<HTMLElement>("[data-okey-meld-id]");
                    const tileHit = target?.closest<HTMLElement>("[data-okey-tile-id]");
                    const hitTileId = tileHit?.dataset.okeyTileId;
                    const targetId = hitTileId && hitTileId !== draggingOkeyTileId ? hitTileId : dragOverOkeyTileId;
                    const targetMeldId = meldHit?.dataset.okeyMeldId ?? dragOverOkeyMeldId;
                    const baseOrder = reconcileOkeyHandOrder(okeyView.hand, okeyHandSort, okeyHandOrder);
                    if (targetId && targetId !== draggingOkeyTileId) {
                      suppressOkeyClickRef.current = true;
                      const rect = tileHit?.getBoundingClientRect();
                      const insertAfter = rect ? event.clientX > rect.left + rect.width / 2 : false;
                      setOkeyHandOrder(moveOkeyTileRelative(baseOrder, draggingOkeyTileId, targetId, insertAfter));
                      setOkeyMelds(current => moveOkeyTileInMelds(current, draggingOkeyTileId, targetId, insertAfter));
                      setSelectedOkeyTileId(draggingOkeyTileId);
                    } else if (targetMeldId) {
                      const targetMeld = okeyMelds.find(meld => meld.id === targetMeldId);
                      if (targetMeld && !targetMeld.tileIds.includes(draggingOkeyTileId)) {
                        suppressOkeyClickRef.current = true;
                        const lastTileId = targetMeld.tileIds[targetMeld.tileIds.length - 1];
                        if (lastTileId) setOkeyHandOrder(moveOkeyTileRelative(baseOrder, draggingOkeyTileId, lastTileId, true));
                        setOkeyMelds(current => current.map(meld => ({
                          ...meld,
                          tileIds: meld.id === targetMeldId
                            ? [...meld.tileIds.filter(id => id !== draggingOkeyTileId), draggingOkeyTileId]
                            : meld.tileIds.filter(id => id !== draggingOkeyTileId),
                        })).filter(meld => meld.tileIds.length > 0));
                        setSelectedOkeyTileId(draggingOkeyTileId);
                      }
                    } else if (target?.closest(".okey-tiles")) {
                      const lastTileId = baseOrder.filter(id => id !== draggingOkeyTileId).at(-1);
                      if (lastTileId) setOkeyHandOrder(moveOkeyTileRelative(baseOrder, draggingOkeyTileId, lastTileId, true));
                      setOkeyMelds(current => current.map(meld => ({
                        ...meld,
                        tileIds: meld.tileIds.filter(id => id !== draggingOkeyTileId),
                      })).filter(meld => meld.tileIds.length > 0));
                      setSelectedOkeyTileId(draggingOkeyTileId);
                    }
                  }
                  setDraggingOkeyTileId(null);
                  setDragOverOkeyTileId(null);
                  setDragOverOkeyMeldId(null);
                  setOkeyDragOffset(null);
                  okeyDragOriginRef.current = null;
                }} onPointerCancel={() => { setDraggingOkeyTileId(null); setDragOverOkeyTileId(null); setDragOverOkeyMeldId(null); setOkeyDragOffset(null); okeyDragOriginRef.current = null; suppressOkeyClickRef.current = false; }} style={draggingOkeyTileId === tile.id && okeyDragOffset ? { transform: `translate3d(${okeyDragOffset.x}px, ${okeyDragOffset.y}px, 0) scale(1.04)`, zIndex: 10, position: "relative" } : undefined}><strong>{tile.kind === "fake" ? okeyView.joker.number : tile.number}</strong><small>{tile.kind === "fake" ? "SAHTE OKEY" : tileColorLabels[tile.color] ?? ""}</small></button>)}</div>
            </div>
            {okeyView.winnerId && <div className="okey-winner">🏆 {okeyView.players.find((p) => p.userId === okeyView.winnerId)?.username ?? "Oyuncu"} oyunu kazandı!</div>}
          </>}
        </section>}
        {session && <section className="lobby-section" id="lobby">
          <div className="section-heading"><div><div className="eyebrow">OYUN LOBİSİ</div><h2>Oda oluştur, arkadaşlarını çağır</h2><p>Herkese açık masalara katıl veya özel odanı arkadaşlarınla paylaş.</p></div><button className="friend-refresh" type="button" onClick={() => void loadLobby()} disabled={roomBusy}>Lobiyi yenile</button></div>
          {myGameSessions.length > 0 && <div className="room-invites"><strong>Devam eden / bekleyen masaların</strong>{myGameSessions.map((item) => <div className="room-row" key={item.session_id}><div><strong>{item.room_name}</strong><small>{item.game_name} · {item.player_count}/{item.max_players} oyuncu · {item.session_status === "active" ? "Oyun sürüyor" : "Oyuncu bekleniyor"} · {item.my_seat}. koltuk</small></div><button type="button" disabled={okeyBusy} onClick={() => void loadOkeyState(item.session_id)}>Masaya dön</button></div>)}</div>}
          <form className="room-create-form" onSubmit={createRoom}>
            <label>Oyun<select value={roomGame} onChange={(event) => setRoomGame(event.target.value)}>{games.map((game) => <option key={game.id} value={game.id === "101" ? "okey_101" : game.id}>{game.name}</option>)}</select></label>
            <label>Oda adı<input value={roomName} onChange={(event) => setRoomName(event.target.value)} minLength={2} maxLength={60} placeholder="Örn. Akşam Okey Masası" required /></label>
            <label className="room-private-toggle"><input type="checkbox" checked={roomPrivate} onChange={(event) => setRoomPrivate(event.target.checked)} /> Özel oda</label>
            <button className="primary-cta compact" type="submit" disabled={roomBusy || !roomName.trim()}>{roomBusy ? "İşleniyor..." : "Oda oluştur"}</button>
          </form>
          {roomError && <p className="form-error" role="alert">{roomError}</p>}{roomNotice && <p className="form-success" role="status">{roomNotice}</p>}
          {roomInvites.length > 0 && <div className="room-invites"><strong>Gelen oda davetleri</strong>{roomInvites.map((invite) => <div className="room-row" key={invite.id}><span>Özel oda daveti · {new Date(invite.created_at).toLocaleString("tr-TR")}</span><button type="button" disabled={roomBusy} onClick={() => void joinRoom(invite.room_id, invite.id)}>Kabul et ve katıl</button></div>)}</div>}
          <div className="lobby-room-list"><strong>Açık odalar</strong>
            {lobbyRooms.length === 0 ? <p className="muted">Şu anda katılabileceğin açık oda yok. Oda oluşturmak için oyunun yönetim tarafından etkinleştirilmiş olması gerekir.</p> : lobbyRooms.map((room) => <article className="room-row" key={room.room_id}><div><strong>{room.room_name}</strong><small>{room.game_name} · {room.player_count}/{room.max_players} oyuncu · {room.is_private ? "Özel" : "Herkese açık"}</small></div><div className="room-row-actions">{room.created_by === session.user.id && <button type="button" disabled={roomBusy} onClick={() => void loadOkeyState(room.session_id)}>Masayı aç</button>}{room.created_by === session.user.id && friendships.filter((friend) => friend.status === "accepted").length > 0 && <select aria-label="Davet edilecek arkadaş" defaultValue="" onChange={(event) => { if (event.target.value) void inviteFriendToRoom(room.room_id, event.target.value); }}><option value="">Arkadaş davet et</option>{friendships.filter((friend) => friend.status === "accepted").map((friend) => <option key={friend.other_id} value={friend.other_id}>@{friend.username}</option>)}</select>}{!room.is_private && <button type="button" disabled={roomBusy || room.player_count >= room.max_players} onClick={() => void joinRoom(room.room_id)}>Katıl</button>}</div></article>) }
          </div>
        </section>}
        <section className="games-section" id="games">
          <div className="section-heading">
            <div><div className="eyebrow">OYUN MERKEZİ</div><h2>Sana uygun masayı seç</h2><p>İlk oyunlarımız hazırlanıyor. Yeni masalar sırayla açılacak.</p></div>
            <label className="search-box"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Oyun ara..." /></label>
          </div>
          <div className="filter-row">
            {filters.map((item) => <button key={item} className={filter === item ? "filter active" : "filter"} onClick={() => setFilter(item)}>{item}</button>)}
          </div>
          <div className="game-grid">
            {visibleGames.map((game) => <article className="game-card" key={game.id}>
              <div className={"game-art game-" + game.id}><span>{game.symbol}</span><small>{game.category}</small></div>
              <div className="game-info"><div className="game-title-row"><h3>{game.name}</h3><span className="coming-pill">{game.status}</span></div>
                <p>{game.description}</p><div className="game-card-footer"><span><Users size={14} /> {game.players}</span><button disabled aria-label={game.name + " yakında"}>Yakında <ChevronRight size={15} /></button></div>
              </div>
            </article>)}
          </div>
          {visibleGames.length === 0 && <div className="empty-state">Aramana uygun oyun bulunamadı.</div>}
        </section>

        <section className="community-banner" id="about">
          <div className="community-icon"><Users size={30} /></div>
          <div><div className="eyebrow">TOPLULUĞUN PARÇASI OL</div><h2>Güzel oyun, güzel arkadaşlıkla başlar.</h2><p>Profil, arkadaşlık, sohbet ve turnuva özellikleri geliştirme planımızda.</p></div>
          <div className="banner-note"><CircleHelp size={17} /> Yeni özellikler sırayla açılacak.</div>
        </section>
      </main>

      <footer><a className="brand footer-brand" href={import.meta.env.BASE_URL}><span className="brand-mark"><Gamepad2 size={20} /></span><span>GAME<span className="brand-accent">VERSE</span><small>OYUNUN BULUŞMA NOKTASI</small></span></a><span>© 2026 · Geliştirme aşamasında</span><span>Adil oyun · Güvenli topluluk · Birlikte eğlence</span></footer>

      {authOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAuthOpen(false); }}>
          <section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
            <div className="auth-modal-head">
              <div className="brand-mark"><Gamepad2 size={22} /></div>
              <button className="icon-button" onClick={() => setAuthOpen(false)} aria-label="Pencereyi kapat"><X size={18} /></button>
            </div>
            <span className="eyebrow">GAMEVERSE HESAP MERKEZİ</span>
            <h2 id="auth-title">{authMode === "signup" ? "Aramıza katıl" : authMode === "reset" || authMode === "update" ? "Şifreni yenile" : "Tekrar hoş geldin"}</h2>
            <p className="auth-subtitle">{authMode === "signup" ? "Hesabını oluştur, oyun topluluğuna katıl." : authMode === "reset" ? "E-posta adresine şifre yenileme bağlantısı gönderelim." : authMode === "update" ? "Yeni şifreni belirle ve hesabına devam et." : "Oyunlarına ve hesabına kaldığın yerden devam et."}</p>
            <form className="auth-form" onSubmit={handleAuth}>
              {authMode === "signup" && <>
                <label>Kullanıcı adı<input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="ornek_oyuncu" autoComplete="username" minLength={3} maxLength={24} required /></label>
                <label>Görünen ad<input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Adın (isteğe bağlı)" maxLength={40} /></label>
              </>}
              {authMode !== "update" && <label>E-posta<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ornek@eposta.com" autoComplete="email" required /></label>}
              {authMode !== "reset" && <label>Şifre<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="En az 8 karakter" autoComplete={authMode === "signup" ? "new-password" : "current-password"} minLength={8} required /></label>}
              {authError && <p className="form-error" role="alert">{authError}</p>}
              {authNotice && <p className="form-success" role="status">{authNotice}</p>}
              <button className="primary-cta auth-submit" type="submit" disabled={authLoading || !supabaseConfigured}>{authLoading ? "Lütfen bekle..." : authMode === "signup" ? "Hesap oluştur" : authMode === "reset" ? "Yenileme bağlantısı gönder" : authMode === "update" ? "Yeni şifreyi kaydet" : "Giriş yap"}</button>
            </form>
            <div className="auth-switch">
              {authMode === "login" ? <><button onClick={() => { setAuthMode("reset"); setAuthError(""); setAuthNotice(""); }}>Şifremi unuttum</button><span>Hesabın yok mu?</span><button onClick={() => { setAuthMode("signup"); setAuthError(""); setAuthNotice(""); }}>Kayıt ol</button></> :
                <button onClick={() => { setAuthMode("login"); setAuthError(""); setAuthNotice(""); }}>Giriş ekranına dön</button>}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
