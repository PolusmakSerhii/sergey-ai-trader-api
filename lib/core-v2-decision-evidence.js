import { createHash } from 'node:crypto';
import {
  CORE_V2_EVIDENCE_INLINE_HARD_LIMIT,
  CORE_V2_EVIDENCE_INLINE_SAFE_TARGET,
  createCoreV2EvidenceStoreRecord,
  readCoreV2Evidence,
  serializeCoreV2EvidenceSource,
  validateCoreV2EvidenceStoreReference
} from './core-v2-evidence-store.js';
import {
  appendCoreV2D03Evidence,
  appendCoreV2D04Evidence,
  appendCoreV2D05Evidence,
  appendCoreV2D06Evidence,
  appendCoreV2EvidenceReference,
  compactCoreV2Evidence,
  createCoreV2BirthEvidence,
  measureCoreV2EvidenceBytes
} from './core-v2-evidence.js';
import { evaluateCoreV2D03 } from './core-v2-d03.js';
import { createCoreV2D06InlineEvidence } from './core-v2-d06.js';

export const CORE_V2_LEGACY_DECISION_MANIFEST_VERSION = 'core-v2-decision-manifest-v2';
export const CORE_V2_LEGACY_DECISION_TRACE_VERSION = 'core-v2-decision-trace-v2';
export const CORE_V2_LEGACY_TECHNICAL_SOURCE_VERSION = 'core-v2-technical-source-v2';
export const CORE_V2_DECISION_MANIFEST_VERSION = 'core-v2-decision-manifest-v3';
export const CORE_V2_DECISION_TRACE_VERSION = 'core-v2-decision-trace-v3';
export const CORE_V2_TECHNICAL_SOURCE_VERSION = 'core-v2-technical-source-v3';
export const CORE_V2_D03_DECISION_SOURCE_VERSION = 'core-v2-decision-d03-source-v2';
export const CORE_V2_D04_DECISION_SOURCE_VERSION = 'core-v2-decision-d04-source-v1';
export const CORE_V2_D06_DECISION_SOURCE_VERSION = 'core-v2-decision-d06-source-v2';
export const CORE_V2_DERIVATIVES_SOURCE_VERSION = 'core-v2-derivatives-source-v2';
export const CORE_V2_FORMULA_SNAPSHOT_VERSION = 'core-v2-wave6-2a-snapshot-v2';
export const CORE_V2_LEGACY_FORMULA_SNAPSHOT_VERSION = 'core-v2-wave6-2a-snapshot-v1';
export const CORE_V2_RR_POLICY_VERSION = 'core-v2-rr-policy-a-v1';
export const CORE_V2_EXACT_RR_VERSION = 'core-v2-exact-executable-rr-v1';
export const CORE_V2_STRATEGY_VERSION = 'core-v2-entry-v1';
export const CORE_V2_EXIT_POLICY_VERSION = 'tp1-50-reanalyse-v1';
export const CORE_V2_PINNED_SOURCE_COMMIT = '31f975303478d7fcea7bb9bd30c1d506e2f7d683';
export const CORE_V2_IMPLEMENTATION_FILE_PATHS = Object.freeze([
  'lib/core-v2-engine.js','lib/core-v2-analytics.js','lib/core-v2-scoring.js','lib/core-v2-d03.js',
  'lib/core-v2-d04.js','lib/core-v2-d05.js','lib/core-v2-d06.js','lib/core-v2-exact-rr.js',
  'lib/core-v2-decision-evidence.js','lib/core-v2-evidence-store.js','lib/core-v2-evidence.js',
  'lib/core-v2-formula-provenance.js'
]);
const IMPLEMENTATION_VERSION_KEYS=Object.freeze(['engineVersion','engineInputVersion','engineResultVersion',
  'technicalSourceVersion','traceVersion','manifestVersion','formulaSnapshotVersion']);

function implementationIdentity(versions,fileHashes) {
  const canonical={versions:Object.fromEntries(IMPLEMENTATION_VERSION_KEYS.map(key=>[key,versions[key]])),
    fileHashes:Object.fromEntries(CORE_V2_IMPLEMENTATION_FILE_PATHS.map(path=>[path,fileHashes[path]]))};
  return `core-v2-implementation:sha256:${createHash('sha256').update(JSON.stringify(canonical)).digest('hex')}`;
}

export function createCoreV2ImplementationApproval({versions,fileHashes,reconstructors=null}={}) {
  exactKeys(versions,IMPLEMENTATION_VERSION_KEYS,'IMPLEMENTATION_VERSIONS_INVALID');
  exactKeys(fileHashes,CORE_V2_IMPLEMENTATION_FILE_PATHS,'IMPLEMENTATION_HASH_SCOPE_INVALID');
  if(Object.values(versions).some(value=>typeof value!=='string'||value.length===0) ||
      Object.values(fileHashes).some(value=>!/^[a-f0-9]{64}$/.test(value))) {
    fail('IMPLEMENTATION_APPROVAL_INVALID');
  }
  if(reconstructors!==null && !plain(reconstructors)) fail('IMPLEMENTATION_RECONSTRUCTORS_INVALID');
  const identity=implementationIdentity(versions,fileHashes);
  return Object.freeze({identity,versions:Object.freeze({...versions}),fileHashes:Object.freeze({...fileHashes}),
    reconstructors:reconstructors===null?null:Object.freeze({...reconstructors})});
}

export function verifyCoreV2ObservedImplementation({approval,observedFileHashes}={}) {
  if(!plain(approval)||!plain(observedFileHashes)) fail('IMPLEMENTATION_APPROVAL_REQUIRED');
  const recreated=createCoreV2ImplementationApproval(approval);
  exactKeys(observedFileHashes,CORE_V2_IMPLEMENTATION_FILE_PATHS,'IMPLEMENTATION_HASH_SCOPE_INVALID');
  if(recreated.identity!==approval.identity || CORE_V2_IMPLEMENTATION_FILE_PATHS.some(
      path=>observedFileHashes[path]!==recreated.fileHashes[path])) fail('IMPLEMENTATION_HASH_MISMATCH');
  return true;
}

