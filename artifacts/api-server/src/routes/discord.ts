import { Router, type IRouter } from "express";

const router: IRouter = Router();

/** Exchange a Discord Activity authorization code for an access token (needs the client secret). */
router.post("/discord/token", async (req, res) => {
  const clientId = process.env.DISCORD_CLIENT_ID ?? process.env.EXPO_PUBLIC_DISCORD_CLIENT_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  const code = typeof req.body?.code === "string" ? req.body.code : "";
  if (!clientId || !clientSecret) {
    res.status(503).json({ error: "Discord OAuth is not configured on the server." });
    return;
  }
  if (!code || code.length > 512) {
    res.status(400).json({ error: "A valid authorization code is required." });
    return;
  }
  try {
    const response = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        code,
      }),
    });
    if (!response.ok) {
      res.status(502).json({ error: "Discord rejected the authorization code." });
      return;
    }
    const { access_token } = (await response.json()) as { access_token?: string };
    if (!access_token) {
      res.status(502).json({ error: "Discord returned no access token." });
      return;
    }
    res.json({ access_token });
  } catch {
    res.status(502).json({ error: "Could not reach Discord." });
  }
});

export default router;
