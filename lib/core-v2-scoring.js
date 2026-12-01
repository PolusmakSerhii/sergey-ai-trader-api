// Controlled Core v2 scoring snapshot. Do not auto-sync with api/market.js.
import { CORE_V2_D06_CONTRACT_VERSION, CORE_V2_D06_STATUS } from './core-v2-d06.js';
import { measureCoreV2ExactExecutableRR } from './core-v2-exact-rr.js';

export const CORE_V2_SCORING_SNAPSHOT_VERSION = 'core-v2-scoring-snapshot-v1';

export function calculateProbabilityScore(data) {
  let longScore = 0;
  let shortScore = 0;

  const longReasons = [];
  const shortReasons = [];
  const warnings = [];

  const price =
    typeof data.price === "number" &&
    Number.isFinite(data.price)
      ? data.price
      : null;

  const fvg = Array.isArray(data.fvg)
    ? data.fvg
    : [];

  const orderBlocks = Array.isArray(data.orderBlocks)
    ? data.orderBlocks
    : [];

  const equalHighs = Array.isArray(
    data.equalHighLow?.equalHighs
  )
    ? data.equalHighLow.equalHighs
    : [];

  const equalLows = Array.isArray(
    data.equalHighLow?.equalLows
  )
    ? data.equalHighLow.equalLows
    : [];

  const macdValue =
    typeof data.macd?.macd === "number"
      ? data.macd.macd
      : 0;
const coinGlass = data.coinGlass || {};

const derivativesProbabilitySignal =
  data.derivativesProbabilitySignal || null;

const fundingRate =
  typeof coinGlass.fundingRate?.rate === "number"
    ? coinGlass.fundingRate.rate
    : null;

const openInterest = coinGlass.openInterest || {};

const openInterestChange1h =
  typeof openInterest.change1h === "number"
    ? openInterest.change1h
    : null;

const openInterestChange4h =
  typeof openInterest.change4h === "number"
    ? openInterest.change4h
    : null;

const openInterestChange24h =
  typeof openInterest.change24h === "number"
    ? openInterest.change24h
    : null;

const longAccount =
  typeof coinGlass.longShortRatio?.longAccount === "number"
    ? coinGlass.longShortRatio.longAccount
    : null;

const shortAccount =
  typeof coinGlass.longShortRatio?.shortAccount === "number"
    ? coinGlass.longShortRatio.shortAccount
    : null;

const longShortRatio =
  typeof coinGlass.longShortRatio?.ratio === "number"
    ? coinGlass.longShortRatio.ratio
    : null;

const priceChange24h =
  typeof data.change24h === "number"
    ? data.change24h
    : null;

const volumeStats = data.volumeStats || {};

const volumeRatio =
  typeof volumeStats.ratio === "number"
    ? volumeStats.ratio
    : null;

const volumeSpike =
  volumeStats.spike === true;

const liquidations = Array.isArray(
  coinGlass.liquidations
)
  ? coinGlass.liquidations
  : [];

const totalLiquidations =
  liquidations.find(
    item => item?.exchange === "All"
  ) || null;

const longLiquidations =
  typeof totalLiquidations?.longLiquidation_usd === "number"
    ? totalLiquidations.longLiquidation_usd
    : null;

const shortLiquidations =
  typeof totalLiquidations?.shortLiquidation_usd === "number"
    ? totalLiquidations.shortLiquidation_usd
    : null;

  function isPriceNearLevel(
    level,
    tolerancePercent = 1.5
  ) {
    if (
      price === null ||
      typeof level !== "number" ||
      !Number.isFinite(level)
    ) {
      return false;
    }

    const distancePercent =
      Math.abs(price - level) / price * 100;

    return distancePercent <= tolerancePercent;
  }

  function isPriceNearZone(
    zone,
    tolerancePercent = 2
  ) {
    if (
      price === null ||
      !zone ||
      typeof zone.from !== "number" ||
      typeof zone.to !== "number"
    ) {
      return false;
    }

    const low = Math.min(zone.from, zone.to);
    const high = Math.max(zone.from, zone.to);

    const tolerance = price * (
      tolerancePercent / 100
    );

    return (
      price >= low - tolerance &&
      price <= high + tolerance
    );
  }

  // 1. TREND — максимум 20 баллов
  if (data.trend === "Strong Bullish") {
    longScore += 20;
    longReasons.push(
      "Strong bullish EMA trend"
    );
  } else if (data.trend === "Strong Bearish") {
    shortScore += 20;
    shortReasons.push(
      "Strong bearish EMA trend"
    );
  } else {
    warnings.push(
      "EMA trend is neutral or mixed"
    );
  }

  // 2. RSI — максимум 8 баллов
  if (typeof data.rsi14 === "number") {
    if (data.rsi14 <= 30) {
      longScore += 8;
      longReasons.push("RSI oversold");
    } else if (data.rsi14 >= 70) {
      shortScore += 8;
      shortReasons.push("RSI overbought");
    } else if (
      data.rsi14 >= 52 &&
      data.rsi14 <= 65
    ) {
      longScore += 4;
      longReasons.push(
        "RSI confirms bullish momentum"
      );
    } else if (
      data.rsi14 >= 35 &&
      data.rsi14 <= 48
    ) {
      shortScore += 4;
      shortReasons.push(
        "RSI confirms bearish momentum"
      );
    }
  }

  // 3. MACD — максимум 8 баллов
  if (macdValue > 0) {
    longScore += 8;
    longReasons.push("MACD above zero");
  } else if (macdValue < 0) {
    shortScore += 8;
    shortReasons.push("MACD below zero");
  }

  // 4. PREMIUM / DISCOUNT — максимум 8 баллов
  if (data.premiumDiscount?.zone === "Discount") {
    longScore += 8;
    longReasons.push(
      "Price is in discount zone"
    );
  } else if (
    data.premiumDiscount?.zone === "Premium"
  ) {
    shortScore += 8;
    shortReasons.push(
      "Price is in premium zone"
    );
  }

  // 5. BOS — максимум 12 баллов
  if (data.bos === "Bullish BOS") {
    longScore += 12;
    longReasons.push(
      "Bullish break of structure"
    );
  } else if (data.bos === "Bearish BOS") {
    shortScore += 12;
    shortReasons.push(
      "Bearish break of structure"
    );
  }

  // 6. CHOCH — максимум 14 баллов
  if (data.choch === "Bullish CHOCH") {
    longScore += 14;
    longReasons.push(
      "Bullish change of character"
    );
  } else if (
    data.choch === "Bearish CHOCH"
  ) {
    shortScore += 14;
    shortReasons.push(
      "Bearish change of character"
    );
  }

  // 7. MSS — максимум 14 баллов
  if (data.mss === "Bullish MSS") {
    longScore += 14;
    longReasons.push(
      "Bullish market structure shift"
    );
  } else if (data.mss === "Bearish MSS") {
    shortScore += 14;
    shortReasons.push(
      "Bearish market structure shift"
    );
  }

  // 8. LIQUIDITY SWEEP — максимум 12 баллов
  if (
    data.liquiditySweep ===
    "Below Low Liquidity"
  ) {
    longScore += 12;
    longReasons.push(
      "Sell-side liquidity sweep"
    );
  } else if (
    data.liquiditySweep ===
    "Above High Liquidity"
  ) {
    shortScore += 12;
    shortReasons.push(
      "Buy-side liquidity sweep"
    );
  }

  // 9. FVG — учитываем только рядом с ценой
  const nearbyBullishFVG = fvg.find(
    item =>
      item?.type === "Bullish FVG" &&
      isPriceNearZone(item, 2)
  );

  const nearbyBearishFVG = fvg.find(
    item =>
      item?.type === "Bearish FVG" &&
      isPriceNearZone(item, 2)
  );

  if (nearbyBullishFVG) {
    longScore += 8;
    longReasons.push(
      `Bullish FVG near price: ${nearbyBullishFVG.from}-${nearbyBullishFVG.to}`
    );
  }

  if (nearbyBearishFVG) {
    shortScore += 8;
    shortReasons.push(
      `Bearish FVG near price: ${nearbyBearishFVG.from}-${nearbyBearishFVG.to}`
    );
  }

  // 10. ORDER BLOCK — только рядом с ценой
  const nearbyBullishOB = orderBlocks.find(
    item =>
      item?.type ===
        "Bullish Order Block" &&
      isPriceNearZone(item, 2.5)
  );

  const nearbyBearishOB = orderBlocks.find(
    item =>
      item?.type ===
        "Bearish Order Block" &&
      isPriceNearZone(item, 2.5)
  );

  if (nearbyBullishOB) {
    longScore += 10;
    longReasons.push(
      `Bullish order block near price: ${nearbyBullishOB.from}-${nearbyBullishOB.to}`
    );
  }

  if (nearbyBearishOB) {
    shortScore += 10;
    shortReasons.push(
      `Bearish order block near price: ${nearbyBearishOB.from}-${nearbyBearishOB.to}`
    );
  }

  // 11. EQUAL HIGHS / LOWS — только рядом с ценой
  const nearbyEqualHigh = equalHighs.find(
    level => isPriceNearLevel(level, 1.5)
  );

  const nearbyEqualLow = equalLows.find(
    level => isPriceNearLevel(level, 1.5)
  );

  if (nearbyEqualHigh !== undefined) {
    shortScore += 5;
    shortReasons.push(
      `Equal highs liquidity near ${nearbyEqualHigh}`
    );
  }

  if (nearbyEqualLow !== undefined) {
    longScore += 5;
    longReasons.push(
      `Equal lows liquidity near ${nearbyEqualLow}`
    );
  }

  // 12. IMBALANCE — максимум 6 баллов
  if (
    data.imbalance?.type ===
    "Bullish Imbalance"
  ) {
    longScore += 6;
    longReasons.push(
      "Bullish candle imbalance"
    );
  } else if (
    data.imbalance?.type ===
    "Bearish Imbalance"
  ) {
    shortScore += 6;
    shortReasons.push(
      "Bearish candle imbalance"
    );
  }

// 13. DERIVATIVES PROBABILITY SIGNAL — максимум 15 баллов
if (
  derivativesProbabilitySignal?.available === true
) {
  const derivativesDirection =
    derivativesProbabilitySignal.direction ||
    "Neutral";

  const derivativesConfidence =
    typeof derivativesProbabilitySignal.confidence === "number"
      ? Math.max(
          0,
          Math.min(
            100,
            derivativesProbabilitySignal.confidence
          )
        )
      : 0;

  const derivativesNeutralScore =
    typeof derivativesProbabilitySignal.neutralScore === "number"
      ? derivativesProbabilitySignal.neutralScore
      : 100;

  /*
   * Новый Derivatives Engine имеет максимум 15 баллов.
   * Размер вклада зависит от уверенности сигнала.
   */
  const derivativesContribution =
    Math.min(
      15,
      Math.round(
        derivativesConfidence * 0.15
      )
    );

  if (
    derivativesDirection === "Bullish" &&
    derivativesContribution > 0
  ) {
    longScore += derivativesContribution;

    longReasons.push(
      `Bullish derivatives signal: +${derivativesContribution}`
    );

    const bullishDerivativeFactors =
      Array.isArray(
        derivativesProbabilitySignal.bullishFactors
      )
        ? derivativesProbabilitySignal.bullishFactors
        : [];

    for (
      const factor of bullishDerivativeFactors
    ) {
      longReasons.push(
        `Derivatives: ${factor}`
      );
    }
  } else if (
    derivativesDirection === "Bearish" &&
    derivativesContribution > 0
  ) {
    shortScore += derivativesContribution;

    shortReasons.push(
      `Bearish derivatives signal: +${derivativesContribution}`
    );

    const bearishDerivativeFactors =
      Array.isArray(
        derivativesProbabilitySignal.bearishFactors
      )
        ? derivativesProbabilitySignal.bearishFactors
        : [];

    for (
      const factor of bearishDerivativeFactors
    ) {
      shortReasons.push(
        `Derivatives: ${factor}`
      );
    }
  } else {
    warnings.push(
      "Derivatives signal is neutral or has insufficient confidence"
    );
  }

  if (derivativesNeutralScore >= 50) {
    warnings.push(
      `Derivatives uncertainty is elevated: ${derivativesNeutralScore}/100 neutral`
    );
  }

  const derivativesWarnings =
    Array.isArray(
      derivativesProbabilitySignal.warnings
    )
      ? derivativesProbabilitySignal.warnings
      : [];

  warnings.push(
    ...derivativesWarnings
  );
} else {
  warnings.push(
    "Derivatives probability signal is unavailable"
  );
}

// 17. VOLUME CONFIRMATION — максимум 8 баллов
if (
  volumeSpike &&
  volumeRatio !== null &&
  priceChange24h !== null
) {
  if (
    priceChange24h > 0 &&
    macdValue > 0
  ) {
    longScore += 8;
    longReasons.push(
      `Bullish volume confirmation: ${volumeRatio}x average volume`
    );
  } else if (
    priceChange24h < 0 &&
    macdValue < 0
  ) {
    shortScore += 8;
    shortReasons.push(
      `Bearish volume confirmation: ${volumeRatio}x average volume`
    );
  } else {
    warnings.push(
      `Volume spike without directional confirmation: ${volumeRatio}x`
    );
  }
} else if (
  volumeRatio !== null &&
  volumeRatio < 0.7
) {
  warnings.push(
    `Low market volume: ${volumeRatio}x average`
  );
}
  // Бонус за подтверждение несколькими факторами
  if (longReasons.length >= 5) {
    longScore += 5;
    longReasons.push(
      "Strong bullish confluence"
    );
  }

  if (shortReasons.length >= 5) {
    shortScore += 5;
    shortReasons.push(
      "Strong bearish confluence"
    );
  }

  longScore = Math.min(
    100,
    Math.round(longScore)
  );

  shortScore = Math.min(
    100,
    Math.round(shortScore)
  );

  const scoreDifference =
    Math.abs(longScore - shortScore);

  const score =
    Math.max(longScore, shortScore);

const totalDirectionalScore =
  longScore + shortScore;

let bullishProbability = 0;
let bearishProbability = 0;
let neutralProbability = 100;

if (totalDirectionalScore > 0) {
  bullishProbability = Math.round(
    longScore / totalDirectionalScore * 100
  );

  bearishProbability = Math.round(
    shortScore / totalDirectionalScore * 100
  );

  neutralProbability = Math.max(
    0,
    Math.round(
      100 -
      Math.min(
        100,
        scoreDifference * 3
      )
    )
  );

  const directionalShare =
    100 - neutralProbability;

  bullishProbability = Math.round(
    bullishProbability / 100 *
    directionalShare
  );

  bearishProbability =
    100 -
    neutralProbability -
    bullishProbability;
}

  let signal = "Neutral";
  let direction = "Neutral";
  let reasons = [];

  if (
    longScore >= 75 &&
    longScore > shortScore &&
    scoreDifference >= 12
  ) {
    signal = "Strong Buy";
    direction = "Long";
    reasons = longReasons;
  } else if (
    longScore >= 55 &&
    longScore > shortScore &&
    scoreDifference >= 10
  ) {
    signal = "Buy";
    direction = "Long";
    reasons = longReasons;
  } else if (
    shortScore >= 75 &&
    shortScore > longScore &&
    scoreDifference >= 12
  ) {
    signal = "Strong Sell";
    direction = "Short";
    reasons = shortReasons;
  } else if (
    shortScore >= 55 &&
    shortScore > longScore &&
    scoreDifference >= 10
  ) {
    signal = "Sell";
    direction = "Short";
    reasons = shortReasons;
  } else {
    reasons = [
      ...longReasons.map(
        reason => `Bullish: ${reason}`
      ),
      ...shortReasons.map(
        reason => `Bearish: ${reason}`
      )
    ];

    if (scoreDifference < 10) {
      warnings.push(
        "Bullish and bearish signals conflict"
      );
    }

    if (score < 55) {
      warnings.push(
        "Not enough confirmation for a trade"
      );
    }
  }

  return {
    version: "3.0",
    score,
    signal,
    direction,

    probabilities: {
      bullish: bullishProbability,
      bearish: bearishProbability,
      neutral: neutralProbability
    },

    longScore,
    shortScore,
    scoreDifference,

    confluence: {
      bullishFactors: longReasons.length,
      bearishFactors: shortReasons.length
    },
derivatives: {
  fundingRate,
  openInterestChange1h,
  openInterestChange4h,
  openInterestChange24h,
  longAccount,
  shortAccount,
  longShortRatio,
  longLiquidations,
  shortLiquidations
},
  derivativesProbabilitySignal,

  volumeConfirmation: {
  current: volumeStats.current ?? null,
  average20: volumeStats.sma20 ?? null,
  ratio: volumeRatio,
  spike: volumeSpike
},
    reasons,
    warnings
  };
}

