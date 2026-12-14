# Multiplayer Game Platform

A mobile-first social multiplayer games platform. Working codename: **GAMEVERSE**.

## Product decisions
- Web + Android
- Multi-game platform; Okey is the first playable game
- Modern premium interface: navy, electric blue and white
- Turkish-first, localization-ready
- Zero-cost development target; production hosting and store publication may incur costs

## Architecture
- Web: React + TypeScript + Vite (PWA)
- Android: Capacitor wrapper after the web MVP
- Backend: Supabase Auth + PostgreSQL
- Realtime: presence, chat and authorized event delivery
- Game authority: Node.js + TypeScript server
- CI: GitHub Actions

## Security principles
1. The client is never authoritative for game state, turns or scores.
2. Hidden hands and private game information are never sent to other players.
3. Supabase service-role keys stay server-side.
4. Every client-accessible table must have tested RLS policies.
5. Role assignment is a trusted administrative operation and is audited.
6. No cash betting or real-money gambling in the initial product.

## Repository map
- `apps/`: web, admin and game server applications
- `packages/`: shared contracts and isolated game modules
- `supabase/migrations/`: versioned database schema
- `docs/`: architecture, product scope, permissions and quality gates

See `docs/ARCHITECTURE.md` before implementing services.
