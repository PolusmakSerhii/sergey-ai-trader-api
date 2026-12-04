import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import {
  calculateRSI, calculateEMA, calculateMACD, calculateLevels, calculateVolumeStats,
  calculateSwingLevels, calculateFVG, calculateOrderBlocks, calculatePremiumDiscount,
  calculateEqualHighLow, calculateImbalance, calculateCoreV2RawTradePlan,
  applyCoreV2ExecutableGeometry, coreV2RiskRewardAtLeast, calculateCoreV2Trend,
  calculateCoreV2PriceChange24h,
  CORE_V2_RR_POLICY_VERSION, CORE_V2_PLANNED_RR_CONTRACT_VERSION
} from '../lib/core-v2-analytics.js';
import {
  calculateProbabilityScore, calculateSignalConfidence, calculateAIAssessment,
  calculateMarketBias, calculateSmartMoneyScore, calculateMarketEnvironment,
  calculateCoreV2MarketEnvironment, calculateTradeReadiness, calculateRecommendation,
  calculateScannerOpportunity, isConfirmedAPlusTrade, coreV2UnavailableDerivativesSignal,
  calculateCoreV2PolicyARecommendation, calculateCoreV2PolicyAScannerOpportunity,
  isCoreV2PolicyAConfirmedAPlus, evaluateCoreV2PolicyAEligibility
} from '../lib/core-v2-scoring.js';
import { evaluateCoreV2D06, CORE_V2_D06_CONTRACT_VERSION } from '../lib/core-v2-d06.js';
import {
  CORE_V2_FORMULA_PROVENANCE, CORE_V2_RAW_GEOMETRY_TRANSFORMATIONS,
  CORE_V2_RR_POLICY_A_TRANSFORMATIONS, CORE_V2_TREND_TRANSFORMATIONS,
  CORE_V2_PRICE_CHANGE_TRANSFORMATIONS,
  CORE_V2_TRANSFORMED_FUNCTION_HASHES,
  verifyCoreV2FormulaProvenance
} from '../lib/core-v2-formula-provenance.js';

const marketUrl = new URL('../api/market.js', import.meta.url);
const analyticsUrl = new URL('../lib/core-v2-analytics.js', import.meta.url);
const scoringUrl = new URL('../lib/core-v2-scoring.js', import.meta.url);
const exactRrUrl = new URL('../lib/core-v2-exact-rr.js', import.meta.url);

function extractFunction(source, name, exported = false) {
  const prefix = exported ? `export function ${name}` : `function ${name}`;
  const marker = source.indexOf(prefix);
  assert.notEqual(marker, -1, `missing ${name}`);
  const start = marker + (exported ? 'export '.length : 0);
  const brace = source.indexOf('{', start);
  let depth = 0, state = 'code';
  for (let index = brace; index < source.length; index += 1) {
    const char = source[index], next = source[index + 1];
    if (state === 'code') {
      if (char === '"' || char === "'") state = char;
      else if (char === '`') state = '`';
      else if (char === '/' && next === '/') { state = 'line'; index += 1; }
      else if (char === '/' && next === '*') { state = 'block'; index += 1; }
      else if (char === '{') depth += 1;
      else if (char === '}' && --depth === 0) return source.slice(start, index + 1);
    } else if (state === 'line') { if (char === '\n') state = 'code'; }
    else if (state === 'block') { if (char === '*' && next === '/') { state = 'code'; index += 1; } }
    else if (state === '`') { if (char === '\\') index += 1; else if (char === '`') state = 'code'; }
    else { if (char === '\\') index += 1; else if (char === state) state = 'code'; }
  }
  throw new Error(`unterminated ${name}`);
}

async function sources() {
  const [market, analytics, scoring, exactRr] = await Promise.all([
    readFile(marketUrl, 'utf8'), readFile(analyticsUrl, 'utf8'), readFile(scoringUrl, 'utf8'),
    readFile(exactRrUrl, 'utf8')
  ]);
  const original = {}, snapshot = {};
  for (const item of CORE_V2_FORMULA_PROVENANCE.functions) {
    original[item.name] = extractFunction(market, item.name);
    snapshot[item.name] = extractFunction(
      item.name in CORE_V2_TRANSFORMED_FUNCTION_HASHES && analytics.includes(`export function ${item.name}`)
        ? analytics : scoring, item.name, true);
  }
  for (const item of CORE_V2_FORMULA_PROVENANCE.oracleDependencies) {
    original[item.name] = extractFunction(market, item.name);
  }
  const raw = CORE_V2_FORMULA_PROVENANCE.rawGeometry;
  original[raw.source.name] = extractFunction(market, raw.source.name);
  snapshot[raw.transformed.name] = extractFunction(analytics, raw.transformed.name, true);
  const trend=CORE_V2_FORMULA_PROVENANCE.trend;
  const extractedSourceBlocks={
    [trend.source.name]:market.split('\n').slice(trend.source.startLine-1,trend.source.endLine).join('\n')
  };
  for(const source of CORE_V2_FORMULA_PROVENANCE.priceChange24h.source) {
    extractedSourceBlocks[source.name]=market.split('\n').slice(source.startLine-1,source.endLine).join('\n');
  }
  snapshot[trend.transformed.name]=extractFunction(analytics,trend.transformed.name,true);
  snapshot[CORE_V2_FORMULA_PROVENANCE.priceChange24h.transformed.name]=
    extractFunction(analytics,CORE_V2_FORMULA_PROVENANCE.priceChange24h.transformed.name,true);
  const policyFunctions={};
  for(const name of Object.keys(CORE_V2_FORMULA_PROVENANCE.rrPolicy.adapters)) {
    const body=analytics.includes(`export function ${name}`)?analytics:
      scoring.includes(`export function ${name}`)?scoring:exactRr;
    policyFunctions[name]=extractFunction(body,name,true);
  }
  const policySourceTexts={'lib/core-v2-analytics.js':analytics,'lib/core-v2-scoring.js':scoring,
    'lib/core-v2-exact-rr.js':exactRr};
  return { market, original, extractedSourceBlocks, snapshot, policyFunctions, policySourceTexts };
}

