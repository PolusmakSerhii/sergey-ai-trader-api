import { createHash } from 'node:crypto';
import { CORE_V2_D04_CONTRACT_VERSION, CORE_V2_D04_STATUS } from './core-v2-d04.js';
import { CORE_V2_D06_CONTRACT_VERSION, CORE_V2_D06_STATUS } from './core-v2-d06.js';

export const CORE_V2_D05_CONTRACT_VERSION = 'core-v2-d05-birth-safety-v1';
export const CORE_V2_D05_SOURCE_SCHEMA_VERSION = 'core-v2-d05-source-v1';
export const CORE_V2_D05_REFERENCE_VERSION = 'core-v2-evidence-ref-v1';
export const CORE_V2_D05_REASON_DICTIONARY_VERSION = 'core-v2-d05-reasons-v1';
export const CORE_V2_D05_MIN_CONFIRMED_CANDLES = 200;
export const CORE_V2_D05_MAX_TICKER_AGE_MS = 60_000;
export const CORE_V2_D05_MAX_CANDLE_AGE_MS = 24 * 60 * 60 * 1000 + 5 * 60 * 1000;

export const CORE_V2_D05_STATUS = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  UNAVAILABLE: 'UNAVAILABLE',
  INVALID: 'INVALID',
  STALE: 'STALE'
});

const DAY_MS = 86_400_000;
export const CORE_V2_D05_REASON_ORDER = Object.freeze([
  'MISSING_ANALYSIS_AT', 'INVALID_ANALYSIS_AT',
  'MISSING_CANONICAL_SYMBOL', 'INVALID_CANONICAL_SYMBOL', 'MISSING_INST_ID',
  'INSTRUMENT_IDENTITY_MISMATCH', 'NON_SWAP_INSTRUMENT',
  'INSTRUMENT_RECORD_MISSING', 'INSTRUMENT_RECORD_IDENTITY_MISMATCH',
  'INSTRUMENT_NOT_LIVE', 'METADATA_SOURCE_INVALID',
  'MISSING_METADATA_PROVENANCE', 'INVALID_METADATA_TIMESTAMP',
  'TICK_UNAVAILABLE', 'INVALID_TICK',
  'INVALID_ANALYSIS_PRICE', 'MISSING_TICKER_TIMESTAMP', 'INVALID_TICKER_TIMESTAMP',
  'TICKER_IDENTITY_MISMATCH', 'FUTURE_TICKER_TIMESTAMP', 'STALE_TICKER',
  'MISSING_DAILY_INTERVAL', 'CANDLE_IDENTITY_MISMATCH', 'MISSING_CANDLES',
  'INSUFFICIENT_HISTORY', 'INVALID_CANDLE_TIMESTAMP', 'DUPLICATE_CANDLE_TIMESTAMP',
  'UNORDERED_CANDLES', 'CANDLE_CONTINUITY_FAILURE', 'INVALID_CANDLE_OHLC',
  'UNCONFIRMED_CANDLE', 'FUTURE_CANDLE', 'STALE_LATEST_CANDLE',
  'D04_MISSING', 'D04_IDENTITY_MISMATCH', 'D04_INVALID_EXECUTABLE_GEOMETRY',
  'D06_MISSING', 'D06_IDENTITY_UNPROVEN', 'D06_INVALID'
]);
const REASON_ORDER = CORE_V2_D05_REASON_ORDER;
const REASON_SET = new Set(REASON_ORDER);
const OPTIONAL_D03_STATUSES = new Set(['AVAILABLE', 'UNAVAILABLE', 'NOT_IMPLEMENTED', 'INVALID']);
const OPTIONAL_D03_AVAILABILITY = new Set([...OPTIONAL_D03_STATUSES, 'OPTIONAL_MISSING']);
const REFERENCE_KEYS = Object.freeze([
  'version', 'schemaVersion', 'digestAlgorithm', 'digest', 'byteLength'
]);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
const epoch = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
const iso = value => epoch(value) === null ? null : new Date(value).toISOString();

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

function add(reasons, condition, code) {
  if (!condition) return;
  if (!REASON_SET.has(code)) throw new Error(`Uncontracted D05 reason code: ${code}`);
  reasons.add(code);
}

function orderedReasons(reasons) {
  return REASON_ORDER.filter(code => reasons.has(code));
}

