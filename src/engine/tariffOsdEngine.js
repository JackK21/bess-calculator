/**
 * PowerKeeper Analyst - OSD & Tariff Regulations Engine (Moduł 4)
 * Grounded in: PLAN_ROZBUDOWY_SILNIKA_OBLICZENIOWEGO.md & references/powerkeeper_specs.md
 * 
 * Odpowiada za:
 * 1. Polski rynek energii: Taryfy B21, B22, B23, C21, C22a/b oraz dynamiczne TGE RDN
 * 2. Profile polskich Operatorów Systemu Dystrybucyjnego (PGE, Tauron, Enea, Energa)
 * 3. Kary sieciowe OSD za przekroczenie mocy umownej: Kara = Delta_P * Stawka * 10
 * 4. Opłata Mocowa URE 2026: Stawka bazowa 0.2194 PLN/kWh z koszykami K1 (83%), K2 (50%), K3 (17%), K4 (0%)
 * 5. Usługi elastyczności sieciowej: DSR (Demand Side Response) i Rynek Mocy (premia mocowa)
 */

import { isPolishWorkday } from './polishHolidays.js';

export const DEFAULT_TARIFF_PRICES = {
  priceKwhDay: 0.85,
  priceKwhNight: 0.52,
  priceKwhPeak: 1.28,
  priceKwhPeakMorning: 1.35,
  priceKwhPeakEvening: 1.45
};

export const POLISH_DSO_OPERATORS = [
  { id: 'pge', name: 'PGE Dystrybucja', defaultFixedNetworkRatePln: 25.40 },
  { id: 'tauron', name: 'Tauron Dystrybucja', defaultFixedNetworkRatePln: 24.80 },
  { id: 'enea', name: 'Enea Operator', defaultFixedNetworkRatePln: 23.90 },
  { id: 'energa', name: 'Energa-Operator', defaultFixedNetworkRatePln: 26.20 }
];

export const TARIFF_GROUPS = {
  B21: { id: 'B21', name: 'B21 (1-strefowa C&I)', zones: 1 },
  B22: { id: 'B22', name: 'B22 (2-strefowa C&I Szczyt / Pozaszczyt)', zones: 2 },
  B23: { id: 'B23', name: 'B23 (3-strefowa C&I Szczyt Przed- i Popołudniowy)', zones: 3 },
  C21: { id: 'C21', name: 'C21 (1-strefowa MŚP)', zones: 1 },
  C22A: { id: 'C22a', name: 'C22a (2-strefowa MŚP)', zones: 2 },
  RDN_DYNAMIC: { id: 'RDN', name: 'Taryfa Dynamiczna TGE RDN (Godzinowa)', zones: 'dynamic' }
};

export const URE_CAPACITY_FEE_BASE_2026 = 0.2194; // PLN/kWh stawka bazowa opłaty mocowej URE 2026

/**
 * @deprecated Użyj calculateOsdExceedancePenaltyFromHours (Dz.U. 2026 poz. 1182 §53).
 * Pozostawione dla kompatybilności wstecznej (licznik bez rejestracji profilu: 10 * max).
 */
export function calculateOsdExceedancePenalty(deltaMaxKw, monthlyNetworkRatePln) {
  if (deltaMaxKw <= 0) return 0;
  return deltaMaxKw * monthlyNetworkRatePln * 10;
}

/**
 * Analizuje godzinowe przekroczenia mocy umownej w miesiącu wg Dz.U. 2026 poz. 1182 §53:
 * - meterType === 'interval' (§53 ust. 3 pkt 1, domyślny dla liczników 15-min/godz.):
 *   Opłata = SSVn * suma(10 największych przekroczeń godzinowych w miesiącu)
 * - meterType === 'non_interval' (§53 ust. 3 pkt 2, licznik bez rejestracji profilu):
 *   Opłata = SSVn * 10 * maksymalne przekroczenie w okresie
 */
