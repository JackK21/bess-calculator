/**
 * PowerKeeper Analyst - Calculation Engine Core
 * Unified Modular Architecture (5 Modules):
 * - Module 1: PV Plant Engine (pvPlantEngine.js)
 * - Module 2: BESS Hardware & Config (bessConfig.js)
 * - Module 3: Intelligent Look-Ahead Dispatch (bessDispatchEngine.js)
 * - Module 4: Polish OSD & URE Tariffs (tariffOsdEngine.js)
 * - Module 5: Financial & Bankability Model (financialEngine.js)
 * - Ingestion: Polish OSD Load Profile CSV Parser (osdParser.js)
 */

export * from './bessConfig.js';
export * from './pvPlantEngine.js';
export * from './bessDispatchEngine.js';
export * from './tariffOsdEngine.js';
export * from './financialEngine.js';
export * from './osdParser.js';
export * from './polishHolidays.js';

import {
  POWERKEEPER_MODULE_KWH,
  POWERKEEPER_PRESETS,
  POWERKEEPER_INVERTER_MODELS,
  getInverterDefaultPrice,
  resolveBessConfig
} from './bessConfig.js';
import { generatePvProfileSeries, PV_MODES } from './pvPlantEngine.js';
import { runBessDispatch } from './bessDispatchEngine.js';
import {
  evaluateCapacityBasket,
  calculateDailyCapacityFee,
  calculateOsdExceedancePenalty,
  analyzeOsdMonthlyExceedances,
  findOptimalContractedPower,
  getSpotOrTariffPrice,
  calculateGridServicesRevenue,
  DEFAULT_TARIFF_PRICES,
  URE_CAPACITY_FEE_BASE_2026
} from './tariffOsdEngine.js';
import { isPolishWorkday } from './polishHolidays.js';
import { calculateFinancialMetrics } from './financialEngine.js';

export const BUILTIN_SAMPLE_PROFILES = [
  {
    id: 'zaklad-wtryskarki',
    filename: '1_OSD_PGE_Wtryskarki_Tworzyw_12M_15min.csv',
    shortName: '🏭 Wtryskarki Tworzyw (PGE)',
    shortNameEn: '🏭 Injection Molding (PGE)',
    title: 'Zakład Tworzyw Sztucznych z Wtryskarkami i Kompresorownią (12M OSD PGE)',
    titleEn: 'Injection Molding Plant & Compressors (12M PGE DSO Matrix)',
    description: 'Praca 2-zmianowa (06:00–22:00), ostre 15-min szczyty rozruchowe i docisku hydraulicznego do 172 kW (przekroczenia mocy umownej 120 kW).',
    descriptionEn: '2-shift production (06:00–22:00), sharp 15-min hydraulic clamp and compressor surge spikes up to 172 kW (exceeding 120 kW contracted power).',
    contractedPowerKw: 120,
    chargeLimitKw: 80,
    pvCapacityKwp: 100,
    powerKeeperModules: 8,
    inverterCount: 1,
    inverterKw: 80,
    bessPowerKw: 80
  },
  {
    id: 'piekarnia-piece',
    filename: '2_OSD_TAURON_Piekarnia_Piece_12M_15min.csv',
    shortName: '🥐 Piekarnia Piece (TAURON)',
    shortNameEn: '🥐 Bakery Electric Ovens (TAURON)',
    title: 'Piekarnia Przemysłowa z Piecami Elektrycznymi (12M OSD TAURON)',
    titleEn: 'Industrial Bakery with Batch Electric Ovens (12M TAURON DSO Matrix)',
    description: 'Nocne wypieki (01:15–05:45) z uderzeniami mocy pieców wsadowych do 142 kW (przekroczenia mocy 90 kW) oraz wypiek południowy.',
    descriptionEn: 'Night baking (01:15–05:45) with oven batch power surges up to 142 kW (exceeding 90 kW contracted power) plus midday baking.',
    contractedPowerKw: 90,
    chargeLimitKw: 65,
    pvCapacityKwp: 65,
    powerKeeperModules: 8,
    inverterCount: 1,
    inverterKw: 80,
    bessPowerKw: 80
  },
  {
    id: 'logistyka-ev',
    filename: '3_OSD_ENEA_Baza_Logistyczna_EV_12M_15min.csv',
    shortName: '🚚 Hub Kurierski EV (ENEA)',
    shortNameEn: '🚚 Courier EV Hub (ENEA)',
    title: 'Baza Logistyczna z Szybkimi Ładowarkami Floty EV DC (12M OSD ENEA)',
    titleEn: 'Logistics Hub with Fleet DC EV Fast Chargers (12M ENEA DSO Matrix)',
    description: 'Popołudniowo-wieczorny powrót kurierów i ładowanie DC (16:30–20:30) do 158 kW w drogim szczycie taryfy B21 i oknie opłaty mocowej.',
    descriptionEn: 'Evening courier van return and DC fast charging surge (16:30–20:30) up to 158 kW in peak tariff & capacity fee window.',
    contractedPowerKw: 100,
    chargeLimitKw: 70,
    pvCapacityKwp: 80,
    powerKeeperModules: 8,
    inverterCount: 1,
    inverterKw: 80,
    bessPowerKw: 80
  },
  {
    id: 'chlodnia-24h',
    filename: '4_OSD_ENERGA_Chlodnia_Mroznia_12M_15min.csv',
    shortName: '❄️ Chłodnia Mroźnia 24/7 (ENERGA)',
    shortNameEn: '❄️ Cold Storage 24/7 (ENERGA)',
    title: 'Chłodnia Składowa i Mroźnia Głęboka 24/7 (12M OSD ENERGA)',
    titleEn: 'Deep Freeze & Cold Storage 24/7 with Defrost (12M ENERGA DSO Matrix)',
    description: 'Praca całodobowa 24/7, cykliczne odszranianie elektryczne parowników co 4-5h wybijające do 128 kW (przekroczenia mocy 95 kW).',
    descriptionEn: '24/7 refrigeration, cyclic electric evaporator defrost heater spikes every 4-5h up to 128 kW (exceeding 95 kW contracted power).',
    contractedPowerKw: 95,
    chargeLimitKw: 70,
    pvCapacityKwp: 90,
    powerKeeperModules: 4,
    inverterCount: 1,
    inverterKw: 50,
    bessPowerKw: 50
  },
  {
    id: 'biuro-hvac',
    filename: '5_OSD_PGE_Biurowiec_HVAC_12M_15min.csv',
    shortName: '🏢 Biurowiec HVAC (PGE)',
    shortNameEn: '🏢 Office Building HVAC (PGE)',
    title: 'Biurowiec Klasy A ze Szczytami Chłodniczymi HVAC (12M OSD PGE)',
    titleEn: 'Class A Office Park with Summer Chiller HVAC Spikes (12M PGE DSO Matrix)',
    description: 'Serwerownia 20 kW 24/7, letnie upały i agregaty wody lodowej HVAC do 102 kW (przekroczenia mocy umownej 75 kW).',
    descriptionEn: '24/7 20 kW server room, summer heatwave chiller spikes up to 102 kW (exceeding 75 kW contracted power).',
    contractedPowerKw: 75,
    chargeLimitKw: 50,
    pvCapacityKwp: 50,
    powerKeeperModules: 4,
    inverterCount: 1,
    inverterKw: 50,
    bessPowerKw: 50
  },
  {
    id: 'przetwornia-suszarnia',
    filename: '6_OSD_TAURON_Przetwornia_Suszarnia_12M_15min.csv',
    shortName: '🌾 Przetwórnia & Suszarnia (TAURON)',
    shortNameEn: '🌾 Agri-Dryer & Processing (TAURON)',
    title: 'Przetwórnia Agro i Suszarnia Zbóż z Sezonem Jesiennym (12M OSD TAURON)',
    titleEn: 'Agri-food Processing & Grain Dryer Harvest Season (12M TAURON DSO Matrix)',
    description: 'Skrajna sezonowość: 9 m-cy mały pobór (20 kW), jesień (wrzesień-listopad) suszenie zbóż i kukurydzy do 136 kW ponad moc umowną 85 kW.',
    descriptionEn: 'Extreme seasonality: 9 idle months (20 kW), autumn harvest continuous grain drying spikes up to 136 kW (exceeding 85 kW).',
    contractedPowerKw: 85,
    chargeLimitKw: 60,
    pvCapacityKwp: 75,
    powerKeeperModules: 8,
    inverterCount: 1,
    inverterKw: 80,
    bessPowerKw: 80
  },
  {
    id: 'huta-odlewnia-megawat',
    filename: '7_OSD_Huta_Odlewnia_Przemysl_12M_15min.csv',
    shortName: '⚡ Huta & Odlewnia (400 kW)',
    shortNameEn: '⚡ Heavy Foundry & Melting (400 kW)',
    title: 'Zakład Przemysłowy z Piecami Indukcyjnymi i Odlewnią (Skala Megawatowa)',
    titleEn: 'Heavy Industrial Foundry & Induction Melting (Megawatt Scale Benchmark)',
    description: 'Ciągły pobór bazowy 380–520 kW z pikami do 580 kW (moc umowna 380 kW). Wymaga kaskady do 4 falowników SH125CX (500 kW PCS) i 16–20 wież (800–1000 kWh).',
    descriptionEn: 'Continuous heavy load 380–520 kW with spikes up to 580 kW (contracted 380 kW). Requires multi-inverter cascade (up to 4x SH125CX = 500 kW PCS + 16–20 towers = 800–1000 kWh).',
    contractedPowerKw: 380,
    chargeLimitKw: 350,
    pvCapacityKwp: 400,
    powerKeeperModules: 64,
    inverterCount: 4,
    inverterKw: 125,
    bessPowerKw: 500
  }
];

