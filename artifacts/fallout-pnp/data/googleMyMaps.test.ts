import assert from 'node:assert/strict';
import test from 'node:test';
import {
  effectiveVisibility, extractMyMapsMid, mergeResync, nextVisibility, normalizeGoogleMapData, parseKml,
} from './googleMyMaps.ts';
import { normalizeCampaignMap } from './campaignTools.ts';

const KML = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Wasteland</name>
<Style id="icon-1-normal"><IconStyle><color>ff0000ff</color><Icon><href>https://www.gstatic.com/mapfiles/a.png</href></Icon></IconStyle></Style>
<StyleMap id="icon-1"><Pair><key>normal</key><styleUrl>#icon-1-normal</styleUrl></Pair></StyleMap>
<Style id="line-1"><LineStyle><color>ff00ff00</color></LineStyle></Style>
<Folder><name>Cities &amp; Towns</name>
<Placemark><name>Vegas</name><description><![CDATA[<b>Hub</b><br>Casinos]]></description><styleUrl>#icon-1</styleUrl><Point><coordinates>-115.1,36.1,0</coordinates></Point></Placemark>
<Placemark><name>Route 15</name><styleUrl>#line-1</styleUrl><LineString><coordinates>-115,36 -116,35</coordinates></LineString></Placemark>
</Folder><Folder><name>Zones</name><Placemark><name>Zone</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-115,36 -115,37 -114,37 -115,36</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Folder>
</Document></kml>`;

test('extracts mid from links and bare ids', () => {
  assert.equal(extractMyMapsMid('https://www.google.com/maps/d/u/0/edit?mid=1C6SY_pNeBReLVk-nQNZr3hS1BarjYpI&usp=sharing'), '1C6SY_pNeBReLVk-nQNZr3hS1BarjYpI');
  assert.equal(extractMyMapsMid('1C6SY_pNeBReLVk-nQNZr3hS1BarjYpI'), '1C6SY_pNeBReLVk-nQNZr3hS1BarjYpI');
  assert.equal(extractMyMapsMid('https://example.com'), null);
});

test('parses layers, placemarks, styles and icons', () => {
  const r = parseKml(KML);
  assert.equal(r.name, 'Wasteland');
  assert.deepEqual(r.layers.map(l => l.name), ['Cities & Towns', 'Zones']);
  assert.deepEqual(r.placemarks.map(p => p.kind), ['point', 'line', 'polygon']);
  assert.equal(r.placemarks[0].description, 'Hub\nCasinos');
  assert.deepEqual(r.placemarks[0].coords, [[-115.1, 36.1]]);
  assert.equal(r.icons.length, 1);
  assert.equal(r.icons[0].href, 'https://www.gstatic.com/mapfiles/a.png');
  assert.equal(r.icons[0].color, '#FF0000');
  assert.equal(r.placemarks[1].color, '#00FF00');
});

test('visibility cycles and the most restrictive state wins', () => {
  assert.equal(nextVisibility(undefined), 'dimmed');
  assert.equal(nextVisibility('hidden'), 'active');
  const r = parseKml(KML);
  const data = { ...r, syncedAt: 1, visibility: { 'layer-1': 'dimmed' as const, 'icon:icon-1': 'hidden' as const } };
  assert.equal(effectiveVisibility(data, r.placemarks[0]), 'hidden');
  assert.equal(effectiveVisibility(data, r.placemarks[1]), 'dimmed');
  assert.equal(effectiveVisibility(data, r.placemarks[2]), 'active');
});

test('re-sync keeps visibility only for items that still exist', () => {
  const r = parseKml(KML);
  const prev = { ...r, mid: 'abcdefghij', syncedAt: 1, visibility: { 'layer-2': 'hidden' as const, gone: 'dimmed' as const } };
  const merged = mergeResync(prev, r, 5);
  assert.deepEqual(merged.visibility, { 'layer-2': 'hidden' });
  assert.equal(merged.syncedAt, 5);
});

test('google map data survives campaign map normalization and rejects bad data', () => {
  const r = parseKml(KML);
  const data = { ...r, syncedAt: 1, visibility: { 'layer-1': 'dimmed' as const } };
  const map = normalizeCampaignMap({ id: 'm', name: 'G', description: '', locations: [], party: [], googleMap: data });
  assert.equal(map?.googleMap?.placemarks.length, 3);
  assert.equal(map?.googleMap?.visibility['layer-1'], 'dimmed');
  assert.equal(normalizeGoogleMapData({ layers: 'x' }), undefined);
});
