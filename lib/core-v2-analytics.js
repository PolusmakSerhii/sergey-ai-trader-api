// Controlled Core v2 snapshot. Do not auto-sync with api/market.js.
import { evaluateCoreV2D04, CORE_V2_D04_STATUS } from './core-v2-d04.js';
import { CORE_V2_D06_CONTRACT_VERSION, CORE_V2_D06_STATUS } from './core-v2-d06.js';
import {
  CORE_V2_EXACT_RR_CONTRACT_VERSION,
  measureCoreV2ExactExecutableRR,
  compareCoreV2ExactRR
} from './core-v2-exact-rr.js';

export const CORE_V2_ANALYTICS_SNAPSHOT_VERSION = 'core-v2-analytics-snapshot-v1';
export const CORE_V2_RR_POLICY_VERSION = 'core-v2-rr-policy-a-v1';
export const CORE_V2_PLANNED_RR_CONTRACT_VERSION = 'core-v2-planned-tp2-rr-v1';
export const CORE_V2_STRATEGY_IDENTITY = 'core-v2-entry-v1';

export function calculateRSI(closes, period = 14) {
  if (!closes || closes.length <= period) return null;

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;

  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(2));
}

export function calculateEMA(closes, period) {
  if (!closes || closes.length < period) return null;

  const k = 2 / (period + 1);

  let ema = closes.slice(0, period).reduce((a, b) => a + b, 0) / period;

  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
  }

  return ema;
}

export function calculateCoreV2Trend(price, ema20, ema50, ema100, ema200) {
  let trend = "Neutral";

  if (ema20 && ema50 && ema100 && ema200) {
    if (
      price > ema20 &&
      ema20 > ema50 &&
      ema50 > ema100 &&
      ema100 > ema200
    ) {
      trend = "Strong Bullish";
    } else if (
      price < ema20 &&
      ema20 < ema50 &&
      ema50 < ema100 &&
      ema100 < ema200
    ) {
      trend = "Strong Bearish";
    }
  }

  return trend;
}

export function calculateCoreV2PriceChange24h(lastValue, open24hValue) {
  const last = Number(lastValue);
  const open24h = Number(open24hValue);

  const change24h =
    Number.isFinite(last) &&
    Number.isFinite(open24h) &&
    open24h !== 0
      ? (
          (last - open24h) /
          open24h *
          100
        )
      : null;

  return change24h !== null
    ? Number(change24h.toFixed(4))
    : null;
}

export function calculateEMASeries(closes, period) {
  if (
    !Array.isArray(closes) ||
    closes.length < period
  ) {
    return [];
  }

  const multiplier = 2 / (period + 1);

  const initialSma =
    closes
      .slice(0, period)
      .reduce((sum, value) => sum + value, 0) /
    period;

  const result = new Array(period - 1).fill(null);

  let previousEma = initialSma;
  result.push(previousEma);

  for (let i = period; i < closes.length; i++) {
    previousEma =
      closes[i] * multiplier +
      previousEma * (1 - multiplier);

    result.push(previousEma);
  }

  return result;
}

export function calculateMACD(
  closes,
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
) {
  if (
    !Array.isArray(closes) ||
    closes.length <
      slowPeriod + signalPeriod
  ) {
    return null;
  }

  const fastEmaSeries =
    calculateEMASeries(closes, fastPeriod);

  const slowEmaSeries =
    calculateEMASeries(closes, slowPeriod);

  const macdSeries = [];

  for (let i = 0; i < closes.length; i++) {
    const fast = fastEmaSeries[i];
    const slow = slowEmaSeries[i];

    if (
      typeof fast === "number" &&
      typeof slow === "number"
    ) {
      macdSeries.push(fast - slow);
    }
  }

  if (macdSeries.length < signalPeriod) {
    return null;
  }

  const signalSeries =
    calculateEMASeries(
      macdSeries,
      signalPeriod
    );

  const macdLine =
    macdSeries[macdSeries.length - 1];

  const signalLine =
    signalSeries[signalSeries.length - 1];

  if (
    typeof macdLine !== "number" ||
    typeof signalLine !== "number"
  ) {
    return null;
  }

  const histogram = macdLine - signalLine;

  return {
    macd: Number(macdLine.toFixed(4)),
    signal: Number(signalLine.toFixed(4)),
    histogram: Number(histogram.toFixed(4)),
    trend:
      histogram > 0
        ? "Bullish"
        : histogram < 0
          ? "Bearish"
          : "Neutral"
  };
}

