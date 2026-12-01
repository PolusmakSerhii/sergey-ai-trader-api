import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCoreV2D04, CORE_V2_D04_CONTRACT_VERSION } from '../lib/core-v2-d04.js';
import {
  CORE_V2_EXACT_RR_CONTRACT_VERSION,
  measureCoreV2ExactExecutableRR,
  compareCoreV2ExactRR
} from '../lib/core-v2-exact-rr.js';

const DIGEST = 'a'.repeat(64);

function d04Fixture({ entry, stop, target, tickSize, direction = 'Long', status = 'AVAILABLE',
  targetField = 'takeProfit2' }) {
  const geometry = {
    plannedEntry: entry,
    initialStopLoss: stop,
    takeProfit1: targetField === 'takeProfit1' ? target : direction === 'Long' ? entry : entry,
    takeProfit2: targetField === 'takeProfit2' ? target : direction === 'Long' ? target : target,
    takeProfit3: targetField === 'takeProfit3' ? target : direction === 'Long' ? target : target
  };
  return {
    version: CORE_V2_D04_CONTRACT_VERSION,
    status,
    geometryDigest: DIGEST,
    tickSize,
    executableGeometry: geometry
  };
}

function measure(values) {
  const direction = values.direction || 'Long';
  return measureCoreV2ExactExecutableRR({
    d04: d04Fixture({ ...values, direction }),
    direction,
    target: values.targetField || 'takeProfit2'
  });
}

function actualD04(direction = 'Long') {
  const isLong = direction === 'Long';
  return evaluateCoreV2D04({
    canonicalSymbol: 'TESTUSDT', instId: 'TEST-USDT-SWAP', instrumentType: 'SWAP',
    metadataSource: 'OKX_PUBLIC_INSTRUMENTS', instrumentRecordObservedAt: '2026-12-01T00:00:00Z',
    evaluatedAt: '2026-12-01T00:01:00Z', direction,
    instrumentRecord: { instId: 'TEST-USDT-SWAP', instType: 'SWAP', state: 'live', tickSz: '0.1' },
    geometry: isLong ? {
      plannedEntry: '1.2', entryZoneLow: '1.1', entryZoneHigh: '1.2', initialStopLoss: '1.0',
      takeProfit1: '1.4', takeProfit2: '1.6', takeProfit3: '1.8'
    } : {
      plannedEntry: '1.6', entryZoneLow: '1.6', entryZoneHigh: '1.7', initialStopLoss: '1.8',
      takeProfit1: '1.4', takeProfit2: '1.2', takeProfit3: '1.0'
    }
  });
}

test('mandatory LONG and SHORT examples are exactly 2 and pass inclusive comparison', () => {
  const long = measure({ entry: '1.1', stop: '1.0', target: '1.3', tickSize: '0.1' });
  const short = measure({ entry: '1.1', stop: '1.2', target: '0.9', tickSize: '0.1', direction: 'Short' });
  for (const result of [long, short]) {
    assert.equal(result.status, 'AVAILABLE');
    assert.deepEqual(result.exactRiskReward, { numerator: '2', denominator: '1' });
    assert.equal(result.riskTicks, '1');
    assert.equal(result.rewardTicks, '2');
    assert.equal(compareCoreV2ExactRR(result, '>=', '2'), true);
  }
});

test('actual approved D04 outputs are accepted with source identity retained', () => {
  for (const direction of ['Long', 'Short']) {
    const d04 = actualD04(direction);
    assert.equal(d04.status, 'AVAILABLE');
    const result = measureCoreV2ExactExecutableRR({ d04, direction, target: 'takeProfit2' });
    assert.equal(result.status, 'AVAILABLE');
    assert.equal(result.sourceGeometryDigest, d04.geometryDigest);
    assert.equal(result.sourceVersion, CORE_V2_D04_CONTRACT_VERSION);
    assert.equal(compareCoreV2ExactRR(result, '>=', '2'), true);
  }
});

for (const direction of ['Long', 'Short']) {
  test(`${direction} exact threshold boundaries preserve all comparison operators`, () => {
    const sign = direction === 'Long' ? 1 : -1;
    for (const threshold of [1.5, 2, 3]) {
      const risk = 10;
      const entry = 100;
      const equalReward = threshold * risk;
      const result = reward => measure({ entry: String(entry), stop: String(entry - sign * risk),
        target: String(entry + sign * reward), tickSize: '0.1', direction });
      const below = result(equalReward - 0.1);
      const equal = result(equalReward);
      const above = result(equalReward + 0.1);
      assert.equal(compareCoreV2ExactRR(below, '<', String(threshold)), true);
      assert.equal(compareCoreV2ExactRR(below, '>=', String(threshold)), false);
      assert.equal(compareCoreV2ExactRR(equal, '==', String(threshold)), true);
      assert.equal(compareCoreV2ExactRR(equal, '<=', String(threshold)), true);
      assert.equal(compareCoreV2ExactRR(equal, '>=', String(threshold)), true);
      assert.equal(compareCoreV2ExactRR(above, '>', String(threshold)), true);
      assert.equal(compareCoreV2ExactRR(above, '<=', String(threshold)), false);
    }
  });
}