function validateOptionalD03(d03) {
  if (d03 == null) return;
  if (!d03 || typeof d03 !== 'object' || Array.isArray(d03) ||
      typeof d03.status !== 'string' || !OPTIONAL_D03_STATUSES.has(d03.status)) {
    throw new TypeError('INVALID_OPTIONAL_D03_STATUS');
  }
}

export function encodeCoreV2D05ReasonCodes(reasonCodes) {
  if (!Array.isArray(reasonCodes)) throw new TypeError('MALFORMED_D05_REASON_CODES');
  if (reasonCodes.some(code => !REASON_SET.has(code))) throw new TypeError('UNKNOWN_D05_REASON_CODE');
  if (new Set(reasonCodes).size !== reasonCodes.length ||
      JSON.stringify(orderedReasons(new Set(reasonCodes))) !== JSON.stringify(reasonCodes)) {
    throw new TypeError('MALFORMED_D05_REASON_CODES');
  }
  let mask = 0n;
  for (const code of reasonCodes) {
    const index = REASON_ORDER.indexOf(code);
    mask |= 1n << BigInt(index);
  }
  return deepFreeze({ version: CORE_V2_D05_REASON_DICTIONARY_VERSION, bits: mask.toString(16) });
}

export function decodeCoreV2D05ReasonCodes(encoded) {
  if (!encoded || typeof encoded !== 'object' || Array.isArray(encoded) ||
      Object.keys(encoded).length !== 2 || encoded.version !== CORE_V2_D05_REASON_DICTIONARY_VERSION ||
      typeof encoded.bits !== 'string' || !/^(?:0|[1-9a-f][0-9a-f]*)$/.test(encoded.bits)) {
    throw new TypeError('MALFORMED_D05_REASON_ENCODING');
  }
  const mask = BigInt(`0x${encoded.bits}`);
  if ((mask >> BigInt(REASON_ORDER.length)) !== 0n) throw new TypeError('UNKNOWN_D05_REASON_BITS');
  return deepFreeze(REASON_ORDER.filter((_, index) => (mask & (1n << BigInt(index))) !== 0n));
}

function expectedInstId(symbol) {
  return /^[A-Z0-9]{1,20}USDT$/.test(symbol || '') ? `${symbol.slice(0, -4)}-USDT-SWAP` : null;
}

function validTick(value) {
  const text = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
  return typeof text === 'string' && /^(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text.trim()) &&
    Number.isFinite(Number(text)) && Number(text) > 0;
}

function validOhlc(candle) {
  return [candle?.open, candle?.high, candle?.low, candle?.close].every(positive) &&
    candle.high >= candle.low && candle.high >= Math.max(candle.open, candle.close) &&
    candle.low <= Math.min(candle.open, candle.close);
}

function normalizedD04(result) {
  return {
    version: result?.version ?? null, status: result?.status ?? null,
    reasonCode: result?.reasonCode ?? null, instId: result?.instId ?? null,
    tickSize: result?.tickSize ?? null, instrumentRecordObservedAt: result?.instrumentRecordObservedAt ?? null,
    quantizationStatus: result?.quantizationStatus ?? null, geometryDigest: result?.geometryDigest ?? null,
    executableGeometry: result?.executableGeometry ?? null
  };
}

function normalizedD06(result) {
  return {
    version: result?.version ?? null, status: result?.status ?? null,
    reasonCode: result?.reasonCode ?? null, atr14: result?.atr14 ?? null,
    atrPercent: result?.atrPercent ?? null, windowStart: result?.windowStart ?? null,
    windowEnd: result?.windowEnd ?? null, candleCount: result?.candleCount ?? null,
    gapAffectedCount: result?.gapAffectedCount ?? null, sourceDigest: result?.sourceDigest ?? null
  };
}

