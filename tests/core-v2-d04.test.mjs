import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  CORE_V2_D04_CONTRACT_VERSION,
  CORE_V2_D04_METADATA_SOURCE,
  CORE_V2_D04_STATUS,
  createCoreV2D04InlineEvidence,
  evaluateCoreV2D04,
  isCoreV2TickAligned,
  measureCoreV2D04InlineBytes,
  quantizeCoreV2Price,
  recomputeCoreV2D01FromD04
} from '../lib/core-v2-d04.js';
import {
  appendCoreV2D03Evidence,
  appendCoreV2D04Evidence,
  appendCoreV2D06Evidence,
  appendCoreV2EvidenceReference,
  compactCoreV2Evidence,
  CORE_V2_EVIDENCE_REFERENCE_VERSION,
  createCoreV2BirthEvidence,
  EVIDENCE_STATUS,
  measureCoreV2EvidenceBytes,
  serializeCoreV2Evidence
} from '../lib/core-v2-evidence.js';
import {
  CORE_V2_D03_OI_SOURCE_KIND,
  CORE_V2_D03_PRICE_SOURCE_KIND,
  evaluateCoreV2D03
} from '../lib/core-v2-d03.js';
import { CORE_V2_D06_SOURCE_KIND } from '../lib/core-v2-d06.js';

const OBSERVED_AT = '2026-11-28T09:00:00.000Z';
const EVALUATED_AT = '2026-11-28T10:00:00.000Z';
const DAY_MS = 86_400_000;

function instrument(overrides = {}) {
  return { instId: 'TEST-USDT-SWAP', instType: 'SWAP', tickSz: '0.01', state: 'live', ...overrides };
}

function geometry(overrides = {}) {
  return {
    plannedEntry: '100.123', entryZoneLow: '100.011', entryZoneHigh: '100.239',
    initialStopLoss: '98.987', takeProfit1: '102.345', takeProfit2: '104.567', takeProfit3: '106.789',
    ...overrides
  };
}

function input(overrides = {}) {
  return {
    canonicalSymbol: 'TESTUSDT', instId: 'TEST-USDT-SWAP', instrumentType: 'SWAP', direction: 'Long',
    metadataSource: CORE_V2_D04_METADATA_SOURCE, instrumentRecord: instrument(),
    instrumentRecordObservedAt: OBSERVED_AT, evaluatedAt: EVALUATED_AT, geometry: geometry(),
    ...overrides
  };
}

function shortInput(overrides = {}) {
  return input({
    direction: 'Short',
    geometry: geometry({ initialStopLoss: '102.345', takeProfit1: '98.987',
      takeProfit2: '96.765', takeProfit3: '94.543' }),
    ...overrides
  });
}

function birthInput() {
  return {
    canonicalSymbol: 'TESTUSDT', marketSymbol: 'TESTUSDT', instId: 'TEST-USDT-SWAP', instrumentType: 'SWAP',
    direction: 'Long', originAt: '2026-11-28T10:00:10.000Z', analysisAt: '2026-11-28T10:00:00.000Z',
    analysisPrice: 100.4, priceSource: 'OKX', priceObservedAt: '2026-11-28T09:59:59.500Z',
    candleSource: 'OKX', candleFirstOpenAt: '2026-05-12T00:00:00.000Z',
    candleLastConfirmedCloseAt: '2026-11-28T00:00:00.000Z',
    instrumentSource: 'OKX public instruments', instrumentRecordObservedAt: OBSERVED_AT,
    atr: 2, tickSize: 0.01,
    plan: { plannedEntry: 100.123, entryZone: { low: 100.011, high: 100.239 }, initialStopLoss: 98.987,
      takeProfit1: 102.345, takeProfit2: 104.567, takeProfit3: 106.789 }
  };
}

