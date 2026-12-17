import React from 'react';
import { Platform, View } from 'react-native';
import EquipmentScreen from './(tabs)/equipment';
import { BUILT_IN_VEHICLES } from '@/data/vehicles';
import type { VehicleProfile } from '@/context/types';

const corvega = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
if (!corvega) throw new Error('The Equipment vehicle-art test requires the built-in Corvega.');

const noArtBuiltInFixture: VehicleProfile = {
  ...corvega,
  id: 'browser-no-bundled-vehicle',
  name: 'Unillustrated Built-In Test Vehicle',
  isCustom: false,
  builtInCatalogId: undefined,
  portrait: undefined,
};

export default function EquipmentVehicleArtTestScreen() {
  if (Platform.OS !== 'web' || !__DEV__) return null;

  return (
    <View style={{ flex: 1 }}>
      <EquipmentScreen testVehicleProfiles={[noArtBuiltInFixture]} />
    </View>
  );
}
