import { createHash } from 'node:crypto';

export const CORE_V2_RAW_GEOMETRY_TRANSFORMATIONS = Object.freeze([
  'FULL_PRICE_PRECISION',
  'MANDATORY_D06_ATR',
  'LEGACY_ATR_FALLBACK_REMOVED',
  'EXECUTABLE_FORMATTING_DEFERRED_TO_D04',
  'RAW_RR_ROUNDING_PRESERVED',
  'EXECUTABLE_RR_REPORTED_SEPARATELY'
]);

export const CORE_V2_RR_POLICY_A_TRANSFORMATIONS = Object.freeze([
  'PRESERVE_V1_RAW_RR_TO_FIXED_2',
  'PLANNED_RR_FOR_NOMINAL_SCORING',
  'EXACT_D04_TP2_RR_FOR_EXECUTABLE_VALIDITY',
  'PRESERVE_A_PLUS_MIDPOINT_GEOMETRY',
  'PRESERVE_D01_EXECUTABLE_PLANNED_ENTRY',
  'D05_AND_IMMUTABLE_EVIDENCE_DEFERRED',
  'PRODUCTION_REGISTRATION_DISABLED'
]);

export const CORE_V2_TREND_TRANSFORMATIONS = Object.freeze([
  'EXTRACT_INLINE_EMA_TREND',
  'PARAMETERIZE_CURRENT_PRICE',
  'PRESERVE_TRUTHINESS_AND_STRICT_COMPARISONS'
]);

export const CORE_V2_PRICE_CHANGE_TRANSFORMATIONS = Object.freeze([
  'PRESERVE_NUMBER_CONVERSION',
  'PRESERVE_FINITE_CHECKS',
  'PRESERVE_ZERO_OPEN_BEHAVIOR',
  'PRESERVE_ARITHMETIC_ORDER',
  'PRESERVE_TO_FIXED_4',
  'PRICE_CHANGE_DISTINCT_FROM_OI_CHANGE'
]);

