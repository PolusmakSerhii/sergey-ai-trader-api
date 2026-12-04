import { createHash } from 'node:crypto';
import {
  calculateBOS, calculateCHOCH, calculateEMA, calculateEqualHighLow, calculateFVG,
  calculateImbalance, calculateLevels, calculateLiquiditySweep, calculateMACD, calculateMSS,
  calculateOrderBlocks, calculatePremiumDiscount, calculateRSI, calculateSwingLevels,
  calculateVolumeStats, calculateCoreV2RawTradePlan, applyCoreV2ExecutableGeometry,
  calculateCoreV2Trend, calculateCoreV2PriceChange24h
} from './core-v2-analytics.js';
import {
  calculateAIAssessment, calculateCoreV2MarketEnvironment, calculateCoreV2PolicyARecommendation,
  calculateCoreV2PolicyAScannerOpportunity, calculateMarketBias, calculateProbabilityScore,
  calculateSignalConfidence, calculateSmartMoneyScore, calculateTradeReadiness,
  evaluateCoreV2PolicyAEligibility
} from './core-v2-scoring.js';
import { evaluateCoreV2D03 } from './core-v2-d03.js';
import { evaluateCoreV2D04, recomputeCoreV2D01FromD04 } from './core-v2-d04.js';
import { evaluateCoreV2D05, normalizeCoreV2D05Source, serializeCoreV2D05Source } from './core-v2-d05.js';
import { evaluateCoreV2D06, CORE_V2_D06_STATUS, createCoreV2D06InlineEvidence } from './core-v2-d06.js';
import { measureCoreV2ExactExecutableRR } from './core-v2-exact-rr.js';
import {
  CORE_V2_DECISION_TRACE_VERSION, CORE_V2_DECISION_MANIFEST_VERSION,
  CORE_V2_FORMULA_SNAPSHOT_VERSION, CORE_V2_D03_DECISION_SOURCE_VERSION,
  CORE_V2_D04_DECISION_SOURCE_VERSION, CORE_V2_D06_DECISION_SOURCE_VERSION,
  CORE_V2_DERIVATIVES_SOURCE_VERSION, CORE_V2_TECHNICAL_SOURCE_VERSION,
  appendCoreV2DecisionManifestReference, createCoreV2DecisionManifest,
  createCoreV2DecisionSourceRecord, measureCoreV2DecisionExternalBytes,
  verifyCoreV2CompleteDecisionEvidence, createCoreV2ReconstructionAdapterInputs,
  validateCoreV2TechnicalSource, validateCoreV2DerivativesSource,
  validateCoreV2D03DecisionSource, verifyCoreV2ObservedImplementation,
  CORE_V2_PINNED_SOURCE_COMMIT
} from './core-v2-decision-evidence.js';
import { createCoreV2EvidenceStoreRecord, persistCoreV2Evidence } from './core-v2-evidence-store.js';
import {
  appendCoreV2D03Evidence, appendCoreV2D04Evidence, appendCoreV2D05Evidence,
  appendCoreV2D06Evidence, compactCoreV2Evidence, createCoreV2BirthEvidence,
  measureCoreV2EvidenceBytes
} from './core-v2-evidence.js';

export const CORE_V2_ENGINE_INPUT_VERSION = 'core-v2-engine-input-v2';
export const CORE_V2_ENGINE_RESULT_VERSION = 'core-v2-engine-result-v1';
export const CORE_V2_ENGINE_VERSION = 'core-v2-wave6-2c-engine-v2';

const COMPONENTS = Object.freeze([
  'technicalAnalytics', 'd03Measurement', 'd06Measurement', 'probability', 'confidence',
  'aiAssessment', 'marketBias', 'smartMoney', 'marketEnvironment', 'rawTradePlan',
  'd04ExecutablePlan', 'exactExecutableRR', 'd01Economics', 'tradeReadiness',
  'recommendation', 'scannerOpportunity', 'aPlusEligibility', 'd05Safety'
]);
const FAIL = Object.freeze({
  INPUT:'INVALID_INPUT_CONTRACT', IDENTITY:'INSTRUMENT_SOURCE_IDENTITY_FAILURE',
  TEMPORAL:'TEMPORAL_INCONSISTENCY', SOURCE:'STALE_OR_MISSING_MANDATORY_SOURCE',
  MEASUREMENT:'INVALID_MANDATORY_MEASUREMENT', RAW:'INVALID_RAW_GEOMETRY',
  EXECUTABLE:'INVALID_EXECUTABLE_GEOMETRY', RR:'EXACT_EXECUTABLE_RR_INVALID',
  D05:'D05_SAFETY_FAILURE', EVIDENCE:'INCOMPLETE_EVIDENCE', SIZE:'EVIDENCE_SIZE_LIMIT',
  PERSISTENCE:'EVIDENCE_PERSISTENCE_FAILURE', VERIFICATION:'EVIDENCE_VERIFICATION_FAILURE'
});

