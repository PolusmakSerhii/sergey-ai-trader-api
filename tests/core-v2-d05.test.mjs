import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  CORE_V2_D05_CONTRACT_VERSION, CORE_V2_D05_MAX_CANDLE_AGE_MS,
  CORE_V2_D05_MIN_CONFIRMED_CANDLES, CORE_V2_D05_REASON_DICTIONARY_VERSION,
  CORE_V2_D05_REASON_ORDER, CORE_V2_D05_REFERENCE_VERSION, CORE_V2_D05_SOURCE_SCHEMA_VERSION,
  CORE_V2_D05_STATUS, applyCoreV2D05Gate, createCoreV2D05CompactEvidence,
  createCoreV2D05InlineEvidence, createCoreV2D05SourceReference, decodeCoreV2D05ReasonCodes,
  encodeCoreV2D05ReasonCodes, evaluateCoreV2D05, expandCoreV2D05CompactEvidence,
  gateCoreV2APlus, gateCoreV2Candidate, gateCoreV2Plan,
  gateCoreV2Registration, normalizeCoreV2D05Source, serializeCoreV2D05Source,
  validateCoreV2D05SourceReference, validateCoreV2D05SourceReferenceDetailed
} from '../lib/core-v2-d05.js';
import {
  CORE_V2_D04_METADATA_SOURCE, evaluateCoreV2D04
} from '../lib/core-v2-d04.js';
import {
  CORE_V2_D06_SOURCE_KIND, evaluateCoreV2D06
} from '../lib/core-v2-d06.js';
import {
  appendCoreV2D04Evidence, appendCoreV2D05Evidence, appendCoreV2D06Evidence,
  assertCoreV2RegistrationReadyEvidenceSize, compactCoreV2Evidence,
  CORE_V2_EVIDENCE_MAX_BYTES, CORE_V2_EVIDENCE_SAFE_INLINE_TARGET,
  createCoreV2BirthEvidence, EVIDENCE_STATUS,
  expandCoreV2EvidenceForAudit, measureCoreV2EvidenceBytes, serializeCoreV2Evidence
} from '../lib/core-v2-evidence.js';

const DAY_MS = 86_400_000;
const ANALYSIS_MS = Date.parse('2026-11-29T00:00:00.000Z');
const ANALYSIS_AT = new Date(ANALYSIS_MS).toISOString();

function candles(count = 200, latestCloseMs = ANALYSIS_MS) {
  const firstOpen = latestCloseMs - count * DAY_MS;
  return Array.from({ length: count }, (_, index) => ({
    timestamp: new Date(firstOpen + index * DAY_MS).toISOString(),
    open: 100, high: 102, low: 98, close: 101, confirmed: true
  }));
}

function d04(overrides = {}) {
  return evaluateCoreV2D04({
    canonicalSymbol: 'BTCUSDT', instId: 'BTC-USDT-SWAP', instrumentType: 'SWAP', direction: 'Long',
    metadataSource: CORE_V2_D04_METADATA_SOURCE,
    instrumentRecord: { instId: 'BTC-USDT-SWAP', instType: 'SWAP', tickSz: '0.1', state: 'live' },
    instrumentRecordObservedAt: '2026-11-28T23:59:00.000Z', evaluatedAt: ANALYSIS_AT,
    geometry: { plannedEntry: '100', entryZoneLow: '99.5', entryZoneHigh: '100.5',
      initialStopLoss: '98', takeProfit1: '102', takeProfit2: '104', takeProfit3: '106' },
    ...overrides
  });
}

function d06(overrides = {}) {
  const values = candles(15);
  return evaluateCoreV2D06({
    canonicalSymbol: 'BTCUSDT', instId: 'BTC-USDT-SWAP', instrumentType: 'SWAP',
    source: 'OKX BTC-USDT-SWAP confirmed daily candles', sourceKind: CORE_V2_D06_SOURCE_KIND,
    sourceObservedAt: ANALYSIS_AT, evaluatedAt: ANALYSIS_AT, referencePrice: 100,
    candles: values, ...overrides
  });
}

