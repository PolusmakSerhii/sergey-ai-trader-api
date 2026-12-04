import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { executeCoreV2Engine as executeUnapprovedCoreV2Engine, createCoreV2EngineReconstructors,
  CORE_V2_ENGINE_INPUT_VERSION,CORE_V2_ENGINE_RESULT_VERSION, CORE_V2_ENGINE_VERSION } from '../lib/core-v2-engine.js';
import { CORE_V2_D03_DECISION_SOURCE_VERSION, CORE_V2_DERIVATIVES_SOURCE_VERSION,
  CORE_V2_DECISION_MANIFEST_VERSION,CORE_V2_DECISION_TRACE_VERSION,CORE_V2_TECHNICAL_SOURCE_VERSION,
  CORE_V2_FORMULA_SNAPSHOT_VERSION,CORE_V2_IMPLEMENTATION_FILE_PATHS,CORE_V2_PINNED_SOURCE_COMMIT,
  createCoreV2ImplementationApproval,createCoreV2DecisionManifest,
  verifyCoreV2CompleteDecisionEvidence } from '../lib/core-v2-decision-evidence.js';
import { createCoreV2EvidenceStoreRecord } from '../lib/core-v2-evidence-store.js';
import { CORE_V2_D06_SOURCE_KIND } from '../lib/core-v2-d06.js';

const DAY=86_400_000;
const ANALYSIS_AT='2026-12-01T00:00:00.000Z';
const ANALYSIS_MS=Date.parse(ANALYSIS_AT);
const INSTRUMENT={canonicalSymbol:'BTCUSDT',instId:'BTC-USDT-SWAP',instrumentType:'SWAP'};
const OBSERVED_FILE_HASHES=Object.freeze({
  'lib/core-v2-engine.js':'8d87dd380428bd9fafafc902e4661e93d2362180f8cebcc33333e89395fd5eff',
  'lib/core-v2-analytics.js':'7ad05db3d9301cfe9ef0e07441dcc3b34bf7e38b3becba2ec2d03964fcc0801c',
  'lib/core-v2-scoring.js':'b7bc0138014bad41889158291d95ba616ab0b0c7d2a0e48b3d4aa06d141b3e5a',
  'lib/core-v2-d03.js':'5187bc5818d8e1b8be3607a838e47d3023949ee294cf30340e9c27e79dd2a7ce',
  'lib/core-v2-d04.js':'5bc0909450eab03062f5aacb08e5b04dfa2f53f1e588db972ca7a3259fd738c7',
  'lib/core-v2-d05.js':'00856a6264230eb4137999ffcbc7e91ddf43c91d345f41d3916f637315ed5530',
  'lib/core-v2-d06.js':'a5d4dd7a8c3199d1e712102c8f7a056f74e6f9a62fdc3f29c0b4b5fd5c42e687',
  'lib/core-v2-exact-rr.js':'ca9e1b6853b40e60e298197cf1458767cfb3cdb8b35cd504836b0542d7660ed4',
  'lib/core-v2-decision-evidence.js':'439c5fa6c8dbf588513180eadeeddde7300b01f11ce54f82f625f324f16b3a3a',
  'lib/core-v2-evidence-store.js':'95d7084f920b14a6e3accc08999496330c32c8ffa5906dfc65ffd9c9a09e400b',
  'lib/core-v2-evidence.js':'ec009c3d7a4b94601c82bb795fe066571520dd260482fb28878569991463f56d',
  'lib/core-v2-formula-provenance.js':'7d1a3ae3f5ab266065e1876758a081e8cf48af648e60ebd97378c5693d51167f'
});
const APPROVAL=createCoreV2ImplementationApproval({versions:{engineVersion:CORE_V2_ENGINE_VERSION,
  engineInputVersion:CORE_V2_ENGINE_INPUT_VERSION,engineResultVersion:CORE_V2_ENGINE_RESULT_VERSION,
  technicalSourceVersion:CORE_V2_TECHNICAL_SOURCE_VERSION,traceVersion:CORE_V2_DECISION_TRACE_VERSION,
  manifestVersion:CORE_V2_DECISION_MANIFEST_VERSION,formulaSnapshotVersion:CORE_V2_FORMULA_SNAPSHOT_VERSION},
  fileHashes:OBSERVED_FILE_HASHES});