export function analyzeOsdMonthlyExceedances(
  hourlyMaxList,
  contractedPowerKw,
  monthlyNetworkRatePln,
  meterType = 'interval'
) {
  if (!Array.isArray(hourlyMaxList) || hourlyMaxList.length === 0 || monthlyNetworkRatePln <= 0) {
    return {
      penaltyPln: 0,
      exceedanceHours: 0,
      sumTop10Kw: 0,
      maxExceedanceKw: 0
    };
  }

  const exceedances = [];
  for (let i = 0; i < hourlyMaxList.length; i++) {
    const delta = hourlyMaxList[i] - contractedPowerKw;
    if (delta > 1e-9) exceedances.push(delta);
  }

  if (exceedances.length === 0) {
    return {
      penaltyPln: 0,
      exceedanceHours: 0,
      sumTop10Kw: 0,
      maxExceedanceKw: 0
    };
  }

  exceedances.sort((a, b) => b - a);
  const maxExceedanceKw = exceedances[0];
  const top10 = exceedances.slice(0, 10);
  let sumTop10Kw = 0;
  for (let i = 0; i < top10.length; i++) sumTop10Kw += top10[i];

  const penaltyPln =
    meterType === 'non_interval'
      ? maxExceedanceKw * monthlyNetworkRatePln * 10
      : sumTop10Kw * monthlyNetworkRatePln;

  return {
    penaltyPln,
    exceedanceHours: exceedances.length,
    sumTop10Kw,
    maxExceedanceKw
  };
}

/**
 * Wylicza karę OSD za przekroczenie mocy umownej w miesiącu na podstawie maksimów godzinowych (§53 Dz.U. 2026/1182).
 */
export function calculateOsdExceedancePenaltyFromHours(
  hourlyMaxList,
  contractedPowerKw,
  monthlyNetworkRatePln,
  meterType = 'interval'
) {
  return analyzeOsdMonthlyExceedances(
    hourlyMaxList,
    contractedPowerKw,
    monthlyNetworkRatePln,
    meterType
  ).penaltyPln;
}

/**
 * Znajduje optymalną moc umowną minimalizującą łączny koszt roczny:
 * koszt_stały(Pc) + roczne_kary_OSD(Pc).
 * Uwzględnia §54 ust. 2 Dz.U. 2026 poz. 1182 (+10% składnika stałego przy obniżeniu Pc za zgodą OSD).
 */
export function findOptimalContractedPower(
  monthlyHourlyPeaksList,
  currentPcKw,
  monthlyNetworkRatePln,
  meterType = 'interval',
  annualMultiplier = 1.0,
  options = {}
) {
  const { allowReduction = false, safetyMarginPct = 5 } = options;
  const safeCurrentPc = Math.max(1, Number(currentPcKw) || 1);
  const safeRate = Math.max(0, Number(monthlyNetworkRatePln) || 0);

  let globalMaxKw = 0;
  // Pre-sort top-10 największych godzin w każdym miesiącu raz (70× szybciej przy przeszukiwaniu Pc!)
  const monthTop10Sorted = [];
  if (Array.isArray(monthlyHourlyPeaksList)) {
    for (const monthHours of monthlyHourlyPeaksList) {
      if (!Array.isArray(monthHours) || monthHours.length === 0) continue;
      // Wystarczy 10 największych wartości w miesiącu (dla §53 ust. 3 pkt 1 i pkt 2)
      const top10 = [];
      for (let i = 0; i < monthHours.length; i++) {
        const v = monthHours[i];
        if (v > globalMaxKw) globalMaxKw = v;
        if (top10.length < 10) {
          top10.push(v);
          if (top10.length === 10) top10.sort((a, b) => b - a);
        } else if (v > top10[9]) {
          top10[9] = v;
          for (let j = 9; j > 0 && top10[j] > top10[j - 1]; j--) {
            const tmp = top10[j - 1];
            top10[j - 1] = top10[j];
            top10[j] = tmp;
          }
        }
      }
      if (top10.length < 10) top10.sort((a, b) => b - a);
      monthTop10Sorted.push(top10);
    }
  }

  const evalPc = pc => {
    const surchargeFactor = pc < safeCurrentPc ? 1.10 : 1.0;
    const annualFixedCostPln = pc * safeRate * 12 * surchargeFactor;
    let totalPenalty = 0;
    for (let m = 0; m < monthTop10Sorted.length; m++) {
      const top10 = monthTop10Sorted[m];
      if (top10[0] <= pc + 1e-9) continue;
      if (meterType === 'non_interval') {
        totalPenalty += (top10[0] - pc) * safeRate * 10;
      } else {
        let sumTop10 = 0;
        for (let k = 0; k < top10.length; k++) {
          const d = top10[k] - pc;
          if (d <= 1e-9) break;
          sumTop10 += d;
        }
        totalPenalty += sumTop10 * safeRate;
      }
    }
    const annualPenaltyPln = totalPenalty * annualMultiplier;
    return {
      optimalPcKw: pc,
      annualFixedCostPln,
      annualPenaltyPln,
      totalAnnualPowerCostPln: annualFixedCostPln + annualPenaltyPln
    };
  };

  const upperPc = Math.max(Math.ceil(safeCurrentPc), Math.ceil(globalMaxKw));
  const minReducedPc = Math.max(1, Math.ceil(globalMaxKw * (1 + safetyMarginPct / 100)));
  const lowerPc = allowReduction ? Math.min(Math.floor(safeCurrentPc), minReducedPc) : Math.ceil(safeCurrentPc);

  // Zawsze sprawdź obecną moc umowną jako punkt odniesienia
  let best = evalPc(safeCurrentPc);
  const step = upperPc - lowerPc > 400 ? Math.max(1, Math.floor((upperPc - lowerPc) / 400)) : 1;

  for (let pc = lowerPc; pc <= upperPc; pc += step) {
    const res = evalPc(pc);
    if (res.totalAnnualPowerCostPln < best.totalAnnualPowerCostPln - 1e-6) {
      best = res;
    }
  }
  // Doprecyzowanie do 1 kW wokół najlepszego kandydata przy dużym kroku
  if (step > 1) {
    const fineLow = Math.max(lowerPc, best.optimalPcKw - step);
    const fineHigh = Math.min(upperPc, best.optimalPcKw + step);
    for (let pc = fineLow; pc <= fineHigh; pc++) {
      const res = evalPc(pc);
      if (res.totalAnnualPowerCostPln < best.totalAnnualPowerCostPln - 1e-6) {
        best = res;
      }
    }
  }
  // Sprawdź też górną granicę dokładnie równą ceil(globalMaxKw)
  if (upperPc !== best.optimalPcKw) {
    const resUpper = evalPc(upperPc);
    if (resUpper.totalAnnualPowerCostPln < best.totalAnnualPowerCostPln - 1e-6) {
      best = resUpper;
    }
  }

  return {
    optimalPcKw: Number(best.optimalPcKw.toFixed(1)),
    annualFixedCostPln: Number(best.annualFixedCostPln.toFixed(0)),
    annualPenaltyPln: Number(best.annualPenaltyPln.toFixed(0)),
    totalAnnualPowerCostPln: Number(best.totalAnnualPowerCostPln.toFixed(0))
  };
}