export const CORE_V2_DECISION_SOURCE_ROLES = Object.freeze([
  'technical', 'd03', 'd04', 'd05', 'd06', 'derivatives', 'trace'
]);

const ROLE_SCHEMA = Object.freeze({
  technical: CORE_V2_TECHNICAL_SOURCE_VERSION,
  d03: CORE_V2_D03_DECISION_SOURCE_VERSION,
  d04: CORE_V2_D04_DECISION_SOURCE_VERSION,
  d05: 'core-v2-d05-source-v1',
  d06: CORE_V2_D06_DECISION_SOURCE_VERSION,
  derivatives: CORE_V2_DERIVATIVES_SOURCE_VERSION,
  trace: CORE_V2_DECISION_TRACE_VERSION
});
const LEGACY_ROLE_SCHEMA = Object.freeze({
  ...ROLE_SCHEMA,
  technical: CORE_V2_LEGACY_TECHNICAL_SOURCE_VERSION,
  trace: CORE_V2_LEGACY_DECISION_TRACE_VERSION
});

const COMPONENTS = Object.freeze([
  'technicalAnalytics', 'd03Measurement', 'd06Measurement', 'probability', 'confidence', 'aiAssessment', 'marketBias',
  'smartMoney', 'marketEnvironment', 'rawTradePlan', 'd04ExecutablePlan',
  'exactExecutableRR', 'd01Economics', 'tradeReadiness', 'recommendation', 'scannerOpportunity',
  'aPlusEligibility', 'd05Safety'
]);

export class CoreV2DecisionEvidenceError extends Error {
  constructor(code, details = null) {
    super(code);
    this.name = 'CoreV2DecisionEvidenceError';
    this.code = code;
    this.details = details;
  }
}

function fail(code, details = null) { throw new CoreV2DecisionEvidenceError(code, details); }
function plain(value) { return value !== null && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value)); }
function exactKeys(value, keys, code = 'UNEXPECTED_PROPERTIES') {
  if (!plain(value)) fail('OBJECT_REQUIRED');
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    fail(code, { actual, expected });
  }
}
function string(value, code = 'STRING_REQUIRED') {
  if (typeof value !== 'string' || value.length === 0) fail(code);
  return value;
}
function decimal(value, code = 'DECIMAL_STRING_REQUIRED') {
  if (typeof value !== 'string' || !/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) fail(code);
  return value;
}
function iso(value, code = 'TIMESTAMP_INVALID') {
  string(value, code);
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value) fail(code);
  return ms;
}
function temporal(eventAt, observedAt, analysisAt) {
  const event = iso(eventAt); const observed = iso(observedAt); const analysis = iso(analysisAt);
  if (event > observed || observed > analysis) fail('TEMPORAL_INCONSISTENCY');
}
function strictJson(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') { if (!Number.isFinite(value)) fail('NON_FINITE_NUMBER'); return; }
  if (typeof value === 'bigint' || value === undefined || typeof value === 'function' ||
      typeof value === 'symbol') fail('UNSUPPORTED_JSON_VALUE');
  if (seen.has(value)) fail('CYCLIC_VALUE');
  seen.add(value);
  if (Array.isArray(value)) value.forEach(item => strictJson(item, seen));
  else {
    if (!plain(value)) fail('NON_PLAIN_JSON_VALUE');
    Object.values(value).forEach(item => strictJson(item, seen));
  }
  seen.delete(value);
}
function validateCandle(candle, analysisAt) {
  exactKeys(candle, ['openAt', 'closeAt', 'observedAt', 'open', 'high', 'low', 'close', 'volume', 'confirmed']);
  temporal(candle.openAt, candle.observedAt, analysisAt);
  const closeAt = iso(candle.closeAt); const observedAt = iso(candle.observedAt);
  if (closeAt > observedAt || candle.confirmed !== true) fail('CANDLE_TEMPORAL_INVALID');
  for (const key of ['open', 'high', 'low', 'close', 'volume']) decimal(candle[key]);
  if (Number(candle.high) < Math.max(Number(candle.open), Number(candle.close)) ||
      Number(candle.low) > Math.min(Number(candle.open), Number(candle.close)) ||
      Number(candle.volume) < 0) fail('CANDLE_OHLCV_INVALID');
}
function validateOrderedCandles(candles, analysisAt, minimum) {
  if (!Array.isArray(candles) || candles.length < minimum) fail('INCOMPLETE_CANDLE_WINDOW');
  let prior = -Infinity;
  for (const candle of candles) {
    validateCandle(candle, analysisAt);
    const open = iso(candle.openAt);
    if (open <= prior) fail('CANDLES_NOT_STRICTLY_ORDERED');
    prior = open;
  }
}
const INSTRUMENT_KEYS = Object.freeze(['canonicalSymbol', 'instId', 'instrumentType']);
function validateDecisionInstrument(value) {
  exactKeys(value, INSTRUMENT_KEYS);
  for (const key of INSTRUMENT_KEYS) string(value[key]);
}
function instrumentIdentity(value) { return INSTRUMENT_KEYS.map(key => value[key]).join('\u0000'); }
function equalJson(left, right) { return JSON.stringify(left) === JSON.stringify(right); }
function firstDifference(left, right, path = '') {
  if (Object.is(left,right)) return null;
  if (!plain(left) && !Array.isArray(left) || !plain(right) && !Array.isArray(right)) {
    return {path,actual:left,expected:right};
  }
  const keys=[...new Set([...Object.keys(left),...Object.keys(right)])].sort();
  for (const key of keys) {
    const difference=firstDifference(left[key],right[key],path ? `${path}.${key}` : key);
    if (difference) return difference;
  }
  return null;
}