async function executeCoreV2Engine(input,{store,implementationApproval=APPROVAL,
  observedFileHashes=OBSERVED_FILE_HASHES}={}) {
  return executeUnapprovedCoreV2Engine(input,{store,implementationApproval,observedFileHashes});
}
function approvedReconstruction(){return createCoreV2ImplementationApproval({versions:APPROVAL.versions,
  fileHashes:APPROVAL.fileHashes,reconstructors:createCoreV2EngineReconstructors()});}

class MemoryStore {
  constructor(){this.values=new Map();}
  async createIfAbsent(key,value){if(this.values.has(key))return{created:false};this.values.set(key,value);return{created:true};}
  async get(key){return this.values.get(key)??null;}
}

test('independently supplied approval hashes match exact current implementation bytes',()=>{
  assert.deepEqual(Object.keys(OBSERVED_FILE_HASHES),[...CORE_V2_IMPLEMENTATION_FILE_PATHS]);
  for(const [path,approved] of Object.entries(OBSERVED_FILE_HASHES)) {
    const actual=createHash('sha256').update(readFileSync(new URL(`../${path}`,import.meta.url))).digest('hex');
    assert.equal(actual,approved,path);
  }
});
class FailingStore extends MemoryStore { async createIfAbsent(){throw new Error('WRITE_FAILED');} }
class CorruptingStore extends MemoryStore { async get(key){const value=await super.get(key);return value===null?null:`${value} `;} }
class FailAfterStore extends MemoryStore {
  constructor(limit){super();this.limit=limit;this.writes=0;this.enabled=true;}
  async createIfAbsent(key,value){
    if(this.enabled&&this.writes++>=this.limit)throw new Error('WRITE_FAILED_AFTER_PARTIAL_SUCCESS');
    return super.createIfAbsent(key,value);
  }
}

function normalizedCandles(count=300,direction='Long') {
  const first=ANALYSIS_MS-count*DAY;
  return Array.from({length:count},(_,index)=>{
    const base=direction==='Long'?100+index*0.5:300-index*0.5;
    return {openAt:new Date(first+index*DAY).toISOString(),closeAt:new Date(first+(index+1)*DAY).toISOString(),
      observedAt:ANALYSIS_AT,open:String(base-0.1),high:String(base+1),low:String(base-1),close:String(base),
      volume:String(index===count-1?2000:1000),confirmed:true};
  });
}
function d05Candles(source){return source.map(c=>({timestamp:c.openAt,open:Number(c.open),high:Number(c.high),
  low:Number(c.low),close:Number(c.close),confirmed:true}));}
function unavailableObservation(){return{status:'UNAVAILABLE',source:'CoinGlass',eventAt:'2026-11-30T23:00:00.000Z',
  observedAt:'2026-11-30T23:59:30.000Z',value:null};}
