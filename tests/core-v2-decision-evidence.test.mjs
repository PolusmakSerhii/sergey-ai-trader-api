import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  CORE_V2_LEGACY_DECISION_MANIFEST_VERSION as CORE_V2_DECISION_MANIFEST_VERSION,
  CORE_V2_LEGACY_DECISION_TRACE_VERSION as CORE_V2_DECISION_TRACE_VERSION,
  CORE_V2_D03_DECISION_SOURCE_VERSION,
  CORE_V2_D04_DECISION_SOURCE_VERSION,
  CORE_V2_D06_DECISION_SOURCE_VERSION,
  CORE_V2_DERIVATIVES_SOURCE_VERSION,
  CORE_V2_LEGACY_TECHNICAL_SOURCE_VERSION as CORE_V2_TECHNICAL_SOURCE_VERSION,
  CORE_V2_DECISION_MANIFEST_VERSION as CURRENT_MANIFEST_VERSION,
  CORE_V2_DECISION_TRACE_VERSION as CURRENT_TRACE_VERSION,
  CORE_V2_TECHNICAL_SOURCE_VERSION as CURRENT_TECHNICAL_VERSION,
  CORE_V2_FORMULA_SNAPSHOT_VERSION as CURRENT_FORMULA_VERSION,
  CORE_V2_IMPLEMENTATION_FILE_PATHS,
  createCoreV2ImplementationApproval,
  CoreV2DecisionEvidenceError,
  appendCoreV2DecisionManifestReference,
  createCoreV2DecisionManifest,
  createCoreV2DecisionSourceRecord,
  measureCoreV2DecisionExternalBytes,
  reconstructCoreV2DecisionOffline,
  validateCoreV2D03DecisionSource,
  validateCoreV2DecisionTrace,
  validateCoreV2TechnicalSource,
  verifyCoreV2CompleteDecisionEvidence,
  verifyCoreV2DecisionEvidenceGraph
} from '../lib/core-v2-decision-evidence.js';
import {
  CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES,
  createCoreV2EvidenceStoreRecord,
  persistCoreV2Evidence,
  validateCoreV2EvidenceStoreReference
} from '../lib/core-v2-evidence-store.js';
import {
  calculateBOS, calculateCHOCH, calculateEMA, calculateEqualHighLow, calculateFVG,
  calculateImbalance, calculateLevels, calculateLiquiditySweep, calculateMACD, calculateMSS,
  calculateOrderBlocks, calculatePremiumDiscount, calculateRSI, calculateSwingLevels, calculateVolumeStats,
  calculateCoreV2RawTradePlan,
  applyCoreV2ExecutableGeometry
} from '../lib/core-v2-analytics.js';
import {
  calculateAIAssessment,
  calculateCoreV2MarketEnvironment,
  calculateMarketBias,
  calculateProbabilityScore,
  calculateRecommendation,
  calculateScannerOpportunity,
  calculateSignalConfidence,
  calculateSmartMoneyScore,
  calculateTradeReadiness,
  isCoreV2PolicyAConfirmedAPlus
} from '../lib/core-v2-scoring.js';
import { evaluateCoreV2D03, CORE_V2_D03_OI_SOURCE_KIND,
  CORE_V2_D03_PRICE_SOURCE_KIND } from '../lib/core-v2-d03.js';
import { evaluateCoreV2D04, recomputeCoreV2D01FromD04,
  CORE_V2_D04_METADATA_SOURCE } from '../lib/core-v2-d04.js';
import { evaluateCoreV2D05, normalizeCoreV2D05Source,
  serializeCoreV2D05Source } from '../lib/core-v2-d05.js';
import { evaluateCoreV2D06, CORE_V2_D06_SOURCE_KIND } from '../lib/core-v2-d06.js';
import { measureCoreV2ExactExecutableRR } from '../lib/core-v2-exact-rr.js';
import { appendCoreV2D03Evidence, appendCoreV2D04Evidence, appendCoreV2D05Evidence, appendCoreV2D06Evidence,
  compactCoreV2Evidence, createCoreV2BirthEvidence, measureCoreV2EvidenceBytes } from '../lib/core-v2-evidence.js';

const DAY = 86_400_000;
const ANALYSIS_AT = '2026-11-29T00:00:00.000Z';
const ANALYSIS_MS = Date.parse(ANALYSIS_AT);
const SOURCE_COMMIT = '658594c5d9e49b01be38c6d354c98d119f38eb45';
const DECISION_INSTRUMENT = Object.freeze({canonicalSymbol:'BTCUSDT',instId:'BTC-USDT-SWAP',instrumentType:'SWAP'});

class MemoryStore {
  constructor() { this.values = new Map(); }
  async createIfAbsent(key, value) {
    if (this.values.has(key)) return { created: false };
    this.values.set(key, value); return { created: true };
  }
  async get(key) { return this.values.get(key) ?? null; }
}

function dailyCandles(count = 300) {
  const first = ANALYSIS_MS - count * DAY;
  return Array.from({ length: count }, (_, index) => {
    const timestamp = first + index * DAY;
    const close = 100 + index * 0.01;
    return { timestamp: new Date(timestamp).toISOString(), open: close - 0.2,
      high: close + 1, low: close - 1, close, confirmed: true };
  });
}

function normalizedCandles(count = 300) {
  return dailyCandles(count).map(candle => ({
    openAt: candle.timestamp,
    closeAt: new Date(Date.parse(candle.timestamp) + DAY).toISOString(),
    observedAt: ANALYSIS_AT,
    open: String(candle.open), high: String(candle.high), low: String(candle.low),
    close: String(candle.close), volume: '1000', confirmed: true
  }));
}

function d04Input() {
  return { canonicalSymbol:'BTCUSDT', instId:'BTC-USDT-SWAP', instrumentType:'SWAP', direction:'Long',
    metadataSource:CORE_V2_D04_METADATA_SOURCE,
    instrumentRecord:{ instId:'BTC-USDT-SWAP', instType:'SWAP', tickSz:'0.1', state:'live' },
    instrumentRecordObservedAt:'2026-11-28T23:59:00.000Z', evaluatedAt:ANALYSIS_AT,
    geometry:{ plannedEntry:'100', entryZoneLow:'99.5', entryZoneHigh:'100.5', initialStopLoss:'98',
      takeProfit1:'102', takeProfit2:'104', takeProfit3:'106' } };
}

function d06Input() {
  return { canonicalSymbol:'BTCUSDT', instId:'BTC-USDT-SWAP', instrumentType:'SWAP',
    source:'OKX BTC-USDT-SWAP confirmed daily candles', sourceKind:CORE_V2_D06_SOURCE_KIND,
    sourceObservedAt:ANALYSIS_AT, evaluatedAt:ANALYSIS_AT, referencePrice:100,
    candles:dailyCandles(15) };
}

