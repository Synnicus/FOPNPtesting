import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const board3d = readFileSync(new URL('../components/tactical/Board3DCanvas.tsx', import.meta.url), 'utf8');
const atmosphere = readFileSync(new URL('../components/tactical/skyboxWeather.ts', import.meta.url), 'utf8');

test('3D ground layers use distinct elevations and the textured terrain replaces the hidden base floor', () => {
  assert.match(atmosphere, /skirt\.position\.set\(options\.centerX, -0\.04, options\.centerZ\)/);
  assert.match(atmosphere, /new THREE\.Vector3\(-0\.5, 0\.015, -0\.5\)/);
  assert.match(board3d, /floor\.position\.set\(centerX, -0\.02, centerZ\)/);
  assert.match(board3d, /runtime\.background\.position\.set\(centerX, 0, centerZ\)/);
  assert.match(board3d, /const y = 0\.015/);
  assert.match(board3d, /polygonOffsetFactor: -1,[\s\S]*?polygonOffsetUnits: -1/);
  assert.match(board3d, /runtime\.floor\.visible = !backgroundUri/);
  assert.match(board3d, /raycaster\.intersectObject\(runtime\.background, false\)/);
  assert.doesNotMatch(board3d, /THREE\.ShadowMaterial|shadowCatcher/);
});

test('playable terrain uses lit materials, receives shadows, and shares scene fog with the horizon', () => {
  assert.match(board3d, /new THREE\.MeshStandardMaterial\(\{[\s\S]*?polygonOffset: true/);
  assert.match(board3d, /runtime\.background\.material as THREE\.MeshStandardMaterial/);
  assert.match(board3d, /runtime\.background\.receiveShadow = atmosphere\.lighting\.shadowsEnabled/);
  assert.match(board3d, /runtime\.scene\.fog = atmosphere\.lighting\.fog/);
  assert.match(board3d, /new THREE\.AmbientLight/);
  assert.match(atmosphere, /new THREE\.MeshStandardMaterial\(\{[\s\S]*?color: options\.themeCard/);
  assert.match(atmosphere, /new THREE\.FogExp2\(palette\.fog, fogDensity\)/);
});

test('weather stays board-scaled, vertically falls, contrasts on both ground tones, and follows the camera target', () => {
  assert.match(atmosphere, /Math\.hypot\(options\.width, options\.depth\) \* 0\.55/);
  assert.match(atmosphere, /velocities\[index \* 3 \+ 1\] = -fallSpeed/);
  assert.match(atmosphere, /const fallSpeed = motion\.fallSpeed \|\| 13/);
  assert.match(atmosphere, /Math\.tan\(THREE\.MathUtils\.degToRad\(motion\.windTiltDegrees\)\) \* fallSpeed/);
  assert.match(atmosphere, /const slateRain = new THREE\.Color\('#42545b'\)/);
  assert.match(atmosphere, /const phosphorRain = new THREE\.Color\('#c2d8d4'\)/);
  assert.match(atmosphere, /vertexColors: true,[\s\S]*?opacity: 0\.78/);
  assert.match(atmosphere, /writeRainStreakVertices\([\s\S]*?velocities\[index \* 3\]/);
  assert.match(atmosphere, /depthTest: false,[\s\S]*?fog: false/);
  assert.match(atmosphere, /field\.object\.position\.x = centerX/);
  assert.match(atmosphere, /field\.object\.position\.z = centerZ/);
  assert.match(board3d, /updateWeatherParticles\(runtime\.weatherParticles, deltaSeconds, pose\.x, pose\.z\)/);
});