function input(direction='Long') {
  const candles=normalizedCandles(300,direction), price=String(Number(candles.at(-1).close)+(direction==='Long'?5:-5));
  const d06=candles.slice(-15).map(candle=>({...candle}));
  return {version:CORE_V2_ENGINE_INPUT_VERSION,sourceCommit:CORE_V2_PINNED_SOURCE_COMMIT,
    analysisAt:ANALYSIS_AT,instrument:{...INSTRUMENT,tickSize:'0.1',state:'live',source:'OKX_PUBLIC_INSTRUMENTS',
      observedAt:'2026-11-30T23:59:00.000Z'},ticker:{instId:INSTRUMENT.instId,last:price,price,
      open24h:direction==='Long'?String(Number(price)/1.03):String(Number(price)/0.97),eventAt:'2026-11-30T23:59:00.000Z',
      observedAt:'2026-11-30T23:59:30.000Z',source:'OKX ticker'},
    technical:{interval:'1D',change24h:direction==='Long'?3:-3,candles},
    d05:{instId:INSTRUMENT.instId,interval:'1D',source:'OKX confirmed daily candles',candles:d05Candles(candles)},
    d06:{canonicalSymbol:INSTRUMENT.canonicalSymbol,instId:INSTRUMENT.instId,source:'OKX BTC-USDT-SWAP confirmed daily candles',
      sourceKind:CORE_V2_D06_SOURCE_KIND,observedAt:ANALYSIS_AT,candles:d06},d03:null,
    derivatives:{version:CORE_V2_DERIVATIVES_SOURCE_VERSION,analysisAt:ANALYSIS_AT,instrument:INSTRUMENT,
      funding:unavailableObservation(),longShort:unavailableObservation(),liquidation:unavailableObservation()}};
}
function availableD03() {
  const start=Date.parse('2026-11-30T00:00:00.000Z');
  return {version:CORE_V2_D03_DECISION_SOURCE_VERSION,analysisAt:ANALYSIS_AT,instrument:INSTRUMENT,status:'AVAILABLE',
    measurementDigest:'1'.repeat(64),price:{sourceKind:'OKX_SWAP_CLOSED_DAILY_CANDLE_1D',startPrice:'100',endPrice:'104',
      eventAt:'2026-11-30T00:00:00.000Z',observedAt:ANALYSIS_AT},
    openInterest:Array.from({length:6},(_,index)=>({value:String(100+index),eventAt:new Date(start+(index+1)*4*3600_000).toISOString(),
      observedAt:ANALYSIS_AT,sourceKind:'COINGLASS_AGGREGATED_FUTURES_OI_4H'}))};
}
function traceFrom(store){
  for(const serialized of store.values.values()){
    const value=JSON.parse(serialized);
    if(value.version===CORE_V2_DECISION_TRACE_VERSION)return value;
  }
  throw new Error('TRACE_NOT_FOUND');
}
function payloadFrom(store,version){
  for(const serialized of store.values.values()){
    const value=JSON.parse(serialized);if(value.version===version)return value;
  }
  throw new Error(`PAYLOAD_NOT_FOUND:${version}`);
}
function addRecord(store,value){
  const record=createCoreV2EvidenceStoreRecord({schemaVersion:value.version,value});
  store.values.set(record.key,record.serializedPayload);return record;
}
function replaceInlineManifest(inline,reference){
  const next=structuredClone(inline);
  next.references=next.references.map(item=>item.schemaVersion===CORE_V2_DECISION_MANIFEST_VERSION?reference:item);
  return next;
}
function readdressGraph(store,result,{mutateTechnical,mutateTrace}={}){
  const originalManifest=payloadFrom(store,CORE_V2_DECISION_MANIFEST_VERSION);
  let technicalRecord={reference:originalManifest.references.technical};
  if(mutateTechnical){const technical=payloadFrom(store,CORE_V2_TECHNICAL_SOURCE_VERSION);mutateTechnical(technical);
    technicalRecord=addRecord(store,technical);}
  const trace=payloadFrom(store,CORE_V2_DECISION_TRACE_VERSION);
  if(mutateTechnical)trace.sourceDigests.technical=technicalRecord.reference.digest;
  if(mutateTrace)mutateTrace(trace);
  const traceRecord=addRecord(store,trace);
  const manifestRecord=createCoreV2DecisionManifest({analysisAt:originalManifest.analysisAt,
    sourceCommit:originalManifest.sourceCommit,instrument:originalManifest.instrument,
    references:{...originalManifest.references,technical:technicalRecord.reference,trace:traceRecord.reference}});
  store.values.set(manifestRecord.key,manifestRecord.serializedPayload);
  return {manifestReference:manifestRecord.reference,
    inlineEvidence:replaceInlineManifest(result.evidence.inline,manifestRecord.reference)};
}

test('invalid identity fails closed before analytics and never writes storage',async()=>{
  const value=input();value.ticker.instId='ETH-USDT-SWAP';const store=new MemoryStore();
  const result=await executeCoreV2Engine(value,{store});
  assert.equal(result.primaryReason,'INSTRUMENT_SOURCE_IDENTITY_FAILURE');
  assert.equal(result.registrationReady,false);assert.equal(store.values.size,0);
});

test('future ticker and stale ticker preserve deterministic failure priority',async()=>{
  const future=input();future.ticker.observedAt='2026-12-01T00:00:01.000Z';
  assert.equal((await executeCoreV2Engine(future,{store:new MemoryStore()})).primaryReason,'TEMPORAL_INCONSISTENCY');
  const stale=input();stale.ticker.observedAt='2026-11-30T23:00:00.000Z';
  assert.equal((await executeCoreV2Engine(stale,{store:new MemoryStore()})).primaryReason,'STALE_OR_MISSING_MANDATORY_SOURCE');
});

test('missing D03 is optional, execution is deterministic and inputs remain immutable',async()=>{
  const value=input(), before=structuredClone(value);
  const one=await executeCoreV2Engine(value,{store:new MemoryStore()});
  const two=await executeCoreV2Engine(value,{store:new MemoryStore()});
  assert.deepEqual(value,before);assert.deepEqual(one,two);
  assert.equal(one.status,'READY');assert.equal(one.registrationReady,true);assert.equal(one.evidenceVerified,true);
  assert.equal(one.diagnostics.d03Status,'UNAVAILABLE');assert(one.diagnostics.inlineBytes<=7680);
});

