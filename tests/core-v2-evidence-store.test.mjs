import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  CORE_V2_EVIDENCE_INLINE_HARD_LIMIT,
  CORE_V2_EVIDENCE_INLINE_SAFE_TARGET,
  CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES,
  CORE_V2_EVIDENCE_STORE_NAMESPACE,
  CoreV2EvidenceStoreError,
  createCoreV2EvidenceStoreRecord,
  persistCoreV2Evidence,
  readCoreV2Evidence,
  serializeCoreV2EvidenceSource,
  validateCoreV2EvidenceStoreReference,
  verifyCoreV2EvidenceStoreRecord
} from '../lib/core-v2-evidence-store.js';
import {
  CORE_V2_D05_SOURCE_SCHEMA_VERSION,
  createCoreV2D05SourceReference,
  serializeCoreV2D05Source
} from '../lib/core-v2-d05.js';

class MemoryStore {
  constructor() {
    this.values = new Map();
    this.calls = [];
  }

  async createIfAbsent(...args) {
    this.calls.push(args);
    const [key, value] = args;
    if (this.values.has(key)) return { created: false };
    this.values.set(key, value);
    return { created: true };
  }

  async get(key) {
    return this.values.get(key) ?? null;
  }
}

function record(schemaVersion = 'core-v2-d04-source-v1') {
  return createCoreV2EvidenceStoreRecord({ schemaVersion, value: {
    version: 'core-v2-d04-tick-precision-v1', symbol: 'BTCUSDT',
    observedAt: '2026-11-30T00:00:00.000Z',
    values: [1, 2, 3]
  } });
}

async function rejectsCode(promise, code) {
  await assert.rejects(promise, error => error instanceof CoreV2EvidenceStoreError && error.code === code);
}

test('canonical UTF-8 serialization is deterministic across object insertion order', () => {
  const first = serializeCoreV2EvidenceSource({ z: 1, nested: { b: 2, a: '€' }, a: [true, null] });
  const second = serializeCoreV2EvidenceSource({ a: [true, null], nested: { a: '€', b: 2 }, z: 1 });
  assert.equal(first, second);
  assert.equal(Buffer.byteLength(first, 'utf8'), Buffer.from(first, 'utf8').length);
});

test('D04 and D06 normalized source records are reproducible', () => {
  for (const schemaVersion of ['core-v2-d04-source-v1', 'core-v2-d06-source-v1']) {
    const version = schemaVersion === 'core-v2-d04-source-v1'
      ? 'core-v2-d04-tick-precision-v1' : 'core-v2-d06-true-range-v1';
    const a = createCoreV2EvidenceStoreRecord({ schemaVersion,
      value: { version, source: 'OKX', values: { high: 2, low: 1 } } });
    const b = createCoreV2EvidenceStoreRecord({ schemaVersion,
      value: { values: { low: 1, high: 2 }, source: 'OKX', version } });
    assert.deepEqual(a, b);
  }
});

test('D05 serialized source preserves its existing digest identity and byte length', () => {
  const input = {
    canonicalSymbol: 'BTCUSDT', instId: 'BTC-USDT-SWAP', instrumentType: 'SWAP',
    analysisAt: '2026-11-30T00:00:00.000Z', analysisPrice: 100,
    candles: [], d04: null, d06: null, d06Source: null, d03: null
  };
  const serializedPayload = serializeCoreV2D05Source(input);
  const expected = createCoreV2D05SourceReference(input);
  const stored = createCoreV2EvidenceStoreRecord({
    schemaVersion: CORE_V2_D05_SOURCE_SCHEMA_VERSION, serializedPayload
  });
  assert.deepEqual(stored.reference, expected);
  assert.equal(stored.reference.digest,
    createHash('sha256').update(serializedPayload, 'utf8').digest('hex'));
});

test('content address uses the required namespace and strict five-field reference', () => {
  const stored = record();
  assert.equal(stored.key, `${CORE_V2_EVIDENCE_STORE_NAMESPACE}${stored.reference.digest}`);
  assert.deepEqual(Object.keys(stored.reference),
    ['version', 'schemaVersion', 'digestAlgorithm', 'digest', 'byteLength']);
  assert.equal(validateCoreV2EvidenceStoreReference(stored.reference), true);
  assert.equal(validateCoreV2EvidenceStoreReference({ ...stored.reference, extra: true }), false);
});