function validInput(overrides = {}) {
  const d06Result = d06();
  return {
    canonicalSymbol: 'BTCUSDT', instId: 'BTC-USDT-SWAP', instrumentType: 'SWAP',
    analysisAt: ANALYSIS_AT, analysisPrice: 100,
    metadataSource: CORE_V2_D04_METADATA_SOURCE,
    instrumentRecordObservedAt: '2026-11-28T23:59:00.000Z',
    instrumentRecord: { instId: 'BTC-USDT-SWAP', instType: 'SWAP', tickSz: '0.1', state: 'live' },
    ticker: { instId: 'BTC-USDT-SWAP', timestamp: '2026-11-28T23:59:00.000Z' },
    candleInstId: 'BTC-USDT-SWAP', candleInterval: '1D',
    candleSource: 'OKX BTC-USDT-SWAP confirmed daily candles', candles: candles(),
    d04: d04(), d06: d06Result,
    d06Source: { canonicalSymbol: 'BTCUSDT', instId: 'BTC-USDT-SWAP', instrumentType: 'SWAP',
      sourceDigest: d06Result.sourceDigest },
    d03: null,
    ...overrides
  };
}

function birthInput() {
  return {
    canonicalSymbol: 'BTCUSDT', marketSymbol: 'BTCUSDT', instId: 'BTC-USDT-SWAP', instrumentType: 'SWAP',
    direction: 'Long', originAt: ANALYSIS_AT, analysisAt: ANALYSIS_AT, analysisPrice: 100,
    priceSource: 'OKX', priceObservedAt: '2026-11-28T23:59:00.000Z', candleSource: 'OKX',
    candleFirstOpenAt: candles()[0].timestamp, candleLastConfirmedCloseAt: ANALYSIS_AT,
    instrumentSource: 'OKX public instruments', instrumentRecordObservedAt: '2026-11-28T23:59:00.000Z',
    atr: 2, tickSize: 0.1, plan: { plannedEntry: 100, entryZone: { low: 99.5, high: 100.5 },
      initialStopLoss: 98, takeProfit1: 102, takeProfit2: 104, takeProfit3: 106 }
  };
}

function promotedBeforeD05() {
  let evidence = compactCoreV2Evidence(createCoreV2BirthEvidence(birthInput()));
  evidence = appendCoreV2D06Evidence(evidence, {
    canonicalSymbol: 'BTCUSDT', instId: 'BTC-USDT-SWAP', instrumentType: 'SWAP',
    source: 'OKX BTC-USDT-SWAP confirmed daily candles', sourceKind: CORE_V2_D06_SOURCE_KIND,
    sourceObservedAt: ANALYSIS_AT, evaluatedAt: ANALYSIS_AT, referencePrice: 100, candles: candles(15)
  });
  return appendCoreV2D04Evidence(evidence, {
    canonicalSymbol: 'BTCUSDT', instId: 'BTC-USDT-SWAP', instrumentType: 'SWAP', direction: 'Long',
    metadataSource: CORE_V2_D04_METADATA_SOURCE,
    instrumentRecord: { instId: 'BTC-USDT-SWAP', instType: 'SWAP', tickSz: '0.1', state: 'live' },
    instrumentRecordObservedAt: '2026-11-28T23:59:00.000Z', evaluatedAt: ANALYSIS_AT,
    geometry: { plannedEntry: '100', entryZoneLow: '99.5', entryZoneHigh: '100.5',
      initialStopLoss: '98', takeProfit1: '102', takeProfit2: '104', takeProfit3: '106' }
  });
}

test('complete valid input is eligible and deterministic', () => {
  const first = evaluateCoreV2D05(validInput());
  const second = evaluateCoreV2D05(validInput());
  assert.equal(first.version, CORE_V2_D05_CONTRACT_VERSION);
  assert.equal(first.status, CORE_V2_D05_STATUS.AVAILABLE);
  assert.equal(first.eligible, true);
  assert.deepEqual(first, second);
  assert.equal(first.candleCount, CORE_V2_D05_MIN_CONFIRMED_CANDLES);
});