test('ordinary Wait/not-A+ is not reported as infrastructure or safety failure',async()=>{
  const value=input();
  for(const candle of value.technical.candles){candle.open='100';candle.high='101';candle.low='99';candle.close='100';}
  value.ticker.last='100';value.ticker.price='100';
  const result=await executeCoreV2Engine(value,{store:new MemoryStore()});
  assert.equal(result.status,'NOT_A_PLUS');assert.equal(result.registrationReady,false);
  assert.notEqual(result.primaryReason,'EVIDENCE_PERSISTENCE_FAILURE');
});

test('invalid mandatory candle source is rejected before an otherwise ordinary Wait',async()=>{
  const value=input();
  for(const candle of value.technical.candles){candle.open='100';candle.high='101';candle.low='99';candle.close='100';}
  value.ticker.last='100';value.ticker.price='100';
  value.technical.candles[20].openAt=value.technical.candles[19].openAt;
  const result=await executeCoreV2Engine(value,{store:new MemoryStore()});
  assert.equal(result.primaryReason,'STALE_OR_MISSING_MANDATORY_SOURCE');
  assert.equal(result.diagnostics.checks.mandatorySources,'FAIL');
  assert.equal(result.diagnostics.checks.rawGeometry,'NOT_EVALUATED');
});

test('mandatory D06 invalidity fails closed and does not reach storage',async()=>{
  const value=input();value.d06.candles[4].high='0';const store=new MemoryStore();
  const result=await executeCoreV2Engine(value,{store});
  assert.equal(result.primaryReason,'INVALID_MANDATORY_MEASUREMENT');assert.equal(store.values.size,0);
});

test('mandatory D06 unavailability fails closed before persistence',async()=>{
  const value=input();const candle=value.d06.candles[8];
  candle.openAt=new Date(Date.parse(candle.openAt)+3600_000).toISOString();
  candle.closeAt=new Date(Date.parse(candle.closeAt)+3600_000).toISOString();
  const store=new MemoryStore();const result=await executeCoreV2Engine(value,{store});
  assert.equal(result.primaryReason,'INVALID_MANDATORY_MEASUREMENT');
  assert.equal(result.diagnostics.d06.status,'UNAVAILABLE');
  assert.equal(result.registrationReady,false);assert.equal(store.values.size,0);
});

test('explicit unavailable D03 remains diagnostic only',async()=>{
  const value=input();value.d03={version:CORE_V2_D03_DECISION_SOURCE_VERSION,analysisAt:ANALYSIS_AT,
    instrument:INSTRUMENT,status:'UNAVAILABLE',measurementDigest:'0'.repeat(64),price:null,openInterest:[]};
  const result=await executeCoreV2Engine(value,{store:new MemoryStore()});
  assert.notEqual(result.primaryReason,'INVALID_MANDATORY_MEASUREMENT');
});

test('available D03 remains diagnostic and complete evidence stays within byte budgets',async()=>{
  const normal=await executeCoreV2Engine(input(),{store:new MemoryStore()});
  const value=input();value.d03=availableD03();
  const available=await executeCoreV2Engine(value,{store:new MemoryStore()});
  assert.equal(available.status,'READY');assert.equal(available.registrationReady,true);
  assert(available.diagnostics.inlineBytes<=7680);
  const maxExternal=Math.max(...Object.values(available.diagnostics.externalBytes.perPayload));
  assert(maxExternal<=65536);
  console.log('CORE_V2_WAVE6_2C_BYTES',JSON.stringify({normalInlineBytes:normal.diagnostics.inlineBytes,
    availableD03InlineBytes:available.diagnostics.inlineBytes,maxAcceptedInlineBytes:Math.max(normal.diagnostics.inlineBytes,available.diagnostics.inlineBytes),
    maxExternalPayloadBytes:maxExternal,totalExternalBytes:available.diagnostics.externalBytes.totalBytes,
    inlineSafeTarget:7680,inlineHardLimit:8192,externalLimit:65536}));
});

