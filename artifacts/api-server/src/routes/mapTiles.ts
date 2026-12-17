import { Router, type IRouter } from "express";

const router: IRouter = Router();

/** Public XYZ imagery: Street (lyrs=m) and Satellite (lyrs=s). No API key is used. */
const LAYER_CODES: Record<string, string> = { map: "m", sat: "s" };
const MAX_TILE_BYTES = 400 * 1024;

/** Themed street styling (dark water, mid land, bright roads, thick country borders); allow-listed names only. */
const THEMES: Record<string, { water: string; land: string; road: string; roadEdge: string }> = {
  green: { water: "020602", land: "0F2B14", road: "39FF88", roadEdge: "0A3A18" },
  amber: { water: "080401", land: "2B1B06", road: "FFC857", roadEdge: "3A2606" },
};
const themeStyle = (name: string): string => {
  const c = THEMES[name]!;
  const a = (hex: string) => `#ff${hex.toLowerCase()}`;
  return [
    `s.t:6|s.e:g|p.c:${a(c.water)}`, `s.t:5|s.e:g|p.c:${a(c.land)}`, `s.t:2|s.e:g|p.c:${a(c.land)}`,
    `s.t:3|s.e:g.f|p.c:${a(c.road)}`, `s.t:3|s.e:g.s|p.c:${a(c.roadEdge)}`,
    `s.t:17|s.e:g.s|p.c:${a(c.road)}|p.w:3`, `s.t:18|s.e:g.s|p.c:${a(c.road)}|p.w:1.5`,
    `s.e:l.t.f|p.c:${a(c.road)}`, `s.e:l.t.s|p.c:${a(c.water)}`,
  ].join(",");
};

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
  const theme = typeof req.query.theme === "string" && code === "m" && Object.hasOwn(THEMES, req.query.theme) ? req.query.theme : null;
  const style = theme ? `&apistyle=${encodeURIComponent(themeStyle(theme))}` : "";
  try {
    const upstream = await fetch(
      `https://mt${(x + y) % 4}.google.com/vt/lyrs=${code}&x=${x}&y=${y}&z=${z}${style}`,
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