export function calculateSignalConfidence(data, probability) {
  if (!probability) {
    return {
      score: 0,
      grade: "D",
      quality: "No Data",
      agreement: "Unknown",
      confidenceBreakdown: {
        formulaVersion: "1.0",
        factors: [],
        baseScore: 0,
        adjustments: [],
        scoreBeforeClamp: 0,
        finalScore: 0
      },
      penalties: []
    };
  }

  const longScore =
    Number(probability.longScore) || 0;

  const shortScore =
    Number(probability.shortScore) || 0;

  const leadingScore = Math.max(
    longScore,
    shortScore
  );

  const scoreDifference = Math.abs(
    longScore - shortScore
  );

  const bullishFactors =
    Number(
      probability.confluence?.bullishFactors
    ) || 0;

  const bearishFactors =
    Number(
      probability.confluence?.bearishFactors
    ) || 0;

  const totalFactors =
    bullishFactors + bearishFactors;

  const volumeRatio =
    Number(
      probability.volumeConfirmation?.ratio
    ) || 0;

  const volumeSpike =
    probability.volumeConfirmation?.spike === true;

  const warnings = Array.isArray(
    probability.warnings
  )
    ? probability.warnings
    : [];

  const penalties = [];

  /*
   * 1. Сила основного направления — 40%
   */
  const strengthScore =
    Math.min(100, leadingScore);

  /*
   * 2. Разница Long и Short — 25%
   */
  const separationScore =
    Math.min(
      100,
      scoreDifference * 5
    );

  /*
   * 3. Согласованность факторов — 20%
   */
  let confluenceScore = 0;

  if (totalFactors > 0) {
    const dominantFactors = Math.max(
      bullishFactors,
      bearishFactors
    );

    confluenceScore =
      dominantFactors / totalFactors * 100;
  }

  /*
   * 4. Подтверждение объёмом — 15%
   */
  let volumeScore = 40;

  if (volumeSpike) {
    volumeScore = 100;
  } else if (volumeRatio >= 1) {
    volumeScore = 70;
  } else if (volumeRatio >= 0.7) {
    volumeScore = 50;
  } else if (volumeRatio > 0) {
    volumeScore = 25;
    penalties.push(
      "Low volume reduces signal reliability"
    );
  }

  const weightedFactors = [
    {
      key: "strength",
      label: "Leading direction strength",
      rawScore: strengthScore,
      weight: 0.4
    },
    {
      key: "separation",
      label: "Long/Short separation",
      rawScore: separationScore,
      weight: 0.25
    },
    {
      key: "confluence",
      label: "Factor confluence",
      rawScore: confluenceScore,
      weight: 0.2
    },
    {
      key: "volume",
      label: "Volume confirmation",
      rawScore: volumeScore,
      weight: 0.15
    }
  ].map(factor => ({
    ...factor,
    rawScore: Math.round(factor.rawScore * 100) / 100,
    weightPercent: factor.weight * 100,
    contribution:
      Math.round(
        factor.rawScore * factor.weight * 100
      ) / 100
  }));

  const baseScore = Math.round(
    strengthScore * 0.4 +
    separationScore * 0.25 +
    confluenceScore * 0.2 +
    volumeScore * 0.15
  );

  let confidence = baseScore;
  const adjustments = [];

  /*
   * Штраф за нейтральный EMA-тренд
   */
  if (
    data.trend === "Neutral" ||
    warnings.some(item =>
      item.includes("EMA trend is neutral")
    )
  ) {
    confidence -= 8;

    adjustments.push({
      key: "neutralEmaTrend",
      label: "Neutral or mixed EMA trend",
      value: -8
    });

    penalties.push(
      "EMA trend is neutral or mixed"
    );
  }

  /*
   * Штраф за конфликт сигналов
   */
  if (scoreDifference < 10) {
    confidence -= 10;

    adjustments.push({
      key: "signalConflict",
      label: "Bullish and bearish signals are too close",
      value: -10
    });

    penalties.push(
      "Bullish and bearish signals are too close"
    );
  }

  /*
   * Штраф за малое количество подтверждений
   */
  if (totalFactors < 3) {
    confidence -= 8;

    adjustments.push({
      key: "insufficientConfirmations",
      label: "Not enough independent confirmations",
      value: -8
    });

    penalties.push(
      "Not enough independent confirmations"
    );
  }

  /*
   * Бонус за направление тренда
   */
  const trendSupportsLong =
    data.trend === "Strong Bullish" &&
    longScore > shortScore;

  const trendSupportsShort =
    data.trend === "Strong Bearish" &&
    shortScore > longScore;

  if (
    trendSupportsLong ||
    trendSupportsShort
  ) {
    confidence += 10;

    adjustments.push({
      key: "trendAlignment",
      label: "Strong trend supports the leading direction",
      value: 10
    });
  }

  const scoreBeforeClamp = confidence;

  confidence = Math.max(
    0,
    Math.min(100, confidence)
  );

  let grade = "D";
  let quality = "Avoid";

  if (confidence >= 85) {
    grade = "A+";
    quality = "Excellent";
  } else if (confidence >= 75) {
    grade = "A";
    quality = "Very Good";
  } else if (confidence >= 65) {
    grade = "B";
    quality = "Good";
  } else if (confidence >= 55) {
    grade = "C";
    quality = "Average";
  }

  let agreement = "Mixed";

  if (scoreDifference >= 25) {
    agreement = "Strong";
  } else if (scoreDifference >= 12) {
    agreement = "Moderate";
  } else if (scoreDifference >= 8) {
    agreement = "Weak";
  }

  return {
    version: "1.0",
    score: confidence,
    grade,
    quality,
    agreement,

    components: {
      strength: Math.round(strengthScore),
      separation: Math.round(separationScore),
      confluence: Math.round(confluenceScore),
      volume: Math.round(volumeScore)
    },

    confidenceBreakdown: {
      formulaVersion: "1.0",
      factors: weightedFactors.map(({
        weight,
        ...factor
      }) => factor),
      baseScore,
      adjustments,
      scoreBeforeClamp,
      finalScore: confidence
    },

    penalties
  };
}