function d03Input() {
  const start = Date.parse('2026-11-28T00:00:00.000Z');
  const observations = Array.from({ length:6 }, (_, index) => ({
    windowStart:new Date(start + index * 4 * 3600_000).toISOString(),
    windowEnd:new Date(start + (index + 1) * 4 * 3600_000).toISOString()
  }));
  return { openInterestChangePct:5, priceChangePct:4, openInterestSource:'CoinGlass aggregated futures OI',
    openInterestSourceKind:CORE_V2_D03_OI_SOURCE_KIND,
    priceSource:'OKX BTC-USDT-SWAP closed daily candle', priceSourceKind:CORE_V2_D03_PRICE_SOURCE_KIND,
    openInterestObservedAt:'2026-11-28T23:58:00.000Z', priceObservedAt:'2026-11-28T23:59:00.000Z',
    oiWindowStart:observations[0].windowStart, oiWindowEnd:observations.at(-1).windowEnd,
    priceWindowStart:observations[0].windowStart, priceWindowEnd:observations.at(-1).windowEnd,
    oiObservations:observations, priceCandleStatus:'CLOSED', evaluatedAt:ANALYSIS_AT };
}

function d05Input(d04, d06, overrides = {}) {
  return { canonicalSymbol:'BTCUSDT', instId:'BTC-USDT-SWAP', instrumentType:'SWAP', analysisAt:ANALYSIS_AT,
    analysisPrice:100, metadataSource:CORE_V2_D04_METADATA_SOURCE,
    instrumentRecordObservedAt:'2026-11-28T23:59:00.000Z',
    instrumentRecord:{ instId:'BTC-USDT-SWAP', instType:'SWAP', tickSz:'0.1', state:'live' },
    ticker:{ instId:'BTC-USDT-SWAP', timestamp:'2026-11-28T23:59:00.000Z' },
    candleInstId:'BTC-USDT-SWAP', candleInterval:'1D', candleSource:'OKX confirmed daily candles',
    candles:dailyCandles(), d04, d06,
    d06Source:{ canonicalSymbol:'BTCUSDT', instId:'BTC-USDT-SWAP', instrumentType:'SWAP',
      sourceDigest:d06.sourceDigest }, d03:null, ...overrides };
}

function sourceRecords() {
  const d04 = evaluateCoreV2D04(d04Input());
  const d06 = evaluateCoreV2D06(d06Input());
  const d03 = evaluateCoreV2D03(d03Input());
  const technical = createCoreV2DecisionSourceRecord(CORE_V2_TECHNICAL_SOURCE_VERSION, {
    version:CORE_V2_TECHNICAL_SOURCE_VERSION, analysisAt:ANALYSIS_AT,
    instrument:{ canonicalSymbol:'BTCUSDT', instId:'BTC-USDT-SWAP', instrumentType:'SWAP', tickSize:'0.1',
      observedAt:'2026-11-28T23:59:00.000Z', source:'OKX public instruments' },
    ticker:{ price:'100', eventAt:'2026-11-28T23:58:59.000Z',
      observedAt:'2026-11-28T23:59:00.000Z', source:'OKX ticker' },
    interval:'1D', candles:normalizedCandles()
  });
  const oiStart = Date.parse('2026-11-28T00:00:00.000Z');
  const d03Record = createCoreV2DecisionSourceRecord(CORE_V2_D03_DECISION_SOURCE_VERSION, {
    version:CORE_V2_D03_DECISION_SOURCE_VERSION, analysisAt:ANALYSIS_AT, instrument:DECISION_INSTRUMENT, status:'AVAILABLE',
    measurementDigest:createHash('sha256').update(JSON.stringify(d03Input())).digest('hex'),
    price:{ sourceKind:CORE_V2_D03_PRICE_SOURCE_KIND, startPrice:'100', endPrice:'104',
      eventAt:'2026-11-28T00:00:00.000Z', observedAt:ANALYSIS_AT },
    openInterest:Array.from({length:6},(_,index)=>({ value:String(100 + index),
      eventAt:new Date(oiStart + (index + 1) * 4 * 3600_000).toISOString(),
      observedAt:ANALYSIS_AT, sourceKind:CORE_V2_D03_OI_SOURCE_KIND }))
  });
  const geometry = geometry => ({ direction:'Long', plannedEntry:geometry.plannedEntry,
    entryZoneLow:geometry.entryZoneLow, entryZoneHigh:geometry.entryZoneHigh,
    stopLoss:geometry.initialStopLoss, takeProfit1:geometry.takeProfit1,
    takeProfit2:geometry.takeProfit2, takeProfit3:geometry.takeProfit3 });
  const d04Record = createCoreV2DecisionSourceRecord(CORE_V2_D04_DECISION_SOURCE_VERSION, {
    version:CORE_V2_D04_DECISION_SOURCE_VERSION, analysisAt:ANALYSIS_AT,
    instrument:{ canonicalSymbol:'BTCUSDT', instId:'BTC-USDT-SWAP', instrumentType:'SWAP', tickSize:d04.tickSize,
      observedAt:d04.instrumentRecordObservedAt, source:CORE_V2_D04_METADATA_SOURCE },
    rawGeometry:geometry(d04.rawGeometry), executableGeometry:geometry(d04.executableGeometry),
    geometryDigest:d04.geometryDigest
  });
  const d06Record = createCoreV2DecisionSourceRecord(CORE_V2_D06_DECISION_SOURCE_VERSION, {
    version:CORE_V2_D06_DECISION_SOURCE_VERSION, analysisAt:ANALYSIS_AT, instrument:DECISION_INSTRUMENT, status:d06.status,
    sourceDigest:d06.sourceDigest, sourceKind:CORE_V2_D06_SOURCE_KIND, candles:normalizedCandles(15)
  });
  const derivatives = createCoreV2DecisionSourceRecord(CORE_V2_DERIVATIVES_SOURCE_VERSION, {
    version:CORE_V2_DERIVATIVES_SOURCE_VERSION, analysisAt:ANALYSIS_AT, instrument:DECISION_INSTRUMENT,
    funding:{status:'AVAILABLE',source:'CoinGlass',eventAt:'2026-11-28T23:00:00.000Z',observedAt:'2026-11-28T23:59:00.000Z',value:'0.0001'},
    longShort:{status:'AVAILABLE',source:'CoinGlass',eventAt:'2026-11-28T23:00:00.000Z',observedAt:'2026-11-28T23:59:00.000Z',value:'1.05'},
    liquidation:{status:'UNAVAILABLE',source:'CoinGlass',eventAt:'2026-11-28T23:00:00.000Z',observedAt:'2026-11-28T23:59:00.000Z',value:null}
  });
  const d05Serialized = serializeCoreV2D05Source(d05Input(d04, d06));
  const d05Record = createCoreV2EvidenceStoreRecord({ schemaVersion:'core-v2-d05-source-v1',
    serializedPayload:d05Serialized });
  return { d04, d06, d03, technical, d03Record, d04Record, d05Record, d06Record, derivatives };
}

function scoreData() {
  return { trend:'Strong Bullish', rsi14:45, macd:{macd:1,signal:0.5,histogram:0.5},
    premiumDiscount:{zone:'Discount'}, bos:'Bullish BOS', choch:'Bullish CHOCH', mss:'Bullish MSS',
    liquiditySweep:'Below Low Liquidity', imbalance:{type:'Bullish Imbalance'}, fvg:[], orderBlocks:[],
    volumeStats:{current:120,average20:100,sma20:100,ratio:1.2,spike:false}, change24h:2,
    coinGlass:{available:true}, levels:{support:95,resistance:110} };
}