function oracle(sourceBodies, names) {
  const context = {};
  vm.createContext(context);
  vm.runInContext(`${names.map(name => sourceBodies[name]).join('\n')}\nthis.out={${names.join(',')}}`, context,
    { timeout: 1000 });
  return context.out;
}

function d06(atrGap = false) {
  const start = Date.parse('2026-11-01T00:00:00.000Z');
  const candles = Array.from({ length: 15 }, (_, index) => {
    const base = 100 + index;
    return { timestamp:new Date(start + index * 86400000).toISOString(), open:base,
      high:base + 2, low:base - 2, close:base + 1, confirmed:true };
  });
  if (atrGap) { candles[8].open += 10; candles[8].high += 10; candles[8].low += 10; candles[8].close += 10; }
  return evaluateCoreV2D06({ canonicalSymbol:'BTCUSDT', instId:'BTC-USDT-SWAP', instrumentType:'SWAP',
    source:'OKX public candles', sourceKind:'OKX_SWAP_CONFIRMED_DAILY_CANDLES',
    sourceObservedAt:'2026-11-16T01:00:00.000Z', evaluatedAt:'2026-11-16T02:00:00.000Z',
    referencePrice:115, candles });
}

const d06Measurement = atr14 => ({
  version: CORE_V2_D06_CONTRACT_VERSION,
  status: 'AVAILABLE',
  atr14
});

function executableGeometry(rawPlan, tickSz = '0.1') {
  return applyCoreV2ExecutableGeometry({ rawPlan, canonicalSymbol:'BTCUSDT', instId:'BTC-USDT-SWAP',
    instrumentRecord:{instId:'BTC-USDT-SWAP',instType:'SWAP',state:'live',tickSz},
    instrumentRecordObservedAt:'2026-11-16T01:00:00.000Z',
    evaluatedAt:'2026-11-16T02:00:00.000Z' });
}

function policyCase(direction, entry, atr14, tickSz) {
  const probability=direction==='Long'
    ? {longScore:90,shortScore:10,scoreDifference:80,probabilities:{bullish:90,bearish:5,neutral:5},
      confidence:{score:90},warnings:[],reasons:['Bullish: policy test']}
    : {longScore:10,shortScore:90,scoreDifference:80,probabilities:{bullish:5,bearish:90,neutral:5},
      confidence:{score:90},warnings:[],reasons:['Bearish: policy test']};
  const raw=calculateCoreV2RawTradePlan(entry,{probability,smartMoney:{rating:'Neutral',score:50},levels:{}},
    d06Measurement(atr14));
  return {raw,probability,result:executableGeometry(raw,tickSz)};
}

function policySignal(direction) {
  return {direction,action:direction==='Long'?'Strong Buy':'Strong Sell',opportunityScore:90,confidence:90,
    tradeAllowed:true,tradeReadiness:{ready:true,score:90,status:'Ready'},marketEnvironmentScore:90,
    smartMoneyScore:90,probabilities:{neutral:5}};
}

const baseScoreInput = () => ({ price:100, trend:'Strong Bullish', rsi14:55,
  macd:{macd:1,signal:.5,histogram:.5}, premiumDiscount:{zone:'Discount'}, bos:'Bullish BOS',
  choch:'Bullish CHOCH', mss:'Bullish MSS', liquiditySweep:'Below Low Liquidity', fvg:[], orderBlocks:[],
  equalHighLow:{equalHighs:[],equalLows:[]}, imbalance:{type:'Bullish Imbalance'}, change24h:2,
  volumeStats:{current:150, sma20:100, ratio:1.5, spike:true}, coinGlass:{available:true} });

const plain = value => JSON.parse(JSON.stringify(value));

test('approved commit, market hash and every source/transformed function hash verify', async () => {
  const data = await sources();
  const repository = new URL('..', import.meta.url);
  const currentHead = execFileSync('git', ['rev-parse','HEAD'], { cwd:repository }).toString().trim();
  assert.doesNotThrow(() => execFileSync('git', ['merge-base','--is-ancestor',
    CORE_V2_FORMULA_PROVENANCE.sourceCommit,currentHead], { cwd:repository }));
  const pinnedMarket = execFileSync('git', ['show',
    `${CORE_V2_FORMULA_PROVENANCE.sourceCommit}:${CORE_V2_FORMULA_PROVENANCE.sourcePath}`],
  { cwd:repository }).toString();
  assert.equal(createHash('sha256').update(pinnedMarket).digest('hex'),
    CORE_V2_FORMULA_PROVENANCE.sourceFileSha256);
  assert.equal(data.market, pinnedMarket);
  assert.equal(verifyCoreV2FormulaProvenance({ sourceCommit:CORE_V2_FORMULA_PROVENANCE.sourceCommit,
    sourceText:data.market, extractedFunctions:data.original, extractedSourceBlocks:data.extractedSourceBlocks,
    snapshotFunctions:data.snapshot,
    policyFunctions:data.policyFunctions,policySourceTexts:data.policySourceTexts }), true);
  assert.notEqual(currentHead, CORE_V2_FORMULA_PROVENANCE.sourceCommit,
    'descendant HEAD must not replace the pinned formula source commit');
});

