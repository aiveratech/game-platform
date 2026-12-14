-- Remove the unused private copy of Okey state storage.
-- The live Edge Function uses public.okey_game_states (service_role only).
-- Verified before migration: private.okey_game_states contains zero rows.
drop table if exists private.okey_game_states;