function reconstructTechnical(source) {
  const closes=source.candles.map(c=>Number(c.close));
  const volumes=source.candles.map(c=>Number(c.volume));
  const ohlc=source.candles.map((c,index)=>[index,Number(c.open),Number(c.high),Number(c.low),Number(c.close)]);
  const price=closes.at(-1),ema20=calculateEMA(closes,20),ema50=calculateEMA(closes,50);
  const swings=calculateSwingLevels(closes),bos=calculateBOS(price,swings),choch=calculateCHOCH(bos,ema20,ema50);
  return {rsi14:calculateRSI(closes),ema20,ema50,ema200:calculateEMA(closes,200),
    macd:calculateMACD(closes),levels:calculateLevels(closes),volumeStats:calculateVolumeStats(volumes),
    swings,bos,choch,liquiditySweep:calculateLiquiditySweep(price,swings),fvg:calculateFVG(ohlc),
    orderBlocks:calculateOrderBlocks(ohlc),premiumDiscount:calculatePremiumDiscount(price,swings),
    equalHighLow:calculateEqualHighLow(ohlc),imbalance:calculateImbalance(ohlc),
    mss:calculateMSS(price,swings,bos,choch)};
}

function buildTrace(records) {
  const data = scoreData();
  const probability = calculateProbabilityScore(data);
  const confidence = calculateSignalConfidence(data, probability);
  probability.confidence = confidence;
  const ai = calculateAIAssessment(probability, confidence);
  const bias = calculateMarketBias(probability);
  const smart = calculateSmartMoneyScore(data);
  const environmentInput = { ...data, price:100, probability };
  const environment = calculateCoreV2MarketEnvironment(environmentInput, records.d06);
  const rawData = { ...data, probability, smartMoney:smart };
  const raw = calculateCoreV2RawTradePlan(100, rawData, records.d06);
  const executable = applyCoreV2ExecutableGeometry({ rawPlan:raw, ...d04Input() });
  const d01 = recomputeCoreV2D01FromD04('Long', records.d04.executableGeometry);
  const exactRR = measureCoreV2ExactExecutableRR({d04:records.d04,direction:'Long',target:'takeProfit2'});
  const readinessInput = { marketEnvironment:environment, probability, marketBias:bias };
  const readiness = calculateTradeReadiness(readinessInput);
  const recommendationInput = { probability, smartMoney:smart, tradePlan:executable.executablePlan, trend:data.trend };
  const recommendation = calculateRecommendation(recommendationInput);
  const scannerInput = { score:probability.score, confidence:confidence.score, tradeReadiness:readiness,
    marketEnvironmentScore:environment.score, smartMoneyScore:smart.score, direction:'Long',
    riskReward:executable.executablePlan.riskReward, tradeAllowed:true,
    probabilities:probability.probabilities, entryZone:executable.executablePlan.entryZone,
    stopLoss:executable.executablePlan.stopLoss, takeProfit1:executable.executablePlan.takeProfit1,
    takeProfit2:executable.executablePlan.takeProfit2, takeProfit3:executable.executablePlan.takeProfit3,
    action:'Buy' };
  const scanner = calculateScannerOpportunity(scannerInput);
  const signal = { ...scannerInput, tradePlan:executable.executablePlan, marketEnvironment:environment,
    tradeReadiness:readiness, probability, smartMoney:smart };
  const aPlusArgs = { signal, executablePlan:executable.executablePlan, d04:records.d04 };
  const aPlus = isCoreV2PolicyAConfirmedAPlus(signal, executable.executablePlan, records.d04);
  const d05Args = d05Input(records.d04, records.d06);
  const safety = evaluateCoreV2D05(d05Args);
  const specs = {
    technicalAnalytics:{input:{sourceRole:'technical'},output:reconstructTechnical(JSON.parse(records.technical.serializedPayload))},
    d03Measurement:{input:{sourceRole:'d03'},output:reconstructD03(JSON.parse(records.d03Record.serializedPayload))},
    d06Measurement:{input:{sourceRole:'d06'},output:reconstructD06(JSON.parse(records.d06Record.serializedPayload))},
    probability:{input:data,output:probability}, confidence:{input:{data,probability},output:confidence},
    aiAssessment:{input:{probability,confidence},output:ai}, marketBias:{input:{probability},output:bias},
    smartMoney:{input:data,output:smart}, marketEnvironment:{input:{data:environmentInput},output:environment},
    rawTradePlan:{input:{price:100,data:rawData},output:raw}, d04ExecutablePlan:{input:d04Input(),output:records.d04},
    exactExecutableRR:{input:{direction:'Long',target:'takeProfit2'},output:exactRR},
    d01Economics:{input:{direction:'Long',geometry:records.d04.executableGeometry},output:d01},
    tradeReadiness:{input:readinessInput,output:readiness}, recommendation:{input:recommendationInput,output:recommendation},
    scannerOpportunity:{input:scannerInput,output:scanner}, aPlusEligibility:{input:aPlusArgs,output:aPlus},
    d05Safety:{input:{sourceRole:'d05'},output:safety}
  };
  const components = {};
  for (const [name,spec] of Object.entries(specs)) components[name] = { version:'v1', input:spec.input,
    output:spec.output, contributions:{}, weights:{}, thresholds:{}, reasons:[],
    availability:{status:'AVAILABLE',reasonCode:null} };
  const exact = executable.executablePlan.exactExecutableRiskReward;
  return { value:{ version:CORE_V2_DECISION_TRACE_VERSION, analysisAt:ANALYSIS_AT, instrument:DECISION_INSTRUMENT,
    strategyVersion:'core-v2-entry-v1', formulaSnapshotVersion:'core-v2-wave6-2a-snapshot-v1',
    rrPolicyVersion:'core-v2-rr-policy-a-v1', exactRrContractVersion:'core-v2-exact-executable-rr-v1',
    exitPolicyVersion:'tp1-50-reanalyse-v1', sourceCommit:SOURCE_COMMIT,
    sourceHashes:{ analytics:'bde40ab6e82fc2509fcf84c5f9135b30361674f7ca2adda0363b7ceeb3bb5e1b' },
    sourceDigests:{technical:records.technical.reference.digest,d03:records.d03Record.reference.digest,
      d04:records.d04Record.reference.digest,d05:records.d05Record.reference.digest,
      d06:records.d06Record.reference.digest,derivatives:records.derivatives.reference.digest},
    components, rr:{ planned:String(executable.executablePlan.riskReward),
      exactNumerator:exact.exactRiskReward.numerator, exactDenominator:exact.exactRiskReward.denominator,
      riskTicks:exact.riskTicks, rewardTicks:exact.rewardTicks, target:'takeProfit2', minimum:'1.5', minimumSatisfied:true,
      nominalScoringSource:'PLANNED_RR', geometryDigest:records.d04.geometryDigest, tickSize:records.d04.tickSize },
    entryBases:{ rawPlannedEntry:String(raw.entry), d04PlannedEntry:records.d04.executableGeometry.plannedEntry,
      zoneMidpoint:'100', bestZoneEdge:'99.5', worstZoneEdge:'100.5' }, economics:d01,
    finalDecision:{ rawValid:raw.validTrade, executableValid:executable.executablePlan.validTrade,
      aPlus, d05Eligible:safety.eligible, registrationReady:false } }, specs };
}