export function calculateLevels(closes) {
  if (!closes || closes.length < 20) return null;

  const recent = closes.slice(-20);

  const support = Math.min(...recent);
  const resistance = Math.max(...recent);

  return {
    support,
    resistance
  };
}

export function calculateVolumeStats(volumes) {
  if (!Array.isArray(volumes) || volumes.length < 20) return null;

  const recent = volumes.slice(-20);
  const sma20 = recent.reduce((sum, v) => sum + v, 0) / recent.length;
  const current = volumes[volumes.length - 1];

  const ratio = current / sma20;

  return {
    current: Math.round(current),
    sma20: Math.round(sma20),
    ratio: Number(ratio.toFixed(2)),
    spike: ratio >= 1.5
  };
}

export function calculateSwingLevels(closes) {
  if (!Array.isArray(closes) || closes.length < 10) return null;

  const recent = closes.slice(-30);

  return {
    swingHigh: Math.max(...recent),
    swingLow: Math.min(...recent)
  };
}

export function calculateBOS(price, swings) {
  if (!swings) return "Unknown";

  if (price > swings.swingHigh)
    return "Bullish BOS";

  if (price < swings.swingLow)
    return "Bearish BOS";

  return "Inside Range";
}

export function calculateCHOCH(bos, ema20, ema50) {
  if (bos === "Bullish BOS" && ema20 > ema50) {
    return "Bullish CHOCH";
  }

  if (bos === "Bearish BOS" && ema20 < ema50) {
    return "Bearish CHOCH";
  }

  return "No CHOCH";
}

export function calculateLiquiditySweep(price, swings) {
  if (!swings) return "Unknown";

  if (price > swings.swingHigh * 0.998 && price < swings.swingHigh) {
    return "Above High Liquidity";
  }

  if (price < swings.swingLow * 1.002 && price > swings.swingLow) {
    return "Below Low Liquidity";
  }

  return "No Sweep";
}

export function calculateFVG(ohlc) {
  if (!Array.isArray(ohlc) || ohlc.length < 3) return null;

  const gaps = [];

  for (let i = 2; i < ohlc.length; i++) {
    const candle1 = ohlc[i - 2];
    const candle3 = ohlc[i];
    const candle1High = candle1[2];
    const candle1Low = candle1[3];
    const candle3High = candle3[2];
    const candle3Low = candle3[3];

    if (candle1High < candle3Low) {
      gaps.push({
        type: "Bullish FVG",
        from: candle1High,
        to: candle3Low
      });
    }

    if (candle1Low > candle3High) {
      gaps.push({
        type: "Bearish FVG",
        from: candle3High,
        to: candle1Low
      });
    }
  }

  return gaps.slice(-3);
}

export function calculateOrderBlocks(ohlc) {
  if (!Array.isArray(ohlc) || ohlc.length < 5) return null;

  const blocks = [];

  for (let i = 1; i < ohlc.length - 1; i++) {
    const prev = ohlc[i - 1];
    const current = ohlc[i];
    const next = ohlc[i + 1];

    const currentOpen = current[1];
    const currentHigh = current[2];
    const currentLow = current[3];
    const currentClose = current[4];

    const nextClose = next[4];

    if (currentClose < currentOpen && nextClose > currentHigh) {
      blocks.push({
        type: "Bullish Order Block",
        from: currentLow,
        to: currentHigh
      });
    }

    if (currentClose > currentOpen && nextClose < currentLow) {
      blocks.push({
        type: "Bearish Order Block",
        from: currentLow,
        to: currentHigh
      });
    }
  }

  return blocks.slice(-3);
}

