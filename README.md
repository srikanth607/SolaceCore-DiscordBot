# SolaceCore Discord Bot

Dedicated Discord.js Gateway bot for events, XP rewards, staff workflows, security alerts, waitlist notifications, Minecraft chat relay and role delivery.

## Environment

- `DISCORD_BOT_TOKEN`
- `DISCORD_GUILD_ID`
- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY` (legacy `SUPABASE_SERVICE_ROLE_KEY` is also accepted)
- Optional `DISCORD_EVENT_CHANNEL_ID`

Enable Server Members and Message Content intents in the Discord Developer Portal. Keep the bot token private; never commit it.

## Commands and workflows

- `/bracket-create`, `/bracket-result` — automatic single-elimination brackets and match advancement
- `/bracket-manual-create`, `/bracket-manual-match` — create an empty bracket and manually seed matchups
- `/event-teams`, `/team-create`, `/team-join`, `/team-leave`, `/team-list` — event team toggles, rosters and private Discord channels
- `/team-vote-open`, `/team-vote`, `/team-vote-close` — one-vote-per-member captain elections; members may change votes until staff closes voting
- `/rewards`, `/redeem`, `/reward-review` — XP redemption, staff decisions and role-grant retry
- `/event-register`, `/event-unregister` — atomic capacity handling and waitlist promotion
- `/staff-interview`, `/staff-leave`, `/staff-leave-review`, `/staff-action`
- `/raid-protection` — join-burst alerts and optional configured new-account quarantine
- `/minecraft-leaderboard` — kills and playtime rankings

The bot polls approved reward role grants and waitlist promotion notices, so the Discord Gateway process must be running for notifications and role delivery.

## Hosting constraint

Render classifies this as a continuously running Background Worker. Render Free instances do not support Background Workers; Free web services sleep after 15 minutes without inbound traffic and are not a reliable substitute for a Gateway bot. The bot code and deployment instructions are ready, but it is not deployed or running on the current Free Render setup. No paid service has been created.

## Local checks

`npm install`, `npm run check`, then `npm start`.


## Database setup

The `supabase/migrations/` directory contains the Discord feature schema used by this bot, including event message tracking, moderation, tickets, rewards, staff workflows, brackets, waitlists, and event teams.

These migrations are **not applied automatically** by the bot or by Render. The bot also relies on the existing SolaceCore tables `server_events`, `event_registrations`, `linked_accounts`, `player_profiles`, and `player_stats`. Use the same Supabase project as SolaceCore. The website migration `20261230120000_event_system_reliability.sql` adds the shared `server_events.teams_enabled` switch; this bot's `20261230123000_unify_discord_event_registration.sql` makes Discord registrations use the same `event_registrations` capacity and waitlist as the website. Both systems now share event registration and the per-event team toggle. Before applying any SQL, check which migrations are already present in that project; do not blindly re-run or reset a production database.

## Deployment status

The Render Blueprint in this repository describes a dedicated Background Worker. Render rejected its initial plan because the workspace requires payment information for that service type. No worker has been provisioned and no bot token or Supabase secret is stored in this repository. The existing SolaceCore website service is separate and is not changed by this repo.

## Discord Control dashboard

A separate staff dashboard is served by the `solacecore-discord-control` Render web service from this repository. It does not replace or embed the Minecraft website's staff panel. The SolaceCore website links to it.

Dashboard URL: https://solacecore-discord-control.onrender.com

### Required Render environment

Set these on the `solacecore-discord-control` web service (never commit their values):

- `DISCORD_CLIENT_ID` — Discord application ID (already set).
- `DISCORD_CLIENT_SECRET` — OAuth2 client secret from the Discord application.
- `DISCORD_REDIRECT_URI` — `https://solacecore-discord-control.onrender.com/auth/callback` (already set).
- `DISCORD_GUILD_ID` — SolaceCore Discord server ID.
- `DISCORD_BOT_TOKEN` — the bot token.
- `SUPABASE_URL` and `SUPABASE_SECRET_KEY` — the existing SolaceCore Supabase project and service-role secret.
- `DASHBOARD_SESSION_SECRET` — generated and set on the Render service.

In the Discord Developer Portal, add the exact redirect URI above to OAuth2 Redirects. Sign-in is limited to members of the configured guild with Administrator, Manage Server, or Manage Roles permission. Keep all secrets in Render environment settings, not GitHub.

The dashboard includes event/team toggles, staff application and ticket visibility, Discord announcements, and Discord moderation actions with audit logging. The bot itself still requires its separate continuously running process; a free web dashboard does not keep the Discord Gateway connected.