function reconstructD03(source) {
  const firstEnd=Date.parse(source.openInterest[0].eventAt);
  const lastEnd=Date.parse(source.openInterest.at(-1).eventAt);
  const startValue=Number(source.openInterest[0].value);
  const endValue=Number(source.openInterest.at(-1).value);
  return evaluateCoreV2D03({openInterestChangePct:(endValue-startValue)/startValue*100,
    priceChangePct:(Number(source.price.endPrice)-Number(source.price.startPrice))/Number(source.price.startPrice)*100,
    openInterestSource:'normalized decision evidence',openInterestSourceKind:source.openInterest[0].sourceKind,
    priceSource:'normalized decision evidence',priceSourceKind:source.price.sourceKind,
    openInterestObservedAt:source.openInterest.at(-1).observedAt,priceObservedAt:source.price.observedAt,
    oiWindowStart:new Date(firstEnd-4*3600_000).toISOString(),oiWindowEnd:new Date(lastEnd).toISOString(),
    priceWindowStart:new Date(firstEnd-4*3600_000).toISOString(),priceWindowEnd:new Date(lastEnd).toISOString(),
    oiObservations:source.openInterest.map(row=>({windowStart:new Date(Date.parse(row.eventAt)-4*3600_000).toISOString(),
      windowEnd:row.eventAt})),priceCandleStatus:'CLOSED',evaluatedAt:source.analysisAt});
}

function reconstructD06(source) {
  return evaluateCoreV2D06({canonicalSymbol:'BTCUSDT',instId:'BTC-USDT-SWAP',instrumentType:'SWAP',
    source:'OKX decision evidence',sourceKind:source.sourceKind,sourceObservedAt:source.analysisAt,
    evaluatedAt:source.analysisAt,referencePrice:100,candles:source.candles.map(c=>({timestamp:c.openAt,
      open:Number(c.open),high:Number(c.high),low:Number(c.low),close:Number(c.close),confirmed:true}))});
}

function d05InputFromNormalized(source) {
  return { canonicalSymbol:source.identity.canonicalSymbol, instId:source.identity.instId,
    instrumentType:source.identity.instrumentType, analysisAt:source.analysis.at, analysisPrice:source.analysis.price,
    metadataSource:source.instrument.metadataSource, instrumentRecordObservedAt:source.instrument.observedAt,
    instrumentRecord:source.instrument.record, ticker:{instId:source.ticker.instId,timestamp:source.ticker.observedAt},
    candleInstId:source.dailyCandles.instId, candleInterval:source.dailyCandles.interval,
    candleSource:source.dailyCandles.source, candles:source.dailyCandles.candles,
    d04:source.requiredSources.d04, d06:source.requiredSources.d06,
    d06Source:source.requiredSources.d06Source, d03:source.optionalSources.d03 };
}

function completeInlineEvidence(input,{d03Result=reconstructD03(JSON.parse(sourceRecords().d03Record.serializedPayload))}={}) {
  const candles = dailyCandles();
  let evidence = compactCoreV2Evidence(createCoreV2BirthEvidence({
    canonicalSymbol:'BTCUSDT',marketSymbol:'BTCUSDT',instId:'BTC-USDT-SWAP',instrumentType:'SWAP',
    direction:'Long',originAt:ANALYSIS_AT,analysisAt:ANALYSIS_AT,analysisPrice:Number(input.analysisPrice),
    priceSource:'OKX ticker',priceObservedAt:'2026-11-28T23:59:00.000Z',
    candleSource:'OKX confirmed daily candles',
    candleFirstOpenAt:candles[0].timestamp,candleLastConfirmedCloseAt:ANALYSIS_AT,
    instrumentSource:'OKX public instruments',instrumentRecordObservedAt:'2026-11-28T23:59:00.000Z',
    atr:2,tickSize:0.1,plan:{plannedEntry:100,entryZone:{low:99.5,high:100.5},initialStopLoss:98,
      takeProfit1:102,takeProfit2:104,takeProfit3:106}
  }));
  if (d03Result) evidence=appendCoreV2D03Evidence(evidence,d03Result);
  evidence=appendCoreV2D06Evidence(evidence,d06Input());
  evidence=appendCoreV2D04Evidence(evidence,d04Input());
  return appendCoreV2D05Evidence(evidence,input);
}

function reconstructors() {
  return {
    technicalAnalytics:(_input,sources)=>reconstructTechnical(sources.technical),
    d03Measurement:(_input,sources)=>reconstructD03(sources.d03),
    d06Measurement:(_input,sources)=>reconstructD06(sources.d06),
    probability:input=>{ const probability=calculateProbabilityScore(input);
      probability.confidence=calculateSignalConfidence(input,probability); return probability; },
    confidence:input=>calculateSignalConfidence(input.data,input.probability),
    aiAssessment:input=>calculateAIAssessment(input.probability,input.confidence),
    marketBias:input=>calculateMarketBias(input.probability), smartMoney:input=>calculateSmartMoneyScore(input),
    marketEnvironment:(input,sources)=>calculateCoreV2MarketEnvironment(input.data,
      evaluateCoreV2D06({ canonicalSymbol:'BTCUSDT',instId:'BTC-USDT-SWAP',instrumentType:'SWAP',
        source:'OKX decision evidence',sourceKind:sources.d06.sourceKind,sourceObservedAt:sources.d06.analysisAt,
        evaluatedAt:sources.d06.analysisAt,referencePrice:100,candles:sources.d06.candles.map(c=>({timestamp:c.openAt,
          open:Number(c.open),high:Number(c.high),low:Number(c.low),close:Number(c.close),confirmed:true})) })),
    rawTradePlan:(input,sources)=>calculateCoreV2RawTradePlan(input.price,input.data,
      evaluateCoreV2D06({ canonicalSymbol:'BTCUSDT',instId:'BTC-USDT-SWAP',instrumentType:'SWAP',
        source:'OKX decision evidence',sourceKind:sources.d06.sourceKind,sourceObservedAt:sources.d06.analysisAt,
        evaluatedAt:sources.d06.analysisAt,referencePrice:100,candles:sources.d06.candles.map(c=>({timestamp:c.openAt,
          open:Number(c.open),high:Number(c.high),low:Number(c.low),close:Number(c.close),confirmed:true})) })),
    d04ExecutablePlan:input=>evaluateCoreV2D04(input),
    exactExecutableRR:(input,sources)=>measureCoreV2ExactExecutableRR({d04:reconstructors().d04ExecutablePlan(d04Input()),
      direction:input.direction,target:input.target}),
    d01Economics:input=>recomputeCoreV2D01FromD04(input.direction,input.geometry),
    tradeReadiness:input=>calculateTradeReadiness(input), recommendation:input=>calculateRecommendation(input),
    scannerOpportunity:input=>calculateScannerOpportunity(input),
    aPlusEligibility:input=>isCoreV2PolicyAConfirmedAPlus(input.signal,input.executablePlan,input.d04),
    d05Safety:(_input,sources)=>evaluateCoreV2D05(d05InputFromNormalized(sources.d05))
  };
}

