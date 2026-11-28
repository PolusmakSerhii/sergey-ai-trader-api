import { createHash } from 'node:crypto';

export const CORE_V2_D04_CONTRACT_VERSION = 'core-v2-d04-tick-precision-v1';
export const CORE_V2_D04_METADATA_SOURCE = 'OKX_PUBLIC_INSTRUMENTS';
export const CORE_V2_D04_MAX_METADATA_AGE_MS = 24 * 60 * 60 * 1000;

export const CORE_V2_D04_STATUS = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  UNAVAILABLE: 'UNAVAILABLE',
  INVALID: 'INVALID'
});

const EXECUTABLE_FIELDS = Object.freeze([
  'plannedEntry', 'entryZoneLow', 'entryZoneHigh', 'initialStopLoss',
  'takeProfit1', 'takeProfit2', 'takeProfit3'
]);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
  ? Date.parse(value) : null;

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

function decimalParts(value) {
  const text = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
  if (typeof text !== 'string') return null;
  const match = text.trim().match(/^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
  if (!match) return null;
  const fraction = match[3] || '';
  const exponent = Number(match[4] || 0);
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100) return null;
  let coefficient = BigInt(`${match[2]}${fraction}`);
  let scale = fraction.length - exponent;
  if (scale < 0) {
    coefficient *= 10n ** BigInt(-scale);
    scale = 0;
  }
  if (match[1] === '-') coefficient = -coefficient;
  return { coefficient, scale };
}

function rescale(parts, scale) {
  return parts.coefficient * 10n ** BigInt(scale - parts.scale);
}

function canonicalDecimal(coefficient, scale) {
  const negative = coefficient < 0n;
  let digits = (negative ? -coefficient : coefficient).toString().padStart(scale + 1, '0');
  if (scale) digits = `${digits.slice(0, -scale)}.${digits.slice(-scale)}`.replace(/\.?0+$/, '');
  return `${negative ? '-' : ''}${digits || '0'}`;
}

function compareDecimal(left, right) {
  const a = decimalParts(left);
  const b = decimalParts(right);
  if (!a || !b) throw new TypeError('Invalid decimal comparison');
  const scale = Math.max(a.scale, b.scale);
  const aa = rescale(a, scale);
  const bb = rescale(b, scale);
  return aa < bb ? -1 : aa > bb ? 1 : 0;
}

export function quantizeCoreV2Price(value, tickSize, mode = 'nearest') {
  const amountParts = decimalParts(value);
  const tickParts = decimalParts(tickSize);
  if (!amountParts || !tickParts || amountParts.coefficient <= 0n || tickParts.coefficient <= 0n) return null;
  if (!['floor', 'ceil', 'nearest'].includes(mode)) throw new TypeError('Invalid quantization mode');
  const scale = Math.max(amountParts.scale, tickParts.scale);
  const amount = rescale(amountParts, scale);
  const tick = rescale(tickParts, scale);
  const quotient = amount / tick;
  const remainder = amount % tick;
  let units = quotient;
  if (mode === 'ceil' && remainder !== 0n) units += 1n;
  if (mode === 'nearest' && remainder * 2n >= tick) units += 1n;
  return canonicalDecimal(units * tick, scale);
}

export function isCoreV2TickAligned(value, tickSize) {
  const amountParts = decimalParts(value);
  const tickParts = decimalParts(tickSize);
  if (!amountParts || !tickParts || amountParts.coefficient <= 0n || tickParts.coefficient <= 0n) return false;
  const scale = Math.max(amountParts.scale, tickParts.scale);
  return rescale(amountParts, scale) % rescale(tickParts, scale) === 0n;
}

function unavailable(reasonCode, input, status = CORE_V2_D04_STATUS.UNAVAILABLE) {
  return deepFreeze({
    version: CORE_V2_D04_CONTRACT_VERSION,
    status,
    reasonCode,
    reasonCodes: [reasonCode],
    instId: nonempty(input?.instId) ? input.instId : null,
    tickSize: null,
    instrumentRecordObservedAt: timestamp(input?.instrumentRecordObservedAt) === null
      ? null : new Date(input.instrumentRecordObservedAt).toISOString(),
    quantizationStatus: 'NOT_EVALUATED',
    geometryDigest: null,
    rawGeometry: input?.geometry ? structuredClone(input.geometry) : null,
    executableGeometry: null
  });
}