export function validateCoreV2TechnicalSource(value) {
  exactKeys(value, ['version', 'analysisAt', 'instrument', 'ticker', 'interval', 'candles']);
  if (![CORE_V2_TECHNICAL_SOURCE_VERSION,CORE_V2_LEGACY_TECHNICAL_SOURCE_VERSION].includes(value.version)) {
    fail('VERSION_MISMATCH');
  }
  iso(value.analysisAt);
  exactKeys(value.instrument, ['canonicalSymbol', 'instId', 'instrumentType', 'tickSize', 'observedAt', 'source']);
  exactKeys(value.ticker,value.version===CORE_V2_TECHNICAL_SOURCE_VERSION?
    ['last','price','open24h','eventAt','observedAt','source']:
    ['price','eventAt','observedAt','source']);
  for (const key of ['canonicalSymbol', 'instId', 'instrumentType', 'source']) string(value.instrument[key]);
  decimal(value.instrument.tickSize); iso(value.instrument.observedAt);
  decimal(value.ticker.price); string(value.ticker.source);
  if (value.version===CORE_V2_TECHNICAL_SOURCE_VERSION) {
    decimal(value.ticker.last);
    if (value.ticker.open24h !== null) decimal(value.ticker.open24h);
    const normalized=Number(Number(value.ticker.last).toFixed(8));
    if (!Number.isFinite(normalized) || normalized<=0 || Number(value.ticker.price)!==normalized) {
      fail('TICKER_PRICE_IDENTITY_MISMATCH');
    }
  }
  temporal(value.ticker.eventAt, value.ticker.observedAt, value.analysisAt);
  string(value.interval);
  validateOrderedCandles(value.candles, value.analysisAt, 300);
  if (value.candles.length !== 300) fail('TECHNICAL_CANDLE_COUNT_INVALID');
  return true;
}

export function validateCoreV2D03DecisionSource(value) {
  exactKeys(value, ['version', 'analysisAt', 'instrument', 'status', 'measurementDigest', 'price', 'openInterest']);
  if (value.version !== CORE_V2_D03_DECISION_SOURCE_VERSION) fail('VERSION_MISMATCH');
  iso(value.analysisAt); validateDecisionInstrument(value.instrument); string(value.status);
  if (!/^[a-f0-9]{64}$/.test(value.measurementDigest)) fail('MEASUREMENT_DIGEST_INVALID');
  if (value.status === 'UNAVAILABLE') {
    if (value.price !== null || !Array.isArray(value.openInterest) || value.openInterest.length !== 0) {
      fail('D03_UNAVAILABLE_SOURCE_INVALID');
    }
    return true;
  }
  exactKeys(value.price, ['sourceKind', 'startPrice', 'endPrice', 'eventAt', 'observedAt']);
  string(value.price.sourceKind); decimal(value.price.startPrice); decimal(value.price.endPrice);
  temporal(value.price.eventAt, value.price.observedAt, value.analysisAt);
  if (!Array.isArray(value.openInterest) || value.openInterest.length !== 6) fail('D03_OI_COUNT_INVALID');
  let prior = -Infinity;
  for (const row of value.openInterest) {
    exactKeys(row, ['value', 'eventAt', 'observedAt', 'sourceKind']);
    decimal(row.value); string(row.sourceKind); temporal(row.eventAt, row.observedAt, value.analysisAt);
    const event = iso(row.eventAt); if (event <= prior) fail('D03_OI_NOT_ORDERED'); prior = event;
  }
  return true;
}

export function validateCoreV2D04DecisionSource(value) {
  exactKeys(value, ['version', 'analysisAt', 'instrument', 'rawGeometry', 'executableGeometry', 'geometryDigest']);
  if (value.version !== CORE_V2_D04_DECISION_SOURCE_VERSION) fail('VERSION_MISMATCH');
  iso(value.analysisAt);
  if (!/^[a-f0-9]{64}$/.test(value.geometryDigest)) fail('GEOMETRY_DIGEST_INVALID');
  exactKeys(value.instrument, ['canonicalSymbol', 'instId', 'instrumentType', 'tickSize', 'observedAt', 'source']);
  for (const key of ['canonicalSymbol', 'instId', 'instrumentType', 'source']) string(value.instrument[key]);
  decimal(value.instrument.tickSize); iso(value.instrument.observedAt);
  const geometryKeys = ['direction', 'plannedEntry', 'entryZoneLow', 'entryZoneHigh', 'stopLoss', 'takeProfit1', 'takeProfit2', 'takeProfit3'];
  for (const geometry of [value.rawGeometry, value.executableGeometry]) {
    exactKeys(geometry, geometryKeys); string(geometry.direction);
    for (const key of geometryKeys.slice(1)) decimal(geometry[key]);
  }
  return true;
}

export function validateCoreV2D06DecisionSource(value) {
  exactKeys(value, ['version', 'analysisAt', 'instrument', 'status', 'sourceDigest', 'sourceKind', 'candles']);
  if (value.version !== CORE_V2_D06_DECISION_SOURCE_VERSION) fail('VERSION_MISMATCH');
  iso(value.analysisAt); validateDecisionInstrument(value.instrument); string(value.status); string(value.sourceKind);
  if (!/^[a-f0-9]{64}$/.test(value.sourceDigest)) fail('SOURCE_DIGEST_INVALID');
  validateOrderedCandles(value.candles, value.analysisAt, 15);
  if (value.candles.length !== 15) fail('D06_CANDLE_COUNT_INVALID');
  return true;
}

function validateDerivativeObservation(value, analysisAt) {
  exactKeys(value, ['status', 'source', 'eventAt', 'observedAt', 'value']);
  string(value.status); string(value.source); temporal(value.eventAt, value.observedAt, analysisAt);
  if (value.status === 'AVAILABLE') decimal(value.value);
  else if (value.value !== null) fail('UNAVAILABLE_DERIVATIVE_HAS_VALUE');
}
export function validateCoreV2DerivativesSource(value) {
  exactKeys(value, ['version', 'analysisAt', 'instrument', 'funding', 'longShort', 'liquidation']);
  if (value.version !== CORE_V2_DERIVATIVES_SOURCE_VERSION) fail('VERSION_MISMATCH');
  iso(value.analysisAt); validateDecisionInstrument(value.instrument);
  validateDerivativeObservation(value.funding, value.analysisAt);
  validateDerivativeObservation(value.longShort, value.analysisAt);
  validateDerivativeObservation(value.liquidation, value.analysisAt);
  return true;
}

