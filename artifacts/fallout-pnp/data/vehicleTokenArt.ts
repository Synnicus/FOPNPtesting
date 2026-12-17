export type VehicleArtView = 'top' | 'front' | 'back' | 'side';
export const VEHICLE_ART_VIEWS: readonly VehicleArtView[] = ['top', 'front', 'back', 'side'];

/** One view of a built-in vehicle: a black body silhouette plus white detail lines. */
export interface VehicleTokenArtwork {
  fillMask: number;
  lineArt: number;
}

export type VehicleTokenArtSet = Readonly<Record<VehicleArtView, VehicleTokenArtwork>>;

const VEHICLE_TOKEN_ART: Readonly<Record<string, VehicleTokenArtSet>> = {
  corvega_highwayman: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/corvega_highwayman-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/corvega_highwayman-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/corvega_highwayman-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/corvega_highwayman-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/corvega_highwayman-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/corvega_highwayman-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/corvega_highwayman-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/corvega_highwayman-side-lines.png'),
    },
  },
  canyonero_suv: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/canyonero_suv-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/canyonero_suv-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/canyonero_suv-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/canyonero_suv-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/canyonero_suv-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/canyonero_suv-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/canyonero_suv-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/canyonero_suv-side-lines.png'),
    },
  },
  roadrunner_muscle_car: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/roadrunner_muscle_car-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/roadrunner_muscle_car-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/roadrunner_muscle_car-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/roadrunner_muscle_car-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/roadrunner_muscle_car-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/roadrunner_muscle_car-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/roadrunner_muscle_car-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/roadrunner_muscle_car-side-lines.png'),
    },
  },
  dune_buggy: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/dune_buggy-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/dune_buggy-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/dune_buggy-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/dune_buggy-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/dune_buggy-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/dune_buggy-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/dune_buggy-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/dune_buggy-side-lines.png'),
    },
  },
  half_ton_truck: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/half_ton_truck-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/half_ton_truck-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/half_ton_truck-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/half_ton_truck-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/half_ton_truck-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/half_ton_truck-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/half_ton_truck-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/half_ton_truck-side-lines.png'),
    },
  },
  two_half_ton_truck: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/two_half_ton_truck-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/two_half_ton_truck-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/two_half_ton_truck-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/two_half_ton_truck-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/two_half_ton_truck-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/two_half_ton_truck-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/two_half_ton_truck-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/two_half_ton_truck-side-lines.png'),
    },
  },
  truck_cab: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/truck_cab-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/truck_cab-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/truck_cab-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/truck_cab-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/truck_cab-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/truck_cab-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/truck_cab-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/truck_cab-side-lines.png'),
    },
  },
  truck_cab_trailer: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/truck_cab_trailer-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/truck_cab_trailer-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/truck_cab_trailer-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/truck_cab_trailer-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/truck_cab_trailer-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/truck_cab_trailer-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/truck_cab_trailer-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/truck_cab_trailer-side-lines.png'),
    },
  },
  humvee: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/humvee-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/humvee-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/humvee-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/humvee-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/humvee-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/humvee-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/humvee-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/humvee-side-lines.png'),
    },
  },
  bus: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/bus-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/bus-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/bus-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/bus-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/bus-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/bus-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/bus-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/bus-side-lines.png'),
    },
  },
  sport_hawg: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/sport_hawg-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/sport_hawg-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/sport_hawg-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/sport_hawg-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/sport_hawg-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/sport_hawg-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/sport_hawg-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/sport_hawg-side-lines.png'),
    },
  },
  crotchrocket: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/crotchrocket-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/crotchrocket-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/crotchrocket-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/crotchrocket-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/crotchrocket-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/crotchrocket-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/crotchrocket-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/crotchrocket-side-lines.png'),
    },
  },
  chopper: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/chopper-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/chopper-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/chopper-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/chopper-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/chopper-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/chopper-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/chopper-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/chopper-side-lines.png'),
    },
  },
  indian_chief: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/indian_chief-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/indian_chief-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/indian_chief-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/indian_chief-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/indian_chief-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/indian_chief-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/indian_chief-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/indian_chief-side-lines.png'),
    },
  },
  canoe: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/canoe-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/canoe-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/canoe-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/canoe-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/canoe-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/canoe-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/canoe-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/canoe-side-lines.png'),
    },
  },
  catamaran: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/catamaran-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/catamaran-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/catamaran-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/catamaran-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/catamaran-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/catamaran-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/catamaran-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/catamaran-side-lines.png'),
    },
  },
  // The balloon looks the same from every direction, so front and back reuse the side view.
  hot_air_balloon: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/hot_air_balloon-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/hot_air_balloon-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/hot_air_balloon-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/hot_air_balloon-side-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/hot_air_balloon-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/hot_air_balloon-side-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/hot_air_balloon-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/hot_air_balloon-side-lines.png'),
    },
  },
  ultralight: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/ultralight-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/ultralight-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/ultralight-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/ultralight-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/ultralight-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/ultralight-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/ultralight-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/ultralight-side-lines.png'),
    },
  },
  bradley_m2_ifv: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/bradley_m2_ifv-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/bradley_m2_ifv-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/bradley_m2_ifv-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/bradley_m2_ifv-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/bradley_m2_ifv-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/bradley_m2_ifv-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/bradley_m2_ifv-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/bradley_m2_ifv-side-lines.png'),
    },
  },
  dragoon_apc: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/dragoon_apc-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/dragoon_apc-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/dragoon_apc-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/dragoon_apc-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/dragoon_apc-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/dragoon_apc-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/dragoon_apc-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/dragoon_apc-side-lines.png'),
    },
  },
  lav_150_st: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/lav_150_st-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/lav_150_st-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/lav_150_st-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/lav_150_st-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/lav_150_st-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/lav_150_st-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/lav_150_st-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/lav_150_st-side-lines.png'),
    },
  },
  m60a2: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/m60a2-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m60a2-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/m60a2-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m60a2-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/m60a2-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m60a2-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/m60a2-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m60a2-side-lines.png'),
    },
  },
  m551_sheridan: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/m551_sheridan-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m551_sheridan-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/m551_sheridan-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m551_sheridan-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/m551_sheridan-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m551_sheridan-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/m551_sheridan-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m551_sheridan-side-lines.png'),
    },
  },
  m1a1_abrams: {
    top: {
      fillMask: require('../assets/images/vehicle-token-art/m1a1_abrams-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m1a1_abrams-lines.png'),
    },
    front: {
      fillMask: require('../assets/images/vehicle-token-art/m1a1_abrams-front-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m1a1_abrams-front-lines.png'),
    },
    back: {
      fillMask: require('../assets/images/vehicle-token-art/m1a1_abrams-back-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m1a1_abrams-back-lines.png'),
    },
    side: {
      fillMask: require('../assets/images/vehicle-token-art/m1a1_abrams-side-fill.png'),
      lineArt: require('../assets/images/vehicle-token-art/m1a1_abrams-side-lines.png'),
    },
  },
};

export function vehicleTokenArtSetFor(vehicleId?: string): VehicleTokenArtSet | undefined {
  return vehicleId ? VEHICLE_TOKEN_ART[vehicleId] : undefined;
}

export function vehicleTokenArtworkFor(vehicleId?: string): VehicleTokenArtwork | undefined {
  return vehicleTokenArtSetFor(vehicleId)?.top;
}