async function completeGraph() {
  const sources = sourceRecords();
  const trace = buildTrace(sources);
  const traceRecord = createCoreV2DecisionSourceRecord(CORE_V2_DECISION_TRACE_VERSION, trace.value);
  const references = { technical:sources.technical.reference, d03:sources.d03Record.reference,
    d04:sources.d04Record.reference, d05:sources.d05Record.reference, d06:sources.d06Record.reference,
    derivatives:sources.derivatives.reference, trace:traceRecord.reference };
  const manifest = createCoreV2DecisionManifest({analysisAt:ANALYSIS_AT,sourceCommit:SOURCE_COMMIT,
    instrument:DECISION_INSTRUMENT,references});
  const records = [sources.technical,sources.d03Record,sources.d04Record,sources.d05Record,
    sources.d06Record,sources.derivatives,traceRecord,manifest];
  const store = new MemoryStore();
  for (const record of records) await persistCoreV2Evidence({store,record});
  const baseInline=completeInlineEvidence(d05Input(sources.d04,sources.d06));
  const inlineEvidence=appendCoreV2DecisionManifestReference(baseInline,manifest);
  const graph = await verifyCoreV2DecisionEvidenceGraph({store,manifestReference:manifest.reference,inlineEvidence});
  return {sources,trace,traceRecord,manifest,records,store,graph,inlineEvidence};
}

test('complete graph uses strict references and reconstructs all decision components offline', async()=>{
  const fixture=await completeGraph();
  assert.equal(validateCoreV2EvidenceStoreReference(fixture.manifest.reference),true);
  const result=await reconstructCoreV2DecisionOffline({graph:fixture.graph,reconstructors:reconstructors()});
  assert.equal(result.exact,true); assert.equal(Object.keys(result.reconstructed).length,18);
  assert.deepEqual(result.intentionallyExcluded,['registrationAt','activationAt','actualLifecycleEntry','outcome']);
});

test('normalization is deterministic and all source schemas are strict',()=>{
  const first=sourceRecords(); const second=sourceRecords();
  assert.deepEqual(first.technical,second.technical); assert.deepEqual(first.d03Record,second.d03Record);
  const technical=JSON.parse(first.technical.serializedPayload);
  assert.throws(()=>validateCoreV2TechnicalSource({...technical,extra:true}),CoreV2DecisionEvidenceError);
  const d03=JSON.parse(first.d03Record.serializedPayload);
  assert.throws(()=>validateCoreV2D03DecisionSource({...d03,openInterest:d03.openInterest.slice(0,5)}),
    {code:'D03_OI_COUNT_INVALID'});
});

test('graph fails closed for missing child, tampering, wrong association and RR provenance mismatch',async()=>{
  const fixture=await completeGraph();
  fixture.store.values.delete(fixture.sources.technical.key);
  await assert.rejects(verifyCoreV2DecisionEvidenceGraph({store:fixture.store,
    manifestReference:fixture.manifest.reference,inlineEvidence:fixture.inlineEvidence}),{code:'EVIDENCE_NOT_FOUND'});
  const clean=await completeGraph(); clean.store.values.set(clean.traceRecord.key,clean.traceRecord.serializedPayload+' ');
  await assert.rejects(verifyCoreV2DecisionEvidenceGraph({store:clean.store,
    manifestReference:clean.manifest.reference,inlineEvidence:clean.inlineEvidence}));
  assert.throws(()=>createCoreV2DecisionManifest({analysisAt:ANALYSIS_AT,sourceCommit:SOURCE_COMMIT,
    instrument:DECISION_INSTRUMENT,
    references:{...clean.graph.manifest.references,technical:clean.sources.d03Record.reference}}),
  {code:'MANIFEST_REFERENCE_VERSION_MIXED'});
  const bad=structuredClone(clean.trace.value); bad.rr.geometryDigest='0'.repeat(64);
  const badTrace=createCoreV2DecisionSourceRecord(CORE_V2_DECISION_TRACE_VERSION,bad);
  const refs={...clean.graph.manifest.references,trace:badTrace.reference};
  const manifest=createCoreV2DecisionManifest({analysisAt:ANALYSIS_AT,sourceCommit:SOURCE_COMMIT,
    instrument:DECISION_INSTRUMENT,references:refs});
  await persistCoreV2Evidence({store:clean.store,record:badTrace}); await persistCoreV2Evidence({store:clean.store,record:manifest});
  const badInline=appendCoreV2DecisionManifestReference(completeInlineEvidence(d05Input(clean.sources.d04,clean.sources.d06)),manifest);
  await assert.rejects(verifyCoreV2DecisionEvidenceGraph({store:clean.store,manifestReference:manifest.reference,inlineEvidence:badInline}),
    {code:'RR_GEOMETRY_PROVENANCE_MISMATCH'});
});

test('tampered scoring output and Policy A source mismatch fail reconstruction or validation',async()=>{
  const fixture=await completeGraph();
  const badGraph=structuredClone(fixture.graph); badGraph.sources.trace.components.probability.output.score=999;
  await assert.rejects(reconstructCoreV2DecisionOffline({graph:badGraph,reconstructors:reconstructors()}),
    {code:'RECONSTRUCTION_MISMATCH'});
  const bad=structuredClone(fixture.trace.value); bad.rr.nominalScoringSource='EXECUTABLE_RR';
  assert.throws(()=>validateCoreV2DecisionTrace(bad),{code:'RR_POLICY_EVIDENCE_INVALID'});
});

test('temporal provenance, full windows, optional unavailable D03 and mandatory D05 are enforced',async()=>{
  const records=sourceRecords(); const technical=JSON.parse(records.technical.serializedPayload);
  assert.equal(technical.candles.length,300);
  assert.throws(()=>validateCoreV2TechnicalSource({...technical,candles:technical.candles.slice(100)}),
    {code:'INCOMPLETE_CANDLE_WINDOW'});
  const future=structuredClone(technical); future.ticker.observedAt='2026-11-29T00:00:01.000Z';
  assert.throws(()=>validateCoreV2TechnicalSource(future),{code:'TEMPORAL_INCONSISTENCY'});
  const unavailable={version:CORE_V2_D03_DECISION_SOURCE_VERSION,analysisAt:ANALYSIS_AT,
    instrument:DECISION_INSTRUMENT,status:'UNAVAILABLE',
    measurementDigest:'0'.repeat(64),price:null,openInterest:[]};
  assert.equal(validateCoreV2D03DecisionSource(unavailable),true);
  const fixture=await completeGraph();
  assert.throws(()=>appendCoreV2DecisionManifestReference({schemaVersion:'core-v2-evidence-v2',references:[]},
    fixture.manifest),{code:'D05_REFERENCE_REQUIRED'});
});