/**
 * Wyznacza Koszyk Opłaty Mocowej URE (K1–K4) na bazie rozpiętości poboru szczytowego do pozaszczytowego
 * Okno szczytowe: dni robocze 07:00–21:59 (15 godzin/dobę)
 * Delta_S = ((avgPeakKw / avgOffPeakKw) - 1) * 100%
 */
export function evaluateCapacityBasket(peakEnergyKwh, peakHoursCount, offPeakEnergyKwh, offPeakHoursCount) {
  const avgPeakKw = peakHoursCount > 0 ? peakEnergyKwh / peakHoursCount : 0;
  const avgOffPeakKw = offPeakHoursCount > 0 ? offPeakEnergyKwh / offPeakHoursCount : 0;

  if (avgOffPeakKw <= 0.01) {
    return {
      basket: 'K4',
      factor: 1.0,
      discountPct: 0,
      deltaSPct: 100.0,
      effectiveRatePln: URE_CAPACITY_FEE_BASE_2026,
      avgPeakKw,
      avgOffPeakKw
    };
  }

  const ratio = avgPeakKw / avgOffPeakKw - 1;
  const deltaSPct = Math.max(0, ratio * 100);

  if (deltaSPct < 5.0) {
    return {
      basket: 'K1',
      factor: 0.17,
      discountPct: 83,
      deltaSPct: Number(deltaSPct.toFixed(1)),
      effectiveRatePln: Number((URE_CAPACITY_FEE_BASE_2026 * 0.17).toFixed(4)),
      avgPeakKw,
      avgOffPeakKw
    };
  }
  if (deltaSPct < 10.0) {
    return {
      basket: 'K2',
      factor: 0.50,
      discountPct: 50,
      deltaSPct: Number(deltaSPct.toFixed(1)),
      effectiveRatePln: Number((URE_CAPACITY_FEE_BASE_2026 * 0.50).toFixed(4)),
      avgPeakKw,
      avgOffPeakKw
    };
  }
  if (deltaSPct < 15.0) {
    return {
      basket: 'K3',
      factor: 0.83,
      discountPct: 17,
      deltaSPct: Number(deltaSPct.toFixed(1)),
      effectiveRatePln: Number((URE_CAPACITY_FEE_BASE_2026 * 0.83).toFixed(4)),
      avgPeakKw,
      avgOffPeakKw
    };
  }
  return {
    basket: 'K4',
    factor: 1.0,
    discountPct: 0,
    deltaSPct: Number(deltaSPct.toFixed(1)),
    effectiveRatePln: URE_CAPACITY_FEE_BASE_2026,
    avgPeakKw,
    avgOffPeakKw
  };
}