export const CORE_V2_FORMULA_PROVENANCE = Object.freeze({
  "version": "core-v2-formula-provenance-v1",
  "snapshotVersion": "core-v2-wave6-2a-snapshot-v2",
  "sourceCommit": "31f975303478d7fcea7bb9bd30c1d506e2f7d683",
  "sourcePath": "api/market.js",
  "sourceFileSha256": "f50d2edef2b9cdfc5fbdc4ae40b42f65b588e3521a6a154468ab869d6f04a3f7",
  "sourceHashConvention": "EXACT_INCLUSIVE_LINES_LF_NO_TRAILING_NEWLINE_UTF8",
  "priceChange24h": {
    "source": [
      {
        "name": "tickerPriceChangeInputsAndArithmetic",
        "startLine": 3469,
        "endLine": 3493,
        "sourceSha256": "d99ff18fc79ebe1805659cb20c9dcf585dadfa898231ed45aa78264cc9b406e5"
      },
      {
        "name": "tickerPriceAndChangeRounding",
        "startLine": 3513,
        "endLine": 3521,
        "sourceSha256": "214988d299bf8abb8a1da755f52ecdf18d0eb894e76e8065b4f92db6a8eb25f2"
      }
    ],
    "transformed": {
      "name": "calculateCoreV2PriceChange24h",
      "implementationSha256": "28390e7cb2a62c9fd326ec326ddc4afa0f9eb4fc82781d30f8489ca81c95e343",
      "transformations": [
        "PRESERVE_NUMBER_CONVERSION",
        "PRESERVE_FINITE_CHECKS",
        "PRESERVE_ZERO_OPEN_BEHAVIOR",
        "PRESERVE_ARITHMETIC_ORDER",
        "PRESERVE_TO_FIXED_4",
        "PRICE_CHANGE_DISTINCT_FROM_OI_CHANGE"
      ]
    }
  },
  "trend": {
    "source": {
      "name": "inlineTrendClassification",
      "startLine": 10797,
      "endLine": 10815,
      "sourceSha256": "e272ede28a6d7b0b0a3149160aefff104c83c63c4d685c6bcd713de65836e926"
    },
    "transformed": {
      "name": "calculateCoreV2Trend",
      "implementationSha256": "b76f5a5d17e4cb97eed867c96a93a4a6f75ea4ddd601bca400975a4447cc9c38",
      "transformations": [
        "EXTRACT_INLINE_EMA_TREND",
        "PARAMETERIZE_CURRENT_PRICE",
        "PRESERVE_TRUTHINESS_AND_STRICT_COMPARISONS"
      ]
    }
  },
  "oracleDependencies": [
    {
      "name": "formatMarketPrice",
      "startLine": 2261,
      "endLine": 2282,
      "sourceSha256": "8d7360166a6bd91a0ee92ef3aafbbbe02861f609de1e1ed325dc2d384dfa851a",
      "role": "ORIGINAL_V1_FORMATTED_OUTPUT_ONLY"
    }
  ],
  "rawGeometry": {
    "source": {
      "name": "calculateTradePlan",
      "startLine": 2284,
      "endLine": 2564,
      "sourceSha256": "833234a69d00c38cef458d7e721ddd78cc41b14c09db2da6539add5b6f0b8121"
    },
    "transformed": {
      "name": "calculateCoreV2RawTradePlan",
      "implementationSha256": "4d48993d46d1404e9754b52556b09dfb965b3b7f95d39033fa6dfac36c9d5bdf",
      "transformations": [
        "FULL_PRICE_PRECISION",
        "MANDATORY_D06_ATR",
        "LEGACY_ATR_FALLBACK_REMOVED",
        "EXECUTABLE_FORMATTING_DEFERRED_TO_D04",
        "RAW_RR_ROUNDING_PRESERVED",
        "EXECUTABLE_RR_REPORTED_SEPARATELY"
      ]
    }
  },
  "rrPolicy": {
    "version": "core-v2-rr-policy-a-v1",
    "strategyIdentity": "core-v2-entry-v1",
    "exactMeasurementContract": "core-v2-exact-executable-rr-v1",
    "transformations": [
      "PRESERVE_V1_RAW_RR_TO_FIXED_2",
      "PLANNED_RR_FOR_NOMINAL_SCORING",
      "EXACT_D04_TP2_RR_FOR_EXECUTABLE_VALIDITY",
      "PRESERVE_A_PLUS_MIDPOINT_GEOMETRY",
      "PRESERVE_D01_EXECUTABLE_PLANNED_ENTRY",
      "D05_AND_IMMUTABLE_EVIDENCE_DEFERRED",
      "PRODUCTION_REGISTRATION_DISABLED"
    ],
    "implementationFiles": {
      "lib/core-v2-analytics.js": "bde40ab6e82fc2509fcf84c5f9135b30361674f7ca2adda0363b7ceeb3bb5e1b",
      "lib/core-v2-scoring.js": "b7bc0138014bad41889158291d95ba616ab0b0c7d2a0e48b3d4aa06d141b3e5a",
      "lib/core-v2-exact-rr.js": "ca9e1b6853b40e60e298197cf1458767cfb3cdb8b35cd504836b0542d7660ed4"
    },
    "adapters": {
      "applyCoreV2ExecutableGeometry": "9972c8a134c7c515abf58e015632159c4dc8c5105964b5d11e159de4c120d520",
      "calculateCoreV2PolicyARecommendation": "4d1bbc68a389c131c2838091e0b505bc3361effcbe36492d87a21d99b4e18e60",
      "isCoreV2PolicyAConfirmedAPlus": "193df98987c209e0b03d07920552a1eb790cdb4047ec65f470726a2da901b009",
      "calculateCoreV2PolicyAScannerOpportunity": "8633e8ef957d22f0219b97300025c1bd4045a032098ea5b2cefe67be822b06a8",
      "evaluateCoreV2PolicyAEligibility": "540db9113ca99197314f4a7a7e35cd25ee64e677447fc9437920d065dddd77b8",
      "measureCoreV2ExactExecutableRR": "fee45e8a759696705fc21a91913dbf12a093c424ef6ab621f7221dbb460c1ae3",
      "compareCoreV2ExactRR": "017f5afdcd5d8d6be956c711be1e88180b16610fb6c982c8b1e5a17ab13c65c8"
    }
  },
  "functions": [
    {
      "name": "calculateRSI",
      "startLine": 73,
      "endLine": 101,
      "sourceSha256": "316d3dac82b0f4383d6e1f0a71612fae538cc387b5def6689ea051c0eef04878",
      "transformation": "NONE"
    },
    {
      "name": "calculateEMA",
      "startLine": 104,
      "endLine": 116,
      "sourceSha256": "881be3d70144f7064fb7eff61df77a0e77cf09608be93924dc421498772eadd1",
      "transformation": "FULL_PRICE_PRECISION"
    },
    {
      "name": "calculateEMASeries",
      "startLine": 118,
      "endLine": 148,
      "sourceSha256": "ecabad21e50e25aa45da8bb78e0470ac596ddf7fe0e9557746f775387297510a",
      "transformation": "NONE"
    },
    {
      "name": "calculateMACD",
      "startLine": 150,
      "endLine": 220,
      "sourceSha256": "08be586ed1ddb7d98cc153ddaa7453e07d9e70b52458c0f0d08644eb101cb5f8",
      "transformation": "NONE"
    },
    {
      "name": "calculateLevels",
      "startLine": 222,
      "endLine": 234,
      "sourceSha256": "e4c62a24d1216d9ab071b343a2b328e056729c958f613740290ca773413b84d3",
      "transformation": "FULL_PRICE_PRECISION"
    },
    {
      "name": "calculateVolumeStats",
      "startLine": 256,
      "endLine": 271,
      "sourceSha256": "5660c1d2165007705decc69f1000628687eeeeadaf9c02b0a3b09881e0b7d340",
      "transformation": "NONE"
    },
    {
      "name": "calculateSwingLevels",
      "startLine": 273,
      "endLine": 282,
      "sourceSha256": "41777ebdd15a122e3e1e71cbfa05f3bb502f366349b5af0558ac9f15446e4cb8",
      "transformation": "FULL_PRICE_PRECISION"
    },
    {
      "name": "calculateBOS",
      "startLine": 284,
      "endLine": 294,
      "sourceSha256": "186834aa09d0d969a4c956fd73e295223153329e6897c087b76ad60b96dd4af6",
      "transformation": "NONE"
    },
    {
      "name": "calculateCHOCH",
      "startLine": 296,
      "endLine": 306,
      "sourceSha256": "7e111baedd1b8e6e608f7db7793b27b7580c1f6698c23fcdd64c1a6798e8653a",
      "transformation": "NONE"
    },
    {
      "name": "calculateLiquiditySweep",
      "startLine": 308,
      "endLine": 320,
      "sourceSha256": "15bd533c06e6849db702906633bcd994f9c16c53db37b1ea1a641893579b64e9",
      "transformation": "NONE"
    },
    {
      "name": "calculateFVG",
      "startLine": 321,
      "endLine": 352,
      "sourceSha256": "f771491541b8a4af32c458d1bc0f8e74738f25b0dbba8130a95cf512fcb2604b",
      "transformation": "FULL_PRICE_PRECISION"
    },
    {
      "name": "calculateOrderBlocks",
      "startLine": 353,
      "endLine": 388,
      "sourceSha256": "28553f986e5933b3b6069e13806440f540d54f20580f89cd0353854ef8d97bb1",
      "transformation": "FULL_PRICE_PRECISION"
    },
    {
      "name": "calculatePremiumDiscount",
      "startLine": 390,
      "endLine": 413,
      "sourceSha256": "e1e799b1e846b33492e61c626238207b28877f9c70a34737f435daa985433243",
      "transformation": "FULL_PRICE_PRECISION"
    },
    {
      "name": "calculateEqualHighLow",
      "startLine": 415,
      "endLine": 444,
      "sourceSha256": "3ccc8ae702344051ef8da35e2b00d6b9bd559ce4b69a3d165acab4fa35ebfcfd",
      "transformation": "FULL_PRICE_PRECISION"
    },
    {
      "name": "calculateImbalance",
      "startLine": 446,
      "endLine": 476,
      "sourceSha256": "a352da718198b109b1e47e2e56710c96848c6e5b30be392e00c9ff5f1922bf81",
      "transformation": "FULL_PRICE_PRECISION"
    },
    {
      "name": "calculateMSS",
      "startLine": 477,
      "endLine": 497,
      "sourceSha256": "82c765a68d0a6dd5c008dc5805ad999abd453fd5957b58f4f749ee2ab23cd8ca",
      "transformation": "NONE"
    },
    {
      "name": "calculateProbabilityScore",
      "startLine": 500,
      "endLine": 1206,
      "sourceSha256": "a738c398948685f26054232d2e19ce0da411bf6222ca745c47822d011f7f34f8",
      "transformation": "FORMATTING_NORMALIZATION"
    },
    {
      "name": "calculateSignalConfidence",
      "startLine": 1208,
      "endLine": 1506,
      "sourceSha256": "200777b828dbd3a4eaba470262aa3229a8306cb6411971d721c2dd387512ff5f",
      "transformation": "NONE"
    },
    {
      "name": "calculateAIAssessment",
      "startLine": 1508,
      "endLine": 1619,
      "sourceSha256": "7dac2b0aac296cba6adbe8c84fd1cd08c5418797e56e77f22871ee6196b88c2a",
      "transformation": "NONE"
    },
    {
      "name": "calculateMarketEnvironment",
      "startLine": 1620,
      "endLine": 1928,
      "sourceSha256": "04c846b8f04437d4deac3260cfbc3502737a8bd4c408fa387421bab4364f2575",
      "transformation": "NONE"
    },
    {
      "name": "calculateTradeReadiness",
      "startLine": 1930,
      "endLine": 2136,
      "sourceSha256": "c020973a2ff27864b20c5dc565110b23e0dd639094fb5509f5262babe958837c",
      "transformation": "NONE"
    },
    {
      "name": "calculateSmartMoneyScore",
      "startLine": 2566,
      "endLine": 2631,
      "sourceSha256": "80a6bd29ed2a0ba5e1fe4e64366700b604b81a5a315e90e644ce4c3250d66cf2",
      "transformation": "NONE"
    },
    {
      "name": "calculateMarketBias",
      "startLine": 2632,
      "endLine": 2724,
      "sourceSha256": "be5e24abf917c0d7e13e14a47c40abbfb46c88b8805285a543516bdafa731ebb",
      "transformation": "NONE"
    },
    {
      "name": "calculateRecommendation",
      "startLine": 2934,
      "endLine": 3189,
      "sourceSha256": "39f7052ad13a0dfd22f57d61e4ff5f109c006a39ffee3611d9419cda302f5a32",
      "transformation": "FORMATTING_NORMALIZATION"
    },
    {
      "name": "calculateScannerOpportunity",
      "startLine": 3555,
      "endLine": 3686,
      "sourceSha256": "34cf67d8beb31b34b4ada85b676da7abc1127623ed76e598d24ffbbb854d288b",
      "transformation": "NONE"
    },
    {
      "name": "isConfirmedAPlusTrade",
      "startLine": 7976,
      "endLine": 8014,
      "sourceSha256": "3e93ca719b52c3ee911a5cd6295227d10bf3c0afcdb640154e3337335c21306f",
      "transformation": "NONE"
    }
  ]
});

