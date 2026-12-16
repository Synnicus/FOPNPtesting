import { Router, type IRouter } from "express";

const router: IRouter = Router();

/** Public XYZ imagery: Street (lyrs=m) and Satellite (lyrs=s). No API key is used. */
const LAYER_CODES: Record<string, string> = { map: "m", sat: "s" };
const MAX_TILE_BYTES = 400 * 1024;

const intParam = (value: unknown, max: number): number | null => {
  if (typeof value !== "string" || !/^\d{1,8}$/.test(value)) return null;
  const n = Number(value);
  return n <= max ? n : null;
};

router.get("/maps/tile", async (req, res) => {
  const code = typeof req.query.layer === "string" ? LAYER_CODES[req.query.layer] : undefined;
  const z = intParam(req.query.z, 20);
  const limit = z === null ? 0 : 2 ** z - 1;
  const x = intParam(req.query.x, limit);
  const y = intParam(req.query.y, limit);
  if (!code || z === null || x === null || y === null) {
    res.status(400).json({ error: "layer (map|sat), z, x and y are required and must be valid tile coordinates." });
    return;
  }
  try {
    const upstream = await fetch(
      `https://mt${(x + y) % 4}.google.com/vt/lyrs=${code}&x=${x}&y=${y}&z=${z}`,
      { redirect: "error", signal: AbortSignal.timeout(10000), headers: { "User-Agent": "Mozilla/5.0 (compatible; PnP-Map-Viewer)" } },
    );
    const type = upstream.headers.get("content-type") ?? "";
    if (!upstream.ok || !/^image\/(png|jpeg|webp)/.test(type)) {
      res.status(502).json({ error: `Tile server returned HTTP ${upstream.status}.` });
      return;
    }
    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.byteLength > MAX_TILE_BYTES) {
      res.status(413).json({ error: "Tile is too large." });
      return;
    }
    res.set("Cache-Control", "public, max-age=86400").type(type.split(";")[0]).send(buffer);
  } catch (cause) {
    res.status(502).json({ error: cause instanceof Error ? cause.message : "Tile fetch failed." });
  }
});

export default router;
