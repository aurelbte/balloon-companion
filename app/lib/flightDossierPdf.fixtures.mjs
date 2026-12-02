import { prepareFlightDossier } from './flightDossierEntry.ts';
import { prepareFlightDossierWeather } from './flightDossierWeather.ts';
import { prepareFlightDossierOperations } from './flightDossierOperations.ts';
import { buildLoadCalculationInput } from './loadPerformance/balloonInput.ts';

export async function dossierPdfFixture({ kubicek = false, longRaw = false } = {}) {
  const balloon = { id: 'selected', registration: 'F-TEST', manufacturer: kubicek ? 'Kubíček' : 'Cameron', model: kubicek ? 'BB26' : 'Z105', volumeM3: kubicek ? 2600 : 2974, configurationLimitsConfirmed: true, applicableMtowKg: 952, weights: { envelopeKg: 100, basketKg: 150, burnerKg: 50, fullCylinders: [] }, documents: [] };
  const startedAt = '2026-11-05T10:00:00Z';
  const points = [0, 900, 1800, 2700, 3600].map((seconds, i) => ({ longitude: 3.05 + i * .02, latitude: 50.68 + i * .014, altitudeAmslM: [47,300,600,300,55][i], elapsedSeconds: seconds, timestamp: new Date(Date.parse(startedAt) + seconds * 1000).toISOString(), verticalPhase: 'level' }));
  const trace = { traceId: 'arome:strategie-selectionnee', label: 'Montée à 600 m - stratégie sélectionnée', model: { label: 'AROME', providerModelId: 'arome_seamless' }, projection: { points, startedAt, durationSeconds: 3600 } };
  const dossier = prepareFlightDossier(trace.traceId, [trace], balloon).data;
  dossier.launchSiteName = 'Bondues - Lille Marcq-en-Baroeul';
  dossier.launchTimeZone = 'Europe/Paris';
  const airspace = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[3.06,50.67],[3.14,50.67],[3.14,50.75],[3.06,50.75],[3.06,50.67]]] }, properties: { id: 'lille', airspaceId: 'lille', airspaceCompositeKey: 'lille', name: 'CTR LILLE - exemple de contrôle de mise en page', typeLabel: 'CTR', icaoClassLabel: 'D', lowerLimit: { value: 100, unit: 0, referenceDatum: 1 }, upperLimit: { value: 609.6, unit: 0, referenceDatum: 1 }, frequencies: [{ value: '118.550', name: 'LILLE TWR' }], sourceFrequencies: [{ value: '118.550', name: 'LILLE TWR' }], activity: null, onDemand: false, onRequest: false, byNotam: true, activeFrom: null, activeUntil: null } };
  dossier.operations = prepareFlightDossierOperations(dossier, buildLoadCalculationInput({ balloon, occupantsWeightKg: 200, launchElevationMslM: 47, plannedMaximumAltitudeMslM: 1000, groundTemperature: { temperatureC: 10, sourceModel: 'arome_seamless', forecastRun: '', validTime: startedAt } }), { type: 'FeatureCollection', features: [airspace] });
  const fetchedAt = '2026-11-05T08:00:00Z';
  const times = Array.from({ length: 6 }, (_, index) => new Date(Date.parse('2026-11-05T08:00:00Z') + index * 3600000).toISOString());
  const weather = await prepareFlightDossierWeather({ traceId: trace.traceId, weatherModel: trace.model.providerModelId, departure: points[0], landing: points.at(-1) }, {
    now: () => Date.parse(fetchedAt),
    stations: async () => [{ icao: 'LFQQ', name: 'Lille Lesquin', latitude: 50.57, longitude: 3.10, products: ['METAR','TAF'] }],
    aviation: async () => ({ data: { airport: 'LFQQ', metarRaw: 'LFQQ 050800Z 24006KT 9999 SCT030 11/08 Q1022', tafRaw: longRaw ? 'TAF LFQQ 050800Z 0509/0615 ' + 'LONGTOKEN'.repeat(400) + ' FIN-MESSAGE-INTEGRAL' : 'TAF LFQQ 050800Z 0509/0615 24008KT 9999 SCT030 TEMPO 0510/0514 4000 -RA BKN015', metarIssuedAt: fetchedAt, tafIssuedAt: fetchedAt, sourceUpdatedAt: fetchedAt, status: 'PARTIAL' }, error: null }),
    altitude: async () => ({ fetchedAt, column: { sourceModel: trace.model.providerModelId, sourceLatitude: 50.68, sourceLongitude: 3.05, slices: times.filter((_, i) => i !== 2).map((validAt) => ({ validAt, levels: [80,120,180,300,600,1000].map((height, i) => ({ sourceType: 'near-surface', sourceLevel: `${height} m AGL`, geopotentialHeightAmslM: 47 + height, windSpeedMps: 2.5 + i, windDirectionFromDeg: 235 + i * 4 })), rejectedLevels: [{ sourceLevel: '850 hPa', reason: 'Hauteur géopotentielle absente' }] })) } }),
    ground: async () => ({ model: trace.model.providerModelId, latitude: 50.74, longitude: 3.13, sourceUpdatedAt: fetchedAt, points: times.filter((_, i) => i !== 1).map((timestamp, i) => ({ timestamp, model: trace.model.providerModelId, windDirectionDeg: 240 + i, windSpeedKmh: 11 + i, ...(i === 2 ? {} : { windGustKmh: 17 + i }) })) }),
  });
  return { dossier, weather, generatedAt: fetchedAt };
}