export function normalizeCoreV2D05Source(input = {}) {
  validateOptionalD03(input.d03);
  const candles = Array.isArray(input.candles) ? input.candles : [];
  return deepFreeze({
    version: CORE_V2_D05_CONTRACT_VERSION,
    identity: {
      canonicalSymbol: input.canonicalSymbol ?? null, instId: input.instId ?? null,
      instrumentType: input.instrumentType ?? null
    },
    analysis: { at: iso(input.analysisAt), price: positive(input.analysisPrice) ? input.analysisPrice : null },
    instrument: {
      metadataSource: input.metadataSource ?? null,
      observedAt: iso(input.instrumentRecordObservedAt),
      record: input.instrumentRecord ? {
        instId: input.instrumentRecord.instId ?? null, instType: input.instrumentRecord.instType ?? null,
        state: input.instrumentRecord.state ?? null, tickSz: input.instrumentRecord.tickSz ?? null
      } : null
    },
    ticker: {
      instId: input.ticker?.instId ?? null,
      observedAt: iso(input.ticker?.timestamp)
    },
    dailyCandles: {
      instId: input.candleInstId ?? null, interval: input.candleInterval ?? null,
      source: input.candleSource ?? null,
      candles: candles.map(candle => ({
        timestamp: iso(candle?.timestamp), open: candle?.open ?? null, high: candle?.high ?? null,
        low: candle?.low ?? null, close: candle?.close ?? null, confirmed: candle?.confirmed === true
      }))
    },
    requiredSources: {
      d04: normalizedD04(input.d04),
      d06: normalizedD06(input.d06),
      d06Source: input.d06Source ? {
        canonicalSymbol: input.d06Source.canonicalSymbol ?? null,
        instId: input.d06Source.instId ?? null,
        instrumentType: input.d06Source.instrumentType ?? null,
        sourceDigest: input.d06Source.sourceDigest ?? null
      } : null
    },
    optionalSources: { d03: input.d03 == null ? null : {
      version: input.d03.version ?? null, status: input.d03.status ?? null,
      reasonCode: input.d03.reasonCode ?? null, sourceDigest: input.d03.sourceDigest ?? null
    } }
  });
}

export function serializeCoreV2D05Source(input = {}) {
  return JSON.stringify(normalizeCoreV2D05Source(input));
}

export function createCoreV2D05SourceReference(input = {}) {
  const serialized = serializeCoreV2D05Source(input);
  return deepFreeze({
    version: CORE_V2_D05_REFERENCE_VERSION,
    schemaVersion: CORE_V2_D05_SOURCE_SCHEMA_VERSION,
    digestAlgorithm: 'sha256',
    digest: createHash('sha256').update(serialized, 'utf8').digest('hex'),
    byteLength: Buffer.byteLength(serialized, 'utf8')
  });
}

export function validateCoreV2D05SourceReferenceDetailed(reference) {
  if (!reference || typeof reference !== 'object' || Array.isArray(reference)) {
    return deepFreeze({ valid: false, reasonCode: 'REFERENCE_NOT_OBJECT' });
  }
  const keys = Object.keys(reference);
  if (keys.some(key => !REFERENCE_KEYS.includes(key)) ||
      REFERENCE_KEYS.some(key => !Object.hasOwn(reference, key))) {
    return deepFreeze({ valid: false, reasonCode: 'REFERENCE_PROPERTY_SET_INVALID' });
  }
  if (reference.version !== CORE_V2_D05_REFERENCE_VERSION) {
    return deepFreeze({ valid: false, reasonCode: 'REFERENCE_VERSION_UNSUPPORTED' });
  }
  if (reference.schemaVersion !== CORE_V2_D05_SOURCE_SCHEMA_VERSION) {
    return deepFreeze({ valid: false, reasonCode: 'REFERENCE_SCHEMA_UNSUPPORTED' });
  }
  if (reference.digestAlgorithm !== 'sha256') {
    return deepFreeze({ valid: false, reasonCode: 'REFERENCE_DIGEST_ALGORITHM_UNSUPPORTED' });
  }
  if (!/^[a-f0-9]{64}$/.test(reference.digest)) {
    return deepFreeze({ valid: false, reasonCode: 'REFERENCE_DIGEST_INVALID' });
  }
  if (!Number.isSafeInteger(reference.byteLength) || reference.byteLength <= 0) {
    return deepFreeze({ valid: false, reasonCode: 'REFERENCE_BYTE_LENGTH_INVALID' });
  }
  if (Buffer.byteLength(JSON.stringify(reference), 'utf8') > 256) {
    return deepFreeze({ valid: false, reasonCode: 'REFERENCE_TOO_LARGE' });
  }
  return deepFreeze({ valid: true, reasonCode: null });
}

export function validateCoreV2D05SourceReference(reference) {
  return validateCoreV2D05SourceReferenceDetailed(reference).valid;
}