test('identity failures are explicit and fail closed', () => {
  const cases = [
    [{ canonicalSymbol: null }, 'MISSING_CANONICAL_SYMBOL'],
    [{ instId: null }, 'MISSING_INST_ID'],
    [{ instId: 'ETH-USDT-SWAP' }, 'INSTRUMENT_IDENTITY_MISMATCH'],
    [{ instrumentType: 'SPOT' }, 'NON_SWAP_INSTRUMENT'],
    [{ instrumentRecord: { instId: 'ETH-USDT-SWAP', instType: 'SWAP', tickSz: '0.1', state: 'live' } },
      'INSTRUMENT_RECORD_IDENTITY_MISMATCH'],
    [{ instrumentRecord: { instId: 'BTC-USDT-SWAP', instType: 'SWAP', tickSz: '0.1', state: 'suspend' } },
      'INSTRUMENT_NOT_LIVE']
  ];
  for (const [override, code] of cases) {
    const result = evaluateCoreV2D05(validInput(override));
    assert.equal(result.eligible, false);
    assert(result.reasonCodes.includes(code));
  }
});

test('authoritative tick and provenance are mandatory', () => {
  for (const [tickSz, code] of [[null, 'TICK_UNAVAILABLE'], ['0', 'INVALID_TICK']]) {
    const result = evaluateCoreV2D05(validInput({
      instrumentRecord: { instId: 'BTC-USDT-SWAP', instType: 'SWAP', tickSz, state: 'live' }
    }));
    assert(result.reasonCodes.includes(code));
  }
  assert(evaluateCoreV2D05(validInput({ instrumentRecordObservedAt: null })).reasonCodes
    .includes('MISSING_METADATA_PROVENANCE'));
});

test('ticker and analysis validation are fail closed', () => {
  const cases = [
    [{ analysisPrice: 0 }, 'INVALID_ANALYSIS_PRICE'],
    [{ ticker: { instId: 'BTC-USDT-SWAP' } }, 'MISSING_TICKER_TIMESTAMP'],
    [{ ticker: { instId: 'ETH-USDT-SWAP', timestamp: '2026-11-28T23:59:00.000Z' } },
      'TICKER_IDENTITY_MISMATCH'],
    [{ ticker: { instId: 'BTC-USDT-SWAP', timestamp: '2026-11-28T23:58:59.999Z' } }, 'STALE_TICKER'],
    [{ ticker: { instId: 'BTC-USDT-SWAP', timestamp: '2026-11-29T00:00:00.001Z' } },
      'FUTURE_TICKER_TIMESTAMP']
  ];
  for (const [override, code] of cases) {
    assert(evaluateCoreV2D05(validInput(override)).reasonCodes.includes(code));
  }
});

test('ticker exact 60000ms boundary passes', () => {
  const result = evaluateCoreV2D05(validInput());
  assert.equal(result.tickerAgeMs, 60_000);
  assert(!result.reasonCodes.includes('STALE_TICKER'));
});

test('199 candles fail and 200 pass', () => {
  assert(evaluateCoreV2D05(validInput({ candles: candles(199) })).reasonCodes
    .includes('INSUFFICIENT_HISTORY'));
  assert.equal(evaluateCoreV2D05(validInput()).eligible, true);
});

test('daily candle structural failures are explicit', () => {
  const duplicate = candles(); duplicate[20].timestamp = duplicate[19].timestamp;
  const unordered = candles(); [unordered[20], unordered[21]] = [unordered[21], unordered[20]];
  const gap = candles();
  for (let index = 20; index < gap.length; index += 1) {
    gap[index].timestamp = new Date(Date.parse(gap[index].timestamp) + DAY_MS).toISOString();
  }
  const malformed = candles(); malformed[20].high = 97;
  const unconfirmed = candles(); unconfirmed[20].confirmed = false;
  const future = candles(); future[199].timestamp = ANALYSIS_AT;
  const cases = [
    [{ candles: duplicate }, 'DUPLICATE_CANDLE_TIMESTAMP'],
    [{ candles: unordered }, 'UNORDERED_CANDLES'],
    [{ candles: gap }, 'CANDLE_CONTINUITY_FAILURE'],
    [{ candleInterval: null }, 'MISSING_DAILY_INTERVAL'],
    [{ candles: malformed }, 'INVALID_CANDLE_OHLC'],
    [{ candles: unconfirmed }, 'UNCONFIRMED_CANDLE'],
    [{ candles: future }, 'FUTURE_CANDLE']
  ];
  for (const [override, code] of cases) assert(evaluateCoreV2D05(validInput(override)).reasonCodes.includes(code));
});