export function calculatePremiumDiscount(price, swings) {
  if (!swings) return null;

  const high = swings.swingHigh;
  const low = swings.swingLow;
  const equilibrium = (high + low) / 2;

  let zone = "Equilibrium";

  if (price > equilibrium) {
    zone = "Premium";
  }

  if (price < equilibrium) {
    zone = "Discount";
  }

  return {
    high,
    low,
    equilibrium,
    zone
  };
}

export function calculateEqualHighLow(ohlc) {
  if (!Array.isArray(ohlc) || ohlc.length < 10) return null;

  const recent = ohlc.slice(-30);
  const tolerance = 0.003;

  const equalHighs = [];
  const equalLows = [];

  for (let i = 1; i < recent.length; i++) {
    const prevHigh = recent[i - 1][2];
    const currHigh = recent[i][2];

    const prevLow = recent[i - 1][3];
    const currLow = recent[i][3];

    if (Math.abs(prevHigh - currHigh) / prevHigh <= tolerance) {
      equalHighs.push(currHigh);
    }

    if (Math.abs(prevLow - currLow) / prevLow <= tolerance) {
      equalLows.push(currLow);
    }
  }

  return {
    equalHighs: equalHighs.slice(-3),
    equalLows: equalLows.slice(-3)
  };
}

export function calculateImbalance(ohlc) {
  if (!Array.isArray(ohlc) || ohlc.length < 20) return null;

  const recent = ohlc.slice(-20);
  const last = recent[recent.length - 1];

  const open = last[1];
  const high = last[2];
  const low = last[3];
  const close = last[4];

  const body = Math.abs(close - open);
  const range = high - low;
  const bodyRatio = range === 0 ? 0 : body / range;

  let type = "No Imbalance";

  if (bodyRatio > 0.6 && close > open) {
    type = "Bullish Imbalance";
  }

  if (bodyRatio > 0.6 && close < open) {
    type = "Bearish Imbalance";
  }

  return {
    type,
    bodyRatio: Number(bodyRatio.toFixed(2)),
    candleRange: range
  };
}

export function calculateMSS(price, swings, bos, choch) {
  if (!swings) return null;

  let mss = "No MSS";

  if (
    price > swings.swingHigh &&
    (bos === "Bullish BOS" || choch === "Bullish CHOCH")
  ) {
    mss = "Bullish MSS";
  }

  if (
    price < swings.swingLow &&
    (bos === "Bearish BOS" || choch === "Bearish CHOCH")
  ) {
    mss = "Bearish MSS";
  }

  return mss;
}