function validateComponent(value) {
  exactKeys(value, ['version', 'input', 'output', 'contributions', 'weights', 'thresholds', 'reasons', 'availability']);
  string(value.version); strictJson(value.input); strictJson(value.output); strictJson(value.contributions);
  strictJson(value.weights); strictJson(value.thresholds);
  if (!Array.isArray(value.reasons) || value.reasons.some(reason => typeof reason !== 'string')) fail('REASONS_INVALID');
  exactKeys(value.availability, ['status', 'reasonCode']); string(value.availability.status);
  if (value.availability.reasonCode !== null) string(value.availability.reasonCode);
}

export function validateCoreV2DecisionTrace(value) {
  const current=value?.version===CORE_V2_DECISION_TRACE_VERSION;
  const legacy=value?.version===CORE_V2_LEGACY_DECISION_TRACE_VERSION;
  if (!current && !legacy) fail('VERSION_MISMATCH');
  exactKeys(value, ['version', 'analysisAt', 'instrument', 'strategyVersion', 'formulaSnapshotVersion',
    'rrPolicyVersion', 'exactRrContractVersion', 'exitPolicyVersion', 'sourceCommit',
    'sourceHashes', ...(current?['implementationIdentity']:[]), 'sourceDigests', 'components', 'rr',
    'entryBases', 'economics', 'finalDecision']);
  if (
      value.strategyVersion !== CORE_V2_STRATEGY_VERSION ||
      value.formulaSnapshotVersion !== (current?CORE_V2_FORMULA_SNAPSHOT_VERSION:CORE_V2_LEGACY_FORMULA_SNAPSHOT_VERSION) ||
      value.rrPolicyVersion !== CORE_V2_RR_POLICY_VERSION ||
      value.exactRrContractVersion !== CORE_V2_EXACT_RR_VERSION ||
      value.exitPolicyVersion !== CORE_V2_EXIT_POLICY_VERSION) fail('FROZEN_CONTRACT_MISMATCH');
  iso(value.analysisAt); validateDecisionInstrument(value.instrument);
  if (!/^[a-f0-9]{40}$/.test(value.sourceCommit) ||
      current && value.sourceCommit!==CORE_V2_PINNED_SOURCE_COMMIT) fail('SOURCE_COMMIT_INVALID');
  if (current && !/^core-v2-implementation:sha256:[a-f0-9]{64}$/.test(value.implementationIdentity)) {
    fail('IMPLEMENTATION_IDENTITY_INVALID');
  }
  if (!plain(value.sourceHashes) || Object.keys(value.sourceHashes).length === 0 ||
      Object.values(value.sourceHashes).some(hash => !/^[a-f0-9]{64}$/.test(hash))) fail('SOURCE_HASH_INVALID');
  if(current) exactKeys(value.sourceHashes,CORE_V2_IMPLEMENTATION_FILE_PATHS,'IMPLEMENTATION_HASH_SCOPE_INVALID');
  exactKeys(value.sourceDigests, ['technical','d03','d04','d05','d06','derivatives']);
  if (Object.values(value.sourceDigests).some(hash => !/^[a-f0-9]{64}$/.test(hash))) fail('SOURCE_DIGEST_INVALID');
  exactKeys(value.components, COMPONENTS);
  for (const name of COMPONENTS) validateComponent(value.components[name]);
  exactKeys(value.rr, ['planned', 'exactNumerator', 'exactDenominator', 'riskTicks', 'rewardTicks',
    'target', 'minimum', 'minimumSatisfied', 'nominalScoringSource', 'geometryDigest', 'tickSize']);
  for (const key of ['planned', 'exactNumerator', 'exactDenominator', 'riskTicks', 'rewardTicks', 'minimum', 'tickSize']) decimal(value.rr[key]);
  if (value.rr.target !== 'takeProfit2' || value.rr.nominalScoringSource !== 'PLANNED_RR' ||
      typeof value.rr.minimumSatisfied !== 'boolean') fail('RR_POLICY_EVIDENCE_INVALID');
  if (!/^[a-f0-9]{64}$/.test(value.rr.geometryDigest) || value.rr.minimum !== '1.5' ||
      !['exactNumerator','exactDenominator','riskTicks','rewardTicks'].every(key => /^\d+$/.test(value.rr[key]))) {
    fail('RR_POLICY_EVIDENCE_INVALID');
  }
  const numerator=BigInt(value.rr.exactNumerator), denominator=BigInt(value.rr.exactDenominator);
  const riskTicks=BigInt(value.rr.riskTicks), rewardTicks=BigInt(value.rr.rewardTicks);
  if (numerator<=0n || denominator<=0n || riskTicks<=0n || rewardTicks<=0n ||
      numerator*riskTicks!==denominator*rewardTicks ||
      value.rr.minimumSatisfied !== (2n*rewardTicks>=3n*riskTicks)) fail('RR_POLICY_EVIDENCE_INVALID');
  exactKeys(value.entryBases, ['rawPlannedEntry', 'd04PlannedEntry', 'zoneMidpoint', 'bestZoneEdge', 'worstZoneEdge']);
  Object.values(value.entryBases).forEach(item => decimal(item));
  strictJson(value.economics); strictJson(value.finalDecision);
  return true;
}

const VALIDATOR_BY_SCHEMA = Object.freeze({
  [CORE_V2_TECHNICAL_SOURCE_VERSION]: validateCoreV2TechnicalSource,
  [CORE_V2_LEGACY_TECHNICAL_SOURCE_VERSION]: validateCoreV2TechnicalSource,
  [CORE_V2_D03_DECISION_SOURCE_VERSION]: validateCoreV2D03DecisionSource,
  [CORE_V2_D04_DECISION_SOURCE_VERSION]: validateCoreV2D04DecisionSource,
  [CORE_V2_D06_DECISION_SOURCE_VERSION]: validateCoreV2D06DecisionSource,
  [CORE_V2_DERIVATIVES_SOURCE_VERSION]: validateCoreV2DerivativesSource,
  [CORE_V2_DECISION_TRACE_VERSION]: validateCoreV2DecisionTrace
  ,[CORE_V2_LEGACY_DECISION_TRACE_VERSION]: validateCoreV2DecisionTrace
});