export function calculateAIAssessment(
  probability,
  confidence
) {
  if (!probability || !confidence) {
    return null;
  }

  const bullishProbability =
    Number(
      probability.probabilities?.bullish
    ) || 0;

  const bearishProbability =
    Number(
      probability.probabilities?.bearish
    ) || 0;

  const neutralProbability =
    Number(
      probability.probabilities?.neutral
    ) || 0;

  const confidenceScore =
    Number(confidence.score) || 0;

  const directionalProbability =
    Math.max(
      bullishProbability,
      bearishProbability
    );

  let direction = "Neutral";

  if (
    bullishProbability >
    bearishProbability
  ) {
    direction = "Long";
  }

  if (
    bearishProbability >
    bullishProbability
  ) {
    direction = "Short";
  }

  /*
   * Итоговая сила сетапа:
   * 60% — вероятность направления;
   * 40% — качество подтверждений.
   */
  const conviction = Math.round(
    directionalProbability * 0.6 +
    confidenceScore * 0.4
  );

  let grade = "D";
  let quality = "Avoid";

  if (
    conviction >= 85 &&
    neutralProbability <= 15
  ) {
    grade = "A+";
    quality = "Excellent";
  } else if (
    conviction >= 75 &&
    neutralProbability <= 25
  ) {
    grade = "A";
    quality = "Very Good";
  } else if (
    conviction >= 65 &&
    neutralProbability <= 35
  ) {
    grade = "B";
    quality = "Good";
  } else if (
    conviction >= 55 &&
    neutralProbability <= 45
  ) {
    grade = "C";
    quality = "Average";
  }

  const tradeAllowed =
    conviction >= 65 &&
    confidenceScore >= 60 &&
    neutralProbability <= 35;

  return {
    version: "3.1",

    direction,

    probabilities: {
      bullish: bullishProbability,
      bearish: bearishProbability,
      neutral: neutralProbability
    },

    directionalProbability,
    confidence: confidenceScore,
    conviction,

    grade,
    quality,
    tradeAllowed
  };
}