export function calculateCoreV2RawTradePlan(price, data, d06) {
  if (typeof price !== 'number' || !Number.isFinite(price) || !data ||
      d06?.version !== CORE_V2_D06_CONTRACT_VERSION || d06?.status !== CORE_V2_D06_STATUS.AVAILABLE ||
      typeof d06.atr14 !== 'number' || !Number.isFinite(d06.atr14) || d06.atr14 <= 0) return null;
  const atr = d06.atr14;
  const probability = data.probability || {};
  const smartMoney = data.smartMoney || {};
  const levels = data.levels || {};
  let longScore = probability.longScore ?? 0, shortScore = probability.shortScore ?? 0;
  const probabilityReasons = Array.isArray(probability.reasons) ? probability.reasons : [];
  const longReasons = probabilityReasons.filter(r => r.startsWith('Bullish:')).map(r => r.replace('Bullish: ', ''));
  const shortReasons = probabilityReasons.filter(r => r.startsWith('Bearish:')).map(r => r.replace('Bearish: ', ''));
  if (smartMoney.rating === 'Bullish') { longScore += 15; longReasons.push('Bullish Smart Money'); }
  if (smartMoney.rating === 'Bearish') { shortScore += 15; shortReasons.push('Bearish Smart Money'); }
  if (smartMoney.rating === 'Bearish' && typeof smartMoney.score === 'number' && smartMoney.score <= 25) { shortScore += 8; shortReasons.push('Bearish Smart Money score'); }
  if (smartMoney.rating === 'Bullish' && typeof smartMoney.score === 'number' && smartMoney.score >= 75) { longScore += 8; longReasons.push('Bullish Smart Money score'); }
  longScore = Math.min(100, longScore); shortScore = Math.min(100, shortScore);
  const minimumSetupScore = 55, minimumScoreDifference = 12;
  let candidateDirection = 'Wait', setupScore = Math.max(longScore, shortScore), reasons = [];
  if (longScore >= minimumSetupScore && longScore - shortScore >= minimumScoreDifference) { candidateDirection = 'Long'; setupScore = longScore; reasons = longReasons; }
  if (shortScore >= minimumSetupScore && shortScore - longScore >= minimumScoreDifference) { candidateDirection = 'Short'; setupScore = shortScore; reasons = shortReasons; }
  if (candidateDirection === 'Wait') return { direction:'Wait', candidateDirection:'Wait', status:'No Confirmed Setup', validTrade:false,
    rejectionReason: longScore < minimumSetupScore && shortScore < minimumSetupScore ? 'Setup score is below minimum threshold' : 'Bullish and bearish signals conflict',
    minimumSetupScore, minimumScoreDifference, longScore, shortScore, setupScore, reasons:[], entry:price, entryZone:null, plannedEntry:null,
    stopLoss:null, takeProfit1:null, takeProfit2:null, takeProfit3:null, structuralTarget:null, riskReward:null,
    riskRewardByTarget:{takeProfit1:null,takeProfit2:null,takeProfit3:null,structuralTarget:null},
    recommendedTakeProfit:null };
  const entry = price, isLong = candidateDirection === 'Long';
  const entryZoneLow = isLong ? entry - atr * 0.25 : entry - atr * 0.1;
  const entryZoneHigh = isLong ? entry + atr * 0.1 : entry + atr * 0.25;
  const initialStopLoss = isLong ? entry - atr : entry + atr;
  const takeProfit1 = isLong ? entry + atr : entry - atr;
  const takeProfit2 = isLong ? entry + atr * 2 : entry - atr * 2;
  const takeProfit3 = isLong ? entry + atr * 3 : entry - atr * 3;
  const structuralTarget = isLong && typeof levels.resistance === 'number' && levels.resistance > entry ? levels.resistance
    : !isLong && typeof levels.support === 'number' && levels.support < entry ? levels.support : null;
  const risk = Math.abs(entry - initialStopLoss);
  const calculateRiskReward = target => {
    if (typeof target !== 'number' || !Number.isFinite(target) || risk === 0) return null;
    return Number((Math.abs(target - entry) / risk).toFixed(2));
  };
  const riskReward1 = calculateRiskReward(takeProfit1);
  const riskReward2 = calculateRiskReward(takeProfit2);
  const riskReward3 = calculateRiskReward(takeProfit3);
  const structuralRiskReward = calculateRiskReward(structuralTarget);
  const minimumRiskReward = 1.5;
  const validTrade = setupScore >= minimumSetupScore && riskReward2 !== null &&
    riskReward2 >= minimumRiskReward;
  return { direction:validTrade ? candidateDirection : 'Wait', candidateDirection,
    status:validTrade ? 'RAW_GEOMETRY' : 'Rejected', validTrade,
    rejectionReason:validTrade ? null : `Risk/Reward is below ${minimumRiskReward}`,
    minimumSetupScore, minimumScoreDifference, minimumRiskReward, longScore, shortScore, setupScore,
    confidence:setupScore, reasons, entry,
    plannedEntry:entry, entryZone:{from:entryZoneLow,to:entryZoneHigh}, entryZoneLow, entryZoneHigh, initialStopLoss,
    stopLoss:initialStopLoss, takeProfit1, takeProfit2, takeProfit3, structuralTarget, riskReward:riskReward2,
    riskRewardByTarget:{takeProfit1:riskReward1,takeProfit2:riskReward2,takeProfit3:riskReward3,
      structuralTarget:structuralRiskReward},
    recommendedTakeProfit:{target:'takeProfit2',price:takeProfit2,riskReward:riskReward2} };
}

