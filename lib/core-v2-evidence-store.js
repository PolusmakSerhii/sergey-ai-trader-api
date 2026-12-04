import { createHash } from 'node:crypto';

export const CORE_V2_EVIDENCE_STORE_NAMESPACE = 'core-v2:evidence:sha256:';
export const CORE_V2_EVIDENCE_STORE_REFERENCE_VERSION = 'core-v2-evidence-ref-v1';
export const CORE_V2_EVIDENCE_STORE_DIGEST_ALGORITHM = 'sha256';
export const CORE_V2_EVIDENCE_STORE_MAX_ATTEMPTS = 3;

// External source evidence includes bounded candle windows that legitimately exceed the
// 8 KiB inline envelope. 64 KiB accommodates the current D04/D05/D06 normalized sources
// while preventing unbounded provider responses or arbitrary blobs from entering storage.
export const CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES = 64 * 1024;
export const CORE_V2_EVIDENCE_INLINE_SAFE_TARGET = 7680;
export const CORE_V2_EVIDENCE_INLINE_HARD_LIMIT = 8192;

export const CORE_V2_EVIDENCE_SOURCE_SCHEMAS = Object.freeze([
  'core-v2-d04-source-v1',
  'core-v2-d05-source-v1',
  'core-v2-d06-source-v1',
  'core-v2-technical-source-v1',
  'core-v2-decision-d03-source-v1',
  'core-v2-decision-d04-source-v1',
  'core-v2-decision-d06-source-v1',
  'core-v2-derivatives-source-v1',
  'core-v2-decision-trace-v1',
  'core-v2-decision-manifest-v1',
  'core-v2-technical-source-v2',
  'core-v2-decision-d03-source-v2',
  'core-v2-decision-d06-source-v2',
  'core-v2-derivatives-source-v2',
  'core-v2-decision-trace-v2',
  'core-v2-decision-manifest-v2',
  'core-v2-technical-source-v3',
  'core-v2-decision-trace-v3',
  'core-v2-decision-manifest-v3'
]);

const SOURCE_CONTRACT_BY_SCHEMA = Object.freeze({
  'core-v2-d04-source-v1': 'core-v2-d04-tick-precision-v1',
  'core-v2-d05-source-v1': 'core-v2-d05-birth-safety-v1',
  'core-v2-d06-source-v1': 'core-v2-d06-true-range-v1',
  'core-v2-technical-source-v1': 'core-v2-technical-source-v1',
  'core-v2-decision-d03-source-v1': 'core-v2-decision-d03-source-v1',
  'core-v2-decision-d04-source-v1': 'core-v2-decision-d04-source-v1',
  'core-v2-decision-d06-source-v1': 'core-v2-decision-d06-source-v1',
  'core-v2-derivatives-source-v1': 'core-v2-derivatives-source-v1',
  'core-v2-decision-trace-v1': 'core-v2-decision-trace-v1',
  'core-v2-decision-manifest-v1': 'core-v2-decision-manifest-v1',
  'core-v2-technical-source-v2': 'core-v2-technical-source-v2',
  'core-v2-decision-d03-source-v2': 'core-v2-decision-d03-source-v2',
  'core-v2-decision-d06-source-v2': 'core-v2-decision-d06-source-v2',
  'core-v2-derivatives-source-v2': 'core-v2-derivatives-source-v2',
  'core-v2-decision-trace-v2': 'core-v2-decision-trace-v2',
  'core-v2-decision-manifest-v2': 'core-v2-decision-manifest-v2',
  'core-v2-technical-source-v3': 'core-v2-technical-source-v3',
  'core-v2-decision-trace-v3': 'core-v2-decision-trace-v3',
  'core-v2-decision-manifest-v3': 'core-v2-decision-manifest-v3'
});

const REFERENCE_KEYS = Object.freeze([
  'version', 'schemaVersion', 'digestAlgorithm', 'digest', 'byteLength'
]);

export class CoreV2EvidenceStoreError extends Error {
  constructor(code, cause = null) {
    super(code, cause === null ? undefined : { cause });
    this.name = 'CoreV2EvidenceStoreError';
    this.code = code;
  }
}

function fail(code, cause = null) {
  throw new CoreV2EvidenceStoreError(code, cause);
}

function plainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function canonicalValue(value, seen = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('PAYLOAD_NON_FINITE_NUMBER');
    return Object.is(value, -0) ? 0 : value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) fail('PAYLOAD_CYCLIC');
    seen.add(value);
    const normalized = value.map(item => {
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
        fail('PAYLOAD_UNSUPPORTED_VALUE');
      }
      return canonicalValue(item, seen);
    });
    seen.delete(value);
    return normalized;
  }
  if (!plainObject(value)) fail('PAYLOAD_NOT_PLAIN_JSON');
  if (seen.has(value)) fail('PAYLOAD_CYCLIC');
  seen.add(value);
  const normalized = {};
  for (const key of Object.keys(value).sort()) {
    const item = value[key];
    if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
      fail('PAYLOAD_UNSUPPORTED_VALUE');
    }
    normalized[key] = canonicalValue(item, seen);
  }
  seen.delete(value);
  return normalized;
}

function utf8Bytes(serializedPayload) {
  if (typeof serializedPayload !== 'string') fail('PAYLOAD_NOT_STRING');
  const bytes = Buffer.from(serializedPayload, 'utf8');
  if (bytes.toString('utf8') !== serializedPayload) fail('PAYLOAD_INVALID_UTF8');
  if (bytes.length === 0) fail('PAYLOAD_EMPTY');
  if (bytes.length > CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES) fail('PAYLOAD_TOO_LARGE');
  let parsed;
  try {
    parsed = JSON.parse(serializedPayload);
  } catch (error) {
    fail('PAYLOAD_INVALID_JSON', error);
  }
  if (!plainObject(parsed)) fail('PAYLOAD_ROOT_NOT_OBJECT');
  if (JSON.stringify(parsed) !== serializedPayload) fail('PAYLOAD_NOT_NORMALIZED_JSON');
  return bytes;
}

export function serializeCoreV2EvidenceSource(value) {
  if (!plainObject(value)) fail('PAYLOAD_ROOT_NOT_OBJECT');
  const serialized = JSON.stringify(canonicalValue(value));
  utf8Bytes(serialized);
  return serialized;
}

export function validateCoreV2EvidenceStoreReference(reference) {
  if (!plainObject(reference)) return false;
  const keys = Object.keys(reference);
  if (keys.length !== REFERENCE_KEYS.length ||
      keys.some(key => !REFERENCE_KEYS.includes(key)) ||
      REFERENCE_KEYS.some(key => !Object.hasOwn(reference, key))) return false;
  return reference.version === CORE_V2_EVIDENCE_STORE_REFERENCE_VERSION &&
    CORE_V2_EVIDENCE_SOURCE_SCHEMAS.includes(reference.schemaVersion) &&
    reference.digestAlgorithm === CORE_V2_EVIDENCE_STORE_DIGEST_ALGORITHM &&
    /^[a-f0-9]{64}$/.test(reference.digest) &&
    Number.isSafeInteger(reference.byteLength) && reference.byteLength > 0 &&
    reference.byteLength <= CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES &&
    Buffer.byteLength(JSON.stringify(reference), 'utf8') <= 256;
}

export function measureCoreV2EvidenceStoreReferenceBytes(reference) {
  if (!validateCoreV2EvidenceStoreReference(reference)) fail('REFERENCE_INVALID');
  return Buffer.byteLength(JSON.stringify(reference), 'utf8');
}

export function createCoreV2EvidenceStoreRecord({ schemaVersion, value, serializedPayload } = {}) {
  if (!CORE_V2_EVIDENCE_SOURCE_SCHEMAS.includes(schemaVersion)) fail('SCHEMA_VERSION_UNSUPPORTED');
  if ((value === undefined) === (serializedPayload === undefined)) fail('PAYLOAD_SOURCE_AMBIGUOUS');
  const serialized = serializedPayload === undefined
    ? serializeCoreV2EvidenceSource(value)
    : serializedPayload;
  const bytes = utf8Bytes(serialized);
  const payload = JSON.parse(serialized);
  if (payload.version !== SOURCE_CONTRACT_BY_SCHEMA[schemaVersion]) {
    fail('PAYLOAD_CONTRACT_VERSION_MISMATCH');
  }
  const digest = createHash('sha256').update(bytes).digest('hex');
  const reference = Object.freeze({
    version: CORE_V2_EVIDENCE_STORE_REFERENCE_VERSION,
    schemaVersion,
    digestAlgorithm: CORE_V2_EVIDENCE_STORE_DIGEST_ALGORITHM,
    digest,
    byteLength: bytes.length
  });
  return Object.freeze({
    key: `${CORE_V2_EVIDENCE_STORE_NAMESPACE}${digest}`,
    serializedPayload: serialized,
    reference
  });
}