test('latest candle freshness uses close time with exact boundary', () => {
  const boundaryClose = ANALYSIS_MS - CORE_V2_D05_MAX_CANDLE_AGE_MS;
  const boundary = evaluateCoreV2D05(validInput({ candles: candles(200, boundaryClose) }));
  assert.equal(boundary.latestCloseAgeMs, CORE_V2_D05_MAX_CANDLE_AGE_MS);
  assert(!boundary.reasonCodes.includes('STALE_LATEST_CANDLE'));
  const stale = evaluateCoreV2D05(validInput({ candles: candles(200, boundaryClose - 1) }));
  assert(stale.reasonCodes.includes('STALE_LATEST_CANDLE'));
});

test('D04 and D06 are mandatory while absent D03 is optional', () => {
  assert(evaluateCoreV2D05(validInput({ d04: null })).reasonCodes.includes('D04_MISSING'));
  assert(evaluateCoreV2D05(validInput({ d06: null })).reasonCodes.includes('D06_MISSING'));
  assert(evaluateCoreV2D05(validInput({ d06Source: null })).reasonCodes.includes('D06_IDENTITY_UNPROVEN'));
  const optional = evaluateCoreV2D05(validInput({ d03: null }));
  assert.equal(optional.eligible, true);
  assert.equal(optional.requiredSourceAvailability.d03, 'OPTIONAL_MISSING');
  assert.equal(optional.requiredSourceAvailability.required, 'AVAILABLE');
  assert.equal(evaluateCoreV2D05(validInput({ d03: { status: 'INVALID' } })).eligible, true);
  const badD04 = d04({ geometry: { plannedEntry: '100', entryZoneLow: '100.01', entryZoneHigh: '100.09',
    initialStopLoss: '98', takeProfit1: '102', takeProfit2: '104', takeProfit3: '106' } });
  assert(evaluateCoreV2D05(validInput({ d04: badD04 })).reasonCodes
    .includes('D04_INVALID_EXECUTABLE_GEOMETRY'));
  const badCandles = candles(14); badCandles[2].timestamp = badCandles[1].timestamp;
  assert(evaluateCoreV2D05(validInput({ d06: d06({ candles: badCandles }) })).reasonCodes.includes('D06_INVALID'));
});

test('multiple failures use deterministic bounded reason ordering', () => {
  const result = evaluateCoreV2D05(validInput({ canonicalSymbol: null, instId: null, analysisPrice: 0,
    ticker: {}, candles: [] }));
  assert.deepEqual(result.reasonCodes, evaluateCoreV2D05(validInput({ canonicalSymbol: null, instId: null,
    analysisPrice: 0, ticker: {}, candles: [] })).reasonCodes);
  assert.equal(new Set(result.reasonCodes).size, result.reasonCodes.length);
  assert(result.reasonCodes.length < 48);
});

test('unsafe D05 gates plan, A+, candidate and registration', () => {
  const unsafe = evaluateCoreV2D05(validInput({ analysisPrice: 0 }));
  for (const gate of [applyCoreV2D05Gate, gateCoreV2Plan, gateCoreV2APlus, gateCoreV2Candidate,
    gateCoreV2Registration]) {
    assert.deepEqual(gate(unsafe, { id: 1 }).artifact, null);
    assert.equal(gate(unsafe, { id: 1 }).allowed, false);
  }
  assert.deepEqual(gateCoreV2Plan(evaluateCoreV2D05(validInput()), { id: 1 }).artifact, { id: 1 });
});

test('normalized source and digest are reproducible and content addressed', () => {
  const first = createCoreV2D05SourceReference(validInput());
  const second = createCoreV2D05SourceReference(validInput());
  assert.deepEqual(first, second);
  assert.equal(serializeCoreV2D05Source(validInput()), JSON.stringify(normalizeCoreV2D05Source(validInput())));
  assert(validateCoreV2D05SourceReference(first));
  assert(Buffer.byteLength(JSON.stringify(first), 'utf8') <= 256);
  assert.notEqual(first.digest, createCoreV2D05SourceReference(validInput({ analysisPrice: 101 })).digest);
});

