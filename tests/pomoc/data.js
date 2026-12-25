// Vymyšlená trať, závod a jezdci pro testy. Nic z toho neexistuje.
const N = 240;
const uhly = Array.from({ length: N }, (_, i) => (i / N) * 2 * Math.PI);
const r = (a) => 1 + 0.28 * Math.sin(3 * a) + 0.12 * Math.cos(5 * a);

export const trackdef = () => ({
  track_id: 'example-ring', track_name: 'Example Ring', variant: 'GP',
  corners: Array.from({ length: 15 }, (_, i) => ({ number: i + 1, name: '', frac: (i + 0.5) / 15 })),
  centerline: { lat: uhly.map((a) => 10 + 0.008 * r(a) * Math.sin(a)), lon: uhly.map((a) => 20 + 0.005 * r(a) * Math.cos(a)), frac: uhly.map((_, i) => i / N) },
  app: {
    event_prefix: '2031_R01_Example', car_number: '77',
    sessions: [
      { label: 'morning session', file: 'morning', run: true }, { label: 'afternoon session', file: 'afternoon', run: true },
      { label: 'Qualifying', file: 'Q', run: false }, { label: 'Race', file: 'R', run: false },
    ],
    drivers: [{ name: 'Žlutý Kůň', code: 'KUN' }, { name: 'A. Modrák', code: 'MOD' }, { name: 'B. Modrák', code: 'MDB' }],
  },
});
export const stranka = (def = trackdef()) => `<!DOCTYPE html><html><head><title>x</title></head><body><script>\nconst TRACKDEF = ${JSON.stringify(def)}; /*x*/\nconst JINE = {};\n</script></body></html>`;

/** Přesně tvar záznamu verze 1.0.0. */
export const staryZaznam = (id = 'old-1') => ({
  id, schemaVersion: 1, createdAt: '2031-03-01T10:00:00.000Z', updatedAt: '2031-03-01T10:20:00.000Z', date: '2031-03-01', time: '11:00',
  event: 'Zkouška', trackId: 'example', trackName: 'Example Ring', car: '#77', session: 'FP1', run: 2, laps: 12, bestLap: 101234, bestLapNo: 7,
  position: 3, weather: 'Dry', airTemp: 18, trackTemp: 0, trackCondition: 'Green', overall: 7, confidence: 8, physical: null, mental: null,
  balance: { entry: 'Understeer', mid: null, exit: 'Oversteer' }, braking: 4, traction: null, wentWell: 'Brzdy <b>dobré</b>', improve: '', goals: '', questions: 'Tlaky?',
  corners: { 3: { balance: 'Understeer', phase: 'Entry', lostTime: true, note: 'pozdě "na plyn"' }, 5: { balance: null, phase: null, lostTime: false, note: '' } },
});
export const staraTrat = () => ({ id: 'example', name: 'Example Ring', corners: [{ n: 1, name: '' }, { n: 3, name: 'Vlásenka' }] });