function d03Input() {
  const start = Date.parse('2026-11-27T00:00:00.000Z');
  const step = 4 * 60 * 60 * 1000;
  return {
    openInterestChangePct: 2, priceChangePct: -3,
    openInterestSource: 'CoinGlass aggregated futures OI', openInterestSourceKind: CORE_V2_D03_OI_SOURCE_KIND,
    priceSource: 'OKX TEST-USDT-SWAP closed daily candle', priceSourceKind: CORE_V2_D03_PRICE_SOURCE_KIND,
    openInterestObservedAt: '2026-11-28T00:05:00.000Z', priceObservedAt: '2026-11-28T00:06:00.000Z',
    oiWindowStart: new Date(start).toISOString(), oiWindowEnd: new Date(start + 6 * step).toISOString(),
    priceWindowStart: new Date(start).toISOString(), priceWindowEnd: new Date(start + 6 * step).toISOString(),
    oiObservations: Array.from({ length: 6 }, (_, index) => ({
      windowStart: new Date(start + index * step).toISOString(),
      windowEnd: new Date(start + (index + 1) * step).toISOString()
    })),
    priceCandleStatus: 'CLOSED', evaluatedAt: '2026-11-28T01:00:00.000Z'
  };
}

function d06Input() {
  const start = Date.parse('2026-11-13T00:00:00.000Z');
  return {
    canonicalSymbol: 'TESTUSDT', instId: 'TEST-USDT-SWAP', instrumentType: 'SWAP',
    source: 'OKX TEST-USDT-SWAP confirmed daily candles', sourceKind: CORE_V2_D06_SOURCE_KIND,
    sourceObservedAt: '2026-11-28T00:05:00.000Z', evaluatedAt: '2026-11-28T01:00:00.000Z',
    referencePrice: 100,
    candles: Array.from({ length: 15 }, (_, index) => ({
      timestamp: new Date(start + index * DAY_MS).toISOString(), open: 100, high: 101, low: 99, close: 100,
      confirmed: true
    }))
  };
}

function promotedEvidence() {
  let evidence = compactCoreV2Evidence(createCoreV2BirthEvidence(birthInput()));
  evidence = appendCoreV2D03Evidence(evidence, evaluateCoreV2D03(d03Input()));
  return appendCoreV2D06Evidence(evidence, d06Input());
}

test('BTC-like tick quantizes with exact decimal units', () => {
  assert.equal(quantizeCoreV2Price('67432.127', '0.1', 'nearest'), '67432.1');
});

test('sub-$1 asset remains precise', () => {
  assert.equal(quantizeCoreV2Price('0.12347', '0.0001', 'nearest'), '0.1235');
});

test('sub-cent asset does not collapse to zero', () => {
  assert.equal(quantizeCoreV2Price('0.00447', '0.0001', 'floor'), '0.0044');
});

test('very cheap asset remains precise', () => {
  assert.equal(quantizeCoreV2Price('0.00001237', '0.0000001', 'ceil'), '0.0000124');
});

test('exact tick boundary remains exact', () => {
  assert.equal(quantizeCoreV2Price('100.12', '0.01', 'nearest'), '100.12');
  assert.equal(isCoreV2TickAligned('100.12', '0.01'), true);
});

test('non-tick nearest boundary rounds half-up', () => {
  assert.equal(quantizeCoreV2Price('100.125', '0.01', 'nearest'), '100.13');
  assert.equal(isCoreV2TickAligned('100.125', '0.01'), false);
});

test('LONG stop rounds down', () => {
  assert.equal(evaluateCoreV2D04(input()).executableGeometry.initialStopLoss, '98.98');
});

test('SHORT stop rounds up', () => {
  assert.equal(evaluateCoreV2D04(shortInput()).executableGeometry.initialStopLoss, '102.35');
});

test('LONG targets round down', () => {
  const result = evaluateCoreV2D04(input());
  assert.deepEqual([result.executableGeometry.takeProfit1, result.executableGeometry.takeProfit2,
    result.executableGeometry.takeProfit3], ['102.34', '104.56', '106.78']);
});