test('D05 reference validation uses an exact property allowlist and deterministic failures', () => {
  const reference = createCoreV2D05SourceReference(validInput());
  assert.deepEqual(Object.keys(reference),
    ['version', 'schemaVersion', 'digestAlgorithm', 'digest', 'byteLength']);
  assert.deepEqual(validateCoreV2D05SourceReferenceDetailed(reference), { valid: true, reasonCode: null });
  const cases = [
    [{ ...reference, extra: true }, 'REFERENCE_PROPERTY_SET_INVALID'],
    [Object.fromEntries(Object.entries(reference).filter(([key]) => key !== 'digest')), 'REFERENCE_PROPERTY_SET_INVALID'],
    [{ ...reference, version: 'unknown' }, 'REFERENCE_VERSION_UNSUPPORTED'],
    [{ ...reference, schemaVersion: 'unknown' }, 'REFERENCE_SCHEMA_UNSUPPORTED'],
    [{ ...reference, digestAlgorithm: 'sha512' }, 'REFERENCE_DIGEST_ALGORITHM_UNSUPPORTED'],
    [{ ...reference, digest: 'A'.repeat(64) }, 'REFERENCE_DIGEST_INVALID'],
    [{ ...reference, byteLength: 0 }, 'REFERENCE_BYTE_LENGTH_INVALID'],
    [{ ...reference, byteLength: Number.MAX_SAFE_INTEGER + 1 }, 'REFERENCE_BYTE_LENGTH_INVALID']
  ];
  for (const [candidate, reasonCode] of cases) {
    assert.deepEqual(validateCoreV2D05SourceReferenceDetailed(candidate), { valid: false, reasonCode });
    assert.equal(validateCoreV2D05SourceReference(candidate), false);
  }
  assert.equal(reference.version, CORE_V2_D05_REFERENCE_VERSION);
  assert.equal(reference.schemaVersion, CORE_V2_D05_SOURCE_SCHEMA_VERSION);
  assert(Buffer.byteLength(JSON.stringify(reference), 'utf8') <= 256);
});

test('optional D03 status accepts only the existing evidence status enum', () => {
  for (const status of Object.values(EVIDENCE_STATUS)) {
    const result = evaluateCoreV2D05(validInput({ d03: { status } }));
    assert.equal(result.eligible, true);
    assert.equal(result.requiredSourceAvailability.d03, status);
  }
  assert.equal(evaluateCoreV2D05(validInput({ d03: null })).eligible, true);
  for (const d03 of [{ status: 'UNKNOWN' }, { status: 'X'.repeat(10_000) }, { status: 1 }, 'AVAILABLE', []]) {
    assert.throws(() => evaluateCoreV2D05(validInput({ d03 })), /INVALID_OPTIONAL_D03_STATUS/);
  }
});

test('versioned reason encoding is exact for every code and all 39 codes', () => {
  assert.equal(CORE_V2_D05_REASON_ORDER.length, 39);
  assert(Object.isFrozen(CORE_V2_D05_REASON_ORDER));
  assert.equal(CORE_V2_D05_REASON_DICTIONARY_VERSION, 'core-v2-d05-reasons-v1');
  for (const code of CORE_V2_D05_REASON_ORDER) {
    assert.deepEqual(decodeCoreV2D05ReasonCodes(encodeCoreV2D05ReasonCodes([code])), [code]);
  }
  const encoded = encodeCoreV2D05ReasonCodes(CORE_V2_D05_REASON_ORDER);
  assert.deepEqual(decodeCoreV2D05ReasonCodes(encoded), CORE_V2_D05_REASON_ORDER);
  assert(BigInt(`0x${encoded.bits}`) > 0xffff_ffffn);
  assert.throws(() => encodeCoreV2D05ReasonCodes(['UNKNOWN']), /UNKNOWN_D05_REASON_CODE/);
  assert.throws(() => encodeCoreV2D05ReasonCodes([CORE_V2_D05_REASON_ORDER[0],
    CORE_V2_D05_REASON_ORDER[0]]), /MALFORMED_D05_REASON_CODES/);
  assert.throws(() => encodeCoreV2D05ReasonCodes([...CORE_V2_D05_REASON_ORDER].reverse()),
    /MALFORMED_D05_REASON_CODES/);
  assert.throws(() => decodeCoreV2D05ReasonCodes({ version: encoded.version, bits: 'zz' }),
    /MALFORMED_D05_REASON_ENCODING/);
  assert.throws(() => decodeCoreV2D05ReasonCodes({ version: encoded.version, bits: (1n << 39n).toString(16) }),
    /UNKNOWN_D05_REASON_BITS/);
  assert.throws(() => decodeCoreV2D05ReasonCodes({ version: 'unknown', bits: '0' }),
    /MALFORMED_D05_REASON_ENCODING/);
});