test('inline manifest reference preserves D05 and safe target fails closed',async()=>{
  const fixture=await completeGraph();
  const evidence=completeInlineEvidence(d05Input(fixture.sources.d04,fixture.sources.d06));
  const appended=appendCoreV2DecisionManifestReference(evidence,fixture.manifest);
  assert.equal(appended.references.length,2);
  const normalBytes=measureCoreV2EvidenceBytes(appended);
  const rejectedInput=d05Input(fixture.sources.d04,fixture.sources.d06,{analysisPrice:0});
  const rejectedInline=completeInlineEvidence(rejectedInput);
  const rejectedRecord=createCoreV2EvidenceStoreRecord({schemaVersion:'core-v2-d05-source-v1',
    serializedPayload:serializeCoreV2D05Source(rejectedInput)});
  const rejectedManifest=createCoreV2DecisionManifest({analysisAt:ANALYSIS_AT,sourceCommit:SOURCE_COMMIT,
    instrument:DECISION_INSTRUMENT,
    references:{...fixture.graph.manifest.references,d05:rejectedRecord.reference}});
  const rejected=appendCoreV2DecisionManifestReference(rejectedInline,rejectedManifest);
  const rejectedBytes=measureCoreV2EvidenceBytes(rejected);
  const oversized={schemaVersion:'core-v2-evidence-v2',references:[fixture.sources.d05Record.reference],
    padding:'x'.repeat(7600)};
  const oversizeBytes=Buffer.byteLength(JSON.stringify({...oversized,
    references:[fixture.sources.d05Record.reference,fixture.manifest.reference]}),'utf8');
  console.log('CORE_V2_WAVE6_2B_INLINE_BYTES',JSON.stringify({normalBytes,rejectedBytes,
    maxObservedBytes:Math.max(normalBytes,rejectedBytes),oversizeRejectedBytes:oversizeBytes,
    safeTarget:7680,hardLimit:8192}));
  assert.throws(()=>appendCoreV2DecisionManifestReference(oversized,fixture.manifest),
    {code:'EVIDENCE_SIZE_LIMIT_EXCEEDED'});
});

test('external byte accounting is measured and oversize payloads reject without truncation',async()=>{
  const fixture=await completeGraph(); const sizes=measureCoreV2DecisionExternalBytes(fixture.records);
  assert(sizes.totalBytes>0); assert.equal(sizes.estimated1000DecisionsBytes,sizes.totalBytes*1000);
  assert(Object.values(sizes.perPayload).every(bytes=>bytes<=CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES));
  assert.throws(()=>createCoreV2EvidenceStoreRecord({schemaVersion:CORE_V2_TECHNICAL_SOURCE_VERSION,
    value:{version:CORE_V2_TECHNICAL_SOURCE_VERSION,padding:'x'.repeat(65_536)}}),
    {code:'PAYLOAD_TOO_LARGE'});
  console.log('CORE_V2_WAVE6_2B_BYTES',JSON.stringify(sizes));
});

test('existing D04/D05/D06 store records remain readable and content deduplication is byte-identical only',async()=>{
  const fixture=await completeGraph(); const before=fixture.store.values.size;
  const repeated=[];
  for (const record of fixture.records) repeated.push(await persistCoreV2Evidence({store:fixture.store,record}));
  assert(repeated.every(result=>result.created===false)); assert.equal(fixture.store.values.size,before);
  const measured=measureCoreV2DecisionExternalBytes(fixture.records);
  console.log('CORE_V2_WAVE6_2B_DEDUP',JSON.stringify({repeatedPayloads:fixture.records.length,
    additionalStoredBytes:0,demonstratedBytesReused:measured.totalBytes}));
  const changed=JSON.parse(fixture.sources.technical.serializedPayload); changed.ticker.price='100.1';
  const changedRecord=createCoreV2DecisionSourceRecord(CORE_V2_TECHNICAL_SOURCE_VERSION,changed);
  assert.notEqual(changedRecord.reference.digest,fixture.sources.technical.reference.digest);
});

test('complete 300-candle source is reconstruction-sensitive to its historical prefix',async()=>{
  const fixture=await completeGraph();
  const original=fixture.graph.sources.technical;
  assert.equal(original.candles.length,300);
  assert.throws(()=>validateCoreV2TechnicalSource({...original,candles:original.candles.slice(100)}),
    {code:'INCOMPLETE_CANDLE_WINDOW'});
  const changed=structuredClone(original);
  changed.candles[0].close=String(Number(changed.candles[0].close)+0.5);
  changed.candles[0].high=String(Math.max(Number(changed.candles[0].high),Number(changed.candles[0].close)));
  const changedRecord=createCoreV2DecisionSourceRecord(CORE_V2_TECHNICAL_SOURCE_VERSION,changed);
  await persistCoreV2Evidence({store:fixture.store,record:changedRecord});
  const changedTrace=structuredClone(fixture.trace.value);
  changedTrace.sourceDigests.technical=changedRecord.reference.digest;
  const changedTraceRecord=createCoreV2DecisionSourceRecord(CORE_V2_DECISION_TRACE_VERSION,changedTrace);
  await persistCoreV2Evidence({store:fixture.store,record:changedTraceRecord});
  const references={...fixture.graph.manifest.references,technical:changedRecord.reference,
    trace:changedTraceRecord.reference};
  const manifest=createCoreV2DecisionManifest({analysisAt:ANALYSIS_AT,sourceCommit:SOURCE_COMMIT,
    instrument:DECISION_INSTRUMENT,references});
  await persistCoreV2Evidence({store:fixture.store,record:manifest});
  const inline=appendCoreV2DecisionManifestReference(
    completeInlineEvidence(d05Input(fixture.sources.d04,fixture.sources.d06)),manifest);
  const graph=await verifyCoreV2DecisionEvidenceGraph({store:fixture.store,
    manifestReference:manifest.reference,inlineEvidence:inline});
  await assert.rejects(reconstructCoreV2DecisionOffline({graph,reconstructors:reconstructors()}),
    {code:'RECONSTRUCTION_MISMATCH'});
});

test('inline and manifest require exact five-property D05 reference equality',async()=>{
  const fixture=await completeGraph();
  const different=structuredClone(JSON.parse(fixture.sources.d05Record.serializedPayload));
  different.analysis.price=String(Number(different.analysis.price)+1);
  const replacement=createCoreV2EvidenceStoreRecord({schemaVersion:'core-v2-d05-source-v1',value:different});
  const manifest=createCoreV2DecisionManifest({analysisAt:ANALYSIS_AT,sourceCommit:SOURCE_COMMIT,
    instrument:DECISION_INSTRUMENT,references:{...fixture.graph.manifest.references,d05:replacement.reference}});
  assert.throws(()=>appendCoreV2DecisionManifestReference(
    completeInlineEvidence(d05Input(fixture.sources.d04,fixture.sources.d06)),manifest),
  {code:'D05_REFERENCE_MISMATCH'});
  const badLength=structuredClone(fixture.inlineEvidence);
  badLength.references[0].byteLength+=1;
  await assert.rejects(verifyCoreV2DecisionEvidenceGraph({store:fixture.store,
    manifestReference:fixture.manifest.reference,inlineEvidence:badLength}),{code:'D05_REFERENCE_MISMATCH'});
  const duplicate=structuredClone(fixture.inlineEvidence);
  duplicate.references.splice(1,0,structuredClone(duplicate.references[0]));
  await assert.rejects(verifyCoreV2DecisionEvidenceGraph({store:fixture.store,
    manifestReference:fixture.manifest.reference,inlineEvidence:duplicate}),
  {code:'INLINE_DECISION_REFERENCES_INVALID'});
});