export function calculateMarketEnvironment(data) {
  const reasons = [];
  const warnings = [];

  const price =
    typeof data?.price === "number" &&
    Number.isFinite(data.price) &&
    data.price > 0
      ? data.price
      : null;

  const atr14 =
    typeof data?.atr14 === "number" &&
    Number.isFinite(data.atr14) &&
    data.atr14 >= 0
      ? data.atr14
      : null;

  const volumeRatio =
    typeof data?.volumeStats?.ratio === "number" &&
    Number.isFinite(data.volumeStats.ratio)
      ? data.volumeStats.ratio
      : null;

  const volumeSpike =
    data?.volumeStats?.spike === true;

  const neutralProbability =
    typeof data?.probability?.probabilities?.neutral === "number"
      ? data.probability.probabilities.neutral
      : null;

  const confidence =
    typeof data?.probability?.confidence?.score === "number"
      ? data.probability.confidence.score
      : null;

  const coinGlassAvailable =
    data?.coinGlass?.available === true;

  /*
   * Волатильность нормализуется относительно цены.
   * Это позволяет сравнивать разные монеты.
   */
  const atrPercent =
    price !== null && atr14 !== null
      ? atr14 / price * 100
      : null;

  /*
   * 1. PARTICIPATION — 30 баллов
   * Оценивает активность рынка через объём.
   */
  let participationScore = 0;
  let participation = "Unknown";

  if (volumeRatio !== null) {
    if (volumeRatio >= 1.5) {
      participationScore = 30;
      participation = "Very High";
      reasons.push(
        `Very high market participation: ${volumeRatio}x average volume`
      );
    } else if (volumeRatio >= 1) {
      participationScore = 25;
      participation = "High";
      reasons.push(
        `Healthy market participation: ${volumeRatio}x average volume`
      );
    } else if (volumeRatio >= 0.7) {
      participationScore = 18;
      participation = "Moderate";
    } else if (volumeRatio >= 0.4) {
      participationScore = 10;
      participation = "Low";
      warnings.push(
        `Low market participation: ${volumeRatio}x average volume`
      );
    } else {
      participationScore = 4;
      participation = "Very Low";
      warnings.push(
        `Very low market participation: ${volumeRatio}x average volume`
      );
    }
  } else {
    warnings.push(
      "Volume participation data is unavailable"
    );
  }

  /*
   * 2. VOLATILITY — 25 баллов
   * Лучшее состояние — достаточное движение
   * без экстремальной нестабильности.
   */
  let volatilityScore = 0;
  let volatility = "Unknown";

  if (atrPercent !== null) {
    if (atrPercent < 1) {
      volatilityScore = 8;
      volatility = "Very Low";
      warnings.push(
        `Volatility is too low: ATR ${atrPercent.toFixed(2)}%`
      );
    } else if (atrPercent < 2) {
      volatilityScore = 18;
      volatility = "Low";
    } else if (atrPercent <= 5) {
      volatilityScore = 25;
      volatility = "Normal";
      reasons.push(
        `Tradable volatility: ATR ${atrPercent.toFixed(2)}%`
      );
    } else if (atrPercent <= 8) {
      volatilityScore = 17;
      volatility = "High";
      warnings.push(
        `Elevated volatility: ATR ${atrPercent.toFixed(2)}%`
      );
    } else {
      volatilityScore = 6;
      volatility = "Extreme";
      warnings.push(
        `Extreme volatility: ATR ${atrPercent.toFixed(2)}%`
      );
    }
  } else {
    warnings.push(
      "Normalized volatility data is unavailable"
    );
  }

  /*
   * 3. MARKET CLARITY — 30 баллов
   * Низкая neutral probability и высокая confidence
   * означают более понятную рыночную среду.
   */
  let clarityScore = 0;
  let clarity = "Unknown";

  if (
    neutralProbability !== null &&
    confidence !== null
  ) {
    const directionalClarity =
      Math.max(0, 100 - neutralProbability);

    clarityScore = Math.round(
      directionalClarity * 0.18 +
      confidence * 0.12
    );

    clarityScore = Math.max(
      0,
      Math.min(30, clarityScore)
    );

    if (clarityScore >= 24) {
      clarity = "Clear";
      reasons.push(
        "Market signals show strong directional clarity"
      );
    } else if (clarityScore >= 17) {
      clarity = "Moderate";
    } else if (clarityScore >= 10) {
      clarity = "Mixed";
      warnings.push(
        "Market direction remains uncertain"
      );
    } else {
      clarity = "Unclear";
      warnings.push(
        "Market uncertainty is too high"
      );
    }
  } else {
    warnings.push(
      "Probability or confidence data is unavailable"
    );
  }

  /*
   * 4. DATA QUALITY — 15 баллов
   */
  let dataQualityScore = 0;
  let dataQuality = "Limited";

  const coreDataAvailable =
    price !== null &&
    atr14 !== null &&
    volumeRatio !== null &&
    neutralProbability !== null &&
    confidence !== null;

  if (coreDataAvailable && coinGlassAvailable) {
    dataQualityScore = 15;
    dataQuality = "Complete";
  } else if (coreDataAvailable) {
    dataQualityScore = 10;
    dataQuality = "Core Data Available";
    warnings.push(
      "CoinGlass derivatives data is incomplete"
    );
  } else {
    dataQualityScore = 4;
    dataQuality = "Incomplete";
    warnings.push(
      "Core market environment data is incomplete"
    );
  }

  let score =
    participationScore +
    volatilityScore +
    clarityScore +
    dataQualityScore;

  /*
   * Дополнительный штраф:
   * всплеск объёма при экстремальной волатильности
   * может означать ликвидационное событие.
   */
  if (
    volumeSpike &&
    atrPercent !== null &&
    atrPercent > 8
  ) {
    score -= 10;

    warnings.push(
      "Volume spike combined with extreme volatility"
    );
  }

  score = Math.max(
    0,
    Math.min(100, Math.round(score))
  );

  let condition = "Dangerous";

  if (score >= 80) {
    condition = "Excellent";
  } else if (score >= 65) {
    condition = "Healthy";
  } else if (score >= 50) {
    condition = "Caution";
  } else if (score >= 35) {
    condition = "Poor";
  }

  /*
   * tradable — оценка среды, а не разрешение сделки.
   * Конкретный вход всё равно определяет Decision Engine.
   */
  const tradable =
    score >= 60 &&
    volatility !== "Extreme" &&
    participation !== "Very Low" &&
    dataQuality !== "Incomplete";

  return {
    version: "1.0",

    score,
    condition,
    tradable,

    components: {
      participation: {
        score: participationScore,
        maxScore: 30,
        status: participation,
        volumeRatio,
        volumeSpike
      },

      volatility: {
        score: volatilityScore,
        maxScore: 25,
        status: volatility,
        atrPercent:
          atrPercent !== null
            ? Number(atrPercent.toFixed(2))
            : null
      },

      clarity: {
        score: clarityScore,
        maxScore: 30,
        status: clarity,
        neutralProbability,
        confidence
      },

      dataQuality: {
        score: dataQualityScore,
        maxScore: 15,
        status: dataQuality,
        coinGlassAvailable
      }
    },

    reasons: [...new Set(reasons)],
    warnings: [...new Set(warnings)]
  };
}