test('compact D05 evidence is lossless and source digest deduplication is reference-backed', () => {
  const result = evaluateCoreV2D05(validInput());
  const reference = createCoreV2D05SourceReference(validInput());
  const readable = createCoreV2D05InlineEvidence(result);
  const compact = createCoreV2D05CompactEvidence(result, reference);
  assert.equal(Object.hasOwn(compact, 'sourceDigest'), false);
  assert.equal(Object.hasOwn(compact, 'version'), false);
  assert.equal(Object.hasOwn(compact, 'status'), false);
  assert.equal(Object.hasOwn(compact, 'eligible'), false);
  const version = { status: result.status, version: result.version, reasonCode: result.reasonCode };
  assert.deepEqual(expandCoreV2D05CompactEvidence(compact, version, reference), readable);
  const withoutReference = createCoreV2D05CompactEvidence(result);
  assert.equal(withoutReference.sourceDigest, result.sourceDigest);
  assert.deepEqual(expandCoreV2D05CompactEvidence(withoutReference, version), readable);
  assert.throws(() => createCoreV2D05CompactEvidence(result, { ...reference, digest: 'a'.repeat(64) }),
    /D05_SOURCE_DIGEST_MISMATCH/);
  assert.throws(() => expandCoreV2D05CompactEvidence(compact, version, null), /REFERENCE_NOT_OBJECT/);
});

test('eligible status and reason invariants fail closed for every inconsistent combination', () => {
  const available = evaluateCoreV2D05(validInput());
  assert.throws(() => createCoreV2D05CompactEvidence({ ...available, eligible: false }),
    /D05_ELIGIBILITY_INVARIANT_FAILED/);
  const failed = evaluateCoreV2D05(validInput({ analysisPrice: 0 }));
  assert.throws(() => createCoreV2D05CompactEvidence({ ...failed, eligible: true }),
    /D05_ELIGIBILITY_INVARIANT_FAILED/);
  const compact = createCoreV2D05CompactEvidence(failed);
  assert.throws(() => expandCoreV2D05CompactEvidence(compact,
    { status: CORE_V2_D05_STATUS.AVAILABLE, version: failed.version, reasonCode: failed.reasonCode }),
  /D05_ELIGIBILITY_INVARIANT_FAILED|D05_MEASUREMENT_VERSION_MISMATCH/);
});

test('every D05 status reconstructs readable audit evidence exactly', () => {
  const cases = [
    validInput(),
    validInput({ d04: null }),
    validInput({ analysisPrice: 0 }),
    validInput({ ticker: { instId: 'BTC-USDT-SWAP', timestamp: '2026-11-28T23:58:59.999Z' } })
  ];
  const seen = new Set();
  for (const input of cases) {
    const result = evaluateCoreV2D05(input);
    const reference = createCoreV2D05SourceReference(input);
    const compact = createCoreV2D05CompactEvidence(result, reference);
    const manifest = { status: result.status, version: result.version, reasonCode: result.reasonCode };
    assert.deepEqual(expandCoreV2D05CompactEvidence(compact, manifest, reference),
      createCoreV2D05InlineEvidence(result));
    seen.add(result.status);
  }
  assert.deepEqual([...seen].sort(), Object.values(CORE_V2_D05_STATUS).sort());
});

test('normalized and inline evidence exclude raw provider payloads and raw candle arrays inline', () => {
  const input = validInput({ rawProviderPayload: { authorization: 'Bearer PRIVATE' } });
  const inline = createCoreV2D05InlineEvidence(evaluateCoreV2D05(input));
  assert.doesNotMatch(JSON.stringify(inline), /PRIVATE|authorization|rawProviderPayload|"candles"/);
  assert.doesNotMatch(serializeCoreV2D05Source(input), /PRIVATE|authorization|rawProviderPayload/);
});