test('trade-plan and formatter hashes use exact LF lines without a trailing newline', async () => {
  const { market } = await sources();
  const lines = market.split('\n');
  for (const item of [CORE_V2_FORMULA_PROVENANCE.rawGeometry.source,
    ...CORE_V2_FORMULA_PROVENANCE.oracleDependencies]) {
    const exactLines = lines.slice(item.startLine - 1, item.endLine).join('\n');
    assert.equal(exactLines.endsWith('\n'), false);
    assert.equal(createHash('sha256').update(exactLines, 'utf8').digest('hex'), item.sourceSha256);
  }
  assert.deepEqual(CORE_V2_FORMULA_PROVENANCE.rawGeometry.transformed.transformations,
    [...CORE_V2_RAW_GEOMETRY_TRANSFORMATIONS]);
  assert.deepEqual(CORE_V2_FORMULA_PROVENANCE.rrPolicy.transformations,
    [...CORE_V2_RR_POLICY_A_TRANSFORMATIONS]);
  assert.deepEqual(CORE_V2_FORMULA_PROVENANCE.trend.transformed.transformations,
    [...CORE_V2_TREND_TRANSFORMATIONS]);
  assert.deepEqual(CORE_V2_FORMULA_PROVENANCE.priceChange24h.transformed.transformations,
    [...CORE_V2_PRICE_CHANGE_TRANSFORMATIONS]);
});

test('unauthorized source and transformed divergence use SOURCE_FORMULA_DIVERGED', async () => {
  const data = await sources();
  const base={sourceCommit:CORE_V2_FORMULA_PROVENANCE.sourceCommit,sourceText:data.market,
    extractedFunctions:data.original,extractedSourceBlocks:data.extractedSourceBlocks,
    snapshotFunctions:data.snapshot,
    policyFunctions:data.policyFunctions,policySourceTexts:data.policySourceTexts};
  for (const mutation of [
    { sourceText:data.market + ' ', extractedFunctions:data.original, snapshotFunctions:data.snapshot },
    { sourceText:data.market, extractedFunctions:{...data.original,calculateRSI:data.original.calculateRSI+' '}, snapshotFunctions:data.snapshot },
    { sourceText:data.market, extractedFunctions:{...data.original,calculateTradePlan:data.original.calculateTradePlan+' '}, snapshotFunctions:data.snapshot },
    { sourceText:data.market, extractedFunctions:{...data.original,formatMarketPrice:data.original.formatMarketPrice+' '}, snapshotFunctions:data.snapshot },
    { sourceText:data.market, extractedFunctions:data.original, snapshotFunctions:{...data.snapshot,calculateEMA:data.snapshot.calculateEMA+' '} },
    { extractedSourceBlocks:{...data.extractedSourceBlocks,
      inlineTrendClassification:data.extractedSourceBlocks.inlineTrendClassification+' '} },
    { snapshotFunctions:{...data.snapshot,calculateCoreV2Trend:data.snapshot.calculateCoreV2Trend+' '} },
    { extractedSourceBlocks:{...data.extractedSourceBlocks,
      tickerPriceAndChangeRounding:data.extractedSourceBlocks.tickerPriceAndChangeRounding+' '} },
    { snapshotFunctions:{...data.snapshot,
      calculateCoreV2PriceChange24h:data.snapshot.calculateCoreV2PriceChange24h+' '} },
    { sourceText:data.market, extractedFunctions:data.original,
      snapshotFunctions:{...data.snapshot,calculateCoreV2RawTradePlan:data.snapshot.calculateCoreV2RawTradePlan+' '} },
    { policySourceTexts:{...data.policySourceTexts,'lib/core-v2-scoring.js':data.policySourceTexts['lib/core-v2-scoring.js']+' '} },
    { policyFunctions:{...data.policyFunctions,
      evaluateCoreV2PolicyAEligibility:data.policyFunctions.evaluateCoreV2PolicyAEligibility+' '} }
  ]) assert.throws(() => verifyCoreV2FormulaProvenance({...base,...mutation}),
    error => error.code === 'SOURCE_FORMULA_DIVERGED');
});

test('extracted Trend contract has exact independent source-block parity', async () => {
  const { extractedSourceBlocks }=await sources();
  const block=extractedSourceBlocks.inlineTrendClassification
    .replace('    let trend = "Neutral";', 'let trend = "Neutral";')
    .replaceAll('coin.current_price', 'price');
  const context={};
  vm.createContext(context);
  vm.runInContext(`this.oracle=(price,ema20,ema50,ema100,ema200)=>{${block}\nreturn trend;}`,
    context,{timeout:1000});
  const cases=[
    [120,110,100,90,80], [70,80,90,100,110], [100,100,90,80,70],
    [100,90,100,80,70], [100,90,80,100,70], [100,90,80,70,100],
    [100,90,90,80,70], [100,90,80,80,70], [100,90,80,70,70],
    [100,0,-1,-2,-3], [100,null,90,80,70], [100,undefined,90,80,70],
    [100,NaN,90,80,70], [100,Infinity,90,80,70],
    [1.0000000000005,1.0000000000004,1.0000000000003,1.0000000000002,1.0000000000001],
    [100,110,90,105,80]
  ];
  for(const args of cases) assert.equal(calculateCoreV2Trend(...args),context.oracle(...args));
});

test('pinned V1 price change preserves Number conversion, null behavior and four-decimal rounding',()=>{
  const cases=[['100','80',25],['80','100',-20],['1.00005','1',0.005],
    ['1.00004','1',0.004],['100','0',null],['100',null,null],['bad','100',null],
    [Infinity,'100',null]];
  for(const [last,open,expected] of cases) assert.equal(calculateCoreV2PriceChange24h(last,open),expected);
});