function statusFor(reasons) {
  if (!reasons.length) return CORE_V2_D05_STATUS.AVAILABLE;
  if (reasons.some(code => code.startsWith('STALE_'))) return CORE_V2_D05_STATUS.STALE;
  const unavailable = new Set([
    'MISSING_ANALYSIS_AT', 'MISSING_CANONICAL_SYMBOL', 'MISSING_INST_ID',
    'INSTRUMENT_RECORD_MISSING', 'METADATA_SOURCE_INVALID',
    'MISSING_METADATA_PROVENANCE', 'TICK_UNAVAILABLE',
    'MISSING_TICKER_TIMESTAMP', 'MISSING_DAILY_INTERVAL', 'MISSING_CANDLES',
    'INSUFFICIENT_HISTORY', 'D04_MISSING', 'D06_MISSING'
  ]);
  return reasons.some(code => !unavailable.has(code)) ? CORE_V2_D05_STATUS.INVALID : CORE_V2_D05_STATUS.UNAVAILABLE;
}

export function evaluateCoreV2D05(input = {}) {
  validateOptionalD03(input.d03);
  const reasons = new Set();
  const analysisAt = epoch(input.analysisAt);
  add(reasons, input.analysisAt == null, 'MISSING_ANALYSIS_AT');
  add(reasons, input.analysisAt != null && analysisAt === null, 'INVALID_ANALYSIS_AT');
  add(reasons, !nonempty(input.canonicalSymbol), 'MISSING_CANONICAL_SYMBOL');
  add(reasons, nonempty(input.canonicalSymbol) && !/^[A-Z0-9]{1,20}USDT$/.test(input.canonicalSymbol),
    'INVALID_CANONICAL_SYMBOL');
  add(reasons, !nonempty(input.instId), 'MISSING_INST_ID');
  const expected = expectedInstId(input.canonicalSymbol);
  add(reasons, nonempty(input.instId) && expected !== null && input.instId !== expected,
    'INSTRUMENT_IDENTITY_MISMATCH');
  add(reasons, input.instrumentType !== 'SWAP', 'NON_SWAP_INSTRUMENT');

  const record = input.instrumentRecord;
  add(reasons, !record, 'INSTRUMENT_RECORD_MISSING');
  add(reasons, record && (record.instId !== input.instId || record.instType !== 'SWAP'),
    'INSTRUMENT_RECORD_IDENTITY_MISMATCH');
  add(reasons, record && record.state !== 'live', 'INSTRUMENT_NOT_LIVE');
  add(reasons, input.metadataSource !== 'OKX_PUBLIC_INSTRUMENTS', 'METADATA_SOURCE_INVALID');
  add(reasons, input.instrumentRecordObservedAt == null, 'MISSING_METADATA_PROVENANCE');
  const metadataAt = epoch(input.instrumentRecordObservedAt);
  add(reasons, input.instrumentRecordObservedAt != null &&
    (metadataAt === null || (analysisAt !== null && metadataAt > analysisAt)), 'INVALID_METADATA_TIMESTAMP');
  add(reasons, record && (record.tickSz == null || record.tickSz === ''), 'TICK_UNAVAILABLE');
  add(reasons, record && record.tickSz != null && record.tickSz !== '' && !validTick(record.tickSz),
    'INVALID_TICK');

  add(reasons, !positive(input.analysisPrice), 'INVALID_ANALYSIS_PRICE');
  const tickerAt = epoch(input.ticker?.timestamp);
  add(reasons, input.ticker?.timestamp == null, 'MISSING_TICKER_TIMESTAMP');
  add(reasons, input.ticker?.timestamp != null && tickerAt === null, 'INVALID_TICKER_TIMESTAMP');
  add(reasons, input.ticker && input.ticker.instId !== input.instId, 'TICKER_IDENTITY_MISMATCH');
  add(reasons, analysisAt !== null && tickerAt !== null && tickerAt > analysisAt, 'FUTURE_TICKER_TIMESTAMP');
  const tickerAgeMs = analysisAt !== null && tickerAt !== null ? analysisAt - tickerAt : null;
  add(reasons, tickerAgeMs !== null && tickerAgeMs > CORE_V2_D05_MAX_TICKER_AGE_MS, 'STALE_TICKER');

  add(reasons, input.candleInterval !== '1D', 'MISSING_DAILY_INTERVAL');
  add(reasons, input.candleInstId !== input.instId, 'CANDLE_IDENTITY_MISMATCH');
  const candles = Array.isArray(input.candles) ? input.candles : [];
  add(reasons, !Array.isArray(input.candles), 'MISSING_CANDLES');
  const confirmedCount = candles.filter(candle => candle?.confirmed === true).length;
  add(reasons, confirmedCount < CORE_V2_D05_MIN_CONFIRMED_CANDLES, 'INSUFFICIENT_HISTORY');
  add(reasons, candles.some(candle => candle?.confirmed !== true), 'UNCONFIRMED_CANDLE');
  add(reasons, candles.some(candle => !validOhlc(candle)), 'INVALID_CANDLE_OHLC');
  const times = candles.map(candle => epoch(candle?.timestamp));
  add(reasons, times.some(time => time === null), 'INVALID_CANDLE_TIMESTAMP');
  const validTimes = times.every(time => time !== null);
  add(reasons, validTimes && new Set(times).size !== times.length, 'DUPLICATE_CANDLE_TIMESTAMP');
  add(reasons, validTimes && times.some((time, index) => index > 0 && time < times[index - 1]),
    'UNORDERED_CANDLES');
  const orderedUnique = validTimes && new Set(times).size === times.length &&
    !times.some((time, index) => index > 0 && time < times[index - 1]);
  const continuous = orderedUnique && !times.some((time, index) => index > 0 && time - times[index - 1] !== DAY_MS);
  add(reasons, orderedUnique && !continuous, 'CANDLE_CONTINUITY_FAILURE');
  add(reasons, analysisAt !== null && validTimes && times.some(time => time + DAY_MS > analysisAt), 'FUTURE_CANDLE');
  const latestCloseAt = orderedUnique && times.length ? times.at(-1) + DAY_MS : null;
  const latestCandleCloseAgeMs = analysisAt !== null && latestCloseAt !== null ? analysisAt - latestCloseAt : null;
  add(reasons, latestCandleCloseAgeMs !== null && latestCandleCloseAgeMs > CORE_V2_D05_MAX_CANDLE_AGE_MS,
    'STALE_LATEST_CANDLE');

  const d04 = input.d04;
  add(reasons, !d04 || d04.version !== CORE_V2_D04_CONTRACT_VERSION ||
    d04.status === CORE_V2_D04_STATUS.UNAVAILABLE, 'D04_MISSING');
  add(reasons, d04?.status === CORE_V2_D04_STATUS.AVAILABLE && d04.instId !== input.instId,
    'D04_IDENTITY_MISMATCH');
  add(reasons, d04 && (d04.status === CORE_V2_D04_STATUS.INVALID || !d04.executableGeometry ||
    d04.quantizationStatus === 'INVALID_AFTER_QUANTIZATION'), 'D04_INVALID_EXECUTABLE_GEOMETRY');
  const d06 = input.d06;
  add(reasons, !d06 || d06.version !== CORE_V2_D06_CONTRACT_VERSION ||
    d06.status === CORE_V2_D06_STATUS.UNAVAILABLE, 'D06_MISSING');
  add(reasons, d06?.status === CORE_V2_D06_STATUS.AVAILABLE &&
    (!input.d06Source || input.d06Source.canonicalSymbol !== input.canonicalSymbol ||
      input.d06Source.instId !== input.instId || input.d06Source.instrumentType !== 'SWAP' ||
      input.d06Source.sourceDigest !== d06.sourceDigest), 'D06_IDENTITY_UNPROVEN');
  add(reasons, d06 && d06.status === CORE_V2_D06_STATUS.INVALID, 'D06_INVALID');
  const reasonCodes = orderedReasons(reasons);
  const reference = createCoreV2D05SourceReference(input);
  const instrumentAvailable = !reasonCodes.some(code => ['MISSING_CANONICAL_SYMBOL', 'INVALID_CANONICAL_SYMBOL',
    'MISSING_INST_ID', 'INSTRUMENT_IDENTITY_MISMATCH', 'NON_SWAP_INSTRUMENT', 'INSTRUMENT_RECORD_MISSING',
    'INSTRUMENT_RECORD_IDENTITY_MISMATCH', 'INSTRUMENT_NOT_LIVE', 'METADATA_SOURCE_INVALID',
    'MISSING_METADATA_PROVENANCE', 'INVALID_METADATA_TIMESTAMP', 'TICK_UNAVAILABLE', 'INVALID_TICK'].includes(code));
  const tickerAvailable = !reasonCodes.some(code => code === 'INVALID_ANALYSIS_PRICE' || code.includes('TICKER'));
  const candlesAvailable = !reasonCodes.some(code => code.includes('CANDLE') ||
    ['MISSING_DAILY_INTERVAL', 'INSUFFICIENT_HISTORY'].includes(code));
  const requiredSourceAvailability = {
    required: instrumentAvailable && tickerAvailable && candlesAvailable &&
      d04?.status === CORE_V2_D04_STATUS.AVAILABLE && d04.instId === input.instId &&
      d06?.status === CORE_V2_D06_STATUS.AVAILABLE && !reasonCodes.includes('D06_IDENTITY_UNPROVEN')
      ? 'AVAILABLE' : 'UNAVAILABLE',
    instrument: instrumentAvailable ? 'AVAILABLE' : 'UNAVAILABLE',
    ticker: tickerAvailable ? 'AVAILABLE' : 'UNAVAILABLE',
    candles: candlesAvailable ? 'AVAILABLE' : 'UNAVAILABLE',
    d04: d04?.status === CORE_V2_D04_STATUS.AVAILABLE ? 'AVAILABLE' : d04?.status ?? 'UNAVAILABLE',
    d06: d06?.status === CORE_V2_D06_STATUS.AVAILABLE ? 'AVAILABLE' : d06?.status ?? 'UNAVAILABLE',
    d03: input.d03 == null ? 'OPTIONAL_MISSING' : input.d03.status ?? 'OPTIONAL_MISSING'
  };
  const eligible = reasonCodes.length === 0;
  return deepFreeze({
    version: CORE_V2_D05_CONTRACT_VERSION,
    status: statusFor(reasonCodes), eligible,
    reasonCode: reasonCodes[0] ?? null, reasonCodes,
    requiredSourceAvailability,
    instrumentIdentity: {
      valid: !reasonCodes.some(code => code.includes('IDENTITY') || code === 'NON_SWAP_INSTRUMENT'),
      canonicalSymbol: nonempty(input.canonicalSymbol) ? input.canonicalSymbol : null,
      instId: nonempty(input.instId) ? input.instId : null
    },
    tickerAgeMs: tickerAgeMs !== null && tickerAgeMs >= 0 ? tickerAgeMs : null,
    candleCount: confirmedCount,
    latestCloseAgeMs: latestCandleCloseAgeMs !== null && latestCandleCloseAgeMs >= 0
      ? latestCandleCloseAgeMs : null,
    continuity: continuous ? 'PASS' : 'FAIL',
    sourceDigest: reference.digest,
    sourceByteLength: reference.byteLength
  });
}