test('INVALID D03 remains diagnostic-only and derivatives preserve all independent observations',async()=>{
  const value=input();value.d03={...availableD03(),status:'INVALID'};
  value.derivatives.funding={...unavailableObservation(),status:'AVAILABLE',value:'0.01'};
  value.derivatives.longShort={...unavailableObservation(),status:'AVAILABLE',value:'1.2'};
  value.derivatives.liquidation={...unavailableObservation(),status:'AVAILABLE',value:'250000'};
  const store=new MemoryStore();const result=await executeCoreV2Engine(value,{store});
  assert.equal(result.status,'READY');assert.equal(result.diagnostics.d03Status,'INVALID');
  const trace=traceFrom(store),derivatives=trace.components.probability.output.derivatives;
  assert.equal(derivatives.fundingRate,0.01);assert.equal(derivatives.longShortRatio,1.2);
  assert.equal(derivatives.longLiquidations,250000);assert.equal(derivatives.shortLiquidations,250000);
  assert.equal(trace.components.d03Measurement.availability.status,'INVALID');
});

test('fully valid SHORT candidate reaches readiness only after complete verification',async()=>{
  const result=await executeCoreV2Engine(input('Short'),{store:new MemoryStore()});
  assert.equal(result.status,'READY');assert.equal(result.registrationReady,true);
  assert.equal(result.evidenceVerified,true);
});

test('cold subprocess independently reconstructs all 18 LONG and SHORT components',async()=>{
  const root=new URL('..',import.meta.url);
  const script=`
    import {readFileSync} from 'node:fs';
    import {verifyCoreV2CompleteDecisionEvidence,createCoreV2ImplementationApproval} from './lib/core-v2-decision-evidence.js';
    import {createCoreV2EngineReconstructors} from './lib/core-v2-engine.js';
    const request=JSON.parse(readFileSync(0,'utf8'));
    const values=new Map(request.values);
    const store={get:async key=>values.get(key)??null,
      createIfAbsent:async()=>{throw new Error('READ_ONLY_COLD_STORE');}};
    const approval=createCoreV2ImplementationApproval({...request.approval,reconstructors:createCoreV2EngineReconstructors()});
    try {
      const result=await verifyCoreV2CompleteDecisionEvidence({store,
        manifestReference:request.manifestReference,inlineEvidence:request.inline,
        implementationApprovals:[approval]});
      process.stdout.write(JSON.stringify({verified:result.verified,semantic:result.semanticReconstruction,
        inline:result.inlineSummaryConsistency,components:Object.keys(result.reconstruction.reconstructed)}));
    } catch(error) { process.stdout.write(JSON.stringify({verified:false,errorCode:error.code||error.message})); }`;
  for(const direction of ['Long','Short']){
    const store=new MemoryStore();
    const result=await executeCoreV2Engine(input(direction),{store});
    assert.equal(result.status,'READY');
    const request={values:[...store.values],manifestReference:result.evidence.manifestReference,
      inline:result.evidence.inline,approval:{versions:APPROVAL.versions,fileHashes:APPROVAL.fileHashes}};
    const cold=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',script],{
      cwd:root,input:JSON.stringify(request),encoding:'utf8'}));
    assert.deepEqual(cold,{verified:true,semantic:true,inline:true,components:[
      'technicalAnalytics','d03Measurement','d06Measurement','probability','confidence','aiAssessment',
      'marketBias','smartMoney','marketEnvironment','rawTradePlan','d04ExecutablePlan',
      'exactExecutableRR','d01Economics','tradeReadiness','recommendation','scannerOpportunity',
      'aPlusEligibility','d05Safety']});
    if(direction==='Long')for(const version of ['core-v2-technical-source-v3','core-v2-decision-trace-v3']){
      const tampered=structuredClone(request);
      const entry=tampered.values.find(([,serialized])=>JSON.parse(serialized).version===version);
      const payload=JSON.parse(entry[1]);
      if(version==='core-v2-technical-source-v3')payload.candles[0].close=String(Number(payload.candles[0].close)+0.01);
      else payload.components.probability.output.score+=1;
      entry[1]=JSON.stringify(payload);
      const rejected=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',script],{
        cwd:root,input:JSON.stringify(tampered),encoding:'utf8'}));
      assert.equal(rejected.verified,false);
    }
    for(const [mode,expected] of [['open24h','TRACE_PRICE_CHANGE_MISMATCH'],['trace','TRACE_PRICE_CHANGE_MISMATCH'],
      ['commit','SOURCE_COMMIT_INVALID'],['hash','IMPLEMENTATION_HASH_MISMATCH']]){
      const semanticStore=new MemoryStore(),semanticResult=await executeCoreV2Engine(input(direction),{store:semanticStore});
      const graph=readdressGraph(semanticStore,semanticResult,mode==='open24h'
        ?{mutateTechnical:value=>{value.ticker.open24h=String(Number(value.ticker.open24h)+1);}}
        :{mutateTrace:value=>{if(mode==='trace')value.components.probability.input.change24h+=1;
          if(mode==='commit')value.sourceCommit='0'.repeat(40);
          if(mode==='hash')value.sourceHashes['lib/core-v2-engine.js']='0'.repeat(64);}});
      const semanticRequest={values:[...semanticStore.values],manifestReference:graph.manifestReference,
        inline:graph.inlineEvidence,approval:{versions:APPROVAL.versions,fileHashes:APPROVAL.fileHashes}};
      const rejected=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',script],{
        cwd:root,input:JSON.stringify(semanticRequest),encoding:'utf8'}));
      assert.deepEqual(rejected,{verified:false,errorCode:expected},`${direction}:${mode}`);
    }
  }
});