function clone(value) { return structuredClone(value); }
function digest(value) { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
function plain(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function iso(value) {
  const parsed = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : null;
}
function decimal(value) {
  if (typeof value === 'string' && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  throw new TypeError('DECIMAL_REQUIRED');
}
const CHECKS=Object.freeze(['mandatorySources','d06','rawGeometry','executableGeometry','exactRR',
  'analyticalAPlus','d05','persistence','verification']);
function checkDiagnostics(primary) {
  const stage={
    [FAIL.INPUT]:0,[FAIL.IDENTITY]:0,[FAIL.TEMPORAL]:0,[FAIL.SOURCE]:0,[FAIL.MEASUREMENT]:1,
    [FAIL.RAW]:2,[FAIL.EXECUTABLE]:3,[FAIL.RR]:4,[FAIL.D05]:6,[FAIL.SIZE]:7,
    [FAIL.PERSISTENCE]:7,[FAIL.VERIFICATION]:8
  }[primary];
  return Object.freeze(Object.fromEntries(CHECKS.map((name,index)=>[name,
    stage===undefined?'NOT_EVALUATED':index<stage?'PASS':index===stage?'FAIL':'NOT_EVALUATED'])));
}
function failure(primary, secondary = [], diagnostics = {}) {
  return Object.freeze({ version:CORE_V2_ENGINE_RESULT_VERSION, engineVersion:CORE_V2_ENGINE_VERSION,
    status:'REJECTED', primaryReason:primary, secondaryReasons:Object.freeze([...secondary]),
    analyticalAPlus:false, executableEligibility:false, d05Eligibility:false,
    evidenceVerified:false, registrationReady:false,
    diagnostics:Object.freeze({...diagnostics,checks:checkDiagnostics(primary)}), evidence:null });
}
function instrumentOf(input) {
  return { canonicalSymbol:input.instrument.canonicalSymbol, instId:input.instrument.instId,
    instrumentType:input.instrument.instrumentType };
}
function validateIdentity(input) {
  const i=input.instrument;
  if (!plain(i) || !/^[A-Z0-9]{1,20}USDT$/.test(i.canonicalSymbol || '') ||
      i.instId !== `${i.canonicalSymbol.slice(0,-4)}-USDT-SWAP` || i.instrumentType !== 'SWAP') return false;
  return input.ticker?.instId===i.instId && input.d05?.instId===i.instId &&
    input.d06?.instId===i.instId && input.d06?.canonicalSymbol===i.canonicalSymbol;
}
function validateInput(input) {
  if (!plain(input) || input.version!==CORE_V2_ENGINE_INPUT_VERSION ||
      input.sourceCommit!==CORE_V2_PINNED_SOURCE_COMMIT || iso(input.analysisAt)===null ||
      !plain(input.instrument) || !plain(input.ticker) || !plain(input.technical) ||
      !plain(input.d05) || !plain(input.d06) || !plain(input.derivatives)) return FAIL.INPUT;
  if (!validateIdentity(input)) return FAIL.IDENTITY;
  if (!Object.hasOwn(input.ticker,'last') || !Object.hasOwn(input.ticker,'open24h') ||
      Number(input.ticker.price)!==Number(Number(input.ticker.last).toFixed(8)) ||
      !Number.isFinite(Number(input.ticker.last)) || Number(input.ticker.last)<=0 ||
      !(input.ticker.open24h===null || typeof input.ticker.open24h==='string')) return FAIL.SOURCE;
  if (!Array.isArray(input.technical.candles) || input.technical.candles.length!==300 ||
      !Array.isArray(input.d05.candles) || input.d05.candles.length<200 ||
      !Array.isArray(input.d06.candles) || input.d06.candles.length!==15) return FAIL.SOURCE;
  const analysis=iso(input.analysisAt), observed=[input.instrument.observedAt,input.ticker.eventAt,
    input.ticker.observedAt,input.d06.observedAt];
  if (observed.some(value=>iso(value)===null || iso(value)>analysis)) return FAIL.TEMPORAL;
  if (analysis-iso(input.ticker.observedAt)>60_000) return FAIL.SOURCE;
  try {
    validateCoreV2TechnicalSource({version:CORE_V2_TECHNICAL_SOURCE_VERSION,analysisAt:input.analysisAt,
      instrument:{...instrumentOf(input),tickSize:decimal(input.instrument.tickSize),
        observedAt:input.instrument.observedAt,source:input.instrument.source},
      ticker:{last:decimal(input.ticker.last),price:decimal(input.ticker.price),
        open24h:input.ticker.open24h===null?null:decimal(input.ticker.open24h),eventAt:input.ticker.eventAt,
        observedAt:input.ticker.observedAt,source:input.ticker.source},
      interval:input.technical.interval,candles:clone(input.technical.candles)});
    validateCoreV2DerivativesSource(input.derivatives);
    if (input.d03) validateCoreV2D03DecisionSource(input.d03);
    let prior=-Infinity;
    for (const candle of input.d05.candles) {
      const timestamp=Date.parse(candle.timestamp);
      if (!Number.isFinite(timestamp)||timestamp<=prior||timestamp>analysis||candle.confirmed!==true||
          !['open','high','low','close'].every(key=>Number.isFinite(Number(candle[key])))) return FAIL.SOURCE;
      prior=timestamp;
    }
  } catch { return FAIL.SOURCE; }
  return null;
}

function technicalFromSource(source) {
  const closes=source.candles.map(c=>Number(c.close));
  const volumes=source.candles.map(c=>Number(c.volume));
  const ohlc=source.candles.map((c,index)=>[index,Number(c.open),Number(c.high),Number(c.low),Number(c.close)]);
  const price=Number(source.ticker.price), ema20=calculateEMA(closes,20), ema50=calculateEMA(closes,50);
  const swings=calculateSwingLevels(closes), bos=calculateBOS(price,swings), choch=calculateCHOCH(bos,ema20,ema50);
  const ema100=calculateEMA(closes,100), ema200=calculateEMA(closes,200);
  const trend=calculateCoreV2Trend(price,ema20,ema50,ema100,ema200);
  return { price,change24h:calculateCoreV2PriceChange24h(source.ticker.last,source.ticker.open24h),
    rsi14:calculateRSI(closes),ema20,ema50,ema100,ema200,trend,
    macd:calculateMACD(closes),levels:calculateLevels(closes),volumeStats:calculateVolumeStats(volumes),
    swingLevels:swings,bos,choch,liquiditySweep:calculateLiquiditySweep(price,swings),fvg:calculateFVG(ohlc),
    orderBlocks:calculateOrderBlocks(ohlc),premiumDiscount:calculatePremiumDiscount(price,swings),
    equalHighLow:calculateEqualHighLow(ohlc),imbalance:calculateImbalance(ohlc),
    mss:calculateMSS(price,swings,bos,choch) };
}
function d03FromSource(source) {
  if (!source || source.status==='UNAVAILABLE' || source.status==='INVALID') return null;
  const first=source.openInterest[0],last=source.openInterest.at(-1), start=Date.parse(first.eventAt)-4*3600_000;
  return evaluateCoreV2D03({openInterestChangePct:(Number(last.value)-Number(first.value))/Number(first.value)*100,
    priceChangePct:(Number(source.price.endPrice)-Number(source.price.startPrice))/Number(source.price.startPrice)*100,
    openInterestSource:'normalized engine input',openInterestSourceKind:first.sourceKind,
    priceSource:'normalized engine input',priceSourceKind:source.price.sourceKind,
    openInterestObservedAt:last.observedAt,priceObservedAt:source.price.observedAt,
    oiWindowStart:new Date(start).toISOString(),oiWindowEnd:last.eventAt,
    priceWindowStart:new Date(start).toISOString(),priceWindowEnd:last.eventAt,
    oiObservations:source.openInterest.map(row=>({windowStart:new Date(Date.parse(row.eventAt)-4*3600_000).toISOString(),windowEnd:row.eventAt})),
    priceCandleStatus:'CLOSED',evaluatedAt:source.analysisAt});
}
function d06Input(input) { return {canonicalSymbol:input.instrument.canonicalSymbol,instId:input.instrument.instId,
  instrumentType:'SWAP',source:input.d05.source,sourceKind:input.d06.sourceKind,
  sourceObservedAt:input.analysisAt,evaluatedAt:input.analysisAt,referencePrice:Number(input.ticker.price),
  candles:input.d06.candles.map(c=>({timestamp:c.openAt,open:Number(c.open),high:Number(c.high),low:Number(c.low),close:Number(c.close),confirmed:true}))}; }
function derivativeContext(source) {
  const rate=source.funding.status==='AVAILABLE'?Number(source.funding.value):null;
  const ratio=source.longShort.status==='AVAILABLE'?Number(source.longShort.value):null;
  const liquidation=source.liquidation.status==='AVAILABLE'?Number(source.liquidation.value):null;
  return { available:[source.funding,source.longShort,source.liquidation].some(x=>x.status==='AVAILABLE'),
    fundingRate:rate===null?null:{rate},longShortRatio:ratio===null?null:{ratio,longAccount:null,shortAccount:null},
    liquidations:liquidation===null?[]:[{exchange:'All',longLiquidation_usd:liquidation,
      shortLiquidation_usd:liquidation}] };
}
function geometry(value,direction) { return {direction,plannedEntry:decimal(value.plannedEntry),entryZoneLow:decimal(value.entryZoneLow),
  entryZoneHigh:decimal(value.entryZoneHigh),stopLoss:decimal(value.initialStopLoss),takeProfit1:decimal(value.takeProfit1),
  takeProfit2:decimal(value.takeProfit2),takeProfit3:decimal(value.takeProfit3)}; }
function component(input,output,availability='AVAILABLE',reasonCode=null) { return {version:'v1',input,output,
  contributions:{},weights:{},thresholds:{},reasons:[],availability:{status:availability,reasonCode}}; }

function sourceRecords(input, state) {
  const instrument=instrumentOf(input), technicalValue={version:CORE_V2_TECHNICAL_SOURCE_VERSION,
    analysisAt:input.analysisAt,instrument:{...instrument,tickSize:decimal(input.instrument.tickSize),
      observedAt:input.instrument.observedAt,source:input.instrument.source},
    ticker:{last:decimal(input.ticker.last),price:decimal(input.ticker.price),
      open24h:input.ticker.open24h===null?null:decimal(input.ticker.open24h),eventAt:input.ticker.eventAt,
      observedAt:input.ticker.observedAt,source:input.ticker.source},
    interval:input.technical.interval,candles:clone(input.technical.candles)};
  const technical=createCoreV2DecisionSourceRecord(CORE_V2_TECHNICAL_SOURCE_VERSION,technicalValue);
  const d03Value=input.d03?clone(input.d03):{version:CORE_V2_D03_DECISION_SOURCE_VERSION,analysisAt:input.analysisAt,
    instrument,status:'UNAVAILABLE',measurementDigest:'0'.repeat(64),price:null,openInterest:[]};
  const d03=createCoreV2DecisionSourceRecord(CORE_V2_D03_DECISION_SOURCE_VERSION,d03Value);
  const raw=geometry(state.raw,state.raw.direction), executable=geometry(state.d04.executableGeometry,state.raw.direction);
  const d04Value={version:CORE_V2_D04_DECISION_SOURCE_VERSION,analysisAt:input.analysisAt,
    instrument:{...instrument,tickSize:state.d04.tickSize,observedAt:state.d04.instrumentRecordObservedAt,source:input.instrument.source},
    rawGeometry:raw,executableGeometry:executable,geometryDigest:state.d04.geometryDigest};
  const d04=createCoreV2DecisionSourceRecord(CORE_V2_D04_DECISION_SOURCE_VERSION,d04Value);
  const d06Value={version:CORE_V2_D06_DECISION_SOURCE_VERSION,analysisAt:input.analysisAt,instrument,status:state.d06.status,
    sourceDigest:state.d06.sourceDigest,sourceKind:input.d06.sourceKind,candles:clone(input.d06.candles)};
  const d06=createCoreV2DecisionSourceRecord(CORE_V2_D06_DECISION_SOURCE_VERSION,d06Value);
  const derivatives=createCoreV2DecisionSourceRecord(CORE_V2_DERIVATIVES_SOURCE_VERSION,clone(input.derivatives));
  const d05Serialized=serializeCoreV2D05Source(state.d05Input);
  const d05=createCoreV2EvidenceStoreRecord({schemaVersion:'core-v2-d05-source-v1',serializedPayload:d05Serialized});
  return {technical,d03,d04,d05,d06,derivatives,values:{technical:technicalValue,d03:d03Value,d04:d04Value,d06:d06Value}};
}

function implementationVersionsMatch(approval) {
  const v=approval?.versions;
  return v?.engineVersion===CORE_V2_ENGINE_VERSION && v.engineInputVersion===CORE_V2_ENGINE_INPUT_VERSION &&
    v.engineResultVersion===CORE_V2_ENGINE_RESULT_VERSION &&
    v.technicalSourceVersion===CORE_V2_TECHNICAL_SOURCE_VERSION &&
    v.traceVersion===CORE_V2_DECISION_TRACE_VERSION && v.manifestVersion===CORE_V2_DECISION_MANIFEST_VERSION &&
    v.formulaSnapshotVersion===CORE_V2_FORMULA_SNAPSHOT_VERSION;
}

export function createCoreV2EngineReconstructors() {
  const recompute=sources=>{
    const adapters=createCoreV2ReconstructionAdapterInputs(sources);
    const technical=technicalFromSource(sources.technical);
    const capturedChange24h=sources.trace.components.probability.input.change24h??null;
    if(!Object.is(capturedChange24h,technical.change24h)) {
      throw Object.assign(new Error('TRACE_PRICE_CHANGE_MISMATCH'),{code:'TRACE_PRICE_CHANGE_MISMATCH'});
    }
    const d03=d03FromSource(sources.d03);
    const d06=evaluateCoreV2D06(adapters.d06);
    const scoreData={...technical,coinGlass:derivativeContext(sources.derivatives)};
    const probabilityBase=calculateProbabilityScore(scoreData);
    const confidence=calculateSignalConfidence(scoreData,probabilityBase);
    const probability={...probabilityBase,version:'3.1',confidence};
    const ai=calculateAIAssessment(probabilityBase,confidence);
    const bias=calculateMarketBias(probability);
    const smart=calculateSmartMoneyScore(scoreData);
    const rawData={...scoreData,probability,smartMoney:smart};
    const raw=calculateCoreV2RawTradePlan(technical.price,rawData,d06);
    const d04=evaluateCoreV2D04({...adapters.d04,geometry:Object.fromEntries(
      Object.entries(adapters.d04.geometry).map(([key,value])=>[key,Number(value)]))});
    const applied=applyCoreV2ExecutableGeometry({rawPlan:raw,canonicalSymbol:adapters.d04.canonicalSymbol,
      instId:adapters.d04.instId,instrumentRecord:adapters.d04.instrumentRecord,
      instrumentRecordObservedAt:adapters.d04.instrumentRecordObservedAt,
      evaluatedAt:adapters.d04.evaluatedAt,metadataSource:adapters.d04.metadataSource});
    const executable=applied.executablePlan;
    const exact=measureCoreV2ExactExecutableRR({d04,direction:raw.direction,target:'takeProfit2'});
    const d01=recomputeCoreV2D01FromD04(raw.direction,d04.executableGeometry);
    const environmentInput={...scoreData,price:technical.price,probability};
    const environment=calculateCoreV2MarketEnvironment(environmentInput,d06);
    const readinessInput={marketEnvironment:environment,probability,marketBias:bias};
    const readiness=calculateTradeReadiness(readinessInput);
    const recommendationInput={probability,smartMoney:smart,tradePlan:executable,trend:technical.trend,
      macd:technical.macd,premiumDiscount:technical.premiumDiscount};
    const recommendation=calculateCoreV2PolicyARecommendation(recommendationInput,executable,d04);
    const scannerInput={score:probability.score,confidence:confidence.score,tradeReadiness:readiness,
      marketEnvironmentScore:environment.score,smartMoneyScore:smart.score,direction:raw.direction,
      tradeAllowed:true,probabilities:probability.probabilities,action:recommendation.action};
    const scanner=calculateCoreV2PolicyAScannerOpportunity(scannerInput,executable,d04);
    const signal={...scannerInput,opportunityScore:scanner.score,tradePlan:executable,
      marketEnvironment:environment,probability,smartMoney:smart,action:recommendation.action};
    const aPlus=evaluateCoreV2PolicyAEligibility(signal,executable,d04);
    const d05=evaluateCoreV2D05(adapters.d05);
    return {technical,d03,d06,probability,confidence,ai,bias,smart,environment,raw,d04,exact,d01,
      readiness,recommendation,scanner,aPlus,d05};
  };
  const pick=key=>Object.freeze((_input,sources)=>recompute(sources)[key]);
  return Object.freeze({technicalAnalytics:pick('technical'),d03Measurement:pick('d03'),
    d06Measurement:pick('d06'),probability:pick('probability'),confidence:pick('confidence'),
    aiAssessment:pick('ai'),marketBias:pick('bias'),smartMoney:pick('smart'),
    marketEnvironment:pick('environment'),rawTradePlan:pick('raw'),d04ExecutablePlan:pick('d04'),
    exactExecutableRR:pick('exact'),d01Economics:pick('d01'),tradeReadiness:pick('readiness'),
    recommendation:pick('recommendation'),scannerOpportunity:pick('scanner'),
    aPlusEligibility:pick('aPlus'),d05Safety:pick('d05')});
}

function traceAndReconstructors(input,state,records,implementationApproval) {
  const specs={
    technicalAnalytics:{input:{sourceRole:'technical'},output:state.technical},
    d03Measurement:{input:{sourceRole:'d03'},output:state.d03},
    d06Measurement:{input:{sourceRole:'d06'},output:state.d06},
    probability:{input:state.scoreData,output:state.probability},
    confidence:{input:{data:state.scoreData,probability:state.probabilityBase},output:state.confidence},
    aiAssessment:{input:{probability:state.probabilityBase,confidence:state.confidence},output:state.ai},
    marketBias:{input:{probability:state.probability},output:state.bias},smartMoney:{input:state.scoreData,output:state.smart},
    marketEnvironment:{input:{data:state.environmentInput},output:state.environment},
    rawTradePlan:{input:{price:state.technical.price,data:state.rawData},output:state.raw},
    d04ExecutablePlan:{input:state.d04Input,output:state.d04},
    exactExecutableRR:{input:{direction:state.raw.direction,target:'takeProfit2'},output:state.exact},
    d01Economics:{input:{direction:state.raw.direction,geometry:state.d04.executableGeometry},output:state.d01},
    tradeReadiness:{input:state.readinessInput,output:state.readiness},
    recommendation:{input:state.recommendationInput,output:state.recommendation},
    scannerOpportunity:{input:state.scannerInput,output:state.scanner},
    aPlusEligibility:{input:state.aPlusInput,output:state.aPlus},
    d05Safety:{input:{sourceRole:'d05'},output:state.d05}
  };
  const d03Availability=input.d03?.status==='INVALID'?'INVALID':state.d03?'AVAILABLE':'UNAVAILABLE';
  const components=Object.fromEntries(COMPONENTS.map(name=>[name,component(specs[name].input,specs[name].output,
    name==='d03Measurement'?d03Availability:'AVAILABLE',name==='d03Measurement'&&!state.d03?
      (d03Availability==='INVALID'?'D03_INVALID':'D03_UNAVAILABLE'):null)]));
  const e=state.exact,g=state.d04.executableGeometry,mid=(Number(g.entryZoneLow)+Number(g.entryZoneHigh))/2;
  const traceValue={version:CORE_V2_DECISION_TRACE_VERSION,analysisAt:input.analysisAt,instrument:instrumentOf(input),
    strategyVersion:'core-v2-entry-v1',formulaSnapshotVersion:CORE_V2_FORMULA_SNAPSHOT_VERSION,
    rrPolicyVersion:'core-v2-rr-policy-a-v1',exactRrContractVersion:'core-v2-exact-executable-rr-v1',
    exitPolicyVersion:'tp1-50-reanalyse-v1',sourceCommit:input.sourceCommit,
    implementationIdentity:implementationApproval.identity,sourceHashes:{...implementationApproval.fileHashes},
    sourceDigests:{technical:records.technical.reference.digest,d03:records.d03.reference.digest,
      d04:records.d04.reference.digest,d05:records.d05.reference.digest,d06:records.d06.reference.digest,
      derivatives:records.derivatives.reference.digest},components,
    rr:{planned:String(state.executable.riskReward),exactNumerator:e.exactRiskReward.numerator,
      exactDenominator:e.exactRiskReward.denominator,riskTicks:e.riskTicks,rewardTicks:e.rewardTicks,
      target:'takeProfit2',minimum:'1.5',minimumSatisfied:state.executable.validTrade,
      nominalScoringSource:'PLANNED_RR',geometryDigest:state.d04.geometryDigest,tickSize:state.d04.tickSize},
    entryBases:{rawPlannedEntry:String(state.raw.plannedEntry),d04PlannedEntry:g.plannedEntry,zoneMidpoint:String(mid),
      bestZoneEdge:state.raw.direction==='Long'?g.entryZoneLow:g.entryZoneHigh,
      worstZoneEdge:state.raw.direction==='Long'?g.entryZoneHigh:g.entryZoneLow},economics:state.d01,
    finalDecision:{rawValid:state.raw.validTrade,executableValid:state.executable.validTrade,
      analyticalAPlus:state.aPlus.confirmedAPlus,d05Eligible:state.d05.eligible,registrationReady:false}};
  const reconstructors=createCoreV2EngineReconstructors();
  return {traceValue,reconstructors};
}

function inlineEvidence(input,state) {
  const t=input.technical.candles,d=input.d05.candles;
  let evidence=compactCoreV2Evidence(createCoreV2BirthEvidence({canonicalSymbol:input.instrument.canonicalSymbol,
    marketSymbol:input.instrument.canonicalSymbol,instId:input.instrument.instId,instrumentType:'SWAP',
    direction:state.raw.direction,originAt:input.analysisAt,analysisAt:input.analysisAt,analysisPrice:state.technical.price,
    priceSource:input.ticker.source,priceObservedAt:input.ticker.observedAt,candleSource:input.d05.source,
    candleFirstOpenAt:t[0].openAt,candleLastConfirmedCloseAt:t.at(-1).closeAt,
    instrumentSource:input.instrument.source,instrumentRecordObservedAt:input.instrument.observedAt,
    atr:state.d06.atr14,tickSize:Number(input.instrument.tickSize),plan:{plannedEntry:state.raw.plannedEntry,
      entryZone:{low:state.raw.entryZoneLow,high:state.raw.entryZoneHigh},initialStopLoss:state.raw.initialStopLoss,
      takeProfit1:state.raw.takeProfit1,takeProfit2:state.raw.takeProfit2,takeProfit3:state.raw.takeProfit3}}));
  if (state.d03) evidence=appendCoreV2D03Evidence(evidence,state.d03);
  evidence=appendCoreV2D06Evidence(evidence,d06Input(input));
  const authoritative=clone(evidence); authoritative.measurements.atr=createCoreV2D06InlineEvidence(state.d06);
  authoritative.measurementVersions.atrVersion={status:state.d06.status,version:state.d06.version,reasonCode:state.d06.reasonCode};
  const d04EvidenceInput={canonicalSymbol:input.instrument.canonicalSymbol,instId:input.instrument.instId,
    instrumentType:'SWAP',direction:state.raw.direction,metadataSource:input.instrument.source,
    instrumentRecordObservedAt:input.instrument.observedAt,evaluatedAt:input.analysisAt,
    instrumentRecord:{instId:input.instrument.instId,instType:'SWAP',tickSz:input.instrument.tickSize,state:input.instrument.state},
    geometry:{plannedEntry:state.raw.plannedEntry,entryZoneLow:state.raw.entryZoneLow,entryZoneHigh:state.raw.entryZoneHigh,
      initialStopLoss:state.raw.initialStopLoss,takeProfit1:state.raw.takeProfit1,takeProfit2:state.raw.takeProfit2,
      takeProfit3:state.raw.takeProfit3}};
  evidence=appendCoreV2D04Evidence(authoritative,d04EvidenceInput);
  evidence=appendCoreV2D05Evidence(evidence,state.d05Input);
  return evidence;
}

export async function executeCoreV2Engine(originalInput,{store,implementationApproval,observedFileHashes}={}) {
  const input=clone(originalInput); const invalid=validateInput(input);
  if (invalid) return failure(invalid);
  const d06=evaluateCoreV2D06(d06Input(input));
  if (d06.status!==CORE_V2_D06_STATUS.AVAILABLE) return failure(FAIL.MEASUREMENT,d06.reasonCodes,{d06});
  let technical,d03;
  try { technical=technicalFromSource({...input.technical,ticker:input.ticker}); d03=d03FromSource(input.d03); }
  catch (error) { return failure(FAIL.INPUT,[error.code||error.message]); }
  const scoreData={...technical,coinGlass:derivativeContext(input.derivatives)};
  const probabilityBase=calculateProbabilityScore(scoreData),confidence=calculateSignalConfidence(scoreData,probabilityBase);
  const probability={...probabilityBase,version:'3.1',confidence};
  const ai=calculateAIAssessment(probabilityBase,confidence),bias=calculateMarketBias(probability);
  const smart=calculateSmartMoneyScore(scoreData),rawData={...scoreData,probability,smartMoney:smart};
  const raw=calculateCoreV2RawTradePlan(technical.price,rawData,d06);
  if (!raw || raw.direction==='Wait') return Object.freeze({...failure(FAIL.RAW,[],{technical,d03,d06,raw}),status:'NOT_A_PLUS',primaryReason:null});
  const d04Input={canonicalSymbol:input.instrument.canonicalSymbol,instId:input.instrument.instId,
    instrumentRecord:{instId:input.instrument.instId,instType:'SWAP',tickSz:input.instrument.tickSize,state:input.instrument.state},
    instrumentRecordObservedAt:input.instrument.observedAt,evaluatedAt:input.analysisAt,
    metadataSource:input.instrument.source,rawPlan:raw};
  const executableResult=applyCoreV2ExecutableGeometry(d04Input);
  if (!executableResult?.executablePlan) return failure(FAIL.EXECUTABLE,[],{d04:executableResult?.d04});
  const {d04,executablePlan:executable}=executableResult;
  if (!executable.validTrade) return failure(FAIL.RR,[executable.rejectionReason],{raw,d04,executable});
  const exact=measureCoreV2ExactExecutableRR({d04,direction:raw.direction,target:'takeProfit2'});
  const d01=recomputeCoreV2D01FromD04(raw.direction,d04.executableGeometry);
  const environmentInput={...scoreData,price:technical.price,probability};
  const environment=calculateCoreV2MarketEnvironment(environmentInput,d06),readinessInput={marketEnvironment:environment,probability,marketBias:bias};
  const readiness=calculateTradeReadiness(readinessInput);
  const recommendationInput={probability,smartMoney:smart,tradePlan:executable,trend:technical.trend,macd:technical.macd,premiumDiscount:technical.premiumDiscount};
  const recommendation=calculateCoreV2PolicyARecommendation(recommendationInput,executable,d04);
  const scannerInput={score:probability.score,confidence:confidence.score,tradeReadiness:readiness,
    marketEnvironmentScore:environment.score,smartMoneyScore:smart.score,direction:raw.direction,
    tradeAllowed:true,probabilities:probability.probabilities,action:recommendation.action};
  const scanner=calculateCoreV2PolicyAScannerOpportunity(scannerInput,executable,d04);
  const signal={...scannerInput,opportunityScore:scanner.score,tradePlan:executable,marketEnvironment:environment,
    probability,smartMoney:smart,action:recommendation.action};
  const aPlusInput={signal,executablePlan:executable,d04};
  const aPlus=evaluateCoreV2PolicyAEligibility(signal,executable,d04);
  if (!aPlus.confirmedAPlus) return Object.freeze({...failure(null,[],{technical,d03,d06,probability,confidence,ai,bias,smart,
    environment,raw,d04,executable,exact,d01,readiness,recommendation,scanner,aPlus}),status:'NOT_A_PLUS'});
  const d05Input={canonicalSymbol:input.instrument.canonicalSymbol,instId:input.instrument.instId,instrumentType:'SWAP',
    analysisAt:input.analysisAt,analysisPrice:technical.price,metadataSource:input.instrument.source,
    instrumentRecordObservedAt:input.instrument.observedAt,instrumentRecord:{instId:input.instrument.instId,
      instType:'SWAP',tickSz:input.instrument.tickSize,state:input.instrument.state},
    ticker:{instId:input.instrument.instId,timestamp:input.ticker.observedAt},candleInstId:input.d05.instId,
    candleInterval:input.d05.interval,candleSource:input.d05.source,candles:clone(input.d05.candles),d04,d06,
    d06Source:{...instrumentOf(input),sourceDigest:d06.sourceDigest},d03:d03??{status:'UNAVAILABLE'}};
  const d05=evaluateCoreV2D05(d05Input);
  if (!d05.eligible) return failure(FAIL.D05,d05.reasonCodes,{analyticalAPlus:true,d05});
  if (!store) return failure(FAIL.PERSISTENCE,['STORE_REQUIRED'],{analyticalAPlus:true,d05});
  try {
    if(!implementationVersionsMatch(implementationApproval)) throw Object.assign(new Error('IMPLEMENTATION_VERSION_MISMATCH'),
      {code:'IMPLEMENTATION_VERSION_MISMATCH'});
    verifyCoreV2ObservedImplementation({approval:implementationApproval,observedFileHashes});
  }
  catch(error) { return failure(FAIL.VERIFICATION,[error.code||error.message],{analyticalAPlus:true,d05}); }
  const state={technical,d03,d06,scoreData,probabilityBase,probability,confidence,ai,bias,smart,rawData,raw,d04Input,d04,
    executable,exact,d01,environmentInput,environment,readinessInput,readiness,recommendationInput,recommendation,
    scannerInput,scanner,aPlusInput,aPlus,d05Input,d05};
  let records,manifest,inline,verification,bytes,persisted=[];
  try {
    records=sourceRecords(input,state); const built=traceAndReconstructors(input,state,records,implementationApproval);
    const trace=createCoreV2DecisionSourceRecord(CORE_V2_DECISION_TRACE_VERSION,built.traceValue);
    const references={technical:records.technical.reference,d03:records.d03.reference,d04:records.d04.reference,
      d05:records.d05.reference,d06:records.d06.reference,derivatives:records.derivatives.reference,trace:trace.reference};
    manifest=createCoreV2DecisionManifest({analysisAt:input.analysisAt,sourceCommit:input.sourceCommit,instrument:instrumentOf(input),references});
    const all=[records.technical,records.d03,records.d04,records.d05,records.d06,records.derivatives,trace,manifest];
    bytes=measureCoreV2DecisionExternalBytes(all); inline=appendCoreV2DecisionManifestReference(inlineEvidence(input,state),manifest);
    for (const record of all) { const result=await persistCoreV2Evidence({store,record}); persisted.push({reference:record.reference,created:result.created}); }
    verification=await verifyCoreV2CompleteDecisionEvidence({store,manifestReference:manifest.reference,
      inlineEvidence:inline,implementationApprovals:[{...implementationApproval,reconstructors:built.reconstructors}]});
  } catch (error) {
    const errorCode=String(error.code||'');
    const size=errorCode.includes('SIZE')||errorCode.includes('TOO_LARGE');
    const verify=String(error.code||'').includes('VERIFY')||String(error.code||'').includes('MISMATCH');
    return failure(size?FAIL.SIZE:verify?FAIL.VERIFICATION:FAIL.PERSISTENCE,[error.code||error.message],
      {analyticalAPlus:true,d05,persisted:Object.freeze(persisted),partialPersistence:persisted.length>0,errorDetails:error.details??null});
  }
  return Object.freeze({version:CORE_V2_ENGINE_RESULT_VERSION,engineVersion:CORE_V2_ENGINE_VERSION,status:'READY',
    primaryReason:null,secondaryReasons:Object.freeze([]),analyticalAPlus:true,executableEligibility:true,
    d05Eligibility:true,evidenceVerified:verification.verified===true,registrationReady:verification.verified===true,
    diagnostics:Object.freeze({d03Status:input.d03?.status??d03?.status??'UNAVAILABLE',inlineBytes:measureCoreV2EvidenceBytes(inline),
      externalBytes:bytes,persisted:Object.freeze(persisted)}),evidence:Object.freeze({manifestReference:manifest.reference,inline})});
}