test('D05 promotion is immutable, compact, referenced and keeps older schema readable', () => {
  const before = promotedBeforeD05();
  const beforeText = JSON.stringify(before);
  const promoted = appendCoreV2D05Evidence(before, validInput());
  assert.equal(JSON.stringify(before), beforeText);
  assert.equal(Object.hasOwn(promoted.measurements.birthSafety, 'eligible'), false);
  assert.equal(expandCoreV2EvidenceForAudit(promoted).measurements.birthSafety.eligible, true);
  assert.equal(promoted.measurementVersions.birthSafetyVersion.version, CORE_V2_D05_CONTRACT_VERSION);
  assert.equal(promoted.references.length, 1);
  assert(validateCoreV2D05SourceReference(promoted.references[0]));
  assert.throws(() => appendCoreV2D05Evidence(promoted, validInput()), /immutable/);
  const legacy = createCoreV2BirthEvidence(birthInput());
  assert.deepEqual(JSON.parse(serializeCoreV2Evidence(legacy)), JSON.parse(JSON.stringify(legacy)));
  assert.deepEqual(expandCoreV2EvidenceForAudit(compactCoreV2Evidence(legacy)), legacy);
});

test('bounded success and worst-case failure evidence stay within limits', () => {
  const pre = promotedBeforeD05();
  const preBytes = measureCoreV2EvidenceBytes(pre);
  const success = appendCoreV2D05Evidence(pre, validInput());
  const failure = appendCoreV2D05Evidence(pre, validInput({
    analysisAt: null, canonicalSymbol: null, instId: null, instrumentType: 'SPOT', analysisPrice: 0,
    metadataSource: null, instrumentRecord: null, instrumentRecordObservedAt: null,
    ticker: {}, candleInstId: null, candleInterval: null, candles: [], d04: null, d06: null,
    d03: { status: 'INVALID' }
  }));
  const successBytes = measureCoreV2EvidenceBytes(success);
  const failureBytes = measureCoreV2EvidenceBytes(failure);
  const referenceBytes = Buffer.byteLength(JSON.stringify(success.references[0]), 'utf8');
  const maxIncrease = Math.max(successBytes - preBytes, failureBytes - preBytes);
  const projectedMaxWithReference = 6762 + maxIncrease;
  console.log('CORE_V2_D05_BYTES', JSON.stringify({ preBytes, successBytes, failureBytes,
    successIncrease: successBytes - preBytes, failureIncrease: failureBytes - preBytes,
    averageBytes: Math.round((successBytes + failureBytes) / 2),
    referenceBytes, projectedInlineMax: projectedMaxWithReference - referenceBytes,
    projectedMaxWithReference, safeTargetHeadroom: CORE_V2_EVIDENCE_SAFE_INLINE_TARGET - projectedMaxWithReference }));
  assert(successBytes <= CORE_V2_EVIDENCE_SAFE_INLINE_TARGET);
  assert(failureBytes <= CORE_V2_EVIDENCE_SAFE_INLINE_TARGET);
  assert(projectedMaxWithReference <= CORE_V2_EVIDENCE_SAFE_INLINE_TARGET);
  assert(projectedMaxWithReference <= CORE_V2_EVIDENCE_MAX_BYTES);
});

test('old readable D05 inline representation remains readable without reinterpretation', () => {
  const evidence = promotedBeforeD05();
  const result = evaluateCoreV2D05(validInput());
  const legacy = structuredClone(evidence);
  legacy.measurements.birthSafety = createCoreV2D05InlineEvidence(result);
  legacy.measurementVersions.birthSafetyVersion = {
    status: result.status, version: result.version, reasonCode: result.reasonCode
  };
  assert.deepEqual(expandCoreV2EvidenceForAudit(legacy).measurements.birthSafety,
    legacy.measurements.birthSafety);
});

test('registration-ready safe target and absolute hard limit are distinct and exact', () => {
  const atSafeTarget = { padding: 'x'.repeat(CORE_V2_EVIDENCE_SAFE_INLINE_TARGET - 14) };
  const aboveSafeTarget = { padding: `${atSafeTarget.padding}x` };
  assert.equal(Buffer.byteLength(JSON.stringify(atSafeTarget)), CORE_V2_EVIDENCE_SAFE_INLINE_TARGET);
  assert.equal(assertCoreV2RegistrationReadyEvidenceSize(atSafeTarget), CORE_V2_EVIDENCE_SAFE_INLINE_TARGET);
  assert.throws(() => assertCoreV2RegistrationReadyEvidenceSize(aboveSafeTarget), /registration-ready evidence/);
  const atHardLimit = { padding: 'x'.repeat(CORE_V2_EVIDENCE_MAX_BYTES - 14) };
  assert.equal(measureCoreV2EvidenceBytes(atHardLimit), CORE_V2_EVIDENCE_MAX_BYTES);
  assert.throws(() => measureCoreV2EvidenceBytes({ padding: `${atHardLimit.padding}x` }), /exceeds 8192/);
  assert.equal(CORE_V2_EVIDENCE_SAFE_INLINE_TARGET, 7680);
  assert.equal(CORE_V2_EVIDENCE_MAX_BYTES, 8192);
});

