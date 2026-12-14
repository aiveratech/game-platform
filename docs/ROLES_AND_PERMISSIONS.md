# Roles and permissions

| Role | Scope |
|---|---|
| guest | Public catalog and public profile fields |
| player | Play games and manage own profile, friends and messages |
| moderator | Review reports and perform limited moderation |
| admin | Platform operations and user management within policy |
| super_admin | Platform-wide privileged configuration |

Role assignment must never be accepted from public registration input. Privileged operations require explicit server-side authorization and audit logging. Hiding a UI control is not authorization.

The initial SQL migration creates the role catalogue and assignment table. Production RLS must be tested with separate accounts before exposing tables.