test('SHORT targets round up', () => {
  const result = evaluateCoreV2D04(shortInput());
  assert.deepEqual([result.executableGeometry.takeProfit1, result.executableGeometry.takeProfit2,
    result.executableGeometry.takeProfit3], ['98.99', '96.77', '94.55']);
});

test('entry zone quantizes inward', () => {
  const result = evaluateCoreV2D04(input());
  assert.equal(result.executableGeometry.entryZoneLow, '100.02');
  assert.equal(result.executableGeometry.entryZoneHigh, '100.23');
});

test('planned entry is nearest tick constrained inside quantized zone', () => {
  const result = evaluateCoreV2D04(input({ geometry: geometry({ plannedEntry: '100.001' }) }));
  assert.equal(result.executableGeometry.plannedEntry, '100.02');
});

test('collapsed zone fails closed after quantization', () => {
  const result = evaluateCoreV2D04(input({
    geometry: geometry({ entryZoneLow: '100.011', entryZoneHigh: '100.019' })
  }));
  assert.equal(result.status, CORE_V2_D04_STATUS.INVALID);
  assert.equal(result.quantizationStatus, 'INVALID_AFTER_QUANTIZATION');
  assert(result.reasonCodes.includes('ENTRY_ZONE_COLLAPSED'));
});

test('invalid LONG directional geometry fails closed', () => {
  const result = evaluateCoreV2D04(input({ geometry: geometry({ takeProfit1: '100.239' }) }));
  assert.equal(result.status, CORE_V2_D04_STATUS.INVALID);
  assert(result.reasonCodes.includes('INVALID_LONG_GEOMETRY'));
});

test('invalid SHORT directional geometry fails closed', () => {
  const result = evaluateCoreV2D04(shortInput({
    geometry: geometry({ initialStopLoss: '102.345', takeProfit1: '100.011',
      takeProfit2: '96.765', takeProfit3: '94.543' })
  }));
  assert.equal(result.status, CORE_V2_D04_STATUS.INVALID);
  assert(result.reasonCodes.includes('INVALID_SHORT_GEOMETRY'));
});

test('unknown tick is unavailable and is never inferred', () => {
  const result = evaluateCoreV2D04(input({ instrumentRecord: instrument({ tickSz: null }) }));
  assert.equal(result.status, CORE_V2_D04_STATUS.UNAVAILABLE);
  assert.equal(result.reasonCode, 'AUTHORITATIVE_TICK_UNAVAILABLE');
  assert.equal(result.tickSize, null);
});

test('zero and malformed ticks are invalid', () => {
  for (const tickSz of ['0', '-0.01', 'tick']) {
    const result = evaluateCoreV2D04(input({ instrumentRecord: instrument({ tickSz }) }));
    assert.equal(result.status, CORE_V2_D04_STATUS.INVALID);
    assert.equal(result.reasonCode, 'INVALID_AUTHORITATIVE_TICK');
  }
});

test('metadata identity mismatch is invalid', () => {
  const result = evaluateCoreV2D04(input({ instrumentRecord: instrument({ instId: 'OTHER-USDT-SWAP' }) }));
  assert.equal(result.status, CORE_V2_D04_STATUS.INVALID);
  assert.equal(result.reasonCode, 'AUTHORITATIVE_INSTRUMENT_IDENTITY_MISMATCH');
});

test('non-live instrument is unavailable', () => {
  const result = evaluateCoreV2D04(input({ instrumentRecord: instrument({ state: 'suspend' }) }));
  assert.equal(result.status, CORE_V2_D04_STATUS.UNAVAILABLE);
  assert.equal(result.reasonCode, 'INSTRUMENT_NOT_LIVE');
});

test('future metadata observation is invalid', () => {
  const result = evaluateCoreV2D04(input({ instrumentRecordObservedAt: '2026-11-28T11:00:00.000Z' }));
  assert.equal(result.status, CORE_V2_D04_STATUS.INVALID);
  assert.equal(result.reasonCode, 'INVALID_INSTRUMENT_METADATA_TIMESTAMP');
});