test('maximum canonical reference and adversarial bounded compact D05 fields are deterministic', () => {
  const reference = { ...createCoreV2D05SourceReference(validInput({ analysisPrice: 0 })),
    byteLength: Number.MAX_SAFE_INTEGER };
  assert(validateCoreV2D05SourceReference(reference));
  assert.equal(Buffer.byteLength(JSON.stringify(reference), 'utf8'), 210);
  const base = evaluateCoreV2D05(validInput({ analysisPrice: 0 }));
  const adversarial = {
    ...base,
    reasonCode: CORE_V2_D05_REASON_ORDER[0],
    reasonCodes: [...CORE_V2_D05_REASON_ORDER],
    tickerAgeMs: Number.MAX_SAFE_INTEGER,
    candleCount: Number.MAX_SAFE_INTEGER,
    latestCloseAgeMs: Number.MAX_SAFE_INTEGER,
    requiredSourceAvailability: {
      required: 'UNAVAILABLE', d04: 'UNAVAILABLE', d06: 'UNAVAILABLE', d03: 'OPTIONAL_MISSING'
    },
    status: CORE_V2_D05_STATUS.STALE,
    eligible: false
  };
  const first = createCoreV2D05CompactEvidence(adversarial, reference);
  const second = createCoreV2D05CompactEvidence(adversarial, reference);
  assert.deepEqual(first, second);
  assert.deepEqual(decodeCoreV2D05ReasonCodes(first.reasonEncoding), CORE_V2_D05_REASON_ORDER);
  assert(BigInt(`0x${first.reasonEncoding.bits}`) > 0xffff_ffffn);
  const manifest = { status: adversarial.status, version: adversarial.version,
    reasonCode: adversarial.reasonCode };
  assert.deepEqual(expandCoreV2D05CompactEvidence(first, manifest, reference).reasonCodes,
    CORE_V2_D05_REASON_ORDER);
  const pre = promotedBeforeD05();
  const combined = structuredClone(pre);
  combined.measurements.birthSafety = first;
  combined.measurementVersions.birthSafetyVersion = manifest;
  combined.references = [reference];
  const increase = measureCoreV2EvidenceBytes(combined) - measureCoreV2EvidenceBytes(pre);
  const projectedContractMax = 6762 + increase;
  console.log('CORE_V2_D05_ADVERSARIAL_BYTES', JSON.stringify({ referenceBytes: 210,
    compactIncrease: increase, observedCombined: measureCoreV2EvidenceBytes(combined),
    projectedContractMax, safeTargetHeadroom: CORE_V2_EVIDENCE_SAFE_INLINE_TARGET - projectedContractMax }));
  assert(projectedContractMax <= CORE_V2_EVIDENCE_SAFE_INLINE_TARGET);
});

test('D03 D04 D06 modules and V1 production source remain unchanged by D05', async () => {
  const marketSource = await readFile(new URL('../api/market.js', import.meta.url), 'utf8');
  assert.doesNotMatch(marketSource, /core-v2-d05|evaluateCoreV2D05|appendCoreV2D05/);
  const evidence = promotedBeforeD05();
  const beforeD04 = JSON.stringify(evidence.measurements.precision);
  const beforeD06 = JSON.stringify(evidence.measurements.atr);
  const promoted = appendCoreV2D05Evidence(evidence, validInput());
  assert.equal(JSON.stringify(promoted.measurements.precision), beforeD04);
  assert.equal(JSON.stringify(promoted.measurements.atr), beforeD06);
  assert.equal(evidence.measurementVersions.oiSemanticsVersion.status, EVIDENCE_STATUS.NOT_IMPLEMENTED);
});
