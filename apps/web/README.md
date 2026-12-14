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