export function createCoreV2D05InlineEvidence(result) {
  if (result?.version !== CORE_V2_D05_CONTRACT_VERSION ||
      !Object.values(CORE_V2_D05_STATUS).includes(result?.status) || !Array.isArray(result?.reasonCodes)) {
    throw new TypeError('Invalid Core v2 D05 result');
  }
  const canonicalReasons = orderedReasons(new Set(result.reasonCodes));
  if (result.reasonCodes.some(code => !REASON_SET.has(code)) ||
      !Array.isArray(result.reasonCodes) || new Set(result.reasonCodes).size !== result.reasonCodes.length ||
      JSON.stringify(canonicalReasons) !== JSON.stringify(result.reasonCodes) ||
      result.reasonCode !== (result.reasonCodes[0] ?? null)) {
    throw new TypeError('Invalid Core v2 D05 reason codes');
  }
  assertEligibilityInvariant(result);
  const boundedInteger = value => value === null ||
    (Number.isSafeInteger(value) && value >= 0);
  if (![result.tickerAgeMs, result.candleCount, result.latestCloseAgeMs].every(boundedInteger) ||
      !['PASS', 'FAIL'].includes(result.continuity) || !/^[a-f0-9]{64}$/.test(result.sourceDigest || '') ||
      !['AVAILABLE', 'UNAVAILABLE'].includes(result.requiredSourceAvailability?.required) ||
      !Object.values(CORE_V2_D04_STATUS).includes(result.requiredSourceAvailability?.d04) ||
      !Object.values(CORE_V2_D06_STATUS).includes(result.requiredSourceAvailability?.d06) ||
      !OPTIONAL_D03_AVAILABILITY.has(result.requiredSourceAvailability?.d03)) {
    throw new TypeError('Invalid Core v2 D05 bounded fields');
  }
  return deepFreeze({
    version: result.version, status: result.status, eligible: result.eligible,
    reasonCodes: [...result.reasonCodes], tickerAgeMs: result.tickerAgeMs,
    candleCount: result.candleCount,
    latestCloseAgeMs: result.latestCloseAgeMs,
    continuity: result.continuity,
    sources: {
      required: result.requiredSourceAvailability.required,
      d04: result.requiredSourceAvailability.d04,
      d06: result.requiredSourceAvailability.d06,
      d03: result.requiredSourceAvailability.d03
    },
    sourceDigest: result.sourceDigest
  });
}