test('payload validation rejects unsupported schemas, non-normalized JSON and oversize payloads', () => {
  assert.throws(() => createCoreV2EvidenceStoreRecord({ schemaVersion: 'unknown', value: {} }),
    { code: 'SCHEMA_VERSION_UNSUPPORTED' });
  assert.throws(() => createCoreV2EvidenceStoreRecord({ schemaVersion: 'core-v2-d04-source-v1',
    serializedPayload: '{ "a": 1 }' }), { code: 'PAYLOAD_NOT_NORMALIZED_JSON' });
  assert.throws(() => createCoreV2EvidenceStoreRecord({ schemaVersion: 'core-v2-d04-source-v1',
    serializedPayload: '{"version":"core-v2-d06-true-range-v1"}' }),
  { code: 'PAYLOAD_CONTRACT_VERSION_MISMATCH' });
  const huge = JSON.stringify({ value: 'x'.repeat(CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES) });
  assert.throws(() => createCoreV2EvidenceStoreRecord({ schemaVersion: 'core-v2-d04-source-v1',
    serializedPayload: huge }), { code: 'PAYLOAD_TOO_LARGE' });
});

test('atomic create-if-absent is idempotent, concurrent and never passes TTL options', async () => {
  const store = new MemoryStore();
  const stored = record();
  const results = await Promise.all(Array.from({ length: 20 }, () =>
    persistCoreV2Evidence({ store, record: stored })));
  assert.equal(results.filter(result => result.created).length, 1);
  assert.equal(store.values.size, 1);
  assert(store.calls.every(args => args.length === 2));
  assert.equal((await readCoreV2Evidence({ store, reference: stored.reference })).serializedPayload,
    stored.serializedPayload);
});

test('existing evidence cannot be overwritten and digest mismatch fails closed', async () => {
  const store = new MemoryStore();
  const stored = record();
  store.values.set(stored.key, '{"tampered":true}');
  await rejectsCode(persistCoreV2Evidence({ store, record: stored }), 'BYTE_LENGTH_MISMATCH');
  assert.equal(store.values.get(stored.key), '{"tampered":true}');
});

test('read-back verification catches adapter corruption', async () => {
  const stored = record();
  const store = {
    async createIfAbsent() { return { created: true }; },
    async get() { return `${stored.serializedPayload} `; }
  };
  await rejectsCode(persistCoreV2Evidence({ store, record: stored }), 'PAYLOAD_NOT_NORMALIZED_JSON');
});

test('transient persistence failures use bounded retries', async () => {
  const stored = record();
  let calls = 0;
  const store = new MemoryStore();
  const original = store.createIfAbsent.bind(store);
  store.createIfAbsent = async (...args) => {
    calls += 1;
    if (calls < 3) throw new Error('transient');
    return original(...args);
  };
  const result = await persistCoreV2Evidence({ store, record: stored, maxAttempts: 3 });
  assert.equal(result.attempts, 3);
  assert.equal(calls, 3);
});

test('persistence errors fail closed after the bounded attempt count', async () => {
  const stored = record();
  let calls = 0;
  const store = {
    async createIfAbsent() { calls += 1; throw new Error('offline'); },
    async get() { return null; }
  };
  await rejectsCode(persistCoreV2Evidence({ store, record: stored, maxAttempts: 2 }),
    'PERSISTENCE_RETRIES_EXHAUSTED');
  assert.equal(calls, 2);
});

test('record verification rejects key, digest and byteLength mutations', () => {
  const stored = record();
  assert.equal(verifyCoreV2EvidenceStoreRecord(stored), true);
  assert.throws(() => verifyCoreV2EvidenceStoreRecord({ ...stored, key: `${stored.key}0` }),
    { code: 'STORAGE_KEY_MISMATCH' });
  assert.throws(() => verifyCoreV2EvidenceStoreRecord({ ...stored,
    reference: { ...stored.reference, byteLength: stored.reference.byteLength + 1 } }),
  { code: 'BYTE_LENGTH_MISMATCH' });
});

test('inline byte limits remain unchanged and external limit is explicit', () => {
  assert.equal(CORE_V2_EVIDENCE_INLINE_SAFE_TARGET, 7680);
  assert.equal(CORE_V2_EVIDENCE_INLINE_HARD_LIMIT, 8192);
  assert.equal(CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES, 65536);
});