test('independent V1 oracle parity preserves RSI, MACD and volume semantics', async () => {
  const { original } = await sources();
  const v1 = oracle(original, ['calculateRSI','calculateEMASeries','calculateMACD','calculateVolumeStats']);
  const closes = Array.from({length:50},(_,i)=>100 + Math.sin(i/3)*4 + i/10);
  const volumes = Array.from({length:20},(_,i)=>100.25+i);
  assert.deepEqual(calculateRSI(closes), v1.calculateRSI(closes));
  assert.deepEqual(calculateMACD(closes), plain(v1.calculateMACD(closes)));
  assert.deepEqual(calculateVolumeStats(volumes), plain(v1.calculateVolumeStats(volumes)));
  assert.equal(calculateRSI([100, ...Array.from({length:14},(_,i)=>100-i)]), 0);
});

test('independent oracle exact scoring parity on LONG, SHORT and NEUTRAL', async () => {
  const { original } = await sources();
  const v1 = oracle(original, ['calculateProbabilityScore','calculateSignalConfidence','calculateAIAssessment',
    'calculateMarketBias','calculateSmartMoneyScore','calculateMarketEnvironment','calculateTradeReadiness',
    'calculateRecommendation','isConfirmedAPlusTrade','calculateScannerOpportunity']);
  const inputs = [baseScoreInput(), {...baseScoreInput(),trend:'Strong Bearish',rsi14:75,
    macd:{macd:-1},premiumDiscount:{zone:'Premium'},bos:'Bearish BOS',choch:'Bearish CHOCH',mss:'Bearish MSS',
    liquiditySweep:'Above High Liquidity',imbalance:{type:'Bearish Imbalance'},change24h:-2},
    {...baseScoreInput(),trend:'Neutral',rsi14:50,macd:{macd:0},premiumDiscount:{zone:'Equilibrium'},
      bos:'Inside Range',choch:'No CHOCH',mss:'No MSS',liquiditySweep:'No Sweep',imbalance:{type:'No Imbalance'}}];
  for (const input of inputs) {
    const expected=v1.calculateProbabilityScore(structuredClone(input));
    const actual=calculateProbabilityScore(structuredClone(input));
    assert.deepEqual(actual, plain(expected));
    assert.deepEqual(calculateSignalConfidence(input,actual),plain(v1.calculateSignalConfidence(input,expected)));
    assert.deepEqual(calculateAIAssessment(actual,calculateSignalConfidence(input,actual)),
      plain(v1.calculateAIAssessment(expected,v1.calculateSignalConfidence(input,expected))));
    assert.deepEqual(calculateMarketBias(actual),plain(v1.calculateMarketBias(expected)));
    assert.deepEqual(calculateSmartMoneyScore(input),plain(v1.calculateSmartMoneyScore(input)));
  }
});

test('independent oracle parity covers environment, readiness, recommendation, opportunity and A+', async () => {
  const { original }=await sources();
  const v1=oracle(original,['calculateMarketEnvironment','calculateTradeReadiness','calculateRecommendation',
    'isConfirmedAPlusTrade','calculateScannerOpportunity']);
  const probability={score:90,longScore:90,shortScore:10,scoreDifference:80,probabilities:{bullish:90,bearish:5,neutral:5},
    confidence:{score:90},warnings:[]};
  const environmentInput={price:100,atr14:2,volumeStats:{ratio:1.2,spike:false},probability,coinGlass:{available:true}};
  const environment=calculateMarketEnvironment(environmentInput);
  assert.deepEqual(environment,plain(v1.calculateMarketEnvironment(environmentInput)));
  const readinessInput={marketEnvironment:environment,probability,marketBias:{bias:'Bullish'}};
  const readiness=calculateTradeReadiness(readinessInput);
  assert.deepEqual(readiness,plain(v1.calculateTradeReadiness(readinessInput)));
  const tradePlan={direction:'Long',validTrade:true,setupScore:90,riskReward:2,entryZone:{from:99,to:101},stopLoss:95,
    takeProfit1:104,takeProfit2:106,takeProfit3:108,reasons:[],recommendedTakeProfit:{target:'takeProfit2',price:106}};
  const recommendationInput={probability,smartMoney:{score:90},tradePlan,trend:'Strong Bullish'};
  const recommendation=calculateRecommendation(recommendationInput);
  assert.deepEqual(recommendation,plain(v1.calculateRecommendation(recommendationInput)));
  const scanner={score:90,confidence:90,tradeReadiness:readiness,marketEnvironmentScore:environment.score,
    smartMoneyScore:90,direction:'Long',riskReward:2,tradeAllowed:true,probabilities:probability.probabilities,
    entryZone:tradePlan.entryZone,stopLoss:95,takeProfit1:104,takeProfit2:106,takeProfit3:108,action:'Strong Buy'};
  assert.deepEqual(calculateScannerOpportunity(scanner),plain(v1.calculateScannerOpportunity(scanner)));
});

test('full precision price analytics differ only at approved rounding points', async () => {
  const { original }=await sources();
  const v1=oracle(original,['calculateEMA','calculateLevels','calculateSwingLevels','calculateFVG',
    'calculateOrderBlocks','calculatePremiumDiscount','calculateEqualHighLow','calculateImbalance']);
  const closes=Array.from({length:30},(_,i)=>0.01000123+i*0.00000017);
  assert.notEqual(calculateEMA(closes,20),v1.calculateEMA(closes,20));
  assert.deepEqual(calculateLevels(closes),{support:closes[10],resistance:closes[29]});
  assert.notDeepEqual(calculateLevels(closes),v1.calculateLevels(closes));
  assert.notDeepEqual(calculateSwingLevels(closes),v1.calculateSwingLevels(closes));
  const ohlc=Array.from({length:20},(_,i)=>[i,1.000001+i*.01,1.010009+i*.01,.990003+i*.01,1.005+i*.01]);
  ohlc[2][3]=1.030007;
  assert.notDeepEqual(calculateFVG(ohlc),v1.calculateFVG(ohlc));
  assert.notDeepEqual(calculateEqualHighLow(ohlc),v1.calculateEqualHighLow(ohlc));
  assert.equal(calculateImbalance(ohlc).bodyRatio,v1.calculateImbalance(ohlc).bodyRatio);
  assert.notEqual(calculateImbalance(ohlc).candleRange,v1.calculateImbalance(ohlc).candleRange);
  const swings={swingHigh:1.00009,swingLow:.90001};
  assert.notDeepEqual(calculatePremiumDiscount(.95,swings),v1.calculatePremiumDiscount(.95,swings));
});

