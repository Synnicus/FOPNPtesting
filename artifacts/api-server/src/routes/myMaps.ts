import { Router, type IRouter } from "express";

const router: IRouter = Router();
const MID_PATTERN = /^[A-Za-z0-9_-]{10,80}$/;
const MAX_KML_BYTES = 15 * 1024 * 1024;

router.get("/maps/fetch-mymaps", async (req, res) => {
  const mid = typeof req.query.mid === "string" ? req.query.mid.trim() : "";
  if (!MID_PATTERN.test(mid)) {
    res.status(400).json({ error: "A valid Google My Maps mid is required." });
    return;
  }
  try {
    const upstream = await fetch(
      `https://www.google.com/maps/d/kml?mid=${encodeURIComponent(mid)}&forcekml=1`,
      { redirect: "follow", signal: AbortSignal.timeout(20000) },
    );
    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 502).json({
        error: upstream.status === 404
          ? "Map not found. Make sure it is shared as 'Anyone with the link'."
          : `Google returned HTTP ${upstream.status}.`,
      });
      return;
    }
    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.byteLength > MAX_KML_BYTES) {
      res.status(413).json({ error: "Map data is too large to import." });
      return;
    }
    res.type(upstream.headers.get("content-type") ?? "application/vnd.google-earth.kml+xml").send(buffer);
  } catch (cause) {
    res.status(502).json({ error: cause instanceof Error ? cause.message : "Could not reach Google My Maps." });
  }
});

const ICON_HOSTS = /^(?:[a-z0-9-]+\.)*(?:gstatic\.com|google\.com|googleusercontent\.com)$/i;
const MAX_ICON_BYTES = 300 * 1024;

router.get("/maps/fetch-icon", async (req, res) => {
  const raw = typeof req.query.url === "string" ? req.query.url : "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    res.status(400).json({ error: "Invalid icon URL." });
    return;
  }
  if (url.protocol !== "https:" || !ICON_HOSTS.test(url.hostname)) {
    res.status(400).json({ error: "Icon host is not allowed." });
    return;
  }
  try {
    const upstream = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10000) });
    const type = upstream.headers.get("content-type") ?? "";
    if (!upstream.ok || !/^image\/(png|jpeg|webp)/.test(type)) {
      res.status(502).json({ error: "Icon could not be fetched." });
      return;
    }
    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.byteLength > MAX_ICON_BYTES) {
      res.status(413).json({ error: "Icon is too large." });
      return;
    }
    res.type(type.split(";")[0]).send(buffer);
  } catch (cause) {
    res.status(502).json({ error: cause instanceof Error ? cause.message : "Icon fetch failed." });
  }
});

export default router;