export function createCoreV2DecisionSourceRecord(schemaVersion, value) {
  const validator = VALIDATOR_BY_SCHEMA[schemaVersion];
  if (typeof validator !== 'function') fail('DECISION_SOURCE_SCHEMA_UNSUPPORTED');
  validator(value);
  return createCoreV2EvidenceStoreRecord({ schemaVersion, value });
}

export function createCoreV2DecisionManifest({ analysisAt, sourceCommit, instrument, references } = {}) {
  iso(analysisAt);
  if (!/^[a-f0-9]{40}$/.test(sourceCommit || '')) fail('SOURCE_COMMIT_INVALID');
  if (!plain(references)) fail('MANIFEST_REFERENCES_INVALID');
  exactKeys(references, CORE_V2_DECISION_SOURCE_ROLES, 'MANIFEST_REFERENCE_ROLES_INVALID');
  const legacy=references.technical?.schemaVersion===CORE_V2_LEGACY_TECHNICAL_SOURCE_VERSION &&
    references.trace?.schemaVersion===CORE_V2_LEGACY_DECISION_TRACE_VERSION;
  const current=references.technical?.schemaVersion===CORE_V2_TECHNICAL_SOURCE_VERSION &&
    references.trace?.schemaVersion===CORE_V2_DECISION_TRACE_VERSION;
  if(!legacy&&!current) fail('MANIFEST_REFERENCE_VERSION_MIXED');
  if(current&&sourceCommit!==CORE_V2_PINNED_SOURCE_COMMIT) fail('SOURCE_COMMIT_INVALID');
  const roleSchema=legacy?LEGACY_ROLE_SCHEMA:ROLE_SCHEMA;
  for (const role of CORE_V2_DECISION_SOURCE_ROLES) {
    const reference = references[role];
    if (!validateCoreV2EvidenceStoreReference(reference) || reference.schemaVersion !== roleSchema[role]) {
      fail('MANIFEST_REFERENCE_ASSOCIATION_INVALID', role);
    }
  }
  validateDecisionInstrument(instrument);
  const value = { version: legacy?CORE_V2_LEGACY_DECISION_MANIFEST_VERSION:CORE_V2_DECISION_MANIFEST_VERSION,
    analysisAt, sourceCommit, instrument,
    decisionDigest: references.trace.digest,
    formulaSnapshotVersion: legacy?CORE_V2_LEGACY_FORMULA_SNAPSHOT_VERSION:CORE_V2_FORMULA_SNAPSHOT_VERSION,
    strategyVersion: CORE_V2_STRATEGY_VERSION, references };
  return createCoreV2EvidenceStoreRecord({ schemaVersion:value.version, value });
}

function validateManifestPayload(value) {
  const current=value?.version===CORE_V2_DECISION_MANIFEST_VERSION;
  const legacy=value?.version===CORE_V2_LEGACY_DECISION_MANIFEST_VERSION;
  if (!current && !legacy) fail('MANIFEST_CONTRACT_MISMATCH');
  exactKeys(value, ['version', 'analysisAt', 'sourceCommit', 'instrument', 'decisionDigest', 'formulaSnapshotVersion', 'strategyVersion', 'references']);
  if (value.formulaSnapshotVersion !== (current?CORE_V2_FORMULA_SNAPSHOT_VERSION:CORE_V2_LEGACY_FORMULA_SNAPSHOT_VERSION) ||
      value.strategyVersion !== CORE_V2_STRATEGY_VERSION) fail('MANIFEST_CONTRACT_MISMATCH');
  if (value.decisionDigest !== value.references?.trace?.digest) fail('DECISION_IDENTITY_MISMATCH');
  iso(value.analysisAt); validateDecisionInstrument(value.instrument);
  if (!/^[a-f0-9]{40}$/.test(value.sourceCommit || '') ||
      current&&value.sourceCommit!==CORE_V2_PINNED_SOURCE_COMMIT) fail('SOURCE_COMMIT_INVALID');
  const roleSchema=current?ROLE_SCHEMA:LEGACY_ROLE_SCHEMA;
  exactKeys(value.references,CORE_V2_DECISION_SOURCE_ROLES,'MANIFEST_REFERENCE_ROLES_INVALID');
  for(const role of CORE_V2_DECISION_SOURCE_ROLES) {
    if(!validateCoreV2EvidenceStoreReference(value.references[role])||
        value.references[role].schemaVersion!==roleSchema[role]) {
      fail('MANIFEST_REFERENCE_ASSOCIATION_INVALID',role);
    }
  }
  return createCoreV2EvidenceStoreRecord({schemaVersion:value.version,value});
}

function validateD05NormalizedSource(value) {
  exactKeys(value, ['version', 'identity', 'analysis', 'instrument', 'ticker', 'dailyCandles',
    'requiredSources', 'optionalSources']);
  if (value.version !== 'core-v2-d05-birth-safety-v1') fail('D05_SOURCE_INVALID');
  exactKeys(value.identity, ['canonicalSymbol', 'instId', 'instrumentType']);
  exactKeys(value.analysis, ['at', 'price']);
  exactKeys(value.instrument, ['metadataSource', 'observedAt', 'record']);
  exactKeys(value.ticker, ['instId', 'observedAt']);
  exactKeys(value.dailyCandles, ['instId', 'interval', 'source', 'candles']);
  exactKeys(value.requiredSources, ['d04', 'd06', 'd06Source']);
  exactKeys(value.optionalSources, ['d03']);
  iso(value.analysis.at);
  if (!Array.isArray(value.dailyCandles.candles) || value.dailyCandles.candles.length < 200) {
    fail('D05_SOURCE_INCOMPLETE');
  }
  strictJson(value);
}

function sameReference(left, right) {
  return ['version', 'schemaVersion', 'digestAlgorithm', 'digest', 'byteLength']
    .every(key => left?.[key] === right?.[key]);
}