/**
 * Główna funkcja orkiestracji symulacji audytu BESS i PV
 * Integruje 5 modułów obliczeniowych i zwraca spójne wyniki dla interfejsu App.jsx
 */
export function runPowerKeeperSimulation(parsedProfile, params = {}) {
  if (!parsedProfile || parsedProfile.error || !parsedProfile.points?.length) {
    return null;
  }

  const {
    enableBess = true,
    enablePeakShaving = true,
    enableArbitrage = true,
    contractedPowerKw = 120.0,
    chargeLimitKw = 60.0,
    osdNetworkRatePlnKwMonth = 25.0,
    osdMeterType = 'interval',
    ureCapacityFeeBasePlnKwh = URE_CAPACITY_FEE_BASE_2026,
    inputUnitMode = 'auto',
    enableDegradation = false,
    degradationRate = 1.8,
    enableFinancing = false,
    loanInterestRate = 7.5,
    loanTermYears = 7,
    pvCapacityKwp = 50.0,
    pvCapexPerKwp = 2800,
    pvOrientation = 'south',
    pvCouplingMode = 'dc_hybrid',
    pvExportPricePlnKwh = 0.35,
    peakShavingSafetyMarginPct = 5,
    allowUreWindowRecovery = false,
    tariffMode = 'tou',
    tariffGroup = 'B21',
    priceKwhDay = DEFAULT_TARIFF_PRICES.priceKwhDay,
    priceKwhNight = DEFAULT_TARIFF_PRICES.priceKwhNight,
    priceKwhPeak = DEFAULT_TARIFF_PRICES.priceKwhPeak,
    lite = false
  } = params;

  const normalizedPriceParams = {
    ...params,
    tariffMode,
    tariffGroup,
    priceKwhDay,
    priceKwhNight,
    priceKwhPeak
  };

  // 1. Rozwiązanie konfiguracji sprzętowej PowerKeeper (Moduł 2)
  const bessConfig = resolveBessConfig(params);
  const nominalBessCapacityKwh = enableBess ? bessConfig.nominalCapacityKwh : 0;
  const effectiveBessPowerKw = enableBess ? bessConfig.effectivePowerKw : 0;
  const batteryCapexPln = enableBess ? bessConfig.capexBatteryPln : 0;
  const totalCapexPln = enableBess ? bessConfig.totalCapexPln : 0;

  const points = parsedProfile.points;
  const dt = params.overrideDt ? Number(params.overrideDt) : parsedProfile.detectedDt;

  const unitToUse =
    inputUnitMode && inputUnitMode !== 'auto'
      ? inputUnitMode
      : parsedProfile.detectedUnit && parsedProfile.detectedUnit !== 'auto'
      ? parsedProfile.detectedUnit
      : 'kw';
  const powerMultiplier = unitToUse === 'kw' ? 1.0 : 1.0 / dt;

  const exportUnitToUse =
    inputUnitMode && inputUnitMode !== 'auto'
      ? inputUnitMode
      : parsedProfile.detectedExportUnit && parsedProfile.detectedExportUnit !== 'auto'
      ? parsedProfile.detectedExportUnit
      : unitToUse;
  const exportPowerMultiplier = exportUnitToUse === 'kw' ? 1.0 : 1.0 / dt;

  // 2. Generowanie profilu fotowoltaiki (Moduł 1) — z opcjonalnym cache dla matrycy doboru
  const { actualGenSeries, forecastGenSeries, pvFallbackUsed } =
    params._precomputedPv ||
    generatePvProfileSeries(points, {
      pvMode: params.pvMode || PV_MODES.SIMULATION_PURE,
      pvCapacityKwp,
      existingPvKwp: params.existingPvKwp || 0,
      expansionPvKwp: params.expansionPvKwp || 0,
      orientation: pvOrientation || params.pvOrientation || 'south',
      region: params.pvRegion || 'central',
      enableOnlineWeather: Boolean(params.enableOnlineWeather),
      onlineWeatherData: params.onlineWeatherData || null,
      weatherConfidencePct: params.weatherConfidencePct !== undefined ? params.weatherConfidencePct : 90,
      exportPowerMultiplier
    });

  // 2B. Przychody z Usług Sieciowych i Rynku Mocy (wyznaczane przed dispatchem, bo FCR rezerwuje moc PCS)
  const gridServices = calculateGridServicesRevenue({
    nominalCapacityKwh: nominalBessCapacityKwh,
    effectivePowerKw: effectiveBessPowerKw,
    enableDsr: params.enableDsr,
    dsrRatePlnPerMwYr: params.dsrRatePlnPerMwYr,
    enableCapacityMarket: params.enableCapacityMarket,
    capacityMarketRatePlnPerKwYr: params.capacityMarketRatePlnPerKwYr,
    capacityMarketDeratingFactor: params.capacityMarketDeratingFactor,
    enableFcr: params.enableFcr,
    fcrRatePlnPerMwYr: params.fcrRatePlnPerMwYr,
    fcrReserveShare: params.fcrReserveShare,
    aggregatorFeePct: params.aggregatorFeePct
  });

  // Prekalkulacja wektora cen energii (z opcjonalnym cache dla matrycy doboru)
  let priceSeries = params._precomputedPrices;
  if (!priceSeries) {
    priceSeries = new Float32Array(points.length);
    for (let i = 0; i < points.length; i++) {
      priceSeries[i] = getSpotOrTariffPrice(points[i], normalizedPriceParams);
    }
  }

  // 3. Dispatch magazynu energii (Moduł 3)
  const dispatchResult = runBessDispatch({
    points,
    actualPvSeries: actualGenSeries,
    forecastPvSeries: forecastGenSeries,
    bessConfig,
    dispatchParams: {
      enableBess,
      enablePeakShaving,
      enableArbitrage,
      contractedPowerKw,
      chargeLimitKw,
      dt,
      powerMultiplier,
      priceKwhNight,
      priceKwhPeak,
      enableDegradation,
      degradationRate,
      pvCouplingMode,
      fcrReservedPowerKw: gridServices.fcrReservedPowerKw,
      peakShavingSafetyMarginPct,
      allowUreWindowRecovery,
      priceSeries,
      tariffGroup
    }
  });

  const {
    gridPowerAfterSeries,
    dischargeSeries,
    dischargePeakSeries,
    dischargeArbSeries,
    chargePvSeries,
    chargeGridSeries,
    socSeries,
    pvAcDeliveredSeries,
    effectivePvSeries,
    maxKwBefore,
    maxKwAfter,
    monthlyStats,
    heatmapGrid,
    totalDischargeKwh,
    totalChargePvKwh,
    totalChargeGridKwh,
    dcCoupledBonusKwh,
    peakEventsCount,
    maxSingleEventKwh,
    p95EventKwh,
    socDepletionEventsCount
  } = dispatchResult;

  // 4. Kalkulacje taryfowe i rynkowe (Moduł 4)
  const nSteps = points.length;
  let totalLoadKwh = 0;
  let totalPvGenKwh = 0;
  // Rejestry dobowe dni roboczych (Pn–Pt bez świąt) dla Opłaty Mocowej URE (art. 70a)
  const dailyUreBaseline = new Map();
  const dailyUrePvOnly = new Map();
  const dailyUreAfter = new Map();

  let energyCostBaselineNoPvNoBessPln = 0;
  let energyCostPvOnlyPln = 0;
  let energyCostWithPowerKeeperPln = 0;
  let totalGridChargingCostPln = 0;
  let totalPvDirectSelfUseKwh = 0;
  let dcCoupledBonusPln = 0;

  // Potrzeby własne BESS (BMS/HVAC standby ~0.25% pojemności znamionowej, tj. 0.25 kW dla 100 kWh)
  const auxStandbyPowerKw =
    enableBess && nominalBessCapacityKwh > 0
      ? params.auxStandbyPowerKw !== undefined
        ? Number(params.auxStandbyPowerKw)
        : nominalBessCapacityKwh * 0.0025
      : 0;
  const totalAuxStandbyKwh = auxStandbyPowerKw * nSteps * dt;
  const isProsumerMicro = (pvCapacityKwp || 0) <= 50;

  const chartData = [];

  for (let i = 0; i < nSteps; i++) {
    const pt = points[i];
    const loadKw = Math.max(0, pt.val * powerMultiplier);
    const rawPvKw = actualGenSeries[i];
    const pvKw = effectivePvSeries ? effectivePvSeries[i] : rawPvKw;
    const gridAfterKw = gridPowerAfterSeries[i];
    const netLoadAfterPvKw = Math.max(0, loadKw - rawPvKw);
    const spotPrice = priceSeries[i];

    const stepLoadKwh = loadKw * dt;
    const stepGridBeforeKwh = netLoadAfterPvKw * dt;
    const stepGridAfterKwh = gridAfterKw * dt;
    const stepPvDirectUseKwh = Math.min(loadKw, pvKw) * dt;
    totalPvDirectSelfUseKwh += stepPvDirectUseKwh;

    // Wycena eksportu PV (P1-9): prosument <= 50 kWp ma 0 przy ujemnej cenie; > 50 kWp sprzedaż rynkowa
    const exportPrice =
      params.tariffMode === 'dynamic' || params.tariffGroup === 'RDN'
        ? isProsumerMicro
          ? Math.max(0, spotPrice)
          : spotPrice
        : Math.max(0, pvExportPricePlnKwh);

    const pvExportBeforeKwh = Math.max(0, rawPvKw - loadKw) * dt;
    const pvExportAfterKwh = Math.max(0, pvKw - loadKw - chargePvSeries[i]) * dt;
    const stepAuxCostPln = auxStandbyPowerKw * dt * spotPrice;

    totalLoadKwh += stepLoadKwh;
    totalPvGenKwh += pvKw * dt;

    energyCostBaselineNoPvNoBessPln += stepLoadKwh * spotPrice;
    energyCostPvOnlyPln += stepGridBeforeKwh * spotPrice - pvExportBeforeKwh * exportPrice;
    energyCostWithPowerKeeperPln += stepGridAfterKwh * spotPrice - pvExportAfterKwh * exportPrice + stepAuxCostPln;

    if (chargeGridSeries[i] > 0) {
      totalGridChargingCostPln += chargeGridSeries[i] * dt * spotPrice;
    }

    if (enableArbitrage && chargePvSeries[i] > 0) {
      dcCoupledBonusPln += (chargePvSeries[i] * dt * 0.065) * spotPrice;
    }

    const hour = pt.date.getHours();
    const isWorkday = isPolishWorkday(pt.date);
    const isUrePeakHour = isWorkday && hour >= 7 && hour < 22;

    // Art. 70a ustawy o rynku mocy: klasyfikacja ΔS dotyczy wyłącznie dni roboczych (Pn–Pt bez świąt)
    if (isWorkday) {
      const month = pt.date.getMonth() + 1;
      const dateKey = `${pt.date.getFullYear()}-${String(month).padStart(2, '0')}-${String(pt.date.getDate()).padStart(2, '0')}`;
      const ensureRec = map => {
        let r = map.get(dateKey);
        if (!r) {
          r = { dateKey, month, peakKwh: 0, peakHoursCount: 0, offPeakKwh: 0, offPeakHoursCount: 0 };
          map.set(dateKey, r);
        }
        return r;
      };
      const rBase = ensureRec(dailyUreBaseline);
      const rPv = ensureRec(dailyUrePvOnly);
      const rAfter = ensureRec(dailyUreAfter);

      if (isUrePeakHour) {
        rBase.peakKwh += stepLoadKwh;
        rBase.peakHoursCount += dt;
        rPv.peakKwh += stepGridBeforeKwh;
        rPv.peakHoursCount += dt;
        rAfter.peakKwh += stepGridAfterKwh;
        rAfter.peakHoursCount += dt;
      } else {
        rBase.offPeakKwh += stepLoadKwh;
        rBase.offPeakHoursCount += dt;
        rPv.offPeakKwh += stepGridBeforeKwh;
        rPv.offPeakHoursCount += dt;
        rAfter.offPeakKwh += stepGridAfterKwh;
        rAfter.offPeakHoursCount += dt;
      }
    }

    if (!lite) {
      chartData.push({
        time: `${pt.date.getFullYear()}-${String(pt.date.getMonth() + 1).padStart(2, '0')}-${String(pt.date.getDate()).padStart(2, '0')} ${String(hour).padStart(2, '0')}:${String(pt.date.getMinutes()).padStart(2, '0')}`,
        timestamp: pt.date.getTime(),
        originalLoadKw: Number(loadKw.toFixed(2)),
        gridPowerKw: Number(gridAfterKw.toFixed(2)),
        contractedPowerKw: Number(contractedPowerKw.toFixed(2)),
        pvGenKw: Number(pvKw.toFixed(2)),
        pvAcDeliveredKw: Number((pvAcDeliveredSeries ? pvAcDeliveredSeries[i] : pvKw).toFixed(2)),
        bessChargePvKw: Number((-chargePvSeries[i]).toFixed(2)),
        bessChargeGridKw: Number((-chargeGridSeries[i]).toFixed(2)),
        bessDischargePeakKw: Number(dischargePeakSeries[i].toFixed(2)),
        bessDischargeArbKw: Number(dischargeArbSeries[i].toFixed(2)),
        batterySoc: socSeries[i],
        spotPricePln: Number((spotPrice ?? 0.68).toFixed(3))
      });
    }
  }

  const datasetSpanDays = Math.max(1, (points[points.length - 1].date.getTime() - points[0].date.getTime()) / 86400000);
  const effectiveDays = (nSteps * dt) / 24;
  const annualMultiplier = effectiveDays > 0 ? 365 / effectiveDays : 1.0;
  const isPartialYear = effectiveDays < 330;
  const isMultiYear = effectiveDays > 380;

  // Ewaluacja koszyków opłaty mocowej URE K1–K4 per dzień roboczy (art. 70a Dz.U. 2025/610)
  const ureRates = params.ureCapacityFeeQuarterlyRates || ureCapacityFeeBasePlnKwh;
  const basketEvalBaseline = calculateDailyCapacityFee(dailyUreBaseline.values(), ureRates);
  const basketEvalBefore = calculateDailyCapacityFee(dailyUrePvOnly.values(), ureRates);
  const basketEvalAfter = calculateDailyCapacityFee(dailyUreAfter.values(), ureRates);

  const annualUreCapacityFeeBaselinePln = basketEvalBaseline.totalFeePln * annualMultiplier;
  const annualUreCapacityFeeBeforePln = basketEvalBefore.totalFeePln * annualMultiplier;
  const annualUreCapacityFeeAfterPln = basketEvalAfter.totalFeePln * annualMultiplier;
  const annualUreCapacityFeeSavingsPln = Math.max(0, annualUreCapacityFeeBeforePln - annualUreCapacityFeeAfterPln);
  const annualUreCapacityFeeSavingsCombinedPln = Math.max(0, annualUreCapacityFeeBaselinePln - annualUreCapacityFeeAfterPln);

  // Kary OSD za przekroczenia (Dz.U. 2026 poz. 1182 §53) — 3 spójne scenariusze: Baseline (bez PV), Samo PV, PV+BESS
  let totalOsdPenaltiesBaselinePln = 0;
  let totalOsdPenaltiesPvOnlyPln = 0;
  let totalOsdPenaltiesAfterPln = 0;
  let maxKwPvOnly = 0;
  const monthlyBreakdown = [];
  const monthlyOrigLists = [];
  const monthlyPvOnlyLists = [];
  const monthlyAfterBessLists = [];

  for (const m of monthlyStats.values()) {
    const origHours = m.hourlyMaxOrig || [m.maxKwOrig];
    const pvOnlyHours = m.hourlyMaxPvOnly || [m.maxKwPvOnly ?? m.maxKwOrig];
    const afterHours = m.hourlyMaxAfterBess || [m.maxKwAfterBess];
    monthlyOrigLists.push(origHours);
    monthlyPvOnlyLists.push(pvOnlyHours);
    monthlyAfterBessLists.push(afterHours);

    if ((m.maxKwPvOnly ?? m.maxKwOrig) > maxKwPvOnly) {
      maxKwPvOnly = m.maxKwPvOnly ?? m.maxKwOrig;
    }

    const deltaPBefore = Math.max(0, m.maxKwOrig - contractedPowerKw);
    const deltaPPvOnly = Math.max(0, (m.maxKwPvOnly ?? m.maxKwOrig) - contractedPowerKw);
    const deltaPAfter = Math.max(0, m.maxKwAfterBess - contractedPowerKw);

    const excBaseline = analyzeOsdMonthlyExceedances(origHours, contractedPowerKw, osdNetworkRatePlnKwMonth, osdMeterType);
    const excPvOnly = analyzeOsdMonthlyExceedances(pvOnlyHours, contractedPowerKw, osdNetworkRatePlnKwMonth, osdMeterType);
    const excAfter = analyzeOsdMonthlyExceedances(afterHours, contractedPowerKw, osdNetworkRatePlnKwMonth, osdMeterType);

    const penaltyBeforePln = excBaseline.penaltyPln;
    const penaltyPvOnlyPln = excPvOnly.penaltyPln;
    const penaltyAfterPln = excAfter.penaltyPln;

    totalOsdPenaltiesBaselinePln += penaltyBeforePln;
    totalOsdPenaltiesPvOnlyPln += penaltyPvOnlyPln;
    totalOsdPenaltiesAfterPln += penaltyAfterPln;

    monthlyBreakdown.push({
      month: m.month,
      maxKwOrig: Number(m.maxKwOrig.toFixed(1)),
      maxKwPvOnly: Number((m.maxKwPvOnly ?? m.maxKwOrig).toFixed(1)),
      maxKwAfterBess: Number(m.maxKwAfterBess.toFixed(1)),
      shavedKw: Number(Math.max(0, (m.maxKwPvOnly ?? m.maxKwOrig) - m.maxKwAfterBess).toFixed(1)),
      deltaPBefore: Number(deltaPBefore.toFixed(1)),
      deltaPPvOnly: Number(deltaPPvOnly.toFixed(1)),
      deltaPAfter: Number(deltaPAfter.toFixed(1)),
      exceedanceHoursBefore: excBaseline.exceedanceHours,
      exceedanceHoursPvOnly: excPvOnly.exceedanceHours,
      exceedanceHoursAfter: excAfter.exceedanceHours,
      sumTop10BeforeKw: Number(excBaseline.sumTop10Kw.toFixed(1)),
      sumTop10PvOnlyKw: Number(excPvOnly.sumTop10Kw.toFixed(1)),
      sumTop10AfterKw: Number(excAfter.sumTop10Kw.toFixed(1)),
      penaltyBeforePln: Number(penaltyBeforePln.toFixed(0)),
      penaltyPvOnlyPln: Number(penaltyPvOnlyPln.toFixed(0)),
      penaltyAfterPln: Number(penaltyAfterPln.toFixed(0)),
      penaltySavedPln: Number(Math.max(0, penaltyPvOnlyPln - penaltyAfterPln).toFixed(0)),
      loadKwh: Number(m.loadKwh.toFixed(0)),
      bessDischargedKwh: Number(m.bessDischargedKwh.toFixed(0))
    });
  }

  // Atrybucja unikniętych kar (surowe kary przy obecnej mocy umownej — informacyjnie)
  const annualAvoidedOsdPenaltyBessOnlyPln = enablePeakShaving
    ? Math.max(0, totalOsdPenaltiesPvOnlyPln - totalOsdPenaltiesAfterPln) * annualMultiplier
    : 0;
  const annualAvoidedOsdPenaltyCombinedPln = enablePeakShaving
    ? Math.max(0, totalOsdPenaltiesBaselinePln - totalOsdPenaltiesAfterPln) * annualMultiplier
    : 0;
  const annualAvoidedOsdPenaltyPln = annualAvoidedOsdPenaltyBessOnlyPln;

  // Racjonalny scenariusz bazowy (P0-3): optymalna moc umowna bez BESS vs z BESS (§54 ust. 2 +10% przy obniżeniu)
  const powerCostOptimalBaseline = findOptimalContractedPower(
    monthlyOrigLists,
    contractedPowerKw,
    osdNetworkRatePlnKwMonth,
    osdMeterType,
    annualMultiplier,
    { allowReduction: false }
  );
  const powerCostOptimalPvOnly = findOptimalContractedPower(
    monthlyPvOnlyLists,
    contractedPowerKw,
    osdNetworkRatePlnKwMonth,
    osdMeterType,
    annualMultiplier,
    { allowReduction: false }
  );
  const powerCostOptimalWithBess = findOptimalContractedPower(
    monthlyAfterBessLists,
    contractedPowerKw,
    osdNetworkRatePlnKwMonth,
    osdMeterType,
    annualMultiplier,
    { allowReduction: true, safetyMarginPct: 5 }
  );

  const powerShavedKw = enablePeakShaving ? Math.max(0, maxKwPvOnly - maxKwAfter) : 0;
  const annualContractedPowerSavingsPln = 0; // Zastąpione spójną optymalizacją mocy umownej (powerCostOptimalPvOnly vs powerCostOptimalWithBess)
  const annualPeakShavingSavingsPln = enablePeakShaving
    ? Math.max(0, powerCostOptimalPvOnly.totalAnnualPowerCostPln - powerCostOptimalWithBess.totalAnnualPowerCostPln)
    : 0;
  const annualPeakShavingSavingsCombinedPln = enablePeakShaving
    ? Math.max(0, powerCostOptimalBaseline.totalAnnualPowerCostPln - powerCostOptimalWithBess.totalAnnualPowerCostPln)
    : 0;

  // Oszczędności BESS-Only (ze znakiem — straty RTE i koszt ładowania z sieci nie są maskowane do 0)
  const rawEnergySavingsBessOnlyPln = (energyCostPvOnlyPln - energyCostWithPowerKeeperPln) * annualMultiplier;
  const annualEnergySavingsBessOnlyPln = enableBess ? rawEnergySavingsBessOnlyPln : 0;
  const effectiveUreSavingsPln = (enablePeakShaving || enableArbitrage) ? annualUreCapacityFeeSavingsPln : 0;
  const annualSavingsBessOnlyPln = enableBess
    ? annualPeakShavingSavingsPln + effectiveUreSavingsPln + annualEnergySavingsBessOnlyPln + gridServices.totalAnnualGridRevenuePln
    : 0;

  // Oszczędności Projektu Łączonego (PV + BESS)
  const annualEnergySavingsTotalWithPvPln = (energyCostBaselineNoPvNoBessPln - energyCostWithPowerKeeperPln) * annualMultiplier;
  const annualSavingsCombinedPvBessPln = enableBess
    ? annualPeakShavingSavingsCombinedPln + annualUreCapacityFeeSavingsCombinedPln + annualEnergySavingsTotalWithPvPln + gridServices.totalAnnualGridRevenuePln
    : (energyCostBaselineNoPvNoBessPln - energyCostPvOnlyPln) * annualMultiplier;

  const pvEstimatedCapexPln = (params.pvCapacityKwp || 0) * pvCapexPerKwp;
  const totalCombinedCapexPln = totalCapexPln + pvEstimatedCapexPln;

  // 5. Metryki finansowe i model bankowy (Moduł 5)
  const finMetrics = calculateFinancialMetrics({
    bessCapexPln: totalCapexPln,
    pvCapexPln: pvEstimatedCapexPln,
    annualSavingsBessOnlyPln,
    annualGridServicesRevenuePln: gridServices.totalAnnualGridRevenuePln,
    annualSavingsPvOnlyPln: Math.max(0, energyCostBaselineNoPvNoBessPln - energyCostPvOnlyPln) * annualMultiplier,
    annualSavingsCombinedPln: annualSavingsCombinedPvBessPln,
    annualDischargeKwh: totalDischargeKwh * annualMultiplier,
    annualChargingEnergyCostPln: totalGridChargingCostPln * annualMultiplier,
    discountRatePct: params.discountRatePct !== undefined ? Number(params.discountRatePct) : 7.0,
    enableDegradation,
    annualDegradationPct: degradationRate,
    omRatePct: params.omRatePct !== undefined ? Number(params.omRatePct) : 1.0,
    energyEscalationPct: params.energyEscalationPct !== undefined ? Number(params.energyEscalationPct) : 3.5,
    enableCitTax: Boolean(params.enableCitTax),
    citTaxRatePct: params.citTaxRatePct !== undefined ? Number(params.citTaxRatePct) : 19.0,
    enableFinancing,
    loanInterestRatePct: loanInterestRate,
    loanTermYears
  });

  const dayNames = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Ndz'];
  const dayNamesEn = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const heatmapData = lite
    ? []
    : heatmapGrid.map((hoursArr, dow) => ({
        day: dayNames[dow],
        dayEn: dayNamesEn[dow],
        hours: hoursArr.map((cell, hr) => ({
          hour: hr,
          avgBeforeKw: cell.count > 0 ? Number((cell.sumBefore / cell.count).toFixed(1)) : 0,
          avgAfterKw: cell.count > 0 ? Number((cell.sumAfter / cell.count).toFixed(1)) : 0
        }))
      }));

  const annualTotalSavingsPln = enableBess ? annualSavingsBessOnlyPln : (energyCostBaselineNoPvNoBessPln - energyCostPvOnlyPln) * annualMultiplier;
  // Poprawiona autokonsumpcja PV (P2-7): bezpośrednie zużycie PV + rozładowanie energii naładowanej z PV (BEZ energii z sieci!)
  const pvStoredDischargeKwh = Math.min(totalDischargeKwh, totalChargePvKwh * (bessConfig.dcRoundTripEfficiency || 0.931));
  const selfSufficiencyPct = totalLoadKwh > 0
    ? Math.min(100, Math.round(((totalPvDirectSelfUseKwh + pvStoredDischargeKwh) / totalLoadKwh) * 100))
    : 0;

  // Cykle EFC i gwarancja (P1-8)
  const annualEfcCycles =
    nominalBessCapacityKwh > 0
      ? Number(((totalDischargeKwh * annualMultiplier) / nominalBessCapacityKwh).toFixed(1))
      : 0;
  const warrantyCycleCap = 8760;
  const warrantyLimitYears =
    annualEfcCycles > 0 ? Number(Math.min(15, warrantyCycleCap / annualEfcCycles).toFixed(1)) : 15;

  // Flagi zgodności regulacyjnej (P2-6)
  const requiresOsdStorageRegistry = effectiveBessPowerKw > 50;
  const requiresUreConcession = effectiveBessPowerKw > 10000;
  const ncRfgType =
    effectiveBessPowerKw >= 75000
      ? 'D'
      : effectiveBessPowerKw >= 10000
      ? 'C'
      : effectiveBessPowerKw >= 200
      ? 'B'
      : 'A';

  // Kontrola wiarygodności jednostki (P1-11)
  const isUnitAmbiguous =
    (inputUnitMode === 'auto' || !inputUnitMode) &&
    (!parsedProfile.detectedUnit ||
      parsedProfile.detectedUnit === 'auto' ||
      parsedProfile.unitDetectionSource === 'metadata_hint');
  const isUnitLowPlausibility =
    unitToUse === 'kw' && contractedPowerKw > 0 && maxKwBefore > 0 && maxKwBefore < contractedPowerKw * 0.35;

  return {
    metrics: {
      ppeCode: parsedProfile.ppeCode,
      detectedDt: dt,
      detectedUnit: parsedProfile.detectedUnit || 'auto',
      unitDetectionSource: parsedProfile.unitDetectionSource || 'none',
      effectiveInputUnit: unitToUse,
      detectedExportUnit: parsedProfile.detectedExportUnit || 'auto',
      inputPowerMultiplier: Number(powerMultiplier.toFixed(4)),
      exportPowerMultiplier: Number(exportPowerMultiplier.toFixed(4)),
      isUnitAmbiguous,
      isUnitLowPlausibility,
      annualAuxStandbyKwh: Math.round(totalAuxStandbyKwh * annualMultiplier),
      annualEfcCycles,
      warrantyLimitYears,
      peakEventsCount,
      maxSingleEventKwh,
      p95EventKwh,
      socDepletionEventsCount,
      requiresOsdStorageRegistry,
      requiresUreConcession,
      ncRfgType,
      enableBess,
      enablePeakShaving,
      enableArbitrage,
      enableDsr: !!params.enableDsr,
      enableCapacityMarket: !!params.enableCapacityMarket,
      enableFcr: !!params.enableFcr,
      annualDsrRevenuePln: gridServices.annualDsrRevenuePln,
      annualCapacityMarketRevenuePln: gridServices.annualCapacityMarketRevenuePln,
      annualFcrRevenuePln: gridServices.annualFcrRevenuePln,
      totalAnnualGridRevenuePln: gridServices.totalAnnualGridRevenuePln,
      requiresAggregator: gridServices.requiresAggregator,
      aggregatorFeePct: gridServices.aggregatorFeePct,
      capacityMarketDeratingFactor: gridServices.capacityMarketDeratingFactor,
      capacityMarketIneligibleReason: gridServices.capacityMarketIneligibleReason,
      dsrExcludedDueToCapacityMarket: gridServices.dsrExcludedDueToCapacityMarket,
      fcrReservedPowerKw: gridServices.fcrReservedPowerKw,
      pvMode: params.pvMode || 'simulation_pure',
      pvCouplingMode,
      pvFallbackUsed: Boolean(pvFallbackUsed),
      existingPvKwp: params.existingPvKwp || 0,
      expansionPvKwp: params.expansionPvKwp || 0,
      weatherConfidencePct: params.weatherConfidencePct !== undefined ? params.weatherConfidencePct : 90,
      osdOperator: params.osdOperator || 'pge',
      osdMeterType,
      tariffGroup: params.tariffGroup || 'B21',
      datasetSpanDays: Number(datasetSpanDays.toFixed(1)),
      effectiveDays: Number(effectiveDays.toFixed(1)),
      isPartialYear,
      isMultiYear,
      annualMultiplier: Number(annualMultiplier.toFixed(2)),
      totalLoadKwh: Math.round(totalLoadKwh * annualMultiplier),
      totalPvGenKwh: Math.round(totalPvGenKwh * annualMultiplier),
      totalDischargeKwh: Math.round(totalDischargeKwh * annualMultiplier),
      selfSufficiencyPct,
      powerKeeperModules: enableBess ? bessConfig.moduleCount : 0,
      powerKeeperTowers: enableBess ? bessConfig.towers : 0,
      nominalBessCapacityKwh,
      effectiveBessPowerKw,
      inverterCount: bessConfig.inverterCount,
      singleInverterKw: bessConfig.inverterModelKw,
      inverterModelKw: bessConfig.effectiveInverterKw,
      singleInverterPricePln: getInverterDefaultPrice(bessConfig.inverterModelKw),
      inverterPricePln: bessConfig.capexInverterPln,
      pvOrientation,
      pvRegion: params.pvRegion || 'central',
      batteryCapexPln: Math.round(batteryCapexPln),
      totalCapexPln: Math.round(totalCapexPln),
      maxKwBefore: Number(maxKwBefore.toFixed(1)),
      maxKwPvOnly: Number(maxKwPvOnly.toFixed(1)),
      maxKwAfter: Number(maxKwAfter.toFixed(1)),
      powerShavedKw: Number(powerShavedKw.toFixed(1)),
      contractedPowerKw: Number(contractedPowerKw.toFixed(1)),
      deltaPBeforeKw: Number(Math.max(0, maxKwBefore - contractedPowerKw).toFixed(1)),
      deltaPAfterKw: Number(Math.max(0, maxKwAfter - contractedPowerKw).toFixed(1)),
      basketBefore: basketEvalBefore.basket,
      basketFactorBefore: basketEvalBefore.factor,
      basketDeltaSBeforePct: basketEvalBefore.deltaSPct,
      basketCountsBefore: basketEvalBefore.basketCounts,
      basketAfter: basketEvalAfter.basket,
      basketFactorAfter: basketEvalAfter.factor,
      basketDeltaSAfterPct: basketEvalAfter.deltaSPct,
      basketCountsAfter: basketEvalAfter.basketCounts,
      basketDiscountAfterPct: basketEvalAfter.discountPct,
      annualUreCapacityFeeBeforePln: Number(annualUreCapacityFeeBeforePln.toFixed(0)),
      annualUreCapacityFeeAfterPln: Number(annualUreCapacityFeeAfterPln.toFixed(0)),
      annualUreCapacityFeeSavingsPln: Number(annualUreCapacityFeeSavingsPln.toFixed(0)),
      annualOsdPenaltiesBeforePln: Number((totalOsdPenaltiesBaselinePln * annualMultiplier).toFixed(0)),
      annualOsdPenaltiesPvOnlyPln: Number((totalOsdPenaltiesPvOnlyPln * annualMultiplier).toFixed(0)),
      annualOsdPenaltiesAfterPln: Number((totalOsdPenaltiesAfterPln * annualMultiplier).toFixed(0)),
      annualAvoidedOsdPenaltyPln: Number(annualAvoidedOsdPenaltyPln.toFixed(0)),
      annualAvoidedOsdPenaltyBessOnlyPln: Number(annualAvoidedOsdPenaltyBessOnlyPln.toFixed(0)),
      annualAvoidedOsdPenaltyCombinedPln: Number(annualAvoidedOsdPenaltyCombinedPln.toFixed(0)),
      annualPeakShavingVsRawPenaltiesPln: Number(annualAvoidedOsdPenaltyBessOnlyPln.toFixed(0)),
      optimalContractedPowerNoBessKw: powerCostOptimalPvOnly.optimalPcKw,
      optimalContractedPowerWithBessKw: powerCostOptimalWithBess.optimalPcKw,
      powerCostOptimalPvOnlyPln: powerCostOptimalPvOnly.totalAnnualPowerCostPln,
      powerCostOptimalWithBessPln: powerCostOptimalWithBess.totalAnnualPowerCostPln,
      annualContractedPowerSavingsPln: Number(annualContractedPowerSavingsPln.toFixed(0)),
      annualPeakShavingSavingsPln: Number(annualPeakShavingSavingsPln.toFixed(0)),
      annualPeakShavingSavingsCombinedPln: Number(annualPeakShavingSavingsCombinedPln.toFixed(0)),
      annualEnergySavingsBessOnlyPln: Number(annualEnergySavingsBessOnlyPln.toFixed(0)),
      annualEnergySavingsTotalWithPvPln: Number(annualEnergySavingsTotalWithPvPln.toFixed(0)),
      annualDcCoupledBonusPln: Number((dcCoupledBonusPln * annualMultiplier).toFixed(0)),
      dcCoupledBonusKwh: Number((dcCoupledBonusKwh * annualMultiplier).toFixed(0)),
      annualTotalSavingsPln: Number(annualTotalSavingsPln.toFixed(0)),
      annualSavingsBessOnlyPln: Number(annualSavingsBessOnlyPln.toFixed(0)),
      annualSavingsCombinedPvBessPln: Number(annualSavingsCombinedPvBessPln.toFixed(0)),
      pvEstimatedCapexPln: Math.round(pvEstimatedCapexPln),
      totalCombinedCapexPln: Math.round(totalCombinedCapexPln),
      annualTotalCostWithoutBessPln: Number((energyCostPvOnlyPln * annualMultiplier + powerCostOptimalPvOnly.totalAnnualPowerCostPln + annualUreCapacityFeeBeforePln).toFixed(0)),
      annualTotalCostWithBessPln: Number((energyCostWithPowerKeeperPln * annualMultiplier + powerCostOptimalWithBess.totalAnnualPowerCostPln + annualUreCapacityFeeAfterPln).toFixed(0)),
      roiYears: finMetrics.roiBessYears,
      discountedPaybackYears: finMetrics.discountedPaybackYears,
      roiCombinedYears: finMetrics.roiCombinedYears,
      lcosPlnPerKwh: finMetrics.lcosPlnPerKwh,
      npvPln: finMetrics.npvPln,
      irrPct: finMetrics.irrPct,
      loanPaymentAnnualPln: finMetrics.annualDebtServicePln,
      netCashflowAnnualPln: Math.round(annualTotalSavingsPln - finMetrics.annualDebtServicePln),
      rawEnergySavingsBessOnlyPln: Number(rawEnergySavingsBessOnlyPln.toFixed(0))
    },
    monthlyBreakdown,
    heatmapData,
    chartData,
    cashFlowTimeline: finMetrics.cashFlowTimeline
  };
}

