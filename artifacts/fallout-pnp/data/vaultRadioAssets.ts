/**
 * Static asset references stay separate from vaultRadio.ts so Node rule tests
 * can load the catalog without trying to parse binary MP3 files.
 */
export const VAULT_RADIO_AUDIO_ASSETS: Readonly<Record<string, number>> = {
  '9684-Aint-misbehavin.mp3': require('../assets/vault-radio/9684-Aint-misbehavin.mp3'),
  'Isham_Jones_-_It_Had_to_Be_You_(1924).mp3': require('../assets/vault-radio/Isham_Jones_-_It_Had_to_Be_You_(1924).mp3'),
  'Rhapsody in Blue.mp3': require('../assets/vault-radio/Rhapsody in Blue.mp3'),
  'The78Prof - 1925 HITS ARCHIVE_ Alabamy Bound - Blossom Seeley.mp3': require('../assets/vault-radio/The78Prof - 1925 HITS ARCHIVE_ Alabamy Bound - Blossom Seeley.mp3'),
  'The78Prof - 1925 HITS ARCHIVE_ Angry - Art Gillham (The Whispering Pianist).mp3': require('../assets/vault-radio/The78Prof - 1925 HITS ARCHIVE_ Angry - Art Gillham (The Whispering Pianist).mp3'),
  'The78Prof - 1925 HITS ARCHIVE_ The Prisoner’s Song - Vernon Dalhart (Victor 19427--Acoustic version).mp3': require('../assets/vault-radio/The78Prof - 1925 HITS ARCHIVE_ The Prisoner’s Song - Vernon Dalhart (Victor 19427--Acoustic version).mp3'),
  'The78Prof - 1925 HITS ARCHIVE_ The Titanic - Ernest V. Stoneman.mp3': require('../assets/vault-radio/The78Prof - 1925 HITS ARCHIVE_ The Titanic - Ernest V. Stoneman.mp3'),
};
