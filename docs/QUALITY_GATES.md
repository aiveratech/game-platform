# Quality gates

A change is not ready to merge unless:
- TypeScript typecheck passes
- Unit tests pass
- Database migrations apply to a clean project
- RLS tests prove cross-user access is denied
- Game tests cover legal/illegal moves, turn order and scoring
- No secret keys are committed or shipped in client bundles
- Target application builds successfully

Use deterministic fixtures and state-invariant tests for game logic.