export function calculateTradeReadiness(data) {
  const environment =
    data?.marketEnvironment || {};

  const probability =
    data?.probability || {};

  const confidence =
    probability?.confidence || {};

  const marketBias =
    data?.marketBias || {};

  const reasons = [];
  const blockers = [];

  const environmentScore =
    typeof environment.score === "number"
      ? environment.score
      : 0;

  const environmentTradable =
    environment.tradable === true;

  const confidenceScore =
    typeof confidence.score === "number"
      ? confidence.score
      : 0;

  const neutralProbability =
    typeof probability.probabilities?.neutral === "number"
      ? probability.probabilities.neutral
      : 100;

  const scoreDifference =
    typeof probability.scoreDifference === "number"
      ? probability.scoreDifference
      : 0;

  const bias =
    marketBias.bias || "Neutral";

  /*
   * 1. Качество рыночной среды — 40%
   */
  const environmentComponent =
    Math.min(40, Math.round(
      environmentScore * 0.4
    ));

  if (environmentTradable) {
    reasons.push(
      "Market environment is tradable"
    );
  } else {
    blockers.push(
      "Market environment is not tradable"
    );
  }

  /*
   * 2. Уверенность сигнала — 30%
   */
  const confidenceComponent =
    Math.min(30, Math.round(
      confidenceScore * 0.3
    ));

  if (confidenceScore >= 60) {
    reasons.push(
      "Signal confidence is acceptable"
    );
  } else {
    blockers.push(
      `Signal confidence is too low: ${confidenceScore}`
    );
  }

  /*
   * 3. Ясность направления — 20%
   */
  const directionalClarity =
    Math.max(
      0,
      100 - neutralProbability
    );

  const clarityComponent =
    Math.min(20, Math.round(
      directionalClarity * 0.2
    ));

  if (
    bias !== "Neutral" &&
    neutralProbability <= 40
  ) {
    reasons.push(
      `${bias} directional bias is confirmed`
    );
  } else {
    blockers.push(
      "Directional bias is not sufficiently clear"
    );
  }

  /*
   * 4. Разделение Long / Short — 10%
   */
  const separationComponent =
    Math.min(
      10,
      Math.round(scoreDifference / 2)
    );

  if (scoreDifference >= 12) {
    reasons.push(
      "Bullish and bearish scores are sufficiently separated"
    );
  } else {
    blockers.push(
      `Long and Short scores are too close: ${scoreDifference}`
    );
  }

  const score = Math.max(
    0,
    Math.min(
      100,
      environmentComponent +
      confidenceComponent +
      clarityComponent +
      separationComponent
    )
  );

  /*
   * Ready означает:
   * среда разрешает торговлю,
   * есть направление,
   * confidence достаточный,
   * конфликт между Long и Short отсутствует.
   */
  const ready =
    environmentTradable &&
    environmentScore >= 60 &&
    confidenceScore >= 60 &&
    bias !== "Neutral" &&
    neutralProbability <= 40 &&
    scoreDifference >= 12;

  let status = "Blocked";

  if (ready && score >= 80) {
    status = "Ready";
  } else if (ready) {
    status = "Conditional";
  } else if (
    environmentTradable &&
    score >= 50
  ) {
    status = "Waiting Confirmation";
  }

  return {
    version: "1.0",

    score,
    ready,
    status,

    direction:
      bias === "Bullish"
        ? "Long"
        : bias === "Bearish"
          ? "Short"
          : "Neutral",

    components: {
      environment: {
        score: environmentComponent,
        maxScore: 40,
        sourceScore: environmentScore
      },

      confidence: {
        score: confidenceComponent,
        maxScore: 30,
        sourceScore: confidenceScore
      },

      clarity: {
        score: clarityComponent,
        maxScore: 20,
        neutralProbability
      },

      separation: {
        score: separationComponent,
        maxScore: 10,
        scoreDifference
      }
    },

    reasons: [...new Set(reasons)],
    blockers: [...new Set(blockers)]
  };
}

export function calculateSmartMoneyScore(data) {
  let score = 50;
  const reasons = [];

  if (data.premiumDiscount?.zone === "Discount") {
    score += 12;
    reasons.push("Price in discount zone");
  }

  if (data.premiumDiscount?.zone === "Premium") {
    score -= 12;
    reasons.push("Price in premium zone");
  }

  if (Array.isArray(data.fvg) && data.fvg.some(g => g.type === "Bullish FVG")) {
    score += 10;
    reasons.push("Bullish FVG detected");
  }

  if (Array.isArray(data.fvg) && data.fvg.some(g => g.type === "Bearish FVG")) {
    score -= 10;
    reasons.push("Bearish FVG detected");
  }

  if (Array.isArray(data.orderBlocks) && data.orderBlocks.some(b => b.type === "Bullish Order Block")) {
    score += 10;
    reasons.push("Bullish order block detected");
  }

  if (Array.isArray(data.orderBlocks) && data.orderBlocks.some(b => b.type === "Bearish Order Block")) {
    score -= 10;
    reasons.push("Bearish order block detected");
  }

  if (data.liquiditySweep === "Below Low Liquidity") {
    score += 10;
    reasons.push("Sell-side liquidity sweep");
  }

  if (data.liquiditySweep === "Above High Liquidity") {
    score -= 10;
    reasons.push("Buy-side liquidity sweep");
  }

  if (data.bos === "Bullish BOS" || data.choch === "Bullish CHOCH" || data.mss === "Bullish MSS") {
    score += 12;
    reasons.push("Bullish structure");
  }

  if (data.bos === "Bearish BOS" || data.choch === "Bearish CHOCH" || data.mss === "Bearish MSS") {
    score -= 12;
    reasons.push("Bearish structure");
  }

  score = Math.max(0, Math.min(100, score));

  let rating = "Neutral";
  if (score >= 75) rating = "Bullish";
  if (score <= 25) rating = "Bearish";

  return {
    score,
    rating,
    reasons
  };
}