/** Synthetic Marrakech forecast with the acquisition window and source levels used by the dossier. */
export async function denseMoroccoWeatherPdfFixture() {
  const input = await dossierPdfFixture();
  const { dossier } = input;
  const hour = value => new Date(Date.UTC(2026, 10, 5, value)).toISOString();
  const fetchedAt = hour(6);
  dossier.traceId = 'ecmwf:strategie-marrakech';
  dossier.launchSiteName = 'Marrakech';
  dossier.launchTimeZone = 'Africa/Casablanca';
  dossier.startedAt = hour(8);
  dossier.landingAt = hour(10);
  dossier.durationSeconds = 7200;
  dossier.model = { label: 'ECMWF IFS', providerModelId: 'ecmwf_ifs025' };
  dossier.points.forEach((point, index) => {
    Object.assign(point, { latitude: 31.63 + index * .015, longitude: -8.05 + index * .02,
      altitudeAmslM: [470, 700, 1100, 800, 540][index], elapsedSeconds: index * 1800,
      timestamp: new Date(Date.parse(dossier.startedAt) + index * 1800_000).toISOString() });
  });
  const pointCounts = [8, 6, 4, 4, 7, 5, 5];
  const times = pointCounts.map((_, index) => hour(6 + index));
  const slices = times.map((validAt, index) => {
    const sourceLevels = [
      ...[10, 80, 120, 180].map(height => ({ sourceType: 'near-surface', sourceLevel: `${height} m AGL`,
        geopotentialHeightAmslM: 470 + height, windSpeedMps: 3 + index * .2, windDirectionFromDeg: 65 + index * 5 })),
      ...[925, 900, 850, 800].map(pressure => ({ sourceType: 'pressure', sourceLevel: `${pressure} hPa`,
        geopotentialHeightAmslM: (1000 - pressure) * 10, windSpeedMps: 5 + index * .3 + (925 - pressure) * .01,
        windDirectionFromDeg: 85 + index * 5 })),
    ];
    return { validAt, levels: sourceLevels.slice(0, pointCounts[index]),
      rejectedLevels: sourceLevels.slice(pointCounts[index]).map(({ sourceLevel }) => ({
        sourceLevel, reason: 'Hauteur géopotentielle absente',
      })) };
  });
  input.weather = await prepareFlightDossierWeather({
    traceId: dossier.traceId, weatherModel: dossier.model.providerModelId, departure: dossier.points[0], landing: dossier.points.at(-1),
  }, {
    now: () => Date.parse(fetchedAt),
    stations: async () => [{ icao: 'GMMX', name: 'Marrakech Ménara', latitude: 31.61, longitude: -8.04, products: ['METAR', 'TAF'] }],
    aviation: async () => ({ error: null, data: { airport: 'GMMX', status: 'PARTIAL',
      metarRaw: 'GMMX 050600Z 06006KT 9999 FEW035 15/09 Q1021',
      tafRaw: 'TAF GMMX 050500Z 0506/0612 06006KT 9999 FEW035 BECMG 0510/0512 30012KT SCT040 TEMPO 0514/0518 4000 SHRA BKN025 BECMG 0520/0522 08005KT',
      sourceUpdatedAt: fetchedAt, metarIssuedAt: fetchedAt, tafIssuedAt: hour(5) } }),
    altitude: async () => ({ fetchedAt, column: { sourceModel: dossier.model.providerModelId, sourceLatitude: 31.63, sourceLongitude: -8.05, slices } }),
    ground: async () => ({ model: dossier.model.providerModelId, latitude: 31.69, longitude: -7.97, sourceUpdatedAt: fetchedAt,
      points: times.map((timestamp, index) => ({ timestamp, model: dossier.model.providerModelId, windDirectionDeg: 60 + index * 10, windSpeedKmh: 10 + index, windGustKmh: 15 + index })) }),
  });
  input.generatedAt = fetchedAt;
  input.loadInput = buildLoadCalculationInput({ balloon: dossier.balloon, occupantsWeightKg: 200, launchElevationMslM: 470,
    plannedMaximumAltitudeMslM: 1100, groundTemperature: { temperatureC: 15, sourceModel: dossier.model.providerModelId,
      forecastRun: '', validTime: dossier.startedAt } });
  input.loading = { pilotKg: 80, equipmentKg: 8, passengerCount: 2, expectedGasConsumptionKg: 48 };
  input.passengers = ['H', 'F'].map((sex, index) => ({ lastName: 'TEST', firstName: `PAX ${index + 1}`, customWeightKg: 72, sex, nationality: 'MA' }));
  dossier.operations = prepareFlightDossierOperations(dossier, input.loadInput, { type: 'FeatureCollection', features: [] });
  return input;
}
