// Decoded size served on a production cache MISS on 2026-12-01 (RU detail).
export const VALIDATED_RELAY_MAX_BYTES=5_609_115;

export function validateRelayLimit(bytes) {
  if(!Number.isSafeInteger(bytes)||bytes<=0||bytes>VALIDATED_RELAY_MAX_BYTES) throw Error('EUROPE_INVALID_RELAY_LIMIT');
  return bytes;
}