test('validly re-addressed open24h and captured change tampering fail at semantic reconstruction',async()=>{
  for(const mode of ['open24h','trace']){
    const store=new MemoryStore(),result=await executeCoreV2Engine(input(),{store});
    assert.equal(result.status,'READY');
    const graph=mode==='open24h'
      ?readdressGraph(store,result,{mutateTechnical:value=>{value.ticker.open24h=String(Number(value.ticker.open24h)+1);}})
      :readdressGraph(store,result,{mutateTrace:value=>{value.components.probability.input.change24h+=1;}});
    await assert.rejects(verifyCoreV2CompleteDecisionEvidence({store,...graph,
      implementationApprovals:[approvedReconstruction()]}),error=>error.code==='TRACE_PRICE_CHANGE_MISMATCH');
  }
});

test('ticker price change is distinct from open-interest change and trace is comparison-only',async()=>{
  const store=new MemoryStore(),result=await executeCoreV2Engine(input(),{store});
  const graph=readdressGraph(store,result,{mutateTrace:value=>{
    value.components.probability.input.change24h=value.components.probability.output.derivatives.openInterestChange24h??0;
  }});
  await assert.rejects(verifyCoreV2CompleteDecisionEvidence({store,...graph,
    implementationApprovals:[approvedReconstruction()]}),error=>error.code==='TRACE_PRICE_CHANGE_MISMATCH');
});

test('unknown, mismatched and unavailable implementation identities have distinct fail-closed outcomes',async()=>{
  const store=new MemoryStore(),result=await executeCoreV2Engine(input(),{store});
  const args={store,manifestReference:result.evidence.manifestReference,inlineEvidence:result.evidence.inline};
  await assert.rejects(verifyCoreV2CompleteDecisionEvidence({...args,implementationApprovals:[]}),
    error=>error.code==='IMPLEMENTATION_UNAUTHORIZED');
  const wrongHashes={...APPROVAL.fileHashes,'lib/core-v2-engine.js':'0'.repeat(64)};
  const wrong=createCoreV2ImplementationApproval({versions:APPROVAL.versions,fileHashes:wrongHashes,
    reconstructors:createCoreV2EngineReconstructors()});
  await assert.rejects(verifyCoreV2CompleteDecisionEvidence({...args,implementationApprovals:[wrong]}),
    error=>error.code==='IMPLEMENTATION_UNAUTHORIZED');
  const tamperedStore=new MemoryStore(),tamperedResult=await executeCoreV2Engine(input(),{store:tamperedStore});
  const tamperedGraph=readdressGraph(tamperedStore,tamperedResult,{mutateTrace:value=>{
    value.sourceHashes['lib/core-v2-engine.js']='0'.repeat(64);
  }});
  await assert.rejects(verifyCoreV2CompleteDecisionEvidence({store:tamperedStore,...tamperedGraph,
    implementationApprovals:[approvedReconstruction()]}),error=>error.code==='IMPLEMENTATION_HASH_MISMATCH');
  const unavailable=createCoreV2ImplementationApproval({versions:APPROVAL.versions,
    fileHashes:APPROVAL.fileHashes,reconstructors:null});
  const historical=await verifyCoreV2CompleteDecisionEvidence({...args,implementationApprovals:[unavailable]});
  assert.equal(historical.referenceIntegrity,true);assert.equal(historical.semanticReconstruction,false);
  assert.equal(historical.verified,false);assert.equal(historical.reconstruction.status,'UNAVAILABLE');
});

