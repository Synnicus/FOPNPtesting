import React, { useEffect } from 'react';
import { Platform, View } from 'react-native';
import EquipmentScreen from './(tabs)/equipment';
import { BUILT_IN_VEHICLES } from '@/data/vehicles';
import type { VehicleProfile } from '@/context/types';
import { useApp } from '@/context/AppContext';

const corvega = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
if (!corvega) throw new Error('The Equipment vehicle-art test requires the built-in Corvega.');

const testPortrait = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGO4o6z8HwAFIwIiBNSSngAAAABJRU5ErkJggg==';

const noArtBuiltInFixture: VehicleProfile = {
  ...corvega,
  id: 'browser-no-bundled-vehicle',
  name: 'Unillustrated Built-In Test Vehicle',
  isCustom: false,
  builtInCatalogId: undefined,
  portrait: undefined,
};

const customNoPhotoFixture: VehicleProfile = {
  ...corvega,
  id: 'browser-custom-no-photo-vehicle',
  name: 'Custom Vehicle Without Photo',
  isCustom: true,
  builtInCatalogId: undefined,
  portrait: undefined,
};

const customWithPhotoFixture: VehicleProfile = {
  ...customNoPhotoFixture,
  id: 'browser-custom-with-photo-vehicle',
  name: 'Custom Vehicle With Photo',
  portrait: testPortrait,
  portraitFit: 'contain',
  portraitOffset: { x: 0.5, y: 0.5 },
};

export default function EquipmentVehicleArtTestScreen() {
  const { setVehicleCatalogPortrait } = useApp();

  useEffect(() => {
    setVehicleCatalogPortrait('corvega_highwayman', {
      portrait: testPortrait,
      portraitFit: 'contain',
      portraitOffset: { x: 0.5, y: 0.5 },
    });
  }, [setVehicleCatalogPortrait]);

  if (Platform.OS !== 'web' || !__DEV__) return null;

  return (
    <View style={{ flex: 1 }}>
      <EquipmentScreen testVehicleProfiles={[
        noArtBuiltInFixture,
        customNoPhotoFixture,
        customWithPhotoFixture,
      ]} />
    </View>
  );
}