/**
 * Przelicza matrycę wariantów pojemnościowych PowerKeeper dla zestawienia porównawczego
 */
export function runPowerKeeperSizingMatrix(parsedProfile, baseParams = {}) {
  if (!parsedProfile || parsedProfile.error) return [];

  // Jednorazowa prekalkulacja PV i cen energii dla wszystkich 9 wariantów (oszczędność ~8x czasu CPU)
  const points = parsedProfile.points;
  const dt = baseParams.overrideDt ? Number(baseParams.overrideDt) : parsedProfile.detectedDt;
  const inputUnitMode = baseParams.inputUnitMode || 'auto';
  const unitToUse =
    inputUnitMode !== 'auto'
      ? inputUnitMode
      : parsedProfile.detectedUnit && parsedProfile.detectedUnit !== 'auto'
      ? parsedProfile.detectedUnit
      : 'kw';
  const exportUnitToUse =
    inputUnitMode !== 'auto'
      ? inputUnitMode
      : parsedProfile.detectedExportUnit && parsedProfile.detectedExportUnit !== 'auto'
      ? parsedProfile.detectedExportUnit
      : unitToUse;
  const exportPowerMultiplier = exportUnitToUse === 'kw' ? 1.0 : 1.0 / dt;

  const _precomputedPv = generatePvProfileSeries(points, {
    pvMode: baseParams.pvMode || PV_MODES.SIMULATION_PURE,
    pvCapacityKwp: baseParams.pvCapacityKwp !== undefined ? baseParams.pvCapacityKwp : 50.0,
    existingPvKwp: baseParams.existingPvKwp || 0,
    expansionPvKwp: baseParams.expansionPvKwp || 0,
    orientation: baseParams.pvOrientation || 'south',
    region: baseParams.pvRegion || 'central',
    enableOnlineWeather: Boolean(baseParams.enableOnlineWeather),
    onlineWeatherData: baseParams.onlineWeatherData || null,
    weatherConfidencePct: baseParams.weatherConfidencePct !== undefined ? baseParams.weatherConfidencePct : 90,
    exportPowerMultiplier
  });

  const normalizedPriceParams = {
    ...baseParams,
    tariffMode: baseParams.tariffMode || 'tou',
    tariffGroup: baseParams.tariffGroup || 'B21',
    priceKwhDay: baseParams.priceKwhDay ?? DEFAULT_TARIFF_PRICES.priceKwhDay,
    priceKwhNight: baseParams.priceKwhNight ?? DEFAULT_TARIFF_PRICES.priceKwhNight,
    priceKwhPeak: baseParams.priceKwhPeak ?? DEFAULT_TARIFF_PRICES.priceKwhPeak
  };
  const _precomputedPrices = new Float32Array(points.length);
  for (let i = 0; i < points.length; i++) {
    _precomputedPrices[i] = getSpotOrTariffPrice(points[i], normalizedPriceParams);
  }

  const rows = POWERKEEPER_PRESETS.map(preset => {
    const invKw = preset.defaultInverterKw || 50;
    const invCount = preset.inverterCount || 1;
    const invPrice = getInverterDefaultPrice(invKw);
    const sim = runPowerKeeperSimulation(parsedProfile, {
      ...baseParams,
      _precomputedPv,
      _precomputedPrices,
      lite: true,
      enableBess: true,
      powerKeeperModules: preset.modules,
      inverterCount: invCount,
      bessPowerKw: invKw * invCount,
      inverterModelKw: invKw,
      inverterPricePln: invPrice
    });
    return {
      ...preset,
      inverterCount: invCount,
      inverterModelKw: invKw,
      inverterTotalPowerKw: invKw * invCount,
      singleInverterPricePln: invPrice,
      inverterPricePln: invPrice * invCount,
      batteryCapexPln: sim.metrics.batteryCapexPln,
      capexPln: sim.metrics.totalCapexPln,
      maxKwAfter: sim.metrics.maxKwAfter,
      powerShavedKw: sim.metrics.powerShavedKw,
      deltaPAfterKw: sim.metrics.deltaPAfterKw,
      basketAfter: sim.metrics.basketAfter,
      annualUreCapacityFeeSavingsPln: sim.metrics.annualUreCapacityFeeSavingsPln,
      annualAvoidedOsdPenaltyPln: sim.metrics.annualAvoidedOsdPenaltyPln,
      annualPeakShavingSavingsPln: sim.metrics.annualPeakShavingSavingsPln,
      annualEnergySavingsPln: sim.metrics.annualEnergySavingsBessOnlyPln,
      annualTotalSavingsPln: sim.metrics.annualTotalSavingsPln,
      roiYears: sim.metrics.roiYears,
      roiCombinedYears: sim.metrics.roiCombinedYears,
      npvPln: sim.metrics.npvPln,
      irrPct: sim.metrics.irrPct,
      annualEfcCycles: sim.metrics.annualEfcCycles,
      socDepletionEventsCount: sim.metrics.socDepletionEventsCount,
      isRecommendedMinCapexZeroPenalty: false,
      isRecommendedMaxNpv: false
    };
  });

  // Oznacz rekomendację: najtańszy wariant z zerowymi przekroczeniami (deltaPAfterKw <= 0.1)
  let minCapexZero = null;
  let maxNpvRow = null;
  for (const r of rows) {
    if (r.deltaPAfterKw <= 0.1 && (!minCapexZero || r.capexPln < minCapexZero.capexPln)) {
      minCapexZero = r;
    }
    if (!maxNpvRow || r.npvPln > maxNpvRow.npvPln) {
      maxNpvRow = r;
    }
  }
  if (minCapexZero) minCapexZero.isRecommendedMinCapexZeroPenalty = true;
  if (maxNpvRow) maxNpvRow.isRecommendedMaxNpv = true;

  return rows;
}