test('order block boundaries retain full source precision', () => {
  const rows=[[0,1,1.02,.99,1.01],[1,1.01,1.019991,.990007,1],[2,1,1.04,.999,1.03],[3,1.03,1.04,1.01,1.02],[4,1.02,1.03,1,1.01]];
  assert.deepEqual(calculateOrderBlocks(rows)[0],{type:'Bullish Order Block',from:.990007,to:1.019991});
});

test('price precision is retained for both cheap and high-price instruments', () => {
  const cheap=Array.from({length:20},(_,i)=>.000012345+i*.000000001);
  const high=Array.from({length:20},(_,i)=>65000.123456+i*.000001);
  assert.equal(calculateLevels(cheap).support,cheap[0]);
  assert.equal(calculateLevels(high).resistance,high.at(-1));
  assert.notEqual(calculateEMA(high,20),Number(calculateEMA(high,20).toFixed(2)));
});

test('independent V1 trade-plan oracle preserves Long, Short and Wait formula semantics', async () => {
  const { original } = await sources();
  const v1 = oracle(original, ['formatMarketPrice','calculateTradePlan']);
  const cases = [
    { price:100, atr14:2, probability:{longScore:80,shortScore:10,reasons:['Bullish: trend']},
      smartMoney:{rating:'Neutral',score:50}, levels:{resistance:110}, direction:'Long' },
    { price:100, atr14:2, probability:{longScore:10,shortScore:80,reasons:['Bearish: trend']},
      smartMoney:{rating:'Neutral',score:50}, levels:{support:90}, direction:'Short' },
    { price:100, atr14:2, probability:{longScore:40,shortScore:40,reasons:[]},
      smartMoney:{rating:'Neutral',score:50}, levels:{}, direction:'Wait' }
  ];
  for (const item of cases) {
    const expected = plain(v1.calculateTradePlan(item.price, item));
    const actual = calculateCoreV2RawTradePlan(item.price, item, d06Measurement(item.atr14));
    assert.equal(actual.direction, expected.direction);
    assert.equal(actual.candidateDirection, expected.candidateDirection);
    assert.equal(actual.validTrade, expected.validTrade);
    assert.equal(actual.rejectionReason, expected.rejectionReason);
    assert.equal(actual.riskReward, expected.riskReward);
    assert.deepEqual(actual.riskRewardByTarget, expected.riskRewardByTarget);
    if (item.direction !== 'Wait') {
      assert.equal(v1.formatMarketPrice(actual.entry), expected.entry);
      assert.equal(v1.formatMarketPrice(actual.entryZone.from), expected.entryZone.from);
      assert.equal(v1.formatMarketPrice(actual.entryZone.to), expected.entryZone.to);
      assert.equal(v1.formatMarketPrice(actual.stopLoss), expected.stopLoss);
      assert.equal(v1.formatMarketPrice(actual.takeProfit1), expected.takeProfit1);
      assert.equal(v1.formatMarketPrice(actual.takeProfit2), expected.takeProfit2);
      assert.equal(v1.formatMarketPrice(actual.takeProfit3), expected.takeProfit3);
    }
  }
});

test('V1 degenerate formulas are reproduced but D04 rejects unsafe executable geometry', async () => {
  const { original } = await sources();
  const v1 = oracle(original, ['formatMarketPrice','calculateTradePlan']);
  const longData={atr14:120,probability:{longScore:80,shortScore:10,reasons:[]},
    smartMoney:{rating:'Neutral',score:50},levels:{}};
  const originalLong=plain(v1.calculateTradePlan(100,longData));
  assert.equal(originalLong.stopLoss,-20);
  assert.equal(originalLong.validTrade,true);
  const rawLong=calculateCoreV2RawTradePlan(100,longData,d06Measurement(120));
  assert.equal(rawLong.stopLoss,-20);
  assert.equal(rawLong.validTrade,true);
  const longExecutable=executableGeometry(rawLong);
  assert.equal(longExecutable.d04.status,'INVALID');
  assert.equal(longExecutable.d04.reasonCode,'INVALID_RAW_EXECUTABLE_GEOMETRY');
  assert.equal(longExecutable.executablePlan,null);

  const shortData={atr14:60,probability:{longScore:10,shortScore:80,reasons:[]},
    smartMoney:{rating:'Neutral',score:50},levels:{}};
  const originalShort=plain(v1.calculateTradePlan(100,shortData));
  assert.equal(originalShort.takeProfit2,-20);
  assert.equal(originalShort.takeProfit3,-80);
  assert.equal(originalShort.validTrade,true);
  const rawShort=calculateCoreV2RawTradePlan(100,shortData,d06Measurement(60));
  const shortExecutable=executableGeometry(rawShort);
  assert.equal(shortExecutable.d04.status,'INVALID');
  assert.equal(shortExecutable.d04.reasonCode,'INVALID_RAW_EXECUTABLE_GEOMETRY');
  assert.equal(shortExecutable.executablePlan,null);
});

