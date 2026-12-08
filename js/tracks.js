// Built-in tracks. Corner numbering for the main car layout.
// Every list is editable in the app (Tracks screen); "verify" = numbering differs between sources.
const n = (count, names = {}) =>
  Array.from({ length: count }, (_, i) => ({ n: i + 1, name: names[i + 1] || '' }));

export const BUILTIN_TRACKS = [
  { id: 'portimao', name: 'Portimão (Algarve)', country: 'PT', lengthKm: 4.653, corners: n(15) },
  { id: 'most', name: 'Autodrom Most', country: 'CZ', lengthKm: 4.212, corners: n(21), verify: true },
  { id: 'brno', name: 'Brno (Masaryk Circuit)', country: 'CZ', lengthKm: 5.403, corners: n(14) },
  { id: 'slovakiaring', name: 'Slovakiaring', country: 'SK', lengthKm: 5.922, corners: n(14), verify: true },
  {
    id: 'spa', name: 'Spa-Francorchamps', country: 'BE', lengthKm: 7.004,
    corners: n(19, {
      1: 'La Source', 2: 'Eau Rouge', 3: 'Raidillon', 4: 'Raidillon', 5: 'Les Combes', 6: 'Les Combes',
      7: 'Malmedy', 8: 'Bruxelles', 9: 'Speaker’s Corner', 10: 'Pouhon', 11: 'Pouhon', 12: 'Fagnes',
      13: 'Fagnes', 14: 'Campus', 15: 'Paul Frère', 16: 'Blanchimont', 17: 'Blanchimont',
      18: 'Bus Stop', 19: 'Bus Stop',
    }),
  },
  { id: 'redbullring', name: 'Red Bull Ring', country: 'AT', lengthKm: 4.318, corners: n(10, { 1: 'Niki Lauda Kurve' }) },
  { id: 'hungaroring', name: 'Hungaroring', country: 'HU', lengthKm: 4.381, corners: n(14) },
  { id: 'lausitzring', name: 'Lausitzring (DTM)', country: 'DE', lengthKm: 3.478, corners: n(12), verify: true },
  {
    id: 'sachsenring', name: 'Sachsenring', country: 'DE', lengthKm: 3.671,
    corners: n(13, { 12: 'Sachsenkurve', 13: 'Queckenberg' }), verify: true,
  },
  { id: 'hockenheim', name: 'Hockenheim (GP)', country: 'DE', lengthKm: 4.574, corners: n(17, { 1: 'Nordkurve' }), verify: true },
  { id: 'nurburgring-gp', name: 'Nürburgring GP', country: 'DE', lengthKm: 5.148, corners: n(16), verify: true },
];
