const campaignName = process.argv[2] ?? 'Legacy options compatibility';
const radioSongs = [
  {
    id: 'aint-misbehavin',
    file: '9684-Aint-misbehavin.mp3',
    title: "Ain't Misbehavin'",
    artist: 'Fats Waller',
  },
  {
    id: 'it-had-to-be-you',
    file: 'Isham_Jones_-_It_Had_to_Be_You_(1924).mp3',
    title: 'It Had to Be You',
    artist: 'Isham Jones & His Orchestra',
  },
  {
    id: 'rhapsody-in-blue',
    file: 'missing-relink-test-track.mp3',
    title: 'Campaign Relink Song',
    artist: 'Campaign Relink Artist',
  },
  {
    id: 'alabamy-bound',
    file: 'The78Prof - 1925 HITS ARCHIVE_ Alabamy Bound - Blossom Seeley.mp3',
    title: 'Alabamy Bound',
    artist: 'Blossom Seeley',
  },
  {
    id: 'angry',
    file: 'The78Prof - 1925 HITS ARCHIVE_ Angry - Art Gillham (The Whispering Pianist).mp3',
    title: 'Angry',
    artist: 'Art Gillham',
  },
  {
    id: 'the-prisoners-song',
    file: 'The78Prof - 1925 HITS ARCHIVE_ The Prisoner’s Song - Vernon Dalhart (Victor 19427--Acoustic version).mp3',
    title: 'The Prisoner’s Song',
    artist: 'Vernon Dalhart',
  },
  {
    id: 'the-titanic',
    file: 'The78Prof - 1925 HITS ARCHIVE_ The Titanic - Ernest V. Stoneman.mp3',
    title: 'The Titanic',
    artist: 'Ernest V. Stoneman',
  },
];
const defaultStation = {
  id: 'vault-radio',
  name: 'Vault Radio',
  description: "Public Domain 1920's",
  songs: radioSongs,
};
const restartCheckStation = {
  ...defaultStation,
  id: 'restart-check-radio',
  name: 'Restart Check Radio',
  songs: radioSongs.map(song => ({ ...song })),
};
const removableCheckStation = {
  ...defaultStation,
  id: 'removable-check-radio',
  name: 'Removable Check Radio',
  songs: radioSongs.map(song => ({ ...song })),
};

process.stdout.write(JSON.stringify({
  campaignName,
  characters: [],
  customWeapons: [],
  customArmor: [],
  radioStations: [defaultStation, restartCheckStation, removableCheckStation],
  activeRadioStationId: 'vault-radio',
}));