test('all seven manifest roles reject independently valid cross-instrument substitutions',async()=>{
  for (const role of ['technical','d03','d04','d05','d06','derivatives','trace']) {
    const fixture=await completeGraph();
    const original=fixture.graph.sources[role];
    const changed=structuredClone(original);
    const instrument=role==='d05'?changed.identity:changed.instrument;
    instrument.canonicalSymbol='ETHUSDT'; instrument.instId='ETH-USDT-SWAP'; instrument.instrumentType='SWAP';
    if (role==='d05') {
      changed.ticker.instId='ETH-USDT-SWAP'; changed.dailyCandles.instId='ETH-USDT-SWAP';
      changed.requiredSources.d06Source.canonicalSymbol='ETHUSDT';
      changed.requiredSources.d06Source.instId='ETH-USDT-SWAP';
    }
    const schema=fixture.graph.manifest.references[role].schemaVersion;
    const replacement=createCoreV2EvidenceStoreRecord({schemaVersion:schema,value:changed});
    await persistCoreV2Evidence({store:fixture.store,record:replacement});
    const references={...fixture.graph.manifest.references,[role]:replacement.reference};
    const manifest=createCoreV2DecisionManifest({analysisAt:ANALYSIS_AT,sourceCommit:SOURCE_COMMIT,
      instrument:DECISION_INSTRUMENT,references});
    await persistCoreV2Evidence({store:fixture.store,record:manifest});
    let inline;
    if (role==='d05') {
      inline=structuredClone(fixture.inlineEvidence);
      inline.references=[replacement.reference,manifest.reference];
    } else {
      inline=appendCoreV2DecisionManifestReference(
        completeInlineEvidence(d05Input(fixture.sources.d04,fixture.sources.d06)),manifest);
    }
    await assert.rejects(verifyCoreV2DecisionEvidenceGraph({store:fixture.store,
      manifestReference:manifest.reference,inlineEvidence:inline}),role);
  }
});

test('cross-analysis D05 and valid-digest trace tampering fail closed',async()=>{
  const fixture=await completeGraph();
  const changedD05=structuredClone(fixture.graph.sources.d05);
  changedD05.analysis.at='2026-11-29T00:00:01.000Z';
  const d05Record=createCoreV2EvidenceStoreRecord({schemaVersion:'core-v2-d05-source-v1',value:changedD05});
  await persistCoreV2Evidence({store:fixture.store,record:d05Record});
  const d05Manifest=createCoreV2DecisionManifest({analysisAt:ANALYSIS_AT,sourceCommit:SOURCE_COMMIT,
    instrument:DECISION_INSTRUMENT,references:{...fixture.graph.manifest.references,d05:d05Record.reference}});
  await persistCoreV2Evidence({store:fixture.store,record:d05Manifest});
  const d05Inline=structuredClone(fixture.inlineEvidence);
  d05Inline.references=[d05Record.reference,d05Manifest.reference];
  await assert.rejects(verifyCoreV2DecisionEvidenceGraph({store:fixture.store,
    manifestReference:d05Manifest.reference,inlineEvidence:d05Inline}),{code:'ANALYSIS_IDENTITY_MISMATCH'});

  const changedTrace=structuredClone(fixture.trace.value);
  changedTrace.components.probability.output.score=999;
  const traceRecord=createCoreV2DecisionSourceRecord(CORE_V2_DECISION_TRACE_VERSION,changedTrace);
  await persistCoreV2Evidence({store:fixture.store,record:traceRecord});
  const traceManifest=createCoreV2DecisionManifest({analysisAt:ANALYSIS_AT,sourceCommit:SOURCE_COMMIT,
    instrument:DECISION_INSTRUMENT,references:{...fixture.graph.manifest.references,trace:traceRecord.reference}});
  await persistCoreV2Evidence({store:fixture.store,record:traceManifest});
  const traceInline=appendCoreV2DecisionManifestReference(
    completeInlineEvidence(d05Input(fixture.sources.d04,fixture.sources.d06)),traceManifest);
  const graph=await verifyCoreV2DecisionEvidenceGraph({store:fixture.store,
    manifestReference:traceManifest.reference,inlineEvidence:traceInline});
  await assert.rejects(reconstructCoreV2DecisionOffline({graph,reconstructors:reconstructors()}),
    {code:'RECONSTRUCTION_MISMATCH'});
});

test('external technical schema accepts exactly 65536 bytes and rejects 65537',()=>{
  const base=JSON.parse(sourceRecords().technical.serializedPayload);
  const baseBytes=Buffer.byteLength(JSON.stringify(base),'utf8');
  base.instrument.source+='x'.repeat(CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES-baseBytes);
  const accepted=createCoreV2DecisionSourceRecord(CORE_V2_TECHNICAL_SOURCE_VERSION,base);
  assert.equal(accepted.reference.byteLength,CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES);
  const oversized=structuredClone(base); oversized.instrument.source+='x';
  assert.throws(()=>createCoreV2DecisionSourceRecord(CORE_V2_TECHNICAL_SOURCE_VERSION,oversized),
    {code:'PAYLOAD_TOO_LARGE'});
  console.log('CORE_V2_WAVE6_2B_ADVERSARIAL_BYTES',JSON.stringify({realisticBytes:baseBytes,
    adversarialAcceptedBytes:accepted.reference.byteLength,rejectedBytes:CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES+1,
    remainingPhysicalReserve:CORE_V2_EVIDENCE_STORE_MAX_PAYLOAD_BYTES-baseBytes}));
});