function d05InputFromSource(source) {
  return { canonicalSymbol:source.identity.canonicalSymbol, instId:source.identity.instId,
    instrumentType:source.identity.instrumentType, analysisAt:source.analysis.at,
    analysisPrice:Number(source.analysis.price), metadataSource:source.instrument.metadataSource,
    instrumentRecordObservedAt:source.instrument.observedAt, instrumentRecord:source.instrument.record,
    ticker:{instId:source.ticker.instId,timestamp:source.ticker.observedAt},
    candleInstId:source.dailyCandles.instId, candleInterval:source.dailyCandles.interval,
    candleSource:source.dailyCandles.source, candles:source.dailyCandles.candles,
    d04:source.requiredSources.d04, d06:source.requiredSources.d06,
    d06Source:source.requiredSources.d06Source, d03:source.optionalSources.d03 };
}

function d04InputFromSources(sources) {
  const raw=sources.d04.rawGeometry;
  return { ...sources.d05.identity, direction:raw.direction,
    metadataSource:sources.d05.instrument.metadataSource,
    instrumentRecordObservedAt:sources.d05.instrument.observedAt,
    instrumentRecord:sources.d05.instrument.record, evaluatedAt:sources.d04.analysisAt,
    geometry:{plannedEntry:raw.plannedEntry,entryZoneLow:raw.entryZoneLow,
      entryZoneHigh:raw.entryZoneHigh,initialStopLoss:raw.stopLoss,takeProfit1:raw.takeProfit1,
      takeProfit2:raw.takeProfit2,takeProfit3:raw.takeProfit3} };
}

function d06InputFromSources(sources) {
  return { ...sources.d05.identity, source:sources.d05.dailyCandles.source,
    sourceKind:sources.d06.sourceKind, sourceObservedAt:sources.d06.analysisAt,
    evaluatedAt:sources.d06.analysisAt, referencePrice:Number(sources.d05.analysis.price),
    candles:sources.d06.candles.map(candle=>({timestamp:candle.openAt,open:Number(candle.open),
      high:Number(candle.high),low:Number(candle.low),close:Number(candle.close),confirmed:true})) };
}

export function createCoreV2ReconstructionAdapterInputs(sources) {
  if (!plain(sources)) fail('RECONSTRUCTION_INPUT_INVALID');
  const required=['technical','d03','d04','d05','d06','derivatives','trace'];
  if (required.some(role=>!plain(sources[role]))) fail('RECONSTRUCTION_INPUT_INVALID');
  validateCoreV2TechnicalSource(sources.technical);
  validateCoreV2D03DecisionSource(sources.d03);
  validateCoreV2D04DecisionSource(sources.d04);
  validateD05NormalizedSource(sources.d05);
  validateCoreV2D06DecisionSource(sources.d06);
  validateCoreV2DerivativesSource(sources.derivatives);
  validateCoreV2DecisionTrace(sources.trace);
  const analysisAt=sources.trace.analysisAt;
  if ([sources.technical,sources.d03,sources.d04,sources.d06,sources.derivatives]
      .some(source=>source.analysisAt!==analysisAt) || sources.d05.analysis.at!==analysisAt) {
    fail('ANALYSIS_IDENTITY_MISMATCH');
  }
  const identity=instrumentIdentity(sources.trace.instrument);
  if ([sources.technical.instrument,sources.d03.instrument,sources.d04.instrument,
      sources.d05.identity,sources.d06.instrument,sources.derivatives.instrument]
      .some(instrument=>instrumentIdentity(instrument)!==identity)) {
    fail('INSTRUMENT_ASSOCIATION_MISMATCH');
  }
  return Object.freeze({
    d04:Object.freeze(structuredClone(d04InputFromSources(sources))),
    d05:Object.freeze(structuredClone(d05InputFromSource(sources.d05))),
    d06:Object.freeze(structuredClone(d06InputFromSources(sources)))
  });
}

function d03ResultFromSource(source) {
  if (source.status === 'UNAVAILABLE' || source.status === 'INVALID') return null;
  const first=source.openInterest[0], last=source.openInterest.at(-1);
  const firstStart=new Date(Date.parse(first.eventAt)-4*60*60*1000).toISOString();
  return evaluateCoreV2D03({
    openInterestChangePct:(Number(last.value)-Number(first.value))/Number(first.value)*100,
    priceChangePct:(Number(source.price.endPrice)-Number(source.price.startPrice))/Number(source.price.startPrice)*100,
    openInterestSource:'normalized decision evidence',openInterestSourceKind:first.sourceKind,
    priceSource:'normalized decision evidence',priceSourceKind:source.price.sourceKind,
    openInterestObservedAt:last.observedAt,priceObservedAt:source.price.observedAt,
    oiWindowStart:firstStart,oiWindowEnd:last.eventAt,priceWindowStart:firstStart,priceWindowEnd:last.eventAt,
    oiObservations:source.openInterest.map(row=>({windowStart:new Date(Date.parse(row.eventAt)-4*60*60*1000).toISOString(),windowEnd:row.eventAt})),
    priceCandleStatus:'CLOSED',evaluatedAt:source.analysisAt });
}

