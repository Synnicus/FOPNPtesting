# Discord Activity setup

1. Developer Portal > Activities: enable Activities and set the root URL mapping (`/`) to the deployed web app host.
2. Add one URL mapping per entry below. The prefix and target must match exactly. The app calls `patchUrlMappings`
   with the same list (see `buildDiscordUrlMappings` in `data/discordSession.ts`), so unmapped hosts are blocked.
   - `/relay0` ... `/relay4` -> the first five hosts from Trystero's `defaultRelayUrls` that are not in
     `data/multiplayerRelays.ts` `DEAD_RELAY_HOSTS` (the Nostr signaling relays).
   - `/api-host` -> the host in `EXPO_PUBLIC_DOMAIN` (the API server).
3. OAuth2: add scopes `identify` and `rpc.voice.read`. Speaking indicators need both.
4. Set `EXPO_PUBLIC_DISCORD_CLIENT_ID` (build time) and the server secret `DISCORD_CLIENT_SECRET`
   (used by `POST /api/discord/token`).

Known risk: Trystero connects players over WebRTC. Discord may restrict peer connections from inside the
Activity iframe; verify with two clients in a voice channel.
