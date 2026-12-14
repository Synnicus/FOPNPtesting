import { BUILT_IN_VEHICLES } from '../data/vehicles.ts';
import { createVehicleBundle, vehiclePortraitAsset } from '../data/portableExports.ts';

const [vehicleId, displayName, variant = 'original'] = process.argv.slice(2);
if (!vehicleId || !displayName) {
  throw new Error('Pass a vehicle ID and display name.');
}
if (variant !== 'original' && variant !== 'replacement') {
  throw new Error(`Unknown vehicle fixture variant: ${variant}`);
}

const portraitBase64 = variant === 'original'
  ? 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGO4o6z8HwAFIwIiBNSSngAAAABJRU5ErkJggg=='
  : 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQi7rzHwAEQgJUZSSrPwAAAABJRU5ErkJggg==';
const vehicle = {
  ...BUILT_IN_VEHICLES[0],
  id: vehicleId,
  name: displayName,
  description: `Portable vehicle portrait fixture (${variant}).`,
  isCustom: true,
};
const asset = vehiclePortraitAsset(vehicleId, 'image/png', portraitBase64);
if (!asset) throw new Error('Could not create the portable vehicle portrait fixture.');

process.stdout.write(JSON.stringify(createVehicleBundle(vehicle, [], asset)));