function expectedInlineSummary(sources, manifest, inlineEvidence) {
  const raw=sources.d04.rawGeometry;
  const candles=sources.technical.candles;
  let expected=compactCoreV2Evidence(createCoreV2BirthEvidence({
    canonicalSymbol:manifest.instrument.canonicalSymbol,marketSymbol:manifest.instrument.canonicalSymbol,
    instId:manifest.instrument.instId,instrumentType:manifest.instrument.instrumentType,
    direction:raw.direction,originAt:manifest.analysisAt,analysisAt:manifest.analysisAt,
    analysisPrice:Number(sources.d05.analysis.price),priceSource:sources.technical.ticker.source,
    priceObservedAt:sources.technical.ticker.observedAt,candleSource:sources.d05.dailyCandles.source,
    candleFirstOpenAt:candles[0].openAt,candleLastConfirmedCloseAt:candles.at(-1).closeAt,
    instrumentSource:sources.technical.instrument.source,
    instrumentRecordObservedAt:sources.technical.instrument.observedAt,
    atr:Number(sources.d05.requiredSources.d06.atr14),tickSize:Number(sources.d04.instrument.tickSize),
    plan:{plannedEntry:Number(raw.plannedEntry),entryZone:{low:Number(raw.entryZoneLow),high:Number(raw.entryZoneHigh)},
      initialStopLoss:Number(raw.stopLoss),takeProfit1:Number(raw.takeProfit1),
      takeProfit2:Number(raw.takeProfit2),takeProfit3:Number(raw.takeProfit3)} }));
  const d03=d03ResultFromSource(sources.d03);
  if (d03) expected=appendCoreV2D03Evidence(expected,d03);
  expected=appendCoreV2D06Evidence(expected,d06InputFromSources(sources));
  const withAuthoritativeD06=structuredClone(expected);
  withAuthoritativeD06.measurements.atr=createCoreV2D06InlineEvidence(sources.d05.requiredSources.d06);
  withAuthoritativeD06.measurementVersions.atrVersion={
    status:sources.d05.requiredSources.d06.status,
    version:sources.d05.requiredSources.d06.version,
    reasonCode:sources.d05.requiredSources.d06.reasonCode
  };
  expected=withAuthoritativeD06;
  expected=appendCoreV2D04Evidence(expected,d04InputFromSources(sources));
  return appendCoreV2D05Evidence(expected,d05InputFromSource(sources.d05));
}

function verifyInlineSummaryConsistency(inlineEvidence, sources, manifest) {
  const expected=expectedInlineSummary(sources,manifest,inlineEvidence);
  const allowed=['schemaVersion','identity','provenance','birth','activation','dataAvailability','measurementVersions','measurements','references'];
  if (!plain(inlineEvidence) || Object.keys(inlineEvidence).some(key=>!allowed.includes(key))) {
    fail('INLINE_SUMMARY_SOURCE_MISMATCH','STRUCTURE');
  }
  for (const key of ['schemaVersion','identity','provenance','birth','measurementVersions','measurements']) {
    if (!equalJson(inlineEvidence[key],expected[key])) fail('INLINE_SUMMARY_SOURCE_MISMATCH',
      firstDifference(inlineEvidence[key],expected[key],key));
  }
  return true;
}

export async function verifyCoreV2DecisionEvidenceGraph({ store, manifestReference, inlineEvidence,
  deferInlineConsistency = false } = {}) {
  if (!validateCoreV2EvidenceStoreReference(manifestReference) ||
      ![CORE_V2_DECISION_MANIFEST_VERSION,CORE_V2_LEGACY_DECISION_MANIFEST_VERSION]
        .includes(manifestReference.schemaVersion)) fail('MANIFEST_REFERENCE_INVALID');
  const manifestRecord = await readCoreV2Evidence({ store, reference: manifestReference });
  const manifest = JSON.parse(manifestRecord.serializedPayload);
  const recreated = validateManifestPayload(manifest);
  if (recreated.reference.digest !== manifestReference.digest) fail('MANIFEST_DIGEST_MISMATCH');
  const inlineD05 = (inlineEvidence?.references || [])
    .filter(reference => reference.schemaVersion === 'core-v2-d05-source-v1');
  const inlineManifest = (inlineEvidence?.references || [])
    .filter(reference => reference.schemaVersion === manifestReference.schemaVersion);
  if (inlineD05.length !== 1 || inlineManifest.length !== 1) fail('INLINE_DECISION_REFERENCES_INVALID');
  if (!sameReference(inlineManifest[0], manifestReference) ||
      !sameReference(inlineD05[0], manifest.references.d05)) fail('D05_REFERENCE_MISMATCH');
  const sources = {};
  for (const role of CORE_V2_DECISION_SOURCE_ROLES) {
    const record = await readCoreV2Evidence({ store, reference: manifest.references[role] });
    const payload = JSON.parse(record.serializedPayload);
    if (role !== 'd05') VALIDATOR_BY_SCHEMA[manifest.references[role].schemaVersion](payload);
    else validateD05NormalizedSource(payload);
    sources[role] = payload;
  }
  if (sources.trace.analysisAt !== manifest.analysisAt || sources.technical.analysisAt !== manifest.analysisAt ||
      sources.d03.analysisAt !== manifest.analysisAt || sources.d04.analysisAt !== manifest.analysisAt ||
      sources.d06.analysisAt !== manifest.analysisAt || sources.derivatives.analysisAt !== manifest.analysisAt) {
    fail('ANALYSIS_IDENTITY_MISMATCH');
  }
  const expectedInstrument = instrumentIdentity(manifest.instrument);
  const associated = [sources.technical.instrument, sources.d03.instrument, sources.d04.instrument,
    sources.d05.identity, sources.d06.instrument, sources.derivatives.instrument, sources.trace.instrument];
  if (associated.some(instrument => instrumentIdentity(instrument) !== expectedInstrument)) {
    fail('INSTRUMENT_ASSOCIATION_MISMATCH');
  }
  if (sources.d05.analysis.at !== manifest.analysisAt) fail('ANALYSIS_IDENTITY_MISMATCH');
  if (sources.d05.requiredSources.d04.geometryDigest !== sources.d04.geometryDigest ||
      sources.d05.requiredSources.d06.sourceDigest !== sources.d06.sourceDigest ||
      sources.d05.requiredSources.d06Source.sourceDigest !== sources.d06.sourceDigest) {
    fail('SOURCE_ASSOCIATION_MISMATCH');
  }
  for (const role of ['technical','d03','d04','d05','d06','derivatives']) {
    if (sources.trace.sourceDigests[role] !== manifest.references[role].digest) {
      fail('SOURCE_DIGEST_ASSOCIATION_MISMATCH', role);
    }
  }
  if (sources.trace.rr.geometryDigest !== sources.d04.geometryDigest ||
      sources.trace.rr.tickSize !== sources.d04.instrument.tickSize) fail('RR_GEOMETRY_PROVENANCE_MISMATCH');
  if (!deferInlineConsistency) verifyInlineSummaryConsistency(inlineEvidence,sources,manifest);
  return Object.freeze({ manifest, sources: Object.freeze(sources) });
}