export function calculateMarketBias(probability) {
  if (!probability) {
    return {
      bias: "Neutral",
      strength: 0,
      dominantProbability: 0,
      neutralProbability: 100,
      difference: 0,
      reason: "Probability data is unavailable"
    };
  }

  const bullish =
    typeof probability.probabilities?.bullish === "number"
      ? probability.probabilities.bullish
      : 0;

  const bearish =
    typeof probability.probabilities?.bearish === "number"
      ? probability.probabilities.bearish
      : 0;

  const neutral =
    typeof probability.probabilities?.neutral === "number"
      ? probability.probabilities.neutral
      : 100;

  const difference = Math.abs(
    bullish - bearish
  );

  const dominantProbability = Math.max(
    bullish,
    bearish
  );

  /*
   * Neutral остаётся главным сценарием,
   * если его вероятность выше направления.
   */
  if (
    neutral >= dominantProbability ||
    neutral >= 50
  ) {
    return {
      bias: "Neutral",
      strength: neutral,
      dominantProbability,
      neutralProbability: neutral,
      difference,
      reason:
        "Neutral probability dominates directional scenarios"
    };
  }

  /*
   * Направление не подтверждается,
   * если разница между Bullish и Bearish слишком мала.
   */
  if (difference < 10) {
    return {
      bias: "Neutral",
      strength: dominantProbability,
      dominantProbability,
      neutralProbability: neutral,
      difference,
      reason:
        "Bullish and bearish probabilities are too close"
    };
  }

  if (bullish > bearish) {
    return {
      bias: "Bullish",
      strength: bullish,
      dominantProbability: bullish,
      neutralProbability: neutral,
      difference,
      reason:
        "Bullish probability is dominant"
    };
  }

  return {
    bias: "Bearish",
    strength: bearish,
    dominantProbability: bearish,
    neutralProbability: neutral,
    difference,
    reason:
      "Bearish probability is dominant"
  };
}

export function calculateRecommendation(data) {
  const probability = data?.probability;
  const smartMoney = data?.smartMoney;
  const tradePlan = data?.tradePlan;

  if (!probability || !smartMoney || !tradePlan) {
    return null;
  }

  const probabilityScore =
    typeof probability.score === "number"
      ? probability.score
      : 0;

  const smartMoneyScore =
    typeof smartMoney.score === "number"
      ? smartMoney.score
      : 50;

  const validSmartMoneyScore = Number.isFinite(smartMoneyScore) &&
    smartMoneyScore >= 0 && smartMoneyScore <= 100;
  const directionalSmartMoney = !validSmartMoneyScore ? 50
    : tradePlan.direction === "Long" ? smartMoneyScore
    : tradePlan.direction === "Short" ? 100 - smartMoneyScore
    : 50;

  const setupScore =
    typeof tradePlan.setupScore === "number"
      ? tradePlan.setupScore
      : 0;

  let trendScore = 50;

  if (
    data.trend === "Strong Bullish" ||
    data.trend === "Strong Bearish"
  ) {
    trendScore = 80;
  }

  const confidence = Math.round(
    probabilityScore * 0.3 +
    directionalSmartMoney * 0.2 +
    setupScore * 0.4 +
    trendScore * 0.1
  );
const riskReward =
  typeof tradePlan.riskReward === "number"
    ? tradePlan.riskReward
    : 0;

let riskRewardScore = 0;

if (riskReward >= 3) {
  riskRewardScore = 100;
} else if (riskReward >= 2) {
  riskRewardScore = 85;
} else if (riskReward >= 1.5) {
  riskRewardScore = 70;
} else if (riskReward > 0) {
  riskRewardScore = 40;
}

const gradeScore = Math.round(
  probabilityScore * 0.25 +
  smartMoneyScore * 0.2 +
  setupScore * 0.35 +
  riskRewardScore * 0.2
);

let grade = "D";

if (tradePlan.validTrade) {
  if (gradeScore >= 85) {
    grade = "A+";
  } else if (gradeScore >= 75) {
    grade = "A";
  } else if (gradeScore >= 65) {
    grade = "B";
  } else if (gradeScore >= 55) {
    grade = "C";
  }
}
let setupQuality = {
  stars: 1,
  label: "Avoid"
};

if (tradePlan.validTrade) {
  if (gradeScore >= 85) {
    setupQuality = {
      stars: 5,
      label: "Excellent"
    };
  } else if (gradeScore >= 75) {
    setupQuality = {
      stars: 4,
      label: "Very Good"
    };
  } else if (gradeScore >= 65) {
    setupQuality = {
      stars: 3,
      label: "Good"
    };
  } else if (gradeScore >= 55) {
    setupQuality = {
      stars: 2,
      label: "Average"
    };
  } else {
    setupQuality = {
      stars: 1,
      label: "Weak"
    };
  }
}

let entryTiming = {
  status: "Wait Confirmation",
  priority: "Low",
  instruction: "Do not enter until a valid setup appears"
};

if (tradePlan.validTrade) {
  const scoreDifference =
    typeof probability.scoreDifference === "number"
      ? probability.scoreDifference
      : 0;

  if (
    confidence >= 75 &&
    scoreDifference >= 20
  ) {
    entryTiming = {
      status: "Execute in Entry Zone",
      priority: "High",
      instruction: `Entry is allowed only between ${tradePlan.entryZone?.from ?? "N/A"} and ${tradePlan.entryZone?.to ?? "N/A"}`
    };
  } else if (
    confidence >= 60 &&
    scoreDifference >= 8
  ) {
    entryTiming = {
      status: "Wait Pullback",
      priority: "Medium",
      instruction: `Wait for price to return to the entry zone ${tradePlan.entryZone?.from ?? "N/A"} - ${tradePlan.entryZone?.to ?? "N/A"}`
    };
  } else {
    entryTiming = {
  status: "Wait Confirmation",
  priority: "Low",
  instruction: "Wait for stronger confirmation before entering"
};
  }
}
 let positionSize = {
  riskPercent: 0,
  leverage: "No Trade",
  comment: "Do not open a position"
 };

if (tradePlan.validTrade) {

  if (grade === "A+") {
    positionSize = {
      riskPercent: 1,
      leverage: "3x-5x"
    };
  }

  else if (grade === "A") {
    positionSize = {
      riskPercent: 1,
      leverage: "3x-5x"
    };
  }

  else if (grade === "B") {
    positionSize = {
      riskPercent: 1,
      leverage: "3x-5x"
    };
  }

  else if (grade === "C") {
    positionSize = {
      riskPercent: 0.5,
      leverage: "2x-3x"
    };
  }

}
  let action = "Wait";
  let status = "No Trade";
  let risk = "High";

  if (
    tradePlan.validTrade &&
    tradePlan.direction === "Long"
  ) {
    action = confidence >= 75 ? "Strong Buy" : "Buy";
    status = "Valid Long Setup";
    risk = confidence >= 75 ? "Low" : "Medium";
  }

  if (
    tradePlan.validTrade &&
    tradePlan.direction === "Short"
  ) {
    action = confidence >= 75 ? "Strong Sell" : "Sell";
    status = "Valid Short Setup";
    risk = confidence >= 75 ? "Low" : "Medium";
  }

  const description =
    tradePlan.validTrade
      ? `${status}. Confidence: ${confidence}/100. Entry zone: ${tradePlan.entryZone?.from ?? "N/A"} - ${tradePlan.entryZone?.to ?? "N/A"}. Stop Loss: ${tradePlan.stopLoss ?? "N/A"}. TP1: ${tradePlan.takeProfit1 ?? "N/A"}. TP2: ${tradePlan.takeProfit2 ?? "N/A"}. TP3: ${tradePlan.takeProfit3 ?? "N/A"}. Recommended target: ${tradePlan.recommendedTakeProfit?.target || "N/A"} at ${tradePlan.recommendedTakeProfit?.price ?? "N/A"}. Risk/Reward: ${tradePlan.riskReward !== null && tradePlan.riskReward !== undefined ? `1:${tradePlan.riskReward}` : "N/A"}.`
      : `No Trade. ${tradePlan.rejectionReason || "No confirmed setup"}. Probability: ${probabilityScore}/100. Smart Money: ${smartMoneyScore}/100.`;

    return {
      action,
      status,
      confidence,
      grade,
      gradeScore,
      setupQuality,
      entryTiming,
      positionSize,
      risk,

     direction:
        tradePlan.direction === "Wait"
            ? "Neutral"
            : tradePlan.direction,

    validTrade: tradePlan.validTrade,

    entryZone: tradePlan.entryZone,
    stopLoss: tradePlan.stopLoss,

    takeProfit1: tradePlan.takeProfit1,
    takeProfit2: tradePlan.takeProfit2,
    takeProfit3: tradePlan.takeProfit3,

    recommendedTakeProfit:
      tradePlan.recommendedTakeProfit,

    riskReward: tradePlan.riskReward,

    reasons: Array.isArray(tradePlan.reasons)
      ? tradePlan.reasons
      : [],

    description
  };
}

