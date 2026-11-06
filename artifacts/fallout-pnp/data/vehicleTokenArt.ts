export interface VehicleTokenArtwork {
  fillMask: number;
  lineArt: number;
}

const VEHICLE_TOKEN_ART: Readonly<Record<string, VehicleTokenArtwork>> = {
  corvega_highwayman: {
    fillMask: require('../assets/images/vehicle-token-art/corvega_highwayman-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/corvega_highwayman-lines.png'),
  },
  canyonero_suv: {
    fillMask: require('../assets/images/vehicle-token-art/canyonero_suv-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/canyonero_suv-lines.png'),
  },
  roadrunner_muscle_car: {
    fillMask: require('../assets/images/vehicle-token-art/roadrunner_muscle_car-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/roadrunner_muscle_car-lines.png'),
  },
  dune_buggy: {
    fillMask: require('../assets/images/vehicle-token-art/dune_buggy-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/dune_buggy-lines.png'),
  },
  half_ton_truck: {
    fillMask: require('../assets/images/vehicle-token-art/half_ton_truck-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/half_ton_truck-lines.png'),
  },
  two_half_ton_truck: {
    fillMask: require('../assets/images/vehicle-token-art/two_half_ton_truck-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/two_half_ton_truck-lines.png'),
  },
  truck_cab: {
    fillMask: require('../assets/images/vehicle-token-art/truck_cab-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/truck_cab-lines.png'),
  },
  truck_cab_trailer: {
    fillMask: require('../assets/images/vehicle-token-art/truck_cab_trailer-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/truck_cab_trailer-lines.png'),
  },
  humvee: {
    fillMask: require('../assets/images/vehicle-token-art/humvee-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/humvee-lines.png'),
  },
  bus: {
    fillMask: require('../assets/images/vehicle-token-art/bus-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/bus-lines.png'),
  },
  sport_hawg: {
    fillMask: require('../assets/images/vehicle-token-art/sport_hawg-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/sport_hawg-lines.png'),
  },
  crotchrocket: {
    fillMask: require('../assets/images/vehicle-token-art/crotchrocket-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/crotchrocket-lines.png'),
  },
  chopper: {
    fillMask: require('../assets/images/vehicle-token-art/chopper-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/chopper-lines.png'),
  },
  indian_chief: {
    fillMask: require('../assets/images/vehicle-token-art/indian_chief-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/indian_chief-lines.png'),
  },
  canoe: {
    fillMask: require('../assets/images/vehicle-token-art/canoe-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/canoe-lines.png'),
  },
  catamaran: {
    fillMask: require('../assets/images/vehicle-token-art/catamaran-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/catamaran-lines.png'),
  },
  hot_air_balloon: {
    fillMask: require('../assets/images/vehicle-token-art/hot_air_balloon-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/hot_air_balloon-lines.png'),
  },
  ultralight: {
    fillMask: require('../assets/images/vehicle-token-art/ultralight-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/ultralight-lines.png'),
  },
  bradley_m2_ifv: {
    fillMask: require('../assets/images/vehicle-token-art/bradley_m2_ifv-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/bradley_m2_ifv-lines.png'),
  },
  dragoon_apc: {
    fillMask: require('../assets/images/vehicle-token-art/dragoon_apc-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/dragoon_apc-lines.png'),
  },
  lav_150_st: {
    fillMask: require('../assets/images/vehicle-token-art/lav_150_st-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/lav_150_st-lines.png'),
  },
  m60a2: {
    fillMask: require('../assets/images/vehicle-token-art/m60a2-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/m60a2-lines.png'),
  },
  m551_sheridan: {
    fillMask: require('../assets/images/vehicle-token-art/m551_sheridan-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/m551_sheridan-lines.png'),
  },
  m1a1_abrams: {
    fillMask: require('../assets/images/vehicle-token-art/m1a1_abrams-fill.png'),
    lineArt: require('../assets/images/vehicle-token-art/m1a1_abrams-lines.png'),
  },
};

export function vehicleTokenArtworkFor(vehicleId?: string): VehicleTokenArtwork | undefined {
  return vehicleId ? VEHICLE_TOKEN_ART[vehicleId] : undefined;
}