test('tiny ATR collapse and malformed geometry fail before executable eligibility', async () => {
  const { original } = await sources();
  const v1 = oracle(original, ['formatMarketPrice','calculateTradePlan']);
  const data={atr14:2e-14,probability:{longScore:80,shortScore:10,reasons:[]},
    smartMoney:{rating:'Neutral',score:50},levels:{}};
  const originalTiny=plain(v1.calculateTradePlan(100,data));
  assert.equal(originalTiny.entry,100);
  assert.equal(originalTiny.stopLoss,100);
  assert.equal(originalTiny.takeProfit1,100);
  assert.equal(originalTiny.takeProfit2,100);
  assert.equal(originalTiny.takeProfit3,100);
  const rawTiny=calculateCoreV2RawTradePlan(100,data,d06Measurement(2e-14));
  const tinyExecutable=executableGeometry(rawTiny,'0.1');
  assert.equal(tinyExecutable.d04.status,'INVALID');
  assert(tinyExecutable.d04.reasonCodes.includes('ENTRY_ZONE_COLLAPSED'));
  assert.equal(tinyExecutable.executablePlan,null);

  const malformed={...rawTiny, direction:'Long', candidateDirection:'Long', plannedEntry:100,
    entryZoneLow:99,entryZoneHigh:101,initialStopLoss:102,stopLoss:102,
    takeProfit1:101,takeProfit2:102,takeProfit3:103};
  const malformedExecutable=executableGeometry(malformed,'0.1');
  assert.equal(malformedExecutable.d04.status,'INVALID');
  assert(malformedExecutable.d04.reasonCodes.includes('INVALID_LONG_GEOMETRY'));
  assert.equal(malformedExecutable.executablePlan,null);
});

test('D06 version, status and finite positive ATR are jointly mandatory', () => {
  const long={probability:{longScore:80,shortScore:10,reasons:[]},smartMoney:{rating:'Neutral',score:50},levels:{}};
  const short={probability:{longScore:10,shortScore:80,reasons:[]},smartMoney:{rating:'Neutral',score:50},levels:{}};
  const wait={probability:{longScore:40,shortScore:40,reasons:[]},smartMoney:{rating:'Neutral',score:50},levels:{}};
  const invalid = [undefined,null,{},d06Measurement(0),d06Measurement(-1),d06Measurement(NaN),
    d06Measurement(Infinity),{...d06Measurement(2),version:'wrong'},
    {...d06Measurement(2),status:'UNAVAILABLE'},{...d06Measurement(2),status:'INVALID'}];
  for (const measurement of invalid) {
    assert.equal(calculateCoreV2RawTradePlan(100,long,measurement),null);
    assert.equal(calculateCoreV2RawTradePlan(100,short,measurement),null);
    assert.equal(calculateCoreV2RawTradePlan(100,wait,measurement),null);
  }
});

test('raw RR retains V1 two-decimal semantics while executable RR remains separately identified', () => {
  const data={probability:{longScore:80,shortScore:10,reasons:[]},smartMoney:{rating:'Neutral',score:50},levels:{}};
  const raw=calculateCoreV2RawTradePlan(1.1,data,d06Measurement(.1));
  assert.equal(raw.riskReward,2);
  assert.equal(raw.validTrade,true);
  const result=executableGeometry(raw,'0.01');
  assert.equal(result.d04.status,'AVAILABLE');
  assert.equal(result.executablePlan.rawRiskReward,2);
  assert.equal(result.executablePlan.riskReward,2);
  assert.equal(result.executablePlan.riskRewardSource,'PLANNED_RR');
  assert.equal(result.executablePlan.plannedRiskReward.version,CORE_V2_PLANNED_RR_CONTRACT_VERSION);
  assert.equal(result.executablePlan.exactExecutableRiskReward.exactRiskReward.numerator,'2');
  assert.equal(result.executablePlan.rrPolicyVersion,CORE_V2_RR_POLICY_VERSION);
  assert.equal(result.executablePlan.validTrade,true);
});

test('Policy A keeps planned RR scoring while exact executable RR independently gates eligibility', () => {
  const cases=[
    {name:'2.00',long:[100,10,'1'],short:[100,10,'1'],valid:true,atLeast2:true},
    {name:'1.9998',long:[10000,4999.6,'1'],short:[20000,4999.6,'1'],valid:true,atLeast2:false},
    {name:'1.73',long:[100.03,.49,'0.05'],short:[100.03,.98,'0.1'],valid:true,atLeast2:false},
    {name:'1.5',long:[100.03,.24,'0.05'],short:[100.03,.32,'0.1'],valid:true,atLeast2:false},
    {name:'below 1.5',long:[100.03,.2,'0.05'],short:[100.03,.3,'0.1'],valid:false,atLeast2:false}
  ];
  for(const item of cases) for(const direction of ['Long','Short']) {
    const {raw,result}=policyCase(direction,...item[direction.toLowerCase()]);
    assert.equal(raw.riskReward,2,`${item.name} ${direction} planned RR`);
    assert.equal(raw.validTrade,true);
    assert.equal(result.d04.status,'AVAILABLE');
    assert.equal(result.executablePlan.validTrade,item.valid);
    const exact=result.executablePlan.exactExecutableRiskReward;
    const n=BigInt(exact.exactRiskReward.numerator),d=BigInt(exact.exactRiskReward.denominator);
    assert.equal(n*2n>=d*3n,item.valid);
    assert.equal(n>=d*2n,item.atLeast2);
    const signal=policySignal(direction);
    assert.equal(isCoreV2PolicyAConfirmedAPlus(signal,result.executablePlan,result.d04),item.valid);
    const eligibility=evaluateCoreV2PolicyAEligibility(signal,result.executablePlan,result.d04);
    assert.equal(eligibility.isolatedEligible,item.valid);
    assert.equal(eligibility.registrationReady,false);
  }
});