test('stale instrument metadata is unavailable', () => {
  const result = evaluateCoreV2D04(input({ instrumentRecordObservedAt: '2026-11-26T09:00:00.000Z' }));
  assert.equal(result.status, CORE_V2_D04_STATUS.UNAVAILABLE);
  assert.equal(result.reasonCode, 'STALE_INSTRUMENT_METADATA');
});

test('untrusted metadata source is unavailable', () => {
  const result = evaluateCoreV2D04(input({ metadataSource: 'DISPLAY_DECIMALS' }));
  assert.equal(result.status, CORE_V2_D04_STATUS.UNAVAILABLE);
  assert.equal(result.reasonCode, 'AUTHORITATIVE_METADATA_SOURCE_UNAVAILABLE');
});

test('raw analytical geometry remains full precision and immutable', () => {
  const source = geometry({ plannedEntry: '0.00001237' });
  const before = structuredClone(source);
  const result = evaluateCoreV2D04(input({
    canonicalSymbol: 'CHEAPUSDT', instId: 'CHEAP-USDT-SWAP',
    instrumentRecord: instrument({ instId: 'CHEAP-USDT-SWAP', tickSz: '0.0000001' }),
    geometry: source
  }));
  assert.deepEqual(source, before);
  assert.deepEqual(result.rawGeometry, before);
});

test('geometry digest is deterministic SHA-256', () => {
  const first = evaluateCoreV2D04(input());
  const second = evaluateCoreV2D04(input());
  assert.match(first.geometryDigest, /^[a-f0-9]{64}$/);
  assert.equal(first.geometryDigest, second.geometryDigest);
});

test('changed raw geometry changes digest', () => {
  assert.notEqual(evaluateCoreV2D04(input()).geometryDigest,
    evaluateCoreV2D04(input({ geometry: geometry({ takeProfit3: '106.799' }) })).geometryDigest);
});

test('D01 economics recompute from executable geometry without eligibility output', () => {
  const result = evaluateCoreV2D04(input());
  const d01 = recomputeCoreV2D01FromD04('Long', result.executableGeometry);
  assert.equal(d01.version, 'lifecycle-aligned-economics-d01-v1');
  assert(Number.isFinite(d01.tp1WeightedRAfterCost));
  assert.equal(Object.hasOwn(d01, 'expectedValue'), false);
});

test('minimum inline evidence contains no instrument record or geometry', () => {
  const inline = createCoreV2D04InlineEvidence(evaluateCoreV2D04(input()));
  assert.deepEqual(Object.keys(inline), ['version', 'status', 'reasonCode', 'instId', 'tickSize',
    'instrumentRecordObservedAt', 'quantizationStatus', 'geometryDigest']);
  assert.doesNotMatch(JSON.stringify(inline), /"instrumentRecord":|rawGeometry|executableGeometry|providerPayload/);
});

test('minimum inline evidence remains near audited byte estimate', () => {
  const size = measureCoreV2D04InlineBytes(evaluateCoreV2D04(input()));
  console.log('CORE_V2_D04_INLINE_BYTES', size);
  assert(size >= 260 && size <= 340);
});

test('evidence promotion sets explicit price precision version', () => {
  const evidence = appendCoreV2D04Evidence(promotedEvidence(), input());
  assert.equal(evidence.measurements.precision.status, EVIDENCE_STATUS.AVAILABLE);
  assert.deepEqual(evidence.measurementVersions.pricePrecisionVersion, {
    status: EVIDENCE_STATUS.AVAILABLE, version: CORE_V2_D04_CONTRACT_VERSION, reasonCode: null
  });
});