/**
 * Wylicza opłatę mocową URE per dzień roboczy (Pn–Pt bez świąt) wg art. 70a ustawy o rynku mocy (Dz.U. 2025 poz. 610).
 * - Każdy dzień roboczy jest osobno klasyfikowany do koszyka K1–K4 (ΔS = (avgPeak / avgOffPeak - 1) * 100%).
 * - Weekendy i święta nie wchodzą do średniej pozaszczytowej i mają opłatę 0 PLN.
 * - Obsługuje stawki kwartalne (Q1–Q4, od 2027 r.) oraz jednolitą stawkę bazową 2026 (0.2194 PLN/kWh).
 */
export function calculateDailyCapacityFee(
  dailyWorkdayRecords,
  quarterlyRates = {
    q1: URE_CAPACITY_FEE_BASE_2026,
    q2: URE_CAPACITY_FEE_BASE_2026,
    q3: URE_CAPACITY_FEE_BASE_2026,
    q4: URE_CAPACITY_FEE_BASE_2026
  }
) {
  const rates =
    typeof quarterlyRates === 'number'
      ? { q1: quarterlyRates, q2: quarterlyRates, q3: quarterlyRates, q4: quarterlyRates }
      : {
          q1: quarterlyRates?.q1 ?? URE_CAPACITY_FEE_BASE_2026,
          q2: quarterlyRates?.q2 ?? URE_CAPACITY_FEE_BASE_2026,
          q3: quarterlyRates?.q3 ?? URE_CAPACITY_FEE_BASE_2026,
          q4: quarterlyRates?.q4 ?? URE_CAPACITY_FEE_BASE_2026
        };

  const records = Array.isArray(dailyWorkdayRecords)
    ? dailyWorkdayRecords
    : dailyWorkdayRecords && typeof dailyWorkdayRecords[Symbol.iterator] === 'function'
    ? Array.from(dailyWorkdayRecords)
    : [];

  const basketCounts = { K1: 0, K2: 0, K3: 0, K4: 0 };
  let totalFeePln = 0;
  let totalPeakKwh = 0;
  let weightedFactorSum = 0;
  let deltaSSum = 0;
  let workdaysCount = 0;

  for (const rec of records) {
    if (!rec) continue;
    const peakKwh = Math.max(0, rec.peakKwh || 0);
    const peakH = Math.max(0, rec.peakHoursCount || 0);
    const offPeakKwh = Math.max(0, rec.offPeakKwh || 0);
    const offPeakH = Math.max(0, rec.offPeakHoursCount || 0);
    if (peakH <= 0 && offPeakH <= 0) continue;

    workdaysCount++;
    const avgPeak = peakH > 0 ? peakKwh / peakH : 0;
    const avgOffPeak = offPeakH > 0 ? offPeakKwh / offPeakH : 0;

    let basket = 'K4';
    let factor = 1.0;
    let deltaSPct = 100.0;

    // art. 70a ust. 5: brak poboru w godzinach pozaszczytowych (0.000 MWh = <= 0.001 kWh) -> K4
    if (offPeakKwh > 0.001 && avgOffPeak > 0) {
      const ratio = avgPeak / avgOffPeak - 1;
      deltaSPct = Math.max(0, ratio * 100);
      if (deltaSPct < 5.0) {
        basket = 'K1';
        factor = 0.17;
      } else if (deltaSPct < 10.0) {
        basket = 'K2';
        factor = 0.50;
      } else if (deltaSPct < 15.0) {
        basket = 'K3';
        factor = 0.83;
      } else {
        basket = 'K4';
        factor = 1.0;
      }
    }

    basketCounts[basket]++;
    deltaSSum += deltaSPct;

    const month = rec.month || 1;
    const rate = month <= 3 ? rates.q1 : month <= 6 ? rates.q2 : month <= 9 ? rates.q3 : rates.q4;
    totalFeePln += factor * peakKwh * rate;
    totalPeakKwh += peakKwh;
    weightedFactorSum += factor * peakKwh;
  }

  // Wyznacz dominujący koszyk
  let dominantBasket = 'K4';
  let maxCount = -1;
  for (const key of ['K1', 'K2', 'K3', 'K4']) {
    if (basketCounts[key] > maxCount) {
      maxCount = basketCounts[key];
      dominantBasket = key;
    }
  }

  const avgFactor = totalPeakKwh > 0 ? weightedFactorSum / totalPeakKwh : 1.0;
  const avgDeltaSPct = workdaysCount > 0 ? deltaSSum / workdaysCount : 100.0;

  return {
    totalFeePln,
    basketCounts,
    basket: workdaysCount > 0 ? dominantBasket : 'K4',
    factor: Number(avgFactor.toFixed(3)),
    discountPct: Math.round((1 - avgFactor) * 100),
    deltaSPct: Number(avgDeltaSPct.toFixed(1)),
    workdaysCount
  };
}