test('Policy A nominal recommendation and scanner consume only validated planned RR', () => {
  const {raw,probability,result}=policyCase('Long',100.03,.49,'0.05');
  assert.equal(raw.riskReward,2);
  assert(result.executablePlan.approximateExecutableRiskReward<2);
  const signal=policySignal('Long');
  const recommendation=calculateCoreV2PolicyARecommendation({probability,smartMoney:{score:90},
    tradePlan:result.executablePlan,trend:'Strong Bullish'},result.executablePlan,result.d04);
  assert.equal(recommendation.riskReward,2);
  assert.equal(recommendation.riskRewardSource,'PLANNED_RR');
  const scanner=calculateCoreV2PolicyAScannerOpportunity({...signal,score:90},result.executablePlan,result.d04);
  assert.equal(scanner.components.riskReward,85);
  assert.equal(scanner.riskRewardSource,'PLANNED_RR');
  assert.equal(scanner.confirmedAPlus,true);

  const displayTamper={...result.executablePlan,displayRiskReward:'99.99',riskReward:99,
    approximateExecutableRiskReward:99};
  assert.equal(calculateCoreV2PolicyARecommendation({probability,smartMoney:{score:90},
    tradePlan:displayTamper,trend:'Strong Bullish'},displayTamper,result.d04).riskReward,2);
  const plannedTamper={...result.executablePlan,plannedRiskReward:{...result.executablePlan.plannedRiskReward,
    value:result.executablePlan.approximateExecutableRiskReward}};
  assert.equal(calculateCoreV2PolicyARecommendation({},plannedTamper,result.d04),null);
});

test('Policy A rejects tampered exact provenance and planned RR cannot bypass executable validity', () => {
  const {result}=policyCase('Long',100.03,.2,'0.05');
  const signal=policySignal('Long');
  assert.equal(result.executablePlan.plannedRiskReward.value,2);
  assert.equal(result.executablePlan.validTrade,false);
  assert.equal(isCoreV2PolicyAConfirmedAPlus(signal,result.executablePlan,result.d04),false);
  const exact=result.executablePlan.exactExecutableRiskReward;
  const tampered={...result.executablePlan,validTrade:true,exactExecutableRiskReward:{...exact,
    sourceGeometryDigest:'0'.repeat(64)}};
  assert.equal(isCoreV2PolicyAConfirmedAPlus(signal,tampered,result.d04),false);
  const ratioTamper={...result.executablePlan,exactExecutableRiskReward:{...exact,
    exactRiskReward:{numerator:'2',denominator:'1'},rewardTicks:'2',riskTicks:'1'}};
  assert.equal(calculateCoreV2PolicyAScannerOpportunity(signal,ratioTamper,result.d04),null);
});

test('Policy A preserves midpoint A+ geometry without requiring midpoint tick alignment', () => {
  const {result}=policyCase('Long',100,10,'1');
  assert.deepEqual(result.d04.executableGeometry.entryZoneLow,'98');
  assert.deepEqual(result.d04.executableGeometry.entryZoneHigh,'101');
  assert.equal((Number(result.d04.executableGeometry.entryZoneLow)+Number(result.d04.executableGeometry.entryZoneHigh))/2,99.5);
  assert.equal(isCoreV2PolicyAConfirmedAPlus(policySignal('Long'),result.executablePlan,result.d04),true);
  assert.equal(isCoreV2PolicyAConfirmedAPlus({...policySignal('Long'),confidence:84},result.executablePlan,result.d04),false);
  assert.equal(isCoreV2PolicyAConfirmedAPlus({...policySignal('Long'),tradeAllowed:false},result.executablePlan,result.d04),false);
});

test('legacy ATR fallback remains oracle-only and raw RR rejection is degenerate-input-only', async () => {
  const { original } = await sources();
  const v1 = oracle(original, ['formatMarketPrice','calculateTradePlan']);
  const long={probability:{longScore:80,shortScore:10,reasons:[]},smartMoney:{rating:'Neutral',score:50},levels:{}};
  const fallback=plain(v1.calculateTradePlan(100,{...long,atr14:0}));
  assert.equal(fallback.stopLoss,98);
  assert.equal(fallback.riskReward,2);
  assert.equal(calculateCoreV2RawTradePlan(100,long,null),null);

  const originalRejected=plain(v1.calculateTradePlan(Number.MAX_VALUE,{...long,atr14:1}));
  assert.equal(originalRejected.riskReward,null);
  assert.equal(originalRejected.validTrade,false);
  assert.equal(originalRejected.direction,'Wait');
  const rawRejected=calculateCoreV2RawTradePlan(Number.MAX_VALUE,long,d06Measurement(1));
  assert.equal(rawRejected.riskReward,null);
  assert.equal(rawRejected.validTrade,false);
  assert.equal(rawRejected.direction,'Wait');
});

test('structural target edges preserve original selection semantics', () => {
  const base={probability:{longScore:80,shortScore:10,reasons:[]},smartMoney:{rating:'Neutral',score:50}};
  assert.equal(calculateCoreV2RawTradePlan(100,{...base,levels:{resistance:100}},d06Measurement(2)).structuralTarget,null);
  assert.equal(calculateCoreV2RawTradePlan(100,{...base,levels:{resistance:101}},d06Measurement(2)).structuralTarget,101);
  const short={probability:{longScore:10,shortScore:80,reasons:[]},smartMoney:{rating:'Neutral',score:50}};
  assert.equal(calculateCoreV2RawTradePlan(100,{...short,levels:{support:100}},d06Measurement(2)).structuralTarget,null);
  assert.equal(calculateCoreV2RawTradePlan(100,{...short,levels:{support:99}},d06Measurement(2)).structuralTarget,99);
});