function assertEligibilityInvariant(result) {
  const noReasons = result.reasonCodes.length === 0;
  if (result.eligible !== noReasons || result.status !== statusFor(result.reasonCodes)) {
    throw new TypeError('D05_ELIGIBILITY_INVARIANT_FAILED');
  }
}

export function createCoreV2D05CompactEvidence(result, reference = null) {
  const inline = createCoreV2D05InlineEvidence(result);
  assertEligibilityInvariant(result);
  if (reference !== null) {
    const validation = validateCoreV2D05SourceReferenceDetailed(reference);
    if (!validation.valid) throw new TypeError(validation.reasonCode);
    if (reference.digest !== inline.sourceDigest) throw new TypeError('D05_SOURCE_DIGEST_MISMATCH');
  }
  return deepFreeze({
    reasonEncoding: encodeCoreV2D05ReasonCodes(inline.reasonCodes),
    tickerAgeMs: inline.tickerAgeMs,
    candleCount: inline.candleCount,
    latestCloseAgeMs: inline.latestCloseAgeMs,
    continuity: inline.continuity,
    sources: structuredClone(inline.sources),
    ...(reference === null ? { sourceDigest: inline.sourceDigest } : {})
  });
}

export function expandCoreV2D05CompactEvidence(compact, measurementVersion, reference = null) {
  if (!compact || typeof compact !== 'object' || Array.isArray(compact)) {
    throw new TypeError('MALFORMED_D05_COMPACT_EVIDENCE');
  }
  const reasonCodes = decodeCoreV2D05ReasonCodes(compact.reasonEncoding);
  if (!measurementVersion || measurementVersion.version !== CORE_V2_D05_CONTRACT_VERSION ||
      !Object.values(CORE_V2_D05_STATUS).includes(measurementVersion.status) ||
      measurementVersion.reasonCode !== (reasonCodes[0] ?? null)) {
    throw new TypeError('D05_MEASUREMENT_VERSION_MISMATCH');
  }
  const eligible = measurementVersion.status === CORE_V2_D05_STATUS.AVAILABLE && reasonCodes.length === 0;
  if (measurementVersion.status !== statusFor(reasonCodes) || eligible !== (reasonCodes.length === 0)) {
    throw new TypeError('D05_ELIGIBILITY_INVARIANT_FAILED');
  }
  let sourceDigest = compact.sourceDigest;
  if (sourceDigest == null) {
    const validation = validateCoreV2D05SourceReferenceDetailed(reference);
    if (!validation.valid) throw new TypeError(validation.reasonCode);
    sourceDigest = reference.digest;
  } else if (reference !== null && reference.digest !== sourceDigest) {
    throw new TypeError('D05_SOURCE_DIGEST_MISMATCH');
  }
  return deepFreeze({
    version: measurementVersion.version,
    status: measurementVersion.status,
    eligible,
    reasonCodes,
    tickerAgeMs: compact.tickerAgeMs,
    candleCount: compact.candleCount,
    latestCloseAgeMs: compact.latestCloseAgeMs,
    continuity: compact.continuity,
    sources: structuredClone(compact.sources),
    sourceDigest
  });
}

export function applyCoreV2D05Gate(result, artifact) {
  const allowed = result?.version === CORE_V2_D05_CONTRACT_VERSION &&
    result.status === CORE_V2_D05_STATUS.AVAILABLE && result.eligible === true;
  return deepFreeze({ allowed, artifact: allowed ? artifact : null,
    reasonCode: allowed ? null : result?.reasonCode || 'D05_NOT_ELIGIBLE' });
}

export const gateCoreV2Plan = applyCoreV2D05Gate;
export const gateCoreV2APlus = applyCoreV2D05Gate;
export const gateCoreV2Candidate = applyCoreV2D05Gate;
export const gateCoreV2Registration = applyCoreV2D05Gate;

export function measureCoreV2D05InlineBytes(result) {
  return Buffer.byteLength(JSON.stringify(createCoreV2D05InlineEvidence(result)), 'utf8');
}
