/**
 * PowerKeeper Analyst - BESS Dispatch Engine (Moduł 3)
 * Grounded in: PLAN_ROZBUDOWY_SILNIKA_OBLICZENIOWEGO.md & references/powerkeeper_specs.md
 * 
 * Ścisła hierarchia priorytetów dyspozytora:
 * PRIORYTET 1: Peak Shaving (ochrona przed karą OSD = Delta_P * Stawka_sieciowa * 10, czas reakcji < 10ms)
 * PRIORYTET 2: Wsparcie okna Opłaty Mocowej URE (07:00–22:00 w dni robocze, utrzymanie Koszyka K1)
 * PRIORYTET 3: Autokonsumpcja nadwyżek PV (bezpośrednie ładowanie po szynie DC, 97.5% sprawności)
 * PRIORYTET 4: Look-Ahead Dispatch & Arbitraż (analiza prognozy PV na 24h, ochrona przed przeładowaniem w nocy)
 */

import { isPolishWorkday } from './polishHolidays.js';

export function runBessDispatch({
  points,
  actualPvSeries,
  forecastPvSeries,
  bessConfig,
  dispatchParams = {}
}) {
  const {
    enableBess = true,
    enablePeakShaving = true,
    enableArbitrage = true,
    contractedPowerKw = 120,
    chargeLimitKw = 60,
    dt = 0.25,
    powerMultiplier = 1.0,
    priceKwhNight = 0.45,
    priceKwhPeak = 0.95,
    enableDegradation = false,
    degradationRate = 1.8,
    pvCouplingMode = 'dc_hybrid',
    fcrReservedPowerKw = 0,
    peakShavingSafetyMarginPct = 5,
    allowUreWindowRecovery = false,
    priceSeries = null,
    tariffGroup = 'B21'
  } = dispatchParams;

  const len = points.length;
  const nominalCapacityKwh = enableBess ? (bessConfig.nominalCapacityKwh || 0) : 0;
  const rawEffectivePowerKw = enableBess ? (bessConfig.effectivePowerKw || 0) : 0;
  // Jeśli FCR jest aktywne, moc zarezerwowana pod regulację częstotliwości jest odjęta od peak shavingu / arbitrażu
  const effectivePowerKw = Math.max(0, rawEffectivePowerKw - Math.max(0, fcrReservedPowerKw || 0));
  const effectiveInverterKw = bessConfig.effectiveInverterKw || rawEffectivePowerKw;
  const dcOneWayEff = bessConfig.dcCoupledEfficiency || 0.965;
  const acGridChargeEff = bessConfig.acGridEfficiency || 0.94;
  const acRoundTripEff = acGridChargeEff * dcOneWayEff;
  const dodPct = bessConfig.dodPct || 90;
  const minSoc = fcrReservedPowerKw > 0 ? Math.max((100 - dodPct) / 100, 0.35) : (100 - dodPct) / 100;
  const maxSoc = fcrReservedPowerKw > 0 ? 0.65 : 1.0;
  const activePeakReserveSoc = Math.max(minSoc, 0.60);
  const targetPeakKw = contractedPowerKw * (1 - Math.max(0, Math.min(25, peakShavingSafetyMarginPct || 0)) / 100);
  const isTwoOrThreeZoneTariff = tariffGroup === 'B22' || tariffGroup === 'B23' || tariffGroup === 'C22a' || tariffGroup === 'C22b';

  let soc = Math.min(maxSoc, 0.90); // Stan początkowy
  let avgChargePricePln = priceKwhNight; // Średnia ważona cena energii zgromadzonej w baterii
  const acCoupledPenaltyFactor = 0.065; // Informacyjne porównanie DC vs AC

  // Statystyki ciągłych zdarzeń pikowych (P1-2)
  const peakEventEnergiesKwh = [];
  let currentPeakEventKwh = 0;
  let inPeakEvent = false;
  let socDepletionEventsCount = 0;

  // Tablice wynikowe
  const gridPowerAfterSeries = new Float32Array(len);
  const dischargeSeries = new Float32Array(len);
  const dischargePeakSeries = new Float32Array(len);
  const dischargeArbSeries = new Float32Array(len);
  const chargePvSeries = new Float32Array(len);
  const chargeGridSeries = new Float32Array(len);
  const socSeries = new Float32Array(len);
  const pvAcDeliveredSeries = new Float32Array(len);
  const effectivePvSeries = new Float32Array(len);

  let totalDischargeKwh = 0;
  let totalChargePvKwh = 0;
  let totalChargeGridKwh = 0;
  let dcCoupledBonusKwh = 0;

  let maxKwBefore = 0;
  let maxKwAfter = 0;

  const monthlyStats = new Map();
  const heatmapGrid = Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, () => ({ sumBefore: 0, sumAfter: 0, count: 0 }))
  );
  const peakEvents = [];

  // Sumy prefiksowe prognozowanej generacji PV [kWh] dla look-ahead 24h w czasie O(1)
  const prefixPvKwh = new Float64Array(len + 1);
  for (let i = 0; i < len; i++) {
    prefixPvKwh[i + 1] = prefixPvKwh[i] + (forecastPvSeries ? forecastPvSeries[i] : 0) * dt;
  }
  const stepsPer24h = Math.max(1, Math.round(24 / dt));

  // Pętla dyspozytorska kwadrans po kwadransie
  for (let i = 0; i < len; i++) {
    const pt = points[i];
    const loadKw = Math.max(0, pt.val * powerMultiplier);
    const rawPvKw = actualPvSeries ? actualPvSeries[i] : 0;
    const isDcHybrid = pvCouplingMode !== 'ac_separate' && enableBess && effectiveInverterKw > 0;
    // W architekturze DC-coupled wspólny falownik ogranicza łączną moc AC (PV_AC + rozładowanie baterii <= effectiveInverterKw)
    const pvAcMaxKw = isDcHybrid ? Math.min(rawPvKw, effectiveInverterKw) : rawPvKw;
    const pvDcExcessAboveInvKw = isDcHybrid ? Math.max(0, rawPvKw - effectiveInverterKw) : 0;
    const netLoadKw = loadKw - pvAcMaxKw; // > 0: deficyt / import; < 0: nadwyżka PV na AC
    const gridPvOnlyKw = Math.max(0, loadKw - rawPvKw);
    const availableInverterDischargeKw = isDcHybrid
      ? Math.max(0, effectiveInverterKw - pvAcMaxKw)
      : effectivePowerKw;

    const yr = pt.date.getFullYear();
    const moNum = pt.date.getMonth() + 1;
    const dyNum = pt.date.getDate();
    const monthIntKey = yr * 100 + moNum;
    let mStat = monthlyStats.get(monthIntKey);
    if (!mStat) {
      const mo = moNum < 10 ? `0${moNum}` : `${moNum}`;
      mStat = {
        month: `${yr}-${mo}`,
        maxKwOrig: 0,
        maxKwPvOnly: 0,
        maxKwAfterBess: 0,
        loadKwh: 0,
        pvKwh: 0,
        bessDischargedKwh: 0,
        hourlyPeaks: new Map()
      };
      monthlyStats.set(monthIntKey, mStat);
    }

    // Degradacja liniowa w czasie symulacji
    const currentCap = nominalCapacityKwh * (1 - (enableDegradation ? (degradationRate / 100) * (i / len) : 0));

    let pOutPeakShavingKw = 0;
    let pOutArbitrageKw = 0;
    let pInPvKw = 0;
    let pInGridKw = 0;
    let gridPowerAfterKw = Math.max(0, netLoadKw);

    const hour = pt.date.getHours();
    const dayOfWeek = pt.date.getDay();
    const isWorkday = isPolishWorkday(pt.date);
    const isUrePeakHour = isWorkday && hour >= 7 && hour < 22;
    const stepPrice = priceSeries ? priceSeries[i] : null;
    const isNegativeOrUltraCheapPrice = stepPrice !== null && stepPrice <= 0.05;

    if (enableBess && currentCap > 0 && (enablePeakShaving || enableArbitrage)) {
      const isCheapNightWindow = hour >= 0 && hour < 5;
      const isExpensiveEveningWindow = (hour >= 17 && hour <= 21) || isUrePeakHour;

      // -------------------------------------------------------------
      // PRIORYTET 1: PEAK SHAVING (z marginesem bezpieczeństwa targetPeakKw)
      // -------------------------------------------------------------
      if (enablePeakShaving && netLoadKw > targetPeakKw) {
        const neededKw = netLoadKw - targetPeakKw;
        const maxAvailableKw = Math.max(0, ((soc - minSoc) * currentCap * dcOneWayEff) / dt);
        pOutPeakShavingKw = Math.min(neededKw, effectivePowerKw, availableInverterDischargeKw, maxAvailableKw);
        gridPowerAfterKw = netLoadKw - pOutPeakShavingKw;
        soc -= (pOutPeakShavingKw * dt) / (dcOneWayEff * currentCap);

        // Śledzenie zdarzeń pikowych i wyczerpania rezerwy SoC
        if (!inPeakEvent) {
          inPeakEvent = true;
          currentPeakEventKwh = 0;
        }
        currentPeakEventKwh += neededKw * dt;
        if (maxAvailableKw < neededKw - 0.5 && soc <= minSoc + 0.01) {
          socDepletionEventsCount++;
        }
      }
      
      // -------------------------------------------------------------
      // PRIORYTET 2: BEZPOŚREDNIE ŁADOWANIE Z NADWYŻEK PV (DC-Coupled)
      // -------------------------------------------------------------
      else if (netLoadKw < 0 || pvDcExcessAboveInvKw > 0) {
        const excessPvKw = Math.max(0, -netLoadKw) + pvDcExcessAboveInvKw;
        const maxSpaceKw = Math.max(0, ((maxSoc - soc) * currentCap) / (dt * dcOneWayEff));
        pInPvKw = Math.min(excessPvKw, effectivePowerKw, maxSpaceKw);
        gridPowerAfterKw = Math.max(0, netLoadKw);
        const prevEnergy = Math.max(0, soc * currentCap);
        const addedEnergy = pInPvKw * dt * dcOneWayEff;
        if (prevEnergy + addedEnergy > 0) {
          avgChargePricePln = (prevEnergy * avgChargePricePln) / (prevEnergy + addedEnergy);
        }
        soc += addedEnergy / currentCap;

        const extraBonusKwh = pInPvKw * dt * acCoupledPenaltyFactor;
        dcCoupledBonusKwh += extraBonusKwh;
      }

      // -------------------------------------------------------------
      // PRIORYTET 3: ŁADOWANIE NOCNE LUB PRZY UJEMNYCH CENACH RDN (LOOK-AHEAD 24H)
      // -------------------------------------------------------------
      else if ((enableArbitrage || enablePeakShaving) && (isCheapNightWindow || (isNegativeOrUltraCheapPrice && !isUrePeakHour)) && soc < Math.min(0.95, maxSoc)) {
        const lookAheadEnd = Math.min(len, i + stepsPer24h);
        const nextDayForecastPvKwh = prefixPvKwh[lookAheadEnd] - prefixPvKwh[i];

        // Jeśli jutro będzie duża generacja PV (> 1.2x pojemności), nie ładujemy w nocy do pełna
        const rawLookAheadSoc = nextDayForecastPvKwh > (currentCap * 1.2) ? 0.35 : 0.90;
        const targetNightSoc = Math.min(maxSoc, enablePeakShaving ? Math.max(0.80, rawLookAheadSoc) : rawLookAheadSoc);

        if (soc < targetNightSoc) {
          const maxGridAllowedKw = Math.min(chargeLimitKw, contractedPowerKw * 0.85);
          const headroomKw = Math.max(0, maxGridAllowedKw - netLoadKw);
          const maxSpaceKw = Math.max(0, ((targetNightSoc - soc) * currentCap) / (dt * acGridChargeEff));
          pInGridKw = Math.min(headroomKw, effectivePowerKw, maxSpaceKw);
          gridPowerAfterKw = netLoadKw + pInGridKw;
          const prevEnergy = Math.max(0, soc * currentCap);
          const addedEnergy = pInGridKw * dt * acGridChargeEff;
          const chargePrice = stepPrice !== null ? stepPrice : priceKwhNight;
          if (prevEnergy + addedEnergy > 0) {
            avgChargePricePln = (prevEnergy * avgChargePricePln + addedEnergy * chargePrice) / (prevEnergy + addedEnergy);
          }
          soc += addedEnergy / currentCap;
        }
      }

      // -------------------------------------------------------------
      // PRIORYTET 3B: ODZYSKIWANIE REZERWY BUFOROWEJ PEAK SHAVING
      // Poza oknem URE i oknem arbitrażu ładujemy do 75% SoC; w oknie URE lub w trakcie wieczornego
      // okna arbitrażu (17:00–21:59) doładowanie tylko awaryjne (SoC < 55%), co utrzymuje 10 p.p.
      // strefy martwej (histerezy) poniżej progu arbitrażu (65%) i eliminuje oscylacje ładowanie/rozładowanie.
      // -------------------------------------------------------------
      else if (
        enablePeakShaving &&
        soc < Math.min(0.75, maxSoc) &&
        netLoadKw < contractedPowerKw * 0.85 &&
        (
          soc < 0.55 ||
          (!(enableArbitrage && hour >= 17 && hour <= 21) && (!isUrePeakHour || allowUreWindowRecovery))
        )
      ) {
        const safeCeilingKw = Math.min(chargeLimitKw, contractedPowerKw * 0.85);
        const isInArbitrageWindow = enableArbitrage && hour >= 17 && hour <= 21;
        const recoveryTargetSoc =
          isInArbitrageWindow || (isUrePeakHour && !allowUreWindowRecovery)
            ? Math.min(0.55, maxSoc)
            : Math.min(0.75, maxSoc);
        if (netLoadKw < safeCeilingKw && soc < recoveryTargetSoc) {
          const headroomKw = Math.max(0, safeCeilingKw - netLoadKw);
          const maxSpaceKw = Math.max(0, ((recoveryTargetSoc - soc) * currentCap) / (dt * acGridChargeEff));
          pInGridKw = Math.min(headroomKw, effectivePowerKw * 0.60, maxSpaceKw);
          gridPowerAfterKw = netLoadKw + pInGridKw;
          const prevEnergy = Math.max(0, soc * currentCap);
          const addedEnergy = pInGridKw * dt * acGridChargeEff;
          const chargePrice = stepPrice !== null ? stepPrice : priceKwhNight;
          if (prevEnergy + addedEnergy > 0) {
            avgChargePricePln = (prevEnergy * avgChargePricePln + addedEnergy * chargePrice) / (prevEnergy + addedEnergy);
          }
          soc += addedEnergy / currentCap;
        }
      }

      // -------------------------------------------------------------
      // PRIORYTET 4: ARBITRAŻ ŚWIADOMY CEN Z REZERWĄ PEAK SHAVING
      // Rozładowanie tylko gdy cena netto po stratach RTE jest opłacalna (i nie w weekendy dla B22/B23)
      // -------------------------------------------------------------
      else if (enableArbitrage && netLoadKw > 0 && !isCheapNightWindow) {
        const dynamicReserve = enablePeakShaving ? activePeakReserveSoc : minSoc;
        const allowByTariffDay = !isTwoOrThreeZoneTariff || isWorkday;
        const isPriceProfitable =
          stepPrice === null ? true : stepPrice > avgChargePricePln / Math.max(0.5, acRoundTripEff);

        if (
          allowByTariffDay &&
          isPriceProfitable &&
          soc > dynamicReserve + 0.05 &&
          ((hour >= 17 && hour <= 21) || (!enablePeakShaving && isExpensiveEveningWindow))
        ) {
          const availAboveReserveKw = Math.max(0, ((soc - dynamicReserve) * currentCap * dcOneWayEff) / dt);
          const maxArbKw = Math.min(netLoadKw, effectivePowerKw * 0.50, availableInverterDischargeKw, availAboveReserveKw);
          
          pOutArbitrageKw = Math.max(0, maxArbKw);
          gridPowerAfterKw = netLoadKw - pOutArbitrageKw;
          soc -= (pOutArbitrageKw * dt) / (dcOneWayEff * currentCap);
        }
      }

      if (inPeakEvent && (!enablePeakShaving || netLoadKw <= targetPeakKw)) {
        if (currentPeakEventKwh > 0) peakEventEnergiesKwh.push(currentPeakEventKwh);
        inPeakEvent = false;
        currentPeakEventKwh = 0;
      }

      soc = Math.max(minSoc, Math.min(maxSoc, soc));
    }

    const totalDischargeKw = pOutPeakShavingKw + pOutArbitrageKw;
    const pvUsedForDcClippingKw = Math.min(pInPvKw, pvDcExcessAboveInvKw);
    const pvAcDeliveredKw = isDcHybrid
      ? Math.max(0, Math.min(pvAcMaxKw, rawPvKw - pInPvKw))
      : Math.max(0, rawPvKw - pInPvKw);
    const effectivePvKw = isDcHybrid ? pvAcMaxKw + pvUsedForDcClippingKw : rawPvKw;

    totalDischargeKwh += totalDischargeKw * dt;
    totalChargePvKwh += pInPvKw * dt;
    totalChargeGridKwh += pInGridKw * dt;

    if (loadKw > maxKwBefore) maxKwBefore = loadKw;
    if (gridPowerAfterKw > maxKwAfter) maxKwAfter = gridPowerAfterKw;

    if (loadKw > mStat.maxKwOrig) mStat.maxKwOrig = loadKw;
    if (gridPvOnlyKw > mStat.maxKwPvOnly) mStat.maxKwPvOnly = gridPvOnlyKw;
    if (gridPowerAfterKw > mStat.maxKwAfterBess) mStat.maxKwAfterBess = gridPowerAfterKw;
    mStat.loadKwh += loadKw * dt;
    mStat.pvKwh += effectivePvKw * dt;
    mStat.bessDischargedKwh += totalDischargeKw * dt;

    // Maksimum 15-minutowe w każdej pełnej godzinie (Dz.U. 2026 poz. 1182 §53 ust. 2) — klucz liczbowy (zero alokacji stringów)
    const hourKey = (yr * 10000 + moNum * 100 + dyNum) * 100 + hour;
    let hPeak = mStat.hourlyPeaks.get(hourKey);
    if (!hPeak) {
      hPeak = { orig: loadKw, pvOnly: gridPvOnlyKw, afterBess: gridPowerAfterKw };
      mStat.hourlyPeaks.set(hourKey, hPeak);
    } else {
      if (loadKw > hPeak.orig) hPeak.orig = loadKw;
      if (gridPvOnlyKw > hPeak.pvOnly) hPeak.pvOnly = gridPvOnlyKw;
      if (gridPowerAfterKw > hPeak.afterBess) hPeak.afterBess = gridPowerAfterKw;
    }

    // Statystyki heatmapy 7x24 (indeksowanie europejskie: 0 = Poniedziałek, ..., 6 = Niedziela)
    const euDayOfWeek = (dayOfWeek + 6) % 7;
    heatmapGrid[euDayOfWeek][hour].sumBefore += loadKw;
    heatmapGrid[euDayOfWeek][hour].sumAfter += gridPowerAfterKw;
    heatmapGrid[euDayOfWeek][hour].count++;

    // Rejestracja zdarzeń przekroczenia mocy
    if (gridPowerAfterKw > contractedPowerKw) {
      peakEvents.push({
        time: pt.time,
        date: pt.date,
        originalKw: loadKw,
        gridKw: gridPowerAfterKw,
        overKw: gridPowerAfterKw - contractedPowerKw
      });
    }

    gridPowerAfterSeries[i] = gridPowerAfterKw;
    dischargeSeries[i] = totalDischargeKw;
    dischargePeakSeries[i] = pOutPeakShavingKw;
    dischargeArbSeries[i] = pOutArbitrageKw;
    chargePvSeries[i] = pInPvKw;
    chargeGridSeries[i] = pInGridKw;
    socSeries[i] = Number((soc * 100).toFixed(1));
    pvAcDeliveredSeries[i] = pvAcDeliveredKw;
    effectivePvSeries[i] = effectivePvKw;
  }

  if (inPeakEvent && currentPeakEventKwh > 0) {
    peakEventEnergiesKwh.push(currentPeakEventKwh);
  }
  peakEventEnergiesKwh.sort((a, b) => a - b);
  const peakEventsCount = peakEventEnergiesKwh.length;
  const maxSingleEventKwh = peakEventsCount > 0 ? peakEventEnergiesKwh[peakEventsCount - 1] : 0;
  const p95EventKwh = peakEventsCount > 0
    ? peakEventEnergiesKwh[Math.min(peakEventsCount - 1, Math.floor(peakEventsCount * 0.95))]
    : 0;

  // Finalizacja tablic maksimów godzinowych w każdym miesiącu dla rozliczeń §53
  for (const mStat of monthlyStats.values()) {
    const hourlyMaxOrig = [];
    const hourlyMaxPvOnly = [];
    const hourlyMaxAfterBess = [];
    for (const hp of mStat.hourlyPeaks.values()) {
      hourlyMaxOrig.push(hp.orig);
      hourlyMaxPvOnly.push(hp.pvOnly);
      hourlyMaxAfterBess.push(hp.afterBess);
    }
    mStat.hourlyMaxOrig = hourlyMaxOrig;
    mStat.hourlyMaxPvOnly = hourlyMaxPvOnly;
    mStat.hourlyMaxAfterBess = hourlyMaxAfterBess;
    delete mStat.hourlyPeaks;
  }

  return {
    gridPowerAfterSeries,
    dischargeSeries,
    dischargePeakSeries,
    dischargeArbSeries,
    chargePvSeries,
    chargeGridSeries,
    socSeries,
    pvAcDeliveredSeries,
    effectivePvSeries,
    totalDischargeKwh: Math.round(totalDischargeKwh),
    totalChargePvKwh: Math.round(totalChargePvKwh),
    totalChargeGridKwh: Math.round(totalChargeGridKwh),
    dcCoupledBonusKwh: Math.round(dcCoupledBonusKwh),
    maxKwBefore: Number(maxKwBefore.toFixed(1)),
    maxKwAfter: Number(maxKwAfter.toFixed(1)),
    monthlyStats,
    heatmapGrid,
    peakEvents,
    peakEventsCount,
    maxSingleEventKwh: Number(maxSingleEventKwh.toFixed(1)),
    p95EventKwh: Number(p95EventKwh.toFixed(1)),
    socDepletionEventsCount
  };
}