function validateMetadata(input) {
  if (!nonempty(input?.canonicalSymbol) || !nonempty(input?.instId) || input?.instrumentType !== 'SWAP') {
    return ['INVALID_INSTRUMENT_IDENTITY', CORE_V2_D04_STATUS.INVALID];
  }
  const expectedInstId = /^[A-Z0-9]{1,20}USDT$/.test(input.canonicalSymbol)
    ? `${input.canonicalSymbol.slice(0, -4)}-USDT-SWAP` : null;
  if (!expectedInstId || input.instId !== expectedInstId) {
    return ['INSTRUMENT_IDENTITY_MISMATCH', CORE_V2_D04_STATUS.INVALID];
  }
  const record = input.instrumentRecord;
  if (!record) return ['AUTHORITATIVE_INSTRUMENT_RECORD_UNAVAILABLE', CORE_V2_D04_STATUS.UNAVAILABLE];
  if (record.instId !== input.instId || record.instType !== 'SWAP') {
    return ['AUTHORITATIVE_INSTRUMENT_IDENTITY_MISMATCH', CORE_V2_D04_STATUS.INVALID];
  }
  if (record.state !== 'live') return ['INSTRUMENT_NOT_LIVE', CORE_V2_D04_STATUS.UNAVAILABLE];
  if (input.metadataSource !== CORE_V2_D04_METADATA_SOURCE) {
    return ['AUTHORITATIVE_METADATA_SOURCE_UNAVAILABLE', CORE_V2_D04_STATUS.UNAVAILABLE];
  }
  if (record.tickSz === null || record.tickSz === undefined || record.tickSz === '') {
    return ['AUTHORITATIVE_TICK_UNAVAILABLE', CORE_V2_D04_STATUS.UNAVAILABLE];
  }
  const tick = decimalParts(record.tickSz);
  if (!tick || tick.coefficient <= 0n) return ['INVALID_AUTHORITATIVE_TICK', CORE_V2_D04_STATUS.INVALID];
  const observedAt = timestamp(input.instrumentRecordObservedAt);
  const evaluatedAt = timestamp(input.evaluatedAt);
  if (observedAt === null || evaluatedAt === null || observedAt > evaluatedAt) {
    return ['INVALID_INSTRUMENT_METADATA_TIMESTAMP', CORE_V2_D04_STATUS.INVALID];
  }
  if (evaluatedAt - observedAt > CORE_V2_D04_MAX_METADATA_AGE_MS) {
    return ['STALE_INSTRUMENT_METADATA', CORE_V2_D04_STATUS.UNAVAILABLE];
  }
  return null;
}

function validRawGeometry(geometry) {
  return geometry && EXECUTABLE_FIELDS.every(field => {
    const parts = decimalParts(geometry[field]);
    return parts && parts.coefficient > 0n;
  });
}

function quantizedGeometry(direction, geometry, tickSize) {
  const targetMode = direction === 'Long' ? 'floor' : 'ceil';
  const zoneLow = quantizeCoreV2Price(geometry.entryZoneLow, tickSize, 'ceil');
  const zoneHigh = quantizeCoreV2Price(geometry.entryZoneHigh, tickSize, 'floor');
  let plannedEntry = quantizeCoreV2Price(geometry.plannedEntry, tickSize, 'nearest');
  if (plannedEntry && zoneLow && compareDecimal(plannedEntry, zoneLow) < 0) plannedEntry = zoneLow;
  if (plannedEntry && zoneHigh && compareDecimal(plannedEntry, zoneHigh) > 0) plannedEntry = zoneHigh;
  return {
    plannedEntry,
    entryZoneLow: zoneLow,
    entryZoneHigh: zoneHigh,
    initialStopLoss: quantizeCoreV2Price(geometry.initialStopLoss, tickSize,
      direction === 'Long' ? 'floor' : 'ceil'),
    takeProfit1: quantizeCoreV2Price(geometry.takeProfit1, tickSize, targetMode),
    takeProfit2: quantizeCoreV2Price(geometry.takeProfit2, tickSize, targetMode),
    takeProfit3: quantizeCoreV2Price(geometry.takeProfit3, tickSize, targetMode)
  };
}

function geometryReasons(direction, geometry, tickSize) {
  const reasons = [];
  if (EXECUTABLE_FIELDS.some(field => !isCoreV2TickAligned(geometry[field], tickSize))) {
    reasons.push('EXECUTABLE_VALUE_NOT_TICK_ALIGNED');
  }
  const { plannedEntry: entry, entryZoneLow: low, entryZoneHigh: high,
    initialStopLoss: stop, takeProfit1: tp1, takeProfit2: tp2, takeProfit3: tp3 } = geometry;
  if (compareDecimal(low, high) >= 0) reasons.push('ENTRY_ZONE_COLLAPSED');
  if (compareDecimal(entry, low) < 0 || compareDecimal(entry, high) > 0) {
    reasons.push('PLANNED_ENTRY_OUTSIDE_ZONE');
  }
  if (direction === 'Long') {
    if (!(compareDecimal(stop, low) < 0 && compareDecimal(high, tp1) < 0 &&
        compareDecimal(tp1, tp2) < 0 && compareDecimal(tp2, tp3) < 0)) {
      reasons.push('INVALID_LONG_GEOMETRY');
    }
  } else if (direction === 'Short') {
    if (!(compareDecimal(tp3, tp2) < 0 && compareDecimal(tp2, tp1) < 0 &&
        compareDecimal(tp1, low) < 0 && compareDecimal(high, stop) < 0)) {
      reasons.push('INVALID_SHORT_GEOMETRY');
    }
  } else reasons.push('INVALID_DIRECTION');
  return reasons;
}

