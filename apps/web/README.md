# Web application

## Requirements
- Node.js 22+
- npm
- Supabase project `game-platform`

## Local setup
1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL` to the project API URL.
3. Set `VITE_SUPABASE_PUBLISHABLE_KEY` to the project's publishable key.
4. Install dependencies with `npm install`.
5. In Supabase Dashboard → Authentication → URL Configuration, set the local Site URL to `http://localhost:5173` and add `http://localhost:5173/**` to Redirect URLs. Add the production domain before deployment.
6. Start the app with `npm run dev`.

Never place a Supabase service-role key in a browser environment. The web app uses only the publishable key; database permissions are enforced by grants and row-level security.

## Authentication
- Email/password registration and sign-in use Supabase Auth.
- Registration metadata supplies username and display name to the database trigger.
- The database creates the profile and assigns the `player` role.
- Email confirmation is handled by Supabase Auth settings; keep confirmation enabled for production.
- Password reset returns to the app and supports setting a new password.
- Profile editing is restricted to the signed-in user's own row.

## Roles
The UI displays the highest assigned role for convenience. This is not an authorization boundary. Privileged operations must be checked by database policies or trusted server-side code.


## First super-administrator bootstrap
The first `super_admin` must be granted once by a trusted project owner in the Supabase SQL Editor, after the account has registered and confirmed its email. Replace the placeholder with that account's exact email:

```sql
insert into public.user_roles (user_id, role)
select id, 'super_admin'::public.platform_role
from auth.users
where lower(email) = lower('REPLACE_WITH_OWNER_EMAIL')
on conflict (user_id, role) do nothing;
```

Do not expose this bootstrap operation in the client. After the first grant, use the in-app role manager; role changes are restricted to super administrators and written to the audit log. The last super-administrator assignment cannot be revoked.