test('new READY rejects missing open24h, wrong pinned commit and unauthorized running implementation',async()=>{
  const missing=input();delete missing.ticker.open24h;
  assert.equal((await executeCoreV2Engine(missing,{store:new MemoryStore()})).primaryReason,
    'STALE_OR_MISSING_MANDATORY_SOURCE');
  const commit=input();commit.sourceCommit='0'.repeat(40);
  assert.equal((await executeCoreV2Engine(commit,{store:new MemoryStore()})).primaryReason,'INVALID_INPUT_CONTRACT');
  const hashes={...OBSERVED_FILE_HASHES,'lib/core-v2-engine.js':'0'.repeat(64)};
  const rejected=await executeCoreV2Engine(input(),{store:new MemoryStore(),observedFileHashes:hashes});
  assert.equal(rejected.primaryReason,'EVIDENCE_VERIFICATION_FAILURE');
  assert.deepEqual(rejected.secondaryReasons,['IMPLEMENTATION_HASH_MISMATCH']);
});

test('explicit unavailable open24h remains visible and preserves original null scoring semantics',async()=>{
  const value=input();value.ticker.open24h=null;
  const store=new MemoryStore(),result=await executeCoreV2Engine(value,{store});
  assert.equal(result.primaryReason,null);assert.equal(result.status,'NOT_A_PLUS');
  assert.equal(result.diagnostics.probability.score,73);
  const stronger=input();stronger.ticker.open24h=null;
  stronger.ticker.last='251';stronger.ticker.price='251';
  const last=stronger.technical.candles.at(-1);last.open=String(Number(last.close)-3);
  last.low=String(Number(last.open)-0.5);last.high=String(Number(last.close)+0.5);
  stronger.d05.candles=stronger.d05.candles.map((c,index)=>index===stronger.d05.candles.length-1?
    {...c,open:Number(last.open),low:Number(last.low),high:Number(last.high),close:Number(last.close)}:c);
  stronger.d06.candles=stronger.technical.candles.slice(-15).map(c=>({...c}));
  const readyStore=new MemoryStore(),ready=await executeCoreV2Engine(stronger,{store:readyStore});
  assert.equal(ready.status,'READY');assert.equal(ready.registrationReady,true);
  const technical=payloadFrom(readyStore,CORE_V2_TECHNICAL_SOURCE_VERSION);
  const trace=payloadFrom(readyStore,CORE_V2_DECISION_TRACE_VERSION);
  assert.equal(technical.ticker.open24h,null);
  assert.equal(trace.components.probability.input.change24h,null);
  const zero=structuredClone(stronger);zero.ticker.open24h='0';
  const zeroStore=new MemoryStore(),zeroResult=await executeCoreV2Engine(zero,{store:zeroStore});
  assert.equal(zeroResult.status,'READY');
  assert.equal(payloadFrom(zeroStore,CORE_V2_TECHNICAL_SOURCE_VERSION).ticker.open24h,'0');
  assert.equal(payloadFrom(zeroStore,CORE_V2_DECISION_TRACE_VERSION).components.probability.input.change24h,null);
});

test('immutable persistence is idempotent and repeated decision identity is stable',async()=>{
  const store=new MemoryStore(),value=input();
  const first=await executeCoreV2Engine(value,{store});const count=store.values.size;
  const second=await executeCoreV2Engine(value,{store});
  assert.equal(first.evidence.manifestReference.digest,second.evidence.manifestReference.digest);
  assert.equal(store.values.size,count);assert(second.diagnostics.persisted.every(item=>item.created===false));
});

test('write and readback failures fail closed without registration readiness',async()=>{
  const write=await executeCoreV2Engine(input(),{store:new FailingStore()});
  assert.equal(write.primaryReason,'EVIDENCE_PERSISTENCE_FAILURE');assert.equal(write.registrationReady,false);
  const read=await executeCoreV2Engine(input(),{store:new CorruptingStore()});
  assert.equal(read.registrationReady,false);assert.match(read.primaryReason,/EVIDENCE_(?:VERIFICATION|PERSISTENCE)_FAILURE/);
});