test('displayed 2.00 does not make actual RR 1.996 pass threshold 2', () => {
  const result = measure({ entry: '1000', stop: '500', target: '1998', tickSize: '1' });
  assert.equal(result.displayRiskReward, '2.00');
  assert.deepEqual(result.exactRiskReward, { numerator: '499', denominator: '250' });
  assert.equal(compareCoreV2ExactRR(result, '>=', '2'), false);
});

test('structural 21/11 example remains below 2', () => {
  const result = measure({ entry: '100', stop: '89', target: '121', tickSize: '1' });
  assert.deepEqual(result.exactRiskReward, { numerator: '21', denominator: '11' });
  assert.equal(compareCoreV2ExactRR(result, '>=', '2'), false);
});

test('very small ticks, equivalent decimals and large counts remain exact', () => {
  const small = measure({ entry: '0.00000000000000000003', stop: '0.00000000000000000001',
    target: '0.00000000000000000007', tickSize: '0.00000000000000000001' });
  assert.deepEqual(small.exactRiskReward, { numerator: '2', denominator: '1' });
  const equivalent = measure({ entry: '1.10', stop: '1.000', target: '1.3000', tickSize: '0.1000' });
  assert.deepEqual(equivalent.exactRiskReward, { numerator: '2', denominator: '1' });
  const huge = measure({ entry: '900719925474099300000000000000000001',
    stop: '1', target: '2702159776422297900000000000000000001', tickSize: '1' });
  assert.equal(huge.riskTicks, '900719925474099300000000000000000000');
  assert.deepEqual(huge.exactRiskReward, { numerator: '2', denominator: '1' });
});

test('malformed, off-tick, collapsed and directionally invalid geometry fail closed', () => {
  const cases = [
    [measure({ entry: 'x', stop: '1', target: '2', tickSize: '0.1' }), 'INVALID_EXECUTABLE_PRICE'],
    [measure({ entry: '1.15', stop: '1.0', target: '1.3', tickSize: '0.1' }), 'OFF_TICK_EXECUTABLE_GEOMETRY'],
    [measure({ entry: '1.1', stop: '1.1', target: '1.3', tickSize: '0.1' }), 'NON_POSITIVE_DIRECTIONAL_RISK'],
    [measure({ entry: '1.1', stop: '1.2', target: '1.3', tickSize: '0.1' }), 'NON_POSITIVE_DIRECTIONAL_RISK'],
    [measure({ entry: '1.1', stop: '1.0', target: '1.1', tickSize: '0.1' }), 'NON_POSITIVE_DIRECTIONAL_REWARD'],
    [measure({ entry: '1.1', stop: '1.0', target: '0.9', tickSize: '0.1' }), 'NON_POSITIVE_DIRECTIONAL_REWARD']
  ];
  for (const [result, reason] of cases) {
    assert.equal(result.status, 'INVALID');
    assert.equal(result.reasonCode, reason);
  }
  const invalidDirection = measureCoreV2ExactExecutableRR({
    d04: d04Fixture({ entry: '1.1', stop: '1.0', target: '1.3', tickSize: '0.1' }),
    direction: 'Wait', target: 'takeProfit2'
  });
  assert.equal(invalidDirection.reasonCode, 'INVALID_DIRECTION');
});

test('invalid D04, missing tick and invalid target identity are rejected', () => {
  const invalidD04 = measure({ entry: '1.1', stop: '1.0', target: '1.3', tickSize: '0.1', status: 'INVALID' });
  assert.equal(invalidD04.reasonCode, 'INVALID_D04_RESULT');
  const missingTick = measure({ entry: '1.1', stop: '1.0', target: '1.3', tickSize: '' });
  assert.equal(missingTick.reasonCode, 'INVALID_AUTHORITATIVE_TICK');
  const invalidTarget = measureCoreV2ExactExecutableRR({
    d04: d04Fixture({ entry: '1.1', stop: '1.0', target: '1.3', tickSize: '0.1' }),
    direction: 'Long', target: 'structuralTarget'
  });
  assert.equal(invalidTarget.reasonCode, 'INVALID_TARGET_IDENTITY');
});

test('evaluation is deterministic, immutable and exactly JSON serializable', () => {
  const d04 = d04Fixture({ entry: '1.1', stop: '1.0', target: '1.3', tickSize: '0.1' });
  const snapshot = structuredClone(d04);
  const first = measureCoreV2ExactExecutableRR({ d04, direction: 'Long', target: 'takeProfit2' });
  const second = measureCoreV2ExactExecutableRR({ d04, direction: 'Long', target: 'takeProfit2' });
  assert.deepEqual(first, second);
  assert.deepEqual(d04, snapshot);
  assert.equal(Object.isFrozen(first), true);
  assert.doesNotThrow(() => JSON.stringify(first));
  assert.equal(JSON.parse(JSON.stringify(first)).exactRiskReward.numerator, '2');
  assert.equal(first.version, CORE_V2_EXACT_RR_CONTRACT_VERSION);
});

test('invalid comparisons and thresholds are rejected without epsilon behavior', () => {
  const result = measure({ entry: '1.1', stop: '1.0', target: '1.3', tickSize: '0.1' });
  assert.throws(() => compareCoreV2ExactRR(result, '~=', '2'), TypeError);
  assert.throws(() => compareCoreV2ExactRR(result, '>=', 'NaN'), TypeError);
  assert.throws(() => compareCoreV2ExactRR(result, '>=', '-1'), TypeError);
});