/**
 * Zwraca cenę energii dla danego punktu czasowego w wybranej taryfie
 */
export function getSpotOrTariffPrice(point, params = {}) {
  const priceDay = params.priceKwhDay ?? DEFAULT_TARIFF_PRICES.priceKwhDay;
  const priceNight = params.priceKwhNight ?? DEFAULT_TARIFF_PRICES.priceKwhNight;
  const pricePeak = params.priceKwhPeak ?? DEFAULT_TARIFF_PRICES.priceKwhPeak;
  const pricePeakMorning = params.priceKwhPeakMorning ?? DEFAULT_TARIFF_PRICES.priceKwhPeakMorning;
  const pricePeakEvening = params.priceKwhPeakEvening ?? DEFAULT_TARIFF_PRICES.priceKwhPeakEvening;

  // Ceny dynamiczne z pliku (jeśli profil zawiera kolumnę cenową)
  if (point.dynamicPricePlnKwh !== null && point.dynamicPricePlnKwh !== undefined) {
    return point.dynamicPricePlnKwh > 20 ? point.dynamicPricePlnKwh / 1000 : point.dynamicPricePlnKwh;
  }

  const hour = point.date.getHours();
  const month = point.date.getMonth() + 1;
  const isWorkday = isPolishWorkday(point.date);
  const isSummer = month >= 4 && month <= 9; // Sezon letni (IV–IX) vs zimowy (X–III)

  // Taryfa Dynamiczna TGE RDN (Symulacja zmienności giełdowej RDN / RCEm)
  if (params.tariffMode === 'dynamic' || params.tariffGroup === 'RDN') {
    const basePrice = params.rdnBasePricePlnKwh ?? 0.48;
    const vol = (params.rdnVolatilityPct ?? 100) / 100;
    // Profil dobowy TGE RDN: dołek nocny (01-05), szczyt poranny (08-11), dołek solarny (12-15), szczyt wieczorny (18-21)
    let hourlyFactor = 1.0;
    if (hour >= 1 && hour <= 4) hourlyFactor = 0.55;
    else if (hour >= 8 && hour <= 11) hourlyFactor = 1.55;
    else if (hour >= 12 && hour <= 15) hourlyFactor = params.allowNegativePrices ? -0.15 : 0.40;
    else if (hour >= 18 && hour <= 21) hourlyFactor = 1.85;
    else hourlyFactor = 0.90;

    const price = basePrice * (1 + (hourlyFactor - 1) * vol);
    return Number(price.toFixed(4));
  }

  if (params.tariffMode === 'flat' || params.tariffGroup === 'B21' || params.tariffGroup === 'C21') {
    return priceDay;
  }

  // Taryfa 3-strefowa B23 (Szczyt przedpołudniowy, Szczyt popołudniowy sezonowy, Pozostałe godziny doby + weekendy/święta)
  if (params.tariffGroup === 'B23') {
    if (!isWorkday) return priceNight;
    if (hour >= 7 && hour < 13) return pricePeakMorning; // Szczyt przedpołudniowy
    const eveStart = isSummer ? 19 : 16;
    const eveEnd = isSummer ? 22 : 21;
    if (hour >= eveStart && hour < eveEnd) return pricePeakEvening; // Szczyt popołudniowy (lato 19-22, zima 16-21)
    return priceNight; // Pozostałe godziny doby
  }

  // Taryfa 2-strefowa (B22, C22a, C22b, lub ogólny tryb tou): dokładnie 2 strefy (Szczyt / Pozaszczyt)
  if (!isWorkday) return priceNight;
  const isTwoZonePeak = (hour >= 7 && hour < 13) || (hour >= (isSummer ? 19 : 16) && hour < (isSummer ? 22 : 21));
  return isTwoZonePeak ? pricePeak : priceNight;
}

