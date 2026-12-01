import {
  CORE_V2_D04_CONTRACT_VERSION,
  CORE_V2_D04_STATUS,
  isCoreV2TickAligned
} from './core-v2-d04.js';

export const CORE_V2_EXACT_RR_CONTRACT_VERSION = 'core-v2-exact-executable-rr-v1';

const TARGET_FIELDS = Object.freeze(['takeProfit1', 'takeProfit2', 'takeProfit3']);
const OPERATORS = Object.freeze(['>', '>=', '<', '<=', '==']);

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

function decimalParts(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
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

function integerTicks(value, tickSize) {
  const amount = decimalParts(value);
  const tick = decimalParts(tickSize);
  if (!amount || !tick || amount.coefficient <= 0n || tick.coefficient <= 0n) return null;
  const scale = Math.max(amount.scale, tick.scale);
  const scaledAmount = rescale(amount, scale);
  const scaledTick = rescale(tick, scale);
  if (scaledAmount % scaledTick !== 0n) return null;
  return scaledAmount / scaledTick;
}

function gcd(left, right) {
  let a = left < 0n ? -left : left;
  let b = right < 0n ? -right : right;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

function normalizedRational(numerator, denominator) {
  const divisor = gcd(numerator, denominator);
  return {
    numerator: (numerator / divisor).toString(),
    denominator: (denominator / divisor).toString()
  };
}

function displayRatio(numerator, denominator, places = 2) {
  const scale = 10n ** BigInt(places);
  const quotient = numerator * scale / denominator;
  const remainder = numerator * scale % denominator;
  const rounded = quotient + (remainder * 2n >= denominator ? 1n : 0n);
  const digits = rounded.toString().padStart(places + 1, '0');
  return `${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

function approximateRatio(numerator, denominator) {
  const numeratorText = numerator.toString();
  const denominatorText = denominator.toString();
  const precision = 16;
  const numeratorApprox = Number(numeratorText.slice(0, precision)) *
    10 ** (numeratorText.length - Math.min(precision, numeratorText.length));
  const denominatorApprox = Number(denominatorText.slice(0, precision)) *
    10 ** (denominatorText.length - Math.min(precision, denominatorText.length));
  const ratio = numeratorApprox / denominatorApprox;
  return Number.isFinite(ratio) ? ratio : null;
}

function invalid(reasonCode, input = {}) {
  return deepFreeze({
    version: CORE_V2_EXACT_RR_CONTRACT_VERSION,
    status: 'INVALID',
    reasonCode,
    sourceVersion: input?.d04?.version ?? null,
    sourceGeometryDigest: input?.d04?.geometryDigest ?? null,
    direction: input?.direction ?? null,
    target: input?.target ?? null,
    tickSize: input?.d04?.tickSize ?? null,
    exactRiskReward: null,
    riskTicks: null,
    rewardTicks: null,
    approximateRiskReward: null,
    displayRiskReward: null
  });
}

function validD04Source(d04) {
  return d04?.version === CORE_V2_D04_CONTRACT_VERSION &&
    d04?.status === CORE_V2_D04_STATUS.AVAILABLE &&
    typeof d04?.geometryDigest === 'string' && /^[a-f0-9]{64}$/.test(d04.geometryDigest) &&
    d04?.executableGeometry && typeof d04.executableGeometry === 'object';
}

export function measureCoreV2ExactExecutableRR(input = {}) {
  if (!validD04Source(input.d04)) return invalid('INVALID_D04_RESULT', input);
  if (!['Long', 'Short'].includes(input.direction)) return invalid('INVALID_DIRECTION', input);
  if (!TARGET_FIELDS.includes(input.target)) return invalid('INVALID_TARGET_IDENTITY', input);

  const { d04, direction, target } = input;
  const geometry = d04.executableGeometry;
  const values = [geometry.plannedEntry, geometry.initialStopLoss, geometry[target]];
  if (!values.every(value => typeof value === 'string' && decimalParts(value)?.coefficient > 0n)) {
    return invalid('INVALID_EXECUTABLE_PRICE', input);
  }
  if (!decimalParts(d04.tickSize) || decimalParts(d04.tickSize).coefficient <= 0n) {
    return invalid('INVALID_AUTHORITATIVE_TICK', input);
  }
  if (!values.every(value => isCoreV2TickAligned(value, d04.tickSize))) {
    return invalid('OFF_TICK_EXECUTABLE_GEOMETRY', input);
  }

  const entryTicks = integerTicks(geometry.plannedEntry, d04.tickSize);
  const stopTicks = integerTicks(geometry.initialStopLoss, d04.tickSize);
  const targetTicks = integerTicks(geometry[target], d04.tickSize);
  if ([entryTicks, stopTicks, targetTicks].some(value => value === null)) {
    return invalid('OFF_TICK_EXECUTABLE_GEOMETRY', input);
  }

  const riskTicks = direction === 'Long' ? entryTicks - stopTicks : stopTicks - entryTicks;
  const rewardTicks = direction === 'Long' ? targetTicks - entryTicks : entryTicks - targetTicks;
  if (riskTicks <= 0n) return invalid('NON_POSITIVE_DIRECTIONAL_RISK', input);
  if (rewardTicks <= 0n) return invalid('NON_POSITIVE_DIRECTIONAL_REWARD', input);

  return deepFreeze({
    version: CORE_V2_EXACT_RR_CONTRACT_VERSION,
    status: 'AVAILABLE',
    reasonCode: null,
    sourceVersion: d04.version,
    sourceGeometryDigest: d04.geometryDigest,
    direction,
    target,
    tickSize: d04.tickSize,
    exactRiskReward: normalizedRational(rewardTicks, riskTicks),
    riskTicks: riskTicks.toString(),
    rewardTicks: rewardTicks.toString(),
    approximateRiskReward: approximateRatio(rewardTicks, riskTicks),
    displayRiskReward: displayRatio(rewardTicks, riskTicks)
  });
}

function thresholdRational(value) {
  const parts = decimalParts(value);
  if (!parts || parts.coefficient < 0n) return null;
  return normalizedRational(parts.coefficient, 10n ** BigInt(parts.scale));
}

export function compareCoreV2ExactRR(measurement, operator, threshold) {
  if (measurement?.version !== CORE_V2_EXACT_RR_CONTRACT_VERSION ||
      measurement?.status !== 'AVAILABLE' || !OPERATORS.includes(operator)) {
    throw new TypeError('Invalid exact RR comparison');
  }
  const limit = thresholdRational(threshold);
  if (!limit) throw new TypeError('Invalid exact RR threshold');
  const left = BigInt(measurement.exactRiskReward.numerator) * BigInt(limit.denominator);
  const right = BigInt(limit.numerator) * BigInt(measurement.exactRiskReward.denominator);
  if (operator === '>') return left > right;
  if (operator === '>=') return left >= right;
  if (operator === '<') return left < right;
  if (operator === '<=') return left <= right;
  return left === right;
}