export function applyCoreV2ExecutableGeometry({ rawPlan, canonicalSymbol, instId, instrumentRecord,
  instrumentRecordObservedAt, evaluatedAt, metadataSource = 'OKX_PUBLIC_INSTRUMENTS' } = {}) {
  if (!rawPlan || !['Long','Short'].includes(rawPlan.direction)) return null;
  const d04 = evaluateCoreV2D04({ canonicalSymbol, instId, instrumentType:'SWAP', instrumentRecord,
    instrumentRecordObservedAt, evaluatedAt, metadataSource, direction:rawPlan.direction,
    geometry:{ plannedEntry:rawPlan.plannedEntry, entryZoneLow:rawPlan.entryZoneLow, entryZoneHigh:rawPlan.entryZoneHigh,
      initialStopLoss:rawPlan.initialStopLoss, takeProfit1:rawPlan.takeProfit1, takeProfit2:rawPlan.takeProfit2, takeProfit3:rawPlan.takeProfit3 } });
  if (d04.status !== CORE_V2_D04_STATUS.AVAILABLE) return { d04, executablePlan:null };
  const exactExecutableRiskReward=measureCoreV2ExactExecutableRR({d04,direction:rawPlan.direction,target:'takeProfit2'});
  const executableValid=exactExecutableRiskReward.status==='AVAILABLE'&&
    compareCoreV2ExactRR(exactExecutableRiskReward,'>=','1.5');
  const plannedRiskReward=Object.freeze({version:CORE_V2_PLANNED_RR_CONTRACT_VERSION,
    policyVersion:CORE_V2_RR_POLICY_VERSION,source:'ORIGINAL_RAW_PLAN_TP2_RR',target:'takeProfit2',
    value:rawPlan.riskReward,rounding:'V1_TO_FIXED_2'});
  const g=d04.executableGeometry, entry=Number(g.plannedEntry), stop=Number(g.initialStopLoss);
  const executablePlan={...rawPlan, strategyIdentity:CORE_V2_STRATEGY_IDENTITY,
    rrPolicyVersion:CORE_V2_RR_POLICY_VERSION, plannedRiskReward,
    exactExecutableRiskReward, rawRiskReward:rawPlan.riskReward, rawPlanValid:rawPlan.validTrade===true,
    entry, plannedEntry:entry,
    entryZone:{from:Number(g.entryZoneLow),to:Number(g.entryZoneHigh)},
    entryZoneLow:Number(g.entryZoneLow),entryZoneHigh:Number(g.entryZoneHigh),initialStopLoss:stop,stopLoss:stop,
    takeProfit1:Number(g.takeProfit1),takeProfit2:Number(g.takeProfit2),takeProfit3:Number(g.takeProfit3),
    riskReward:plannedRiskReward.value,riskRewardSource:'PLANNED_RR',
    approximateExecutableRiskReward:exactExecutableRiskReward.approximateRiskReward,
    displayRiskReward:exactExecutableRiskReward.displayRiskReward,
    validTrade:rawPlan.validTrade===true&&executableValid,
    status:rawPlan.validTrade===true&&executableValid?'Valid Trade':'Rejected',
    rejectionReason:rawPlan.validTrade!==true?rawPlan.rejectionReason:
      executableValid?null:'Exact executable TP2 Risk/Reward is below 1.5'};
  return {d04,executablePlan};
}

export function coreV2RiskRewardAtLeast(actualRiskReward, threshold) {
  return typeof actualRiskReward === 'number' && Number.isFinite(actualRiskReward) && actualRiskReward >= threshold;
}