export async function reconstructCoreV2DecisionOffline({ graph, reconstructors } = {}) {
  if (!plain(graph?.sources) || !plain(reconstructors)) fail('RECONSTRUCTION_INPUT_INVALID');
  const trace = graph.sources.trace;
  const reconstructed = {};
  for (const name of COMPONENTS) {
    const fn = reconstructors[name];
    if (typeof fn !== 'function') fail('RECONSTRUCTOR_MISSING', name);
    const actual = await fn(structuredClone(trace.components[name].input), graph.sources);
    strictJson(actual);
    if (serializeCoreV2EvidenceSource({ value: actual }) !==
        serializeCoreV2EvidenceSource({ value: trace.components[name].output })) {
      fail('RECONSTRUCTION_MISMATCH', name);
    }
    reconstructed[name] = actual;
  }
  return Object.freeze({ exact: true, reconstructed: Object.freeze(reconstructed),
    intentionallyExcluded: Object.freeze(['registrationAt', 'activationAt', 'actualLifecycleEntry', 'outcome']) });
}

export async function verifyCoreV2CompleteDecisionEvidence({ store, manifestReference, inlineEvidence,
  reconstructors,implementationApprovals=[] } = {}) {
  const graph=await verifyCoreV2DecisionEvidenceGraph({store,manifestReference,inlineEvidence,
    deferInlineConsistency:true});
  let selectedReconstructors=reconstructors;
  if(graph.sources.trace.version===CORE_V2_DECISION_TRACE_VERSION) {
    const approval=implementationApprovals.find(item=>item?.identity===graph.sources.trace.implementationIdentity);
    if(!approval) fail('IMPLEMENTATION_UNAUTHORIZED');
    const recreated=createCoreV2ImplementationApproval(approval);
    if(recreated.identity!==approval.identity || CORE_V2_IMPLEMENTATION_FILE_PATHS.some(
        path=>recreated.fileHashes[path]!==graph.sources.trace.sourceHashes[path])) {
      fail('IMPLEMENTATION_HASH_MISMATCH');
    }
    if(recreated.versions.technicalSourceVersion!==graph.sources.technical.version ||
        recreated.versions.traceVersion!==graph.sources.trace.version ||
        recreated.versions.manifestVersion!==graph.manifest.version ||
        recreated.versions.formulaSnapshotVersion!==graph.sources.trace.formulaSnapshotVersion) {
      fail('IMPLEMENTATION_VERSION_MISMATCH');
    }
    if(recreated.reconstructors===null) {
      verifyInlineSummaryConsistency(inlineEvidence,graph.sources,graph.manifest);
      return Object.freeze({verified:false,referenceIntegrity:true,sourceAssociation:true,
        semanticReconstruction:false,inlineSummaryConsistency:true,graph,
        reconstruction:Object.freeze({exact:false,status:'UNAVAILABLE',reason:'IMPLEMENTATION_UNAVAILABLE'})});
    }
    selectedReconstructors=recreated.reconstructors;
  }
  const reconstruction=await reconstructCoreV2DecisionOffline({graph,reconstructors:selectedReconstructors});
  verifyInlineSummaryConsistency(inlineEvidence,graph.sources,graph.manifest);
  return Object.freeze({verified:true,referenceIntegrity:true,sourceAssociation:true,
    semanticReconstruction:reconstruction.exact,inlineSummaryConsistency:true,graph,reconstruction});
}

export function appendCoreV2DecisionManifestReference(evidence, manifestRecord) {
  const manifestReference = manifestRecord?.reference;
  if (!validateCoreV2EvidenceStoreReference(manifestReference) ||
      ![CORE_V2_DECISION_MANIFEST_VERSION,CORE_V2_LEGACY_DECISION_MANIFEST_VERSION]
        .includes(manifestReference.schemaVersion)) fail('MANIFEST_REFERENCE_INVALID');
  const d05 = (evidence?.references || []).filter(reference => reference.schemaVersion === 'core-v2-d05-source-v1');
  const manifests = (evidence?.references || []).filter(reference =>
    [CORE_V2_DECISION_MANIFEST_VERSION,CORE_V2_LEGACY_DECISION_MANIFEST_VERSION].includes(reference.schemaVersion));
  if (d05.length !== 1) fail('D05_REFERENCE_REQUIRED');
  if (manifests.length !== 0) fail('DECISION_MANIFEST_ALREADY_PRESENT');
  let manifest;
  try { manifest = JSON.parse(manifestRecord.serializedPayload); } catch { fail('MANIFEST_RECORD_INVALID'); }
  const recreated = validateManifestPayload(manifest);
  if (!sameReference(recreated.reference, manifestReference)) fail('MANIFEST_RECORD_INVALID');
  if (!sameReference(d05[0], manifest.references.d05)) fail('D05_REFERENCE_MISMATCH');
  const next = appendCoreV2EvidenceReference(evidence, manifestReference);
  const size = measureCoreV2EvidenceBytes(next);
  if (size > CORE_V2_EVIDENCE_INLINE_SAFE_TARGET) fail('EVIDENCE_SIZE_LIMIT_EXCEEDED');
  if (size > CORE_V2_EVIDENCE_INLINE_HARD_LIMIT) fail('EVIDENCE_SIZE_LIMIT_EXCEEDED');
  return next;
}

export function measureCoreV2DecisionExternalBytes(records) {
  if (!Array.isArray(records) || records.length === 0) fail('RECORDS_REQUIRED');
  const perPayload = {};
  let total = 0;
  for (const record of records) {
    const bytes = Buffer.byteLength(record.serializedPayload, 'utf8');
    perPayload[record.reference.schemaVersion] = (perPayload[record.reference.schemaVersion] || 0) + bytes;
    total += bytes;
  }
  return Object.freeze({ perPayload: Object.freeze(perPayload), totalBytes: total,
    estimated1000DecisionsBytes: total * 1000, estimated10000DecisionsBytes: total * 10000 });
}