test('complete verifier rejects every represented inline summary tampering category',async()=>{
  const fixture=await completeGraph();
  const cases=[
    ['instrument identity',value=>{value.identity.canonicalSymbol.value='ETHUSDT';}],
    ['birth analysis timestamp',value=>{value.identity.analysisAt.value='2026-11-28T23:59:59.000Z';}],
    ['D04 precision',value=>{value.measurements.precision.tickSize='0.01';}],
    ['D04 geometry',value=>{value.measurements.precision.geometryDigest='0'.repeat(64);}],
    ['D06 ATR',value=>{value.measurements.atr.atr14+=1;}],
    ['D05 status',value=>{value.measurementVersions.birthSafetyVersion.status='UNAVAILABLE';}],
    ['D05 reason encoding',value=>{value.measurements.birthSafety.reasonEncoding=[0];}],
    ['planned geometry',value=>{value.birth.entryObservation.plannedEntry.value+=1;}],
    ['D01 economics',value=>{value.birth.economics.nominalTp2RR.value+=1;}],
    ['measurement version',value=>{value.measurementVersions.atrVersion.version='wrong';}],
    ['source digest',value=>{value.measurements.atr.sourceDigest='0'.repeat(64);}],
    ['missing mandatory field',value=>{delete value.birth;}],
    ['unexpected property',value=>{value.unexpected=true;}],
    ['type substitution',value=>{value.identity.instId='BTC-USDT-SWAP';}]
  ];
  for (const [name,mutate] of cases) {
    const tampered=structuredClone(fixture.inlineEvidence); mutate(tampered);
    await assert.rejects(verifyCoreV2CompleteDecisionEvidence({store:fixture.store,
      manifestReference:fixture.manifest.reference,inlineEvidence:tampered,reconstructors:reconstructors()}),
    {code:'INLINE_SUMMARY_SOURCE_MISMATCH'},name);
  }
  assert.equal(fixture.inlineEvidence.measurementVersions.oiSemanticsVersion.status,'AVAILABLE');
  assert.equal(fixture.inlineEvidence.activation.status,'UNAVAILABLE');
  const missingManifest=structuredClone(fixture.inlineEvidence);
  missingManifest.references=missingManifest.references.filter(reference=>
    reference.schemaVersion!==CORE_V2_DECISION_MANIFEST_VERSION);
  await assert.rejects(verifyCoreV2CompleteDecisionEvidence({store:fixture.store,
    manifestReference:fixture.manifest.reference,inlineEvidence:missingManifest,
    reconstructors:reconstructors()}),{code:'INLINE_DECISION_REFERENCES_INVALID'});
});

test('eligible and safety-rejected complete records both pass full verification',async()=>{
  const fixture=await completeGraph();
  assert.equal((await verifyCoreV2CompleteDecisionEvidence({store:fixture.store,
    manifestReference:fixture.manifest.reference,inlineEvidence:fixture.inlineEvidence,
    reconstructors:reconstructors()})).verified,true);
  const rejectedInput=d05Input(fixture.sources.d04,fixture.sources.d06,{analysisPrice:0});
  const rejectedResult=evaluateCoreV2D05(rejectedInput);
  assert.equal(rejectedResult.eligible,false);
  const rejectedRecord=createCoreV2EvidenceStoreRecord({schemaVersion:'core-v2-d05-source-v1',
    serializedPayload:serializeCoreV2D05Source(rejectedInput)});
  await persistCoreV2Evidence({store:fixture.store,record:rejectedRecord});
  const trace=structuredClone(fixture.trace.value);
  trace.sourceDigests.d05=rejectedRecord.reference.digest;
  trace.components.d05Safety.output=rejectedResult;
  trace.finalDecision.d05Eligible=false;
  const traceRecord=createCoreV2DecisionSourceRecord(CORE_V2_DECISION_TRACE_VERSION,trace);
  await persistCoreV2Evidence({store:fixture.store,record:traceRecord});
  const manifest=createCoreV2DecisionManifest({analysisAt:ANALYSIS_AT,sourceCommit:SOURCE_COMMIT,
    instrument:DECISION_INSTRUMENT,references:{...fixture.graph.manifest.references,
      d05:rejectedRecord.reference,trace:traceRecord.reference}});
  await persistCoreV2Evidence({store:fixture.store,record:manifest});
  const inline=appendCoreV2DecisionManifestReference(completeInlineEvidence(rejectedInput),manifest);
  assert.equal((await verifyCoreV2CompleteDecisionEvidence({store:fixture.store,
    manifestReference:manifest.reference,inlineEvidence:inline,reconstructors:reconstructors()})).verified,true);
});

test('represented D03 inline summary is reconstructed canonically and tampering is rejected',async()=>{
  const fixture=await completeGraph();
  const d03Result=reconstructD03(fixture.graph.sources.d03);
  const base=completeInlineEvidence(d05Input(fixture.sources.d04,fixture.sources.d06),{d03Result});
  const inline=appendCoreV2DecisionManifestReference(base,fixture.manifest);
  await assert.doesNotReject(verifyCoreV2CompleteDecisionEvidence({store:fixture.store,
    manifestReference:fixture.manifest.reference,inlineEvidence:inline,reconstructors:reconstructors()}));
  const tampered=structuredClone(inline);
  tampered.measurements.d03.openInterestChangePct+=1;
  await assert.rejects(verifyCoreV2CompleteDecisionEvidence({store:fixture.store,
    manifestReference:fixture.manifest.reference,inlineEvidence:tampered,reconstructors:reconstructors()}),
  {code:'INLINE_SUMMARY_SOURCE_MISMATCH'});
});

test('technical source v3 is strict while historical v2 stays readable and cannot enter a mixed new manifest',()=>{
  const base={version:CURRENT_TECHNICAL_VERSION,analysisAt:ANALYSIS_AT,
    instrument:{canonicalSymbol:'BTCUSDT',instId:'BTC-USDT-SWAP',instrumentType:'SWAP',tickSize:'0.1',
      observedAt:'2026-11-28T23:59:00.000Z',source:'OKX public instruments'},
    ticker:{last:'100.123456789',price:'100.12345679',open24h:'99.5',
      eventAt:'2026-11-28T23:58:59.000Z',observedAt:'2026-11-28T23:59:00.000Z',source:'OKX ticker'},
    interval:'1D',candles:normalizedCandles()};
  assert.equal(validateCoreV2TechnicalSource(base),true);
  const unavailable=structuredClone(base);unavailable.ticker.open24h=null;
  assert.equal(validateCoreV2TechnicalSource(unavailable),true);
  const missing=structuredClone(base);delete missing.ticker.open24h;
  assert.throws(()=>validateCoreV2TechnicalSource(missing),{code:'UNEXPECTED_PROPERTIES'});
  const mismatched=structuredClone(base);mismatched.ticker.price='100.12345678';
  assert.throws(()=>validateCoreV2TechnicalSource(mismatched),{code:'TICKER_PRICE_IDENTITY_MISMATCH'});
  const currentRecord=createCoreV2DecisionSourceRecord(CURRENT_TECHNICAL_VERSION,base);
  const historical=sourceRecords(),trace=buildTrace(historical);
  const historicalTrace=createCoreV2DecisionSourceRecord(CORE_V2_DECISION_TRACE_VERSION,trace.value);
  const references={technical:currentRecord.reference,d03:historical.d03Record.reference,
    d04:historical.d04Record.reference,d05:historical.d05Record.reference,d06:historical.d06Record.reference,
    derivatives:historical.derivatives.reference,trace:historicalTrace.reference};
  assert.throws(()=>createCoreV2DecisionManifest({analysisAt:ANALYSIS_AT,sourceCommit:SOURCE_COMMIT,
    instrument:DECISION_INSTRUMENT,references}),{code:'MANIFEST_REFERENCE_VERSION_MIXED'});
  assert.equal(CURRENT_TRACE_VERSION,'core-v2-decision-trace-v3');
  assert.equal(CURRENT_MANIFEST_VERSION,'core-v2-decision-manifest-v3');
  assert.equal(CURRENT_FORMULA_VERSION,'core-v2-wave6-2a-snapshot-v2');
});
