// Adapted from miguelalmeida0/vigia-crisis, 241e0f6
// IPMA published warning-area labels, verified 2026-09-08.
// https://www.ipma.pt/pt/otempo/prev-sam/ — labels only, no inferred incident geometry.
const IPMA_WARNING_AREAS = Object.freeze({
  LSB: 'Lisboa',
  AVR: 'Aveiro',
  BJA: 'Beja',
  BRG: 'Braga',
  BGC: 'Bragança',
  CBO: 'Castelo Branco',
  CBR: 'Coimbra',
  EVR: 'Évora',
  FAR: 'Faro',
  GDA: 'Guarda',
  LRA: 'Leiria',
  PTG: 'Portalegre',
  PTO: 'Porto',
  STM: 'Santarém',
  STB: 'Setúbal',
  VCT: 'Viana do Castelo',
  VRL: 'Vila Real',
  VIS: 'Viseu',
  MCN: 'Madeira-Costa Norte',
  MRM: 'Madeira-R. Montanhosas',
  MCS: 'Madeira-Costa Sul',
  MPS: 'Madeira-Porto Santo',
  AOC: 'Açores - G. Ocidental',
  ACE: 'Açores - G. Central',
  AOR: 'Açores - G. Oriental',
});

const WIND_DIRECTIONS = Object.freeze({
  0: null,
  1: 'N',
  2: 'NE',
  3: 'E',
  4: 'SE',
  5: 'S',
  6: 'SW',
  7: 'W',
  8: 'NW',
  9: 'N',
});
const numberOrNull = (value) =>
  value === null ||
  value === undefined ||
  typeof value === 'boolean' ||
  String(value).trim() === '' ||
  Number(value) === -99
    ? null
    : Number.isFinite(Number(value))
      ? Number(value)
      : null;
const utc = (value) => {
  if (!value) return null;
  const text = String(value);
  const parsed = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};
const latest = (values) => values.filter(Boolean).sort().at(-1) ?? null;

function normalizeStations(payload, rawSourceProduct, receivedAt = null) {
  if (payload?.type !== 'FeatureCollection' || !Array.isArray(payload.features))
    throw new Error('ipma_station_schema_drift');
  return payload.features
    .map((feature) => {
      const properties = feature?.properties ?? {};
      const coordinate =
        feature?.geometry?.type === 'Point' ? feature.geometry.coordinates?.slice(0, 2).map(Number) : null;
      if (
        coordinate?.length !== 2 ||
        !coordinate.every(Number.isFinite) ||
        coordinate[0] < -10 ||
        coordinate[0] > -6 ||
        coordinate[1] < 36.5 ||
        coordinate[1] > 42.5
      )
        return null;
      const observedAt = utc(properties.time);
      return {
        id: String(properties.idEstacao ?? coordinate.join(':')),
        name: String(properties.localEstacao ?? 'IPMA station'),
        coordinate,
        observedAt,
        receivedAt: rawSourceProduct?.receivedAt ?? receivedAt,
        measurementType: 'OBSERVED_REGIONAL',
        product: 'IPMA hourly surface station observations',
        measurementDefinitions: {
          temperature: { rawField: 'temperatura', statistic: 'hourly mean', periodMinutes: 60, heightM: 1.5 },
          humidity: { rawField: 'humidade', statistic: 'hourly mean', periodMinutes: 60, heightM: 1.5 },
          wind: {
            rawField: 'intensidadeVentoKM',
            statistic: 'wind speed; averaging interval not specified',
            periodMinutes: null,
            heightM: 10,
          },
          rain: { rawField: 'precAcumulada', statistic: 'accumulation', periodMinutes: 60, heightM: 1.5 },
          gust: { rawField: null, statistic: null, missingReason: 'FIELD_NOT_PROVIDED' },
        },
        temperatureC: numberOrNull(properties.temperatura),
        humidityPercent: numberOrNull(properties.humidade),
        windSpeedKph: numberOrNull(properties.intensidadeVentoKM),
        windDirectionId: numberOrNull(properties.idDireccVento),
        windDirection: /^(N|NE|E|SE|S|SW|W|NW)$/.test(properties.descDirVento)
          ? properties.descDirVento
          : (WIND_DIRECTIONS[numberOrNull(properties.idDireccVento)] ?? null),
        precipitationMm: numberOrNull(properties.precAcumulada),
        pressureHpa: numberOrNull(properties.pressao),
        provenance: {
          synthetic: false,
          provider: 'IPMA',
          accessClass: 'PUBLIC_NO_AUTH',
          rawSourceProductId: rawSourceProduct?.id ?? null,
          checksumSha256: rawSourceProduct?.checksumSha256 ?? null,
          providerProductId: rawSourceProduct?.providerProductId ?? null,
          normalizerVersion: 'ipma-open-data-v1',
        },
      };
    })
    .filter(Boolean);
}

function normalizeWarnings(payload, rawSourceProduct, receivedAt = null) {
  if (!Array.isArray(payload)) throw new Error('ipma_warning_schema_drift');
  return payload.map((item, index) => ({
    id: `IPMA:${item.idAreaAviso ?? 'PT'}:${item.awarenessTypeName ?? 'warning'}:${item.startTime ?? index}`,
    areaId: item.idAreaAviso ? String(item.idAreaAviso) : null,
    areaName:
      IPMA_WARNING_AREAS[item.idAreaAviso] ??
      (item.idAreaAviso ? `IPMA warning area ${item.idAreaAviso}` : 'Portugal'),
    type: String(item.awarenessTypeName ?? 'Weather'),
    level: String(item.awarenessLevelID ?? 'unknown').toLowerCase(),
    description: String(item.text ?? '').trim(),
    startAt: utc(item.startTime),
    endAt: utc(item.endTime),
    issuedAt: null,
    receivedAt: rawSourceProduct?.receivedAt ?? receivedAt,
    provenance: {
      synthetic: false,
      provider: 'IPMA',
      accessClass: 'PUBLIC_NO_AUTH',
      rawSourceProductId: rawSourceProduct?.id ?? null,
      checksumSha256: rawSourceProduct?.checksumSha256 ?? null,
      providerProductId: rawSourceProduct?.providerProductId ?? null,
      normalizerVersion: 'ipma-open-data-v1',
    },
  }));
}