export const CORE_V2_TRANSFORMED_FUNCTION_HASHES = Object.freeze({
  calculateCoreV2PriceChange24h: '28390e7cb2a62c9fd326ec326ddc4afa0f9eb4fc82781d30f8489ca81c95e343',
  calculateCoreV2Trend: 'b76f5a5d17e4cb97eed867c96a93a4a6f75ea4ddd601bca400975a4447cc9c38',
  calculateRSI: '316d3dac82b0f4383d6e1f0a71612fae538cc387b5def6689ea051c0eef04878',
  calculateEMA: '55d5647b4f89ed4a78c2e716b5118aaf8d52d21463c2ad6c63ebded6e475a5df',
  calculateEMASeries: 'ecabad21e50e25aa45da8bb78e0470ac596ddf7fe0e9557746f775387297510a',
  calculateMACD: '08be586ed1ddb7d98cc153ddaa7453e07d9e70b52458c0f0d08644eb101cb5f8',
  calculateLevels: '9e31da8946f90d461fbad66ac6796f8a0e6001ce1d372931397075c2842acc24',
  calculateVolumeStats: '5660c1d2165007705decc69f1000628687eeeeadaf9c02b0a3b09881e0b7d340',
  calculateSwingLevels: '5129c65c7f7a6a39a423241b3340d0119b4ab9f2faf4ce77365518d4c6a97f3e',
  calculateBOS: '186834aa09d0d969a4c956fd73e295223153329e6897c087b76ad60b96dd4af6',
  calculateCHOCH: '7e111baedd1b8e6e608f7db7793b27b7580c1f6698c23fcdd64c1a6798e8653a',
  calculateLiquiditySweep: '15bd533c06e6849db702906633bcd994f9c16c53db37b1ea1a641893579b64e9',
  calculateFVG: 'ff879861b63648528ca7fdfc9e3ef82fbb1b6287455a62ac85790db26514aa26',
  calculateOrderBlocks: 'cf9ba6ab580004a56b0ec5b4373f5d196356303f6ad5255cfefb34dbc120286a',
  calculatePremiumDiscount: 'e895255781d0ec92efefb47e14924293a684be4dfbad34bbc841572d2508de81',
  calculateEqualHighLow: '9bda36f81aecf9db8dee2c2598e67a0ac172cc5d47330f0e0d7ccd89dc216f52',
  calculateImbalance: '83a71ca49d2b36ecc917597e3619b3c4e7afe838b292e206fc10706fe3a58e82',
  calculateMSS: '82c765a68d0a6dd5c008dc5805ad999abd453fd5957b58f4f749ee2ab23cd8ca',
  calculateProbabilityScore: 'b9094526f15f174cc6ff6d2d86746e8935db8a6c45d69fd62055e3e150e854f8',
  calculateSignalConfidence: '200777b828dbd3a4eaba470262aa3229a8306cb6411971d721c2dd387512ff5f',
  calculateAIAssessment: '7dac2b0aac296cba6adbe8c84fd1cd08c5418797e56e77f22871ee6196b88c2a',
  calculateMarketEnvironment: '04c846b8f04437d4deac3260cfbc3502737a8bd4c408fa387421bab4364f2575',
  calculateTradeReadiness: 'c020973a2ff27864b20c5dc565110b23e0dd639094fb5509f5262babe958837c',
  calculateSmartMoneyScore: '80a6bd29ed2a0ba5e1fe4e64366700b604b81a5a315e90e644ce4c3250d66cf2',
  calculateMarketBias: 'be5e24abf917c0d7e13e14a47c40abbfb46c88b8805285a543516bdafa731ebb',
  calculateRecommendation: '033c6a8e34e33e81c87b1c2bc1c9a0495dcd123706caa7e21d567f6e75637dab',
  calculateScannerOpportunity: '34cf67d8beb31b34b4ada85b676da7abc1127623ed76e598d24ffbbb854d288b',
  isConfirmedAPlusTrade: '3e93ca719b52c3ee911a5cd6295227d10bf3c0afcdb640154e3337335c21306f',
  calculateCoreV2RawTradePlan: '4d48993d46d1404e9754b52556b09dfb965b3b7f95d39033fa6dfac36c9d5bdf'
});