export function verifyCoreV2EvidenceStoreRecord(record) {
  if (!plainObject(record) || !validateCoreV2EvidenceStoreReference(record.reference)) {
    fail('RECORD_INVALID');
  }
  const bytes = utf8Bytes(record.serializedPayload);
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (bytes.length !== record.reference.byteLength) fail('BYTE_LENGTH_MISMATCH');
  if (digest !== record.reference.digest) fail('DIGEST_MISMATCH');
  const expectedKey = `${CORE_V2_EVIDENCE_STORE_NAMESPACE}${digest}`;
  if (record.key !== expectedKey) fail('STORAGE_KEY_MISMATCH');
  return true;
}

function validateAdapter(store) {
  if (!store || typeof store.createIfAbsent !== 'function' || typeof store.get !== 'function') {
    fail('STORAGE_ADAPTER_INVALID');
  }
}

function attempts(value) {
  if (!Number.isInteger(value) || value < 1 || value > CORE_V2_EVIDENCE_STORE_MAX_ATTEMPTS) {
    fail('MAX_ATTEMPTS_INVALID');
  }
  return value;
}

async function verifiedRead(store, record) {
  const stored = await store.get(record.key);
  if (stored === null || stored === undefined) fail('READ_BACK_MISSING');
  if (typeof stored !== 'string') fail('READ_BACK_NOT_STRING');
  const candidate = { key: record.key, serializedPayload: stored, reference: record.reference };
  verifyCoreV2EvidenceStoreRecord(candidate);
  if (stored !== record.serializedPayload) fail('READ_BACK_CONTENT_MISMATCH');
  return stored;
}

export async function persistCoreV2Evidence({
  store, record, maxAttempts = CORE_V2_EVIDENCE_STORE_MAX_ATTEMPTS
} = {}) {
  validateAdapter(store);
  verifyCoreV2EvidenceStoreRecord(record);
  const limit = attempts(maxAttempts);
  let lastError = null;
  for (let attempt = 1; attempt <= limit; attempt += 1) {
    try {
      // Intentionally only two arguments: adapters cannot receive a TTL or overwrite option.
      const outcome = await store.createIfAbsent(record.key, record.serializedPayload);
      if (!plainObject(outcome) || typeof outcome.created !== 'boolean' ||
          Object.keys(outcome).some(key => key !== 'created')) fail('CREATE_RESULT_INVALID');
      await verifiedRead(store, record);
      return Object.freeze({ key: record.key, reference: record.reference,
        created: outcome.created, attempts: attempt });
    } catch (error) {
      if (error instanceof CoreV2EvidenceStoreError &&
          ['DIGEST_MISMATCH', 'BYTE_LENGTH_MISMATCH', 'READ_BACK_CONTENT_MISMATCH',
            'READ_BACK_NOT_STRING', 'CREATE_RESULT_INVALID'].includes(error.code)) throw error;
      if (error instanceof CoreV2EvidenceStoreError && error.code.startsWith('PAYLOAD_')) throw error;
      lastError = error;
    }
  }
  fail('PERSISTENCE_RETRIES_EXHAUSTED', lastError);
}

export async function readCoreV2Evidence({ store, reference } = {}) {
  validateAdapter(store);
  if (!validateCoreV2EvidenceStoreReference(reference)) fail('REFERENCE_INVALID');
  const key = `${CORE_V2_EVIDENCE_STORE_NAMESPACE}${reference.digest}`;
  const serializedPayload = await store.get(key);
  if (serializedPayload === null || serializedPayload === undefined) fail('EVIDENCE_NOT_FOUND');
  const record = { key, serializedPayload, reference };
  verifyCoreV2EvidenceStoreRecord(record);
  return Object.freeze(record);
}