export function calculateScannerOpportunity(data) {
  const probabilityScore =
    typeof data?.score === "number"
      ? data.score
      : 0;

  const confidence =
    typeof data?.confidence === "number"
      ? data.confidence
      : 0;

  const readinessScore =
    typeof data?.tradeReadiness?.score === "number"
      ? data.tradeReadiness.score
      : 0;

  const environmentScore =
    typeof data?.marketEnvironmentScore === "number"
      ? data.marketEnvironmentScore
      : 0;

  const smartMoneyScore =
    typeof data?.smartMoneyScore === "number"
      ? data.smartMoneyScore
      : 50;

  const validSmartMoneyScore = Number.isFinite(smartMoneyScore) &&
    smartMoneyScore >= 0 && smartMoneyScore <= 100;
  const smartMoneyQuality = !validSmartMoneyScore ? 50
    : data?.direction === "Long" ? smartMoneyScore
    : data?.direction === "Short" ? 100 - smartMoneyScore
    : 50;

  const riskReward =
    typeof data?.riskReward === "number"
      ? data.riskReward
      : 0;

  let riskRewardScore = 0;

  if (riskReward >= 3) {
    riskRewardScore = 100;
  } else if (riskReward >= 2) {
    riskRewardScore = 85;
  } else if (riskReward >= 1.5) {
    riskRewardScore = 70;
  } else if (riskReward > 0) {
    riskRewardScore = 35;
  }

  let opportunityScore = Math.round(
    probabilityScore * 0.20 +
    confidence * 0.25 +
    readinessScore * 0.25 +
    environmentScore * 0.10 +
    smartMoneyQuality * 0.10 +
    riskRewardScore * 0.10
  );

  const penalties = [];

  if (data?.tradeAllowed !== true) {
    opportunityScore -= 10;
    penalties.push(
      "Trade is not currently allowed"
    );
  }

  if (
    data?.probabilities?.neutral >= 60
  ) {
    opportunityScore -= 10;
    penalties.push(
      "Neutral probability is too high"
    );
  }

  const blockers = data?.tradeReadiness?.blockers;
  const soleEnvironmentBlocker = Array.isArray(blockers) &&
    blockers.length === 1 && blockers[0] === "Market environment is not tradable";
  if (
    data?.tradeReadiness?.status === "Blocked" &&
    !soleEnvironmentBlocker
  ) {
    opportunityScore -= 10;
    penalties.push(
      "Trade readiness is blocked"
    );
  }

  opportunityScore = Math.max(
    0,
    Math.min(100, opportunityScore)
  );

  let opportunityGrade = "D";

  // Use this analysis and its freshly calculated score, never a cached Grade.
  const confirmedAPlus = isConfirmedAPlusTrade({
    ...data,
    opportunityScore
  });

  if (opportunityScore >= 85 && confirmedAPlus) {
    opportunityGrade = "A+";
  } else if (opportunityScore >= 75) {
    opportunityGrade = "A";
  } else if (opportunityScore >= 65) {
    opportunityGrade = "B";
  } else if (opportunityScore >= 55) {
    opportunityGrade = "C";
  }

  return {
    version: "1.0",
    score: opportunityScore,
    grade: opportunityGrade,
    confirmedAPlus,

    components: {
      probability: probabilityScore,
      confidence,
      readiness: readinessScore,
      environment: environmentScore,
      smartMoney: smartMoneyScore,
      smartMoneyQuality,
      riskReward: riskRewardScore
    },

    penalties
  };
}

export function isConfirmedAPlusTrade(signal) {
  // Live candidates use backend recommendation.action from the same analysis.
  // Grade is a downstream label, not an input to eligibility.
  const numeric = value => typeof value === "number" ||
    (typeof value === "string" && value.trim() !== "")
      ? Number(value) : NaN;
  const opportunityScore = numeric(signal?.opportunityScore);
  const confidence = numeric(signal?.confidence);
  const riskReward = numeric(signal?.riskReward);
  const entryFrom = numeric(signal?.entryZone?.from);
  const entryTo = numeric(signal?.entryZone?.to);
  const stopLoss = numeric(signal?.stopLoss);
  // calculateTradePlan supplies all three targets for valid live candidates.
  const takeProfit1 = numeric(signal?.takeProfit1);
  const takeProfit2 = numeric(signal?.takeProfit2);
  const takeProfit3 = numeric(signal?.takeProfit3);

  if (signal?.tradeAllowed !== true || signal?.tradeReadiness?.ready !== true ||
      !Number.isFinite(opportunityScore) || opportunityScore < 85 ||
      !Number.isFinite(confidence) || confidence < 85 ||
      !Number.isFinite(riskReward) || riskReward < 2 ||
      ![entryFrom, entryTo, stopLoss, takeProfit1, takeProfit2, takeProfit3]
        .every(value => Number.isFinite(value) && value > 0) ||
      entryFrom > entryTo) return false;

  // Use the planned-entry midpoint convention from createRankingHistoryEntry.
  const entryReference = Math.round((entryFrom + entryTo) / 2 * 1e12) / 1e12;
  if (!Number.isFinite(entryReference) || entryReference <= 0) return false;

  if (signal?.direction === "Long" && signal?.action === "Strong Buy") {
    return stopLoss < entryFrom && entryReference < takeProfit1 &&
      takeProfit1 < takeProfit2 && takeProfit2 < takeProfit3;
  }
  if (signal?.direction === "Short" && signal?.action === "Strong Sell") {
    return stopLoss > entryTo && entryReference > takeProfit1 &&
      takeProfit1 > takeProfit2 && takeProfit2 > takeProfit3;
  }
  return false;
}

export const CORE_V2_RR_POLICY_VERSION = 'core-v2-rr-policy-a-v1';
export const CORE_V2_PLANNED_RR_CONTRACT_VERSION = 'core-v2-planned-tp2-rr-v1';