export function verifyCoreV2FormulaProvenance({ sourceCommit, sourceText, extractedFunctions,
  extractedSourceBlocks, snapshotFunctions, policySourceTexts, policyFunctions } = {}) {
  const fail=()=>{ const error=new Error('SOURCE_FORMULA_DIVERGED'); error.code='SOURCE_FORMULA_DIVERGED'; throw error; };
  if (sourceCommit !== CORE_V2_FORMULA_PROVENANCE.sourceCommit || typeof sourceText !== 'string' ||
      createHash('sha256').update(sourceText).digest('hex') !== CORE_V2_FORMULA_PROVENANCE.sourceFileSha256 ||
      !extractedFunctions || typeof extractedFunctions !== 'object') fail();
  for (const item of CORE_V2_FORMULA_PROVENANCE.functions) {
    const body=extractedFunctions[item.name];
    if (typeof body !== 'string' || createHash('sha256').update(body).digest('hex') !== item.sourceSha256) fail();
  }
  for (const item of CORE_V2_FORMULA_PROVENANCE.oracleDependencies) {
    const body=extractedFunctions[item.name];
    if (typeof body !== 'string' || createHash('sha256').update(body).digest('hex') !== item.sourceSha256) fail();
  }
  const rawSource=CORE_V2_FORMULA_PROVENANCE.rawGeometry.source;
  const rawBody=extractedFunctions[rawSource.name];
  if (typeof rawBody !== 'string' || createHash('sha256').update(rawBody).digest('hex') !== rawSource.sourceSha256) fail();
  const trend=CORE_V2_FORMULA_PROVENANCE.trend;
  const trendSource=extractedSourceBlocks?.[trend.source.name];
  if (typeof trendSource !== 'string' ||
      createHash('sha256').update(trendSource).digest('hex') !== trend.source.sourceSha256 ||
      JSON.stringify(trend.transformed.transformations) !== JSON.stringify(CORE_V2_TREND_TRANSFORMATIONS) ||
      trend.transformed.implementationSha256 !== CORE_V2_TRANSFORMED_FUNCTION_HASHES[trend.transformed.name]) fail();
  const priceChange=CORE_V2_FORMULA_PROVENANCE.priceChange24h;
  for (const source of priceChange.source) {
    const block=extractedSourceBlocks?.[source.name];
    if (typeof block !== 'string' || createHash('sha256').update(block).digest('hex') !== source.sourceSha256) fail();
  }
  if (JSON.stringify(priceChange.transformed.transformations) !==
      JSON.stringify(CORE_V2_PRICE_CHANGE_TRANSFORMATIONS) ||
      priceChange.transformed.implementationSha256 !==
        CORE_V2_TRANSFORMED_FUNCTION_HASHES[priceChange.transformed.name]) fail();
  const rawTransformed=CORE_V2_FORMULA_PROVENANCE.rawGeometry.transformed;
  if (JSON.stringify(rawTransformed.transformations) !==
      JSON.stringify(CORE_V2_RAW_GEOMETRY_TRANSFORMATIONS) ||
      rawTransformed.implementationSha256 !== CORE_V2_TRANSFORMED_FUNCTION_HASHES[rawTransformed.name]) fail();
  if (!snapshotFunctions || typeof snapshotFunctions !== 'object') fail();
  for (const [name, expected] of Object.entries(CORE_V2_TRANSFORMED_FUNCTION_HASHES)) {
    const body = snapshotFunctions[name];
    if (typeof body !== 'string' || createHash('sha256').update(body).digest('hex') !== expected) fail();
  }
  const policy=CORE_V2_FORMULA_PROVENANCE.rrPolicy;
  if (JSON.stringify(policy.transformations)!==JSON.stringify(CORE_V2_RR_POLICY_A_TRANSFORMATIONS) ||
      !policySourceTexts||typeof policySourceTexts!=='object'||!policyFunctions||typeof policyFunctions!=='object') fail();
  for (const [path,expected] of Object.entries(policy.implementationFiles)) {
    let body=policySourceTexts[path];
    if (path === 'lib/core-v2-analytics.js' && typeof body === 'string') {
      body=body.replace(`export ${snapshotFunctions.calculateCoreV2Trend}\n\n`, '');
      body=body.replace(`export ${snapshotFunctions.calculateCoreV2PriceChange24h}\n\n`, '');
    }
    if (typeof body!=='string'||createHash('sha256').update(body).digest('hex')!==expected) fail();
  }
  for (const [name,expected] of Object.entries(policy.adapters)) {
    const body=policyFunctions[name];
    if (typeof body!=='string'||createHash('sha256').update(body).digest('hex')!==expected) fail();
  }
  return true;
}