test('D06 is mandatory and injected into raw geometry without legacy fallback', () => {
  const good=d06(true);
  assert.equal(good.version,CORE_V2_D06_CONTRACT_VERSION);
  const data={probability:{longScore:80,shortScore:10,reasons:[]},smartMoney:{rating:'Neutral',score:50},levels:{}};
  const plan=calculateCoreV2RawTradePlan(100,data,good);
  assert.equal(plan.initialStopLoss,100-good.atr14);
  assert.equal(plan.takeProfit2,100+good.atr14*2);
  assert.equal(calculateCoreV2RawTradePlan(100,data,{...good,status:'INVALID'}),null);
  assert.equal(calculateCoreV2RawTradePlan(100,{...data,atr14:999},null),null);
});

test('D06 ATR is injected into market environment and changes volatility component', () => {
  const first=d06(false), second={...first,atr14:first.atr14*3,status:'AVAILABLE'};
  const data={price:115,volumeStats:{ratio:1,spike:false},probability:{probabilities:{neutral:20},confidence:{score:80}},coinGlass:{available:true}};
  assert.deepEqual(calculateCoreV2MarketEnvironment(data,first),calculateMarketEnvironment({...data,atr14:first.atr14}));
  assert.notDeepEqual(calculateCoreV2MarketEnvironment(data,first).components.volatility,
    calculateCoreV2MarketEnvironment(data,second).components.volatility);
  assert.equal(calculateCoreV2MarketEnvironment(data,{...first,status:'INVALID'}),null);
});

test('raw geometry is unformatted and D04 produces compatible executable geometry', () => {
  const data={probability:{longScore:80,shortScore:10,reasons:[]},smartMoney:{rating:'Neutral',score:50},levels:{}};
  const raw=calculateCoreV2RawTradePlan(.010012345,data,{version:CORE_V2_D06_CONTRACT_VERSION,status:'AVAILABLE',atr14:.000123456});
  assert.equal(raw.plannedEntry,.010012345);
  assert.equal(raw.entryZoneLow,.010012345-.000123456*.25);
  const evaluatedAt='2026-11-16T02:00:00.000Z';
  const result=applyCoreV2ExecutableGeometry({rawPlan:raw,canonicalSymbol:'BTCUSDT',instId:'BTC-USDT-SWAP',
    instrumentRecord:{instId:'BTC-USDT-SWAP',instType:'SWAP',state:'live',tickSz:'0.000001'},
    instrumentRecordObservedAt:'2026-11-16T01:00:00.000Z',evaluatedAt});
  assert.equal(result.d04.status,'AVAILABLE');
  assert(result.executablePlan.riskReward > 0);
});

test('actual RR thresholds use unrounded economics', () => {
  for (const threshold of [1.5,2,3]) {
    assert.equal(coreV2RiskRewardAtLeast(threshold-0.001,threshold),false);
    assert.equal(coreV2RiskRewardAtLeast(threshold,threshold),true);
    assert.equal(coreV2RiskRewardAtLeast(threshold+0.001,threshold),true);
  }
  assert.equal(coreV2RiskRewardAtLeast(1.996,2),false);
  assert.equal(Number((1.996).toFixed(2)),2);
});

test('D03 unavailable has no direct score contribution and downstream changes are only input-driven', () => {
  const plain=baseScoreInput();
  const unavailable={...plain,derivativesProbabilitySignal:coreV2UnavailableDerivativesSignal()};
  const absent=calculateProbabilityScore(plain), neutral=calculateProbabilityScore(unavailable);
  for(const key of ['longScore','shortScore','score','scoreDifference']) assert.equal(neutral[key],absent[key]);
  assert.deepEqual(neutral.probabilities,absent.probabilities);
  const c1=calculateSignalConfidence(plain,absent),c2=calculateSignalConfidence(unavailable,neutral);
  assert.deepEqual(c2,c1);
  assert.deepEqual(calculateAIAssessment(neutral,c2),calculateAIAssessment(absent,c1));
  const envData={...plain,price:100,atr14:2,probability:{...neutral,confidence:c2}};
  const env1=calculateMarketEnvironment(envData),env2=calculateMarketEnvironment({...envData,derivativesProbabilitySignal:coreV2UnavailableDerivativesSignal()});
  assert.deepEqual(env2,env1);
  const bias=calculateMarketBias(neutral),readiness=calculateTradeReadiness({probability:{...neutral,confidence:c2},marketEnvironment:env1,marketBias:bias});
  assert.equal(typeof readiness.ready,'boolean');
});

test('A+ midpoint semantics and display RR do not alter eligibility', () => {
  const signal={tradeAllowed:true,tradeReadiness:{ready:true},opportunityScore:90,confidence:90,riskReward:1.996,
    entryZone:{from:100,to:102},stopLoss:95,takeProfit1:104,takeProfit2:106,takeProfit3:108,
    direction:'Long',action:'Strong Buy'};
  assert.equal(isConfirmedAPlusTrade(signal),false);
  assert.equal(isConfirmedAPlusTrade({...signal,riskReward:2}),true);
  assert.equal(calculateScannerOpportunity({...signal,score:90,marketEnvironmentScore:90,smartMoneyScore:90,
    probabilities:{neutral:10},riskReward:1.996}).confirmedAPlus,false);
});

test('deterministic repeated output and immutable inputs', () => {
  const input=baseScoreInput(), before=structuredClone(input);
  const first=calculateProbabilityScore(input),second=calculateProbabilityScore(input);
  assert.deepEqual(first,second);assert.deepEqual(input,before);
  assert(Object.isFrozen(coreV2UnavailableDerivativesSignal()));
});