function coreV2PolicyAContext(executablePlan, d04) {
  const planned=executablePlan?.plannedRiskReward, exact=executablePlan?.exactExecutableRiskReward;
  if (executablePlan?.rrPolicyVersion!==CORE_V2_RR_POLICY_VERSION ||
      planned?.version!==CORE_V2_PLANNED_RR_CONTRACT_VERSION ||
      planned?.policyVersion!==CORE_V2_RR_POLICY_VERSION || planned?.source!=='ORIGINAL_RAW_PLAN_TP2_RR' ||
      planned?.target!=='takeProfit2' || planned?.rounding!=='V1_TO_FIXED_2' ||
      typeof planned?.value!=='number' || !Number.isFinite(planned.value) ||
      planned.value!==executablePlan?.rawRiskReward ||
      exact?.version!=='core-v2-exact-executable-rr-v1' || exact?.status!=='AVAILABLE' ||
      exact?.target!=='takeProfit2' || exact?.direction!==executablePlan?.direction ||
      exact?.sourceVersion!==d04?.version || exact?.sourceGeometryDigest!==d04?.geometryDigest ||
      exact?.tickSize!==d04?.tickSize) return null;
  try {
    const recomputed=measureCoreV2ExactExecutableRR({d04,direction:executablePlan.direction,target:'takeProfit2'});
    if (recomputed.status!=='AVAILABLE'||recomputed.riskTicks!==exact.riskTicks||
        recomputed.rewardTicks!==exact.rewardTicks||
        recomputed.exactRiskReward.numerator!==exact.exactRiskReward?.numerator||
        recomputed.exactRiskReward.denominator!==exact.exactRiskReward?.denominator) return null;
    const numerator=BigInt(exact.exactRiskReward?.numerator ?? '-1');
    const denominator=BigInt(exact.exactRiskReward?.denominator ?? '0');
    if (numerator<=0n || denominator<=0n || exact.rewardTicks===null || exact.riskTicks===null ||
        BigInt(exact.rewardTicks)*denominator!==BigInt(exact.riskTicks)*numerator) return null;
    return {planned,exact,executableValid:2n*numerator>=3n*denominator};
  } catch { return null; }
}

function decimalIntegerParts(value) {
  if (typeof value!=='string') return null;
  const match=value.trim().match(/^([+-]?)(\d+)(?:\.(\d*))?$/);
  if (!match) return null;
  const fraction=match[3]||'';
  let coefficient=BigInt(`${match[2]}${fraction}`);
  if (match[1]==='-') coefficient=-coefficient;
  return {coefficient,scale:fraction.length};
}

function exactMidpointGeometry(direction, geometry) {
  const fields=['entryZoneLow','entryZoneHigh','initialStopLoss','takeProfit1','takeProfit2','takeProfit3'];
  const parsed=Object.fromEntries(fields.map(field=>[field,decimalIntegerParts(geometry?.[field])]));
  if (fields.some(field=>!parsed[field]||parsed[field].coefficient<=0n)) return false;
  const scale=Math.max(...fields.map(field=>parsed[field].scale));
  const value=field=>parsed[field].coefficient*10n**BigInt(scale-parsed[field].scale);
  const low=value('entryZoneLow'), high=value('entryZoneHigh'), stop=value('initialStopLoss');
  const tp1=value('takeProfit1'), tp2=value('takeProfit2'), tp3=value('takeProfit3');
  const midpointTwice=low+high;
  if (!(low<=high)) return false;
  return direction==='Long'
    ? stop<low&&midpointTwice<2n*tp1&&tp1<tp2&&tp2<tp3
    : direction==='Short'&&stop>high&&midpointTwice>2n*tp1&&tp1>tp2&&tp2>tp3;
}

export function calculateCoreV2PolicyARecommendation(data, executablePlan, d04) {
  const policy=coreV2PolicyAContext(executablePlan,d04);
  if (!policy) return null;
  const recommendation=calculateRecommendation({...data,tradePlan:{...data?.tradePlan,...executablePlan,
    riskReward:policy.planned.value,validTrade:executablePlan.rawPlanValid===true&&policy.executableValid}});
  return {...recommendation,rrPolicyVersion:CORE_V2_RR_POLICY_VERSION,
    riskRewardSource:'PLANNED_RR',plannedRiskReward:policy.planned};
}

export function isCoreV2PolicyAConfirmedAPlus(signal, executablePlan, d04) {
  const policy=coreV2PolicyAContext(executablePlan,d04);
  if (!policy||executablePlan.rawPlanValid!==true||!policy.executableValid||policy.planned.value<2||
      signal?.tradeAllowed!==true||signal?.tradeReadiness?.ready!==true||
      typeof signal?.opportunityScore!=='number'||!Number.isFinite(signal.opportunityScore)||signal.opportunityScore<85||
      typeof signal?.confidence!=='number'||!Number.isFinite(signal.confidence)||signal.confidence<85||
      !((signal?.direction==='Long'&&signal?.action==='Strong Buy')||
        (signal?.direction==='Short'&&signal?.action==='Strong Sell'))) return false;
  return exactMidpointGeometry(signal.direction,d04.executableGeometry);
}

export function calculateCoreV2PolicyAScannerOpportunity(data, executablePlan, d04) {
  const policy=coreV2PolicyAContext(executablePlan,d04);
  if (!policy) return null;
  const geometry=d04.executableGeometry;
  const scannerInput={...data,direction:executablePlan.direction,riskReward:policy.planned.value,
    entryZone:{from:Number(geometry.entryZoneLow),to:Number(geometry.entryZoneHigh)},
    stopLoss:Number(geometry.initialStopLoss),takeProfit1:Number(geometry.takeProfit1),
    takeProfit2:Number(geometry.takeProfit2),takeProfit3:Number(geometry.takeProfit3)};
  const nominal=calculateScannerOpportunity(scannerInput);
  const confirmedAPlus=isCoreV2PolicyAConfirmedAPlus({...scannerInput,opportunityScore:nominal.score},
    executablePlan,d04);
  const grade=nominal.score>=85&&confirmedAPlus?'A+':nominal.score>=75?'A':nominal.score>=65?'B':
    nominal.score>=55?'C':'D';
  return {...nominal,grade,confirmedAPlus,rrPolicyVersion:CORE_V2_RR_POLICY_VERSION,
    riskRewardSource:'PLANNED_RR',plannedRiskReward:policy.planned};
}

export function evaluateCoreV2PolicyAEligibility(signal, executablePlan, d04) {
  const policy=coreV2PolicyAContext(executablePlan,d04);
  const executableValid=policy?.executableValid===true&&executablePlan?.validTrade===true;
  const confirmedAPlus=executableValid&&isCoreV2PolicyAConfirmedAPlus(signal,executablePlan,d04);
  return Object.freeze({policyVersion:CORE_V2_RR_POLICY_VERSION,
    rawPlanValid:executablePlan?.rawPlanValid===true,executableValid,confirmedAPlus,
    isolatedEligible:executablePlan?.rawPlanValid===true&&executableValid&&confirmedAPlus,
    registrationReady:false,requiredFutureGates:Object.freeze(['D05_SAFETY','IMMUTABLE_EVIDENCE'])});
}

export function coreV2UnavailableDerivativesSignal() {
  return Object.freeze({ available:false, direction:'Neutral', confidence:0, neutralScore:100, reasonCode:'D03_UNAVAILABLE' });
}

export function calculateCoreV2MarketEnvironment(data, d06) {
  if (d06?.version !== CORE_V2_D06_CONTRACT_VERSION || d06?.status !== CORE_V2_D06_STATUS.AVAILABLE ||
      typeof d06.atr14 !== 'number' || !Number.isFinite(d06.atr14) || d06.atr14 <= 0) return null;
  return calculateMarketEnvironment({ ...data, atr14:d06.atr14 });
}