function geometryDigest(input, tickSize, executableGeometry) {
  const normalized = {
    version: CORE_V2_D04_CONTRACT_VERSION,
    canonicalSymbol: input.canonicalSymbol,
    instId: input.instId,
    instrumentType: input.instrumentType,
    metadataSource: input.metadataSource,
    instrumentRecordObservedAt: new Date(input.instrumentRecordObservedAt).toISOString(),
    instrumentState: input.instrumentRecord.state,
    tickSize,
    direction: input.direction,
    rawGeometry: Object.fromEntries(EXECUTABLE_FIELDS.map(field => [field,
      canonicalDecimal(decimalParts(input.geometry[field]).coefficient, decimalParts(input.geometry[field]).scale)])),
    executableGeometry
  };
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

export function evaluateCoreV2D04(input = {}) {
  const metadataFailure = validateMetadata(input);
  if (metadataFailure) return unavailable(metadataFailure[0], input, metadataFailure[1]);
  if (!['Long', 'Short'].includes(input.direction)) {
    return unavailable('INVALID_DIRECTION', input, CORE_V2_D04_STATUS.INVALID);
  }
  if (!validRawGeometry(input.geometry)) {
    return unavailable('INVALID_RAW_EXECUTABLE_GEOMETRY', input, CORE_V2_D04_STATUS.INVALID);
  }
  const tickParts = decimalParts(input.instrumentRecord.tickSz);
  const tickSize = canonicalDecimal(tickParts.coefficient, tickParts.scale);
  const executableGeometry = quantizedGeometry(input.direction, input.geometry, tickSize);
  const reasonCodes = geometryReasons(input.direction, executableGeometry, tickSize);
  const changed = EXECUTABLE_FIELDS.some(field => compareDecimal(input.geometry[field], executableGeometry[field]) !== 0);
  return deepFreeze({
    version: CORE_V2_D04_CONTRACT_VERSION,
    status: reasonCodes.length ? CORE_V2_D04_STATUS.INVALID : CORE_V2_D04_STATUS.AVAILABLE,
    reasonCode: reasonCodes[0] || null,
    reasonCodes,
    instId: input.instId,
    tickSize,
    instrumentRecordObservedAt: new Date(input.instrumentRecordObservedAt).toISOString(),
    quantizationStatus: reasonCodes.length ? 'INVALID_AFTER_QUANTIZATION' : changed ? 'CHANGED' : 'UNCHANGED',
    geometryDigest: geometryDigest(input, tickSize, executableGeometry),
    rawGeometry: structuredClone(input.geometry),
    executableGeometry
  });
}

export function createCoreV2D04InlineEvidence(result) {
  if (result?.version !== CORE_V2_D04_CONTRACT_VERSION ||
      !Object.values(CORE_V2_D04_STATUS).includes(result?.status)) {
    throw new TypeError('Invalid Core v2 D04 result');
  }
  return deepFreeze({
    version: CORE_V2_D04_CONTRACT_VERSION,
    status: result.status,
    reasonCode: result.reasonCode,
    instId: result.instId,
    tickSize: result.tickSize,
    instrumentRecordObservedAt: result.instrumentRecordObservedAt,
    quantizationStatus: result.quantizationStatus,
    geometryDigest: result.geometryDigest
  });
}

export function measureCoreV2D04InlineBytes(result) {
  return Buffer.byteLength(JSON.stringify(createCoreV2D04InlineEvidence(result)), 'utf8');
}

export function recomputeCoreV2D01FromD04(direction, executableGeometry) {
  if (!['Long', 'Short'].includes(direction) || !validRawGeometry(executableGeometry)) return null;
  const sign = direction === 'Long' ? 1 : -1;
  const entry = Number(executableGeometry.plannedEntry);
  const stop = Number(executableGeometry.initialStopLoss);
  const tp1 = Number(executableGeometry.takeProfit1);
  const risk = Math.abs(entry - stop);
  const reward = sign * (tp1 - entry);
  if (![entry, stop, tp1, risk, reward].every(Number.isFinite) || !(risk > 0) || !(reward > 0)) return null;
  const tp1RewardR = reward / risk;
  const tp1WeightedR = 0.5 * tp1RewardR;
  const modeledCostR = 0.0015 * entry / risk;
  return deepFreeze({
    version: 'lifecycle-aligned-economics-d01-v1',
    tp1RewardR: Number(tp1RewardR.toPrecision(15)),
    tp1WeightedR: Number(tp1WeightedR.toPrecision(15)),
    modeledCostR: Number(modeledCostR.toPrecision(15)),
    tp1WeightedRAfterCost: Number((tp1WeightedR - modeledCostR).toPrecision(15))
  });
}