test('partial immutable persistence reports exact successes and recovers idempotently',async()=>{
  const store=new FailAfterStore(4);
  const failed=await executeCoreV2Engine(input(),{store});
  assert.equal(failed.primaryReason,'EVIDENCE_PERSISTENCE_FAILURE');
  assert.equal(failed.registrationReady,false);
  assert.equal(failed.diagnostics.partialPersistence,true);
  assert.equal(failed.diagnostics.persisted.length,4);
  assert.equal(store.values.size,4);
  assert(failed.diagnostics.persisted.every(item=>item.created===true));
  const preserved=[...store.values];
  store.enabled=false;
  const recovered=await executeCoreV2Engine(input(),{store});
  assert.equal(recovered.status,'READY');
  assert.equal(recovered.registrationReady,true);
  assert.deepEqual([...store.values].slice(0,4),preserved);
  assert(recovered.diagnostics.persisted.slice(0,4).every(item=>item.created===false));
  assert.equal(store.values.size,8);
});

test('mandatory final D05 rejection suppresses all final eligibility',async()=>{
  const value=input();
  value.d05.candles=value.d05.candles.map(c=>({...c,timestamp:new Date(Date.parse(c.timestamp)-2*DAY).toISOString()}));
  const result=await executeCoreV2Engine(value,{store:new MemoryStore()});
  assert.equal(result.primaryReason,'D05_SAFETY_FAILURE');assert.equal(result.registrationReady,false);
  assert.equal(result.executableEligibility,false);assert.equal(result.d05Eligibility,false);
});

test('inline safe-target overflow and external payload overflow reject without truncation',async()=>{
  const inline=input();inline.ticker.source=`OKX ${'x'.repeat(1500)}`;
  const inlineResult=await executeCoreV2Engine(inline,{store:new MemoryStore()});
  assert.equal(inlineResult.primaryReason,'EVIDENCE_SIZE_LIMIT');assert.equal(inlineResult.registrationReady,false);
  const external=input();
  external.technical.candles.forEach((candle,index)=>{candle.volume=`${index===299?2000:1000}.${'0'.repeat(80)}`;});
  const externalResult=await executeCoreV2Engine(external,{store:new MemoryStore()});
  assert.equal(externalResult.primaryReason,'EVIDENCE_SIZE_LIMIT');assert.equal(externalResult.registrationReady,false);
});

test('invalid tick metadata and collapsed executable geometry fail before persistence',async()=>{
  const invalid=input();invalid.instrument.tickSize='0';const store=new MemoryStore();
  const result=await executeCoreV2Engine(invalid,{store});
  assert.equal(result.registrationReady,false);assert.equal(store.values.size,0);
  assert.match(result.primaryReason,/INVALID_(?:EXECUTABLE_GEOMETRY|MANDATORY_MEASUREMENT)/);
});

test('exact executable RR rejects below 1.5, accepts exactly 1.5, and planned RR cannot bypass it',async()=>{
  const below=input();below.ticker.last=String(Number(below.technical.candles.at(-1).close)+1);
  below.ticker.price=below.ticker.last;
  below.instrument.tickSize='0.43';
  const rejected=await executeCoreV2Engine(below,{store:new MemoryStore()});
  assert.equal(rejected.primaryReason,'EXACT_EXECUTABLE_RR_INVALID');
  assert.equal(rejected.diagnostics.executable.plannedRiskReward.value,2);
  assert(rejected.diagnostics.executable.exactExecutableRiskReward.approximateRiskReward<1.5);
  assert.equal(rejected.registrationReady,false);
  const boundary=input();boundary.instrument.tickSize='0.58';const store=new MemoryStore();
  const accepted=await executeCoreV2Engine(boundary,{store});
  assert.equal(accepted.status,'READY');
  const exact=traceFrom(store).components.exactExecutableRR.output;
  assert.equal(exact.approximateRiskReward,1.5);
  assert.equal(accepted.registrationReady,true);
});

test('non-Wait candidate that fails an unrelated A+ gate remains NOT_A_PLUS',async()=>{
  const value=input();value.ticker.open24h=value.ticker.last;
  value.technical.candles.forEach(c=>{c.volume='1000';});
  const result=await executeCoreV2Engine(value,{store:new MemoryStore()});
  assert.equal(result.status,'NOT_A_PLUS');assert.equal(result.primaryReason,null);
  assert.equal(result.diagnostics.raw.direction,'Long');
  assert.equal(result.diagnostics.aPlus.confirmedAPlus,false);
  assert.equal(result.diagnostics.probability.score,73);
  assert.equal(result.registrationReady,false);
});
