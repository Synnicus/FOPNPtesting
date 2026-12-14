import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '../data/vehicles.ts';
import { createCampaignBundle } from '../data/portableExports.ts';

const campaignName = process.argv[2];
if (!campaignName) throw new Error('Pass a campaign name.');

const profile = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
if (!profile) throw new Error('The Corvega vehicle profile is unavailable.');

const vehicle = spawnVehicleCharacter(profile, 'vehicle-target-shared-vehicle');
vehicle.name = `${campaignName} Corvega`;

const bundle = createCampaignBundle({
  campaignName,
  characters: [vehicle],
  customWeapons: [],
  customArmor: [],
  customVehicles: [],
  customAmmo: [],
  customConsumables: [],
  campaignMaps: [],
  customBestiaryTemplates: [],
  initiativeEntries: [],
  currentRound: 1,
  combatActive: false,
  activeEntryId: null,
}, []);

process.stdout.write(JSON.stringify(bundle));