test('unavailable D04 promotion remains explicit and versioned', () => {
  const evidence = appendCoreV2D04Evidence(promotedEvidence(),
    input({ instrumentRecord: instrument({ tickSz: null }) }));
  assert.equal(evidence.measurements.precision.status, EVIDENCE_STATUS.UNAVAILABLE);
  assert.equal(evidence.measurementVersions.pricePrecisionVersion.version, CORE_V2_D04_CONTRACT_VERSION);
  assert.equal(evidence.measurementVersions.pricePrecisionVersion.reasonCode, 'AUTHORITATIVE_TICK_UNAVAILABLE');
});

test('invalid-after-quantization promotion remains explicit and versioned', () => {
  const evidence = appendCoreV2D04Evidence(promotedEvidence(), input({
    geometry: geometry({ entryZoneLow: '100.011', entryZoneHigh: '100.019' })
  }));
  assert.equal(evidence.measurements.precision.status, EVIDENCE_STATUS.INVALID);
  assert.equal(evidence.measurements.precision.quantizationStatus, 'INVALID_AFTER_QUANTIZATION');
  assert.equal(evidence.measurementVersions.pricePrecisionVersion.version, CORE_V2_D04_CONTRACT_VERSION);
  assert.equal(evidence.measurementVersions.pricePrecisionVersion.reasonCode, 'ENTRY_ZONE_COLLAPSED');
});

test('D03 and D06 evidence remain byte-identical across D04 promotion', () => {
  const before = promotedEvidence();
  const after = appendCoreV2D04Evidence(before, input());
  assert.equal(JSON.stringify(after.measurements.d03), JSON.stringify(before.measurements.d03));
  assert.equal(JSON.stringify(after.measurements.atr), JSON.stringify(before.measurements.atr));
  assert.equal(after.measurementVersions.atrVersion.version, 'core-v2-d06-true-range-v1');
});

test('D05 remains NOT_IMPLEMENTED after D04 promotion', () => {
  const evidence = appendCoreV2D04Evidence(promotedEvidence(), input());
  assert.equal(evidence.measurementVersions.birthSafetyVersion.status, EVIDENCE_STATUS.NOT_IMPLEMENTED);
});

test('reference readiness remains available and raw provider material is excluded', () => {
  const evidence = appendCoreV2D04Evidence(promotedEvidence(), input({
    instrumentRecord: instrument({ providerPayload: { secret: 'PRIVATE' } }),
    authorization: 'Bearer PRIVATE'
  }));
  const referenced = appendCoreV2EvidenceReference(evidence, {
    version: CORE_V2_EVIDENCE_REFERENCE_VERSION,
    schemaVersion: 'core-v2-d04-source-v1', digestAlgorithm: 'sha256', digest: 'a'.repeat(64), byteLength: 4096
  });
  assert.equal(referenced.references[0].digest, 'a'.repeat(64));
  assert.doesNotMatch(JSON.stringify(referenced), /PRIVATE|Bearer|providerPayload|authorization/);
});

test('D04 promotion is deterministic, bounded and immutable', () => {
  const before = promotedEvidence();
  const serialized = JSON.stringify(before);
  const first = appendCoreV2D04Evidence(before, input());
  const second = appendCoreV2D04Evidence(before, input());
  assert.equal(serializeCoreV2Evidence(first), serializeCoreV2Evidence(second));
  assert.equal(JSON.stringify(before), serialized);
  assert(measureCoreV2EvidenceBytes(first) <= 7680);
  assert.throws(() => appendCoreV2D04Evidence(first, input()), /immutable/);
});

test('schema-v1 evidence cannot receive D04 promotion', () => {
  const legacy = createCoreV2BirthEvidence(birthInput());
  assert.throws(() => appendCoreV2D04Evidence(legacy, input()), /compact schema v2/);
  assert.equal(legacy.measurementVersions.pricePrecisionVersion.status, EVIDENCE_STATUS.NOT_IMPLEMENTED);
});

test('V1 production source is unchanged and has no Core v2 D04 import', async () => {
  const source = await readFile(new URL('../api/market.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /core-v2-d04|evaluateCoreV2D04|appendCoreV2D04Evidence/);
});