/**
 * Wylicza roczne przychody ze świadczenia usług sieciowych dla magazynu C&I (DSR / Rynek Mocy / FCR)
 * z bramką kwalifikacji (art. 16, art. 19 ustawy o rynku mocy; Dz.U. 2025 poz. 1066 §10 pkt 9: KWD 13,39% dla 2030).
 */
export function calculateGridServicesRevenue({
  nominalCapacityKwh = 100,
  effectivePowerKw = 80,
  enableDsr = false,
  dsrRatePlnPerMwYr = 100000,               // Średnio 100 000 PLN/MW gotowości
  enableCapacityMarket = false,
  capacityMarketRatePlnPerKwYr = 465.02,    // Wynik aukcji głównej 2030 (~465 PLN/kW/rok) lub wartość użytkownika
  capacityMarketDeratingFactor = 0.1339,    // KWD dla magazynów w aukcji 2030 (Dz.U. 2025 poz. 1066 §10 pkt 9)
  enableFcr = false,
  fcrRatePlnPerMwYr = 95000,                // Rezerwa pierwotna FCR ~95 000 PLN/MW/rok
  fcrReserveShare = 0.50,                   // Udział mocy PCS rezerwowany pod FCR (odejmowany od peak shavingu)
  aggregatorFeePct = 20                     // Prowizja agregatora dla jednostek < 2 MW (art. 16 ustawy o rynku mocy)
} = {}) {
  let annualDsrRevenuePln = 0;
  let annualCapacityMarketRevenuePln = 0;
  let annualFcrRevenuePln = 0;

  const durationHours = effectivePowerKw > 0 ? nominalCapacityKwh / effectivePowerKw : 0;
  const requiresAggregator = effectivePowerKw < 2000;
  const netAfterAggregatorFactor = requiresAggregator ? Math.max(0, 1 - (aggregatorFeePct || 0) / 100) : 1.0;

  let capacityMarketIneligibleReason = null;
  let dsrExcludedDueToCapacityMarket = false;

  // Rynek Mocy: wymagana zdolność dostawy >= 4 h (art. 19 ust. 1 pkt 5 ustawy o rynku mocy)
  if (enableCapacityMarket && effectivePowerKw > 0) {
    if (durationHours < 4.0 - 1e-6) {
      capacityMarketIneligibleReason = `Wymagana zdolność dostawy ≥ 4 h (obecnie ${durationHours.toFixed(2)} h)`;
    } else {
      const kwd = Math.max(0, Math.min(1, Number(capacityMarketDeratingFactor) || 0.1339));
      annualCapacityMarketRevenuePln =
        effectivePowerKw * kwd * capacityMarketRatePlnPerKwYr * netAfterAggregatorFactor;
    }
  }

  // DSR w Polsce jest w praktyce produktem Rynku Mocy — zakaz podwójnego liczenia tej samej mocy z Rynkiem Mocy
  if (enableDsr && effectivePowerKw > 0) {
    if (enableCapacityMarket) {
      dsrExcludedDueToCapacityMarket = true;
    } else {
      annualDsrRevenuePln = (effectivePowerKw / 1000) * dsrRatePlnPerMwYr * netAfterAggregatorFactor;
    }
  }

  // FCR: rezerwuje pasmo mocy PCS (fcrReservedPowerKw) odejmowane od peak shavingu w dispatchu
  const fcrReservedPowerKw = enableFcr && effectivePowerKw > 0 ? effectivePowerKw * fcrReserveShare : 0;
  if (enableFcr && fcrReservedPowerKw > 0) {
    annualFcrRevenuePln = (fcrReservedPowerKw / 1000) * fcrRatePlnPerMwYr * netAfterAggregatorFactor;
  }

  return {
    annualDsrRevenuePln: Math.round(annualDsrRevenuePln),
    annualCapacityMarketRevenuePln: Math.round(annualCapacityMarketRevenuePln),
    annualFcrRevenuePln: Math.round(annualFcrRevenuePln),
    totalAnnualGridRevenuePln: Math.round(annualDsrRevenuePln + annualCapacityMarketRevenuePln + annualFcrRevenuePln),
    requiresAggregator,
    aggregatorFeePct: requiresAggregator ? aggregatorFeePct : 0,
    durationHours: Number(durationHours.toFixed(2)),
    capacityMarketDeratingFactor,
    capacityMarketIneligibleReason,
    dsrExcludedDueToCapacityMarket,
    fcrReservedPowerKw: Number(fcrReservedPowerKw.toFixed(1))
  };
}
