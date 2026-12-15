/**
 * PowerKeeper Analyst - Financial & Bankability Engine (Moduł 5)
 * Grounded in: PLAN_ROZBUDOWY_SILNIKA_OBLICZENIOWEGO.md & references/powerkeeper_specs.md
 * 
 * Odpowiada za:
 * 1. Niezależne wskaźniki ROI:
 *    - BESS-Only ROI: CAPEX_BESS / Oszczędności_BESS (zabezpieczenie: min. 1.0 rok)
 *    - Combined ROI: (CAPEX_BESS + CAPEX_PV) / Oszczędności_Łączne (min. 1.0 rok)
 *    - PV-Only ROI: CAPEX_PV / Oszczędności_PV
 * 2. Wskaźnik LCOS (Levelized Cost of Storage [PLN/kWh]) z degradacją i sprawnością
 * 3. 10-letni dynamiczny model Cash Flow (NPV, IRR, raty annuitetowe, eskalacja cen, koszty O&M)
 */

/**
 * Oblicza IRR metodą bisekcji dla przepływów [cf0, cf1, ..., cfN].
 * Zwraca IRR w % (np. 15.24) lub null, gdy brak rozwiązania (np. ujemne przepływy).
 */
export function calculateIrrPct(cashFlows) {
  if (!Array.isArray(cashFlows) || cashFlows.length < 2) return null;
  const hasNeg = cashFlows.some(v => v < 0);
  const hasPos = cashFlows.some(v => v > 0);
  if (!hasNeg || !hasPos) return null;

  const npvAt = rate => {
    let sum = 0;
    for (let t = 0; t < cashFlows.length; t++) {
      sum += cashFlows[t] / Math.pow(1 + rate, t);
    }
    return sum;
  };

  let low = -0.95;
  let high = 5.0;
  let fLow = npvAt(low);
  let fHigh = npvAt(high);
  if (fLow * fHigh > 0) return null;

  for (let iter = 0; iter < 80; iter++) {
    const mid = (low + high) / 2;
    const fMid = npvAt(mid);
    if (Math.abs(fMid) < 1e-6 || high - low < 1e-6) {
      return Number((mid * 100).toFixed(2));
    }
    if (fLow * fMid <= 0) {
      high = mid;
      fHigh = fMid;
    } else {
      low = mid;
      fLow = fMid;
    }
  }
  return Number((((low + high) / 2) * 100).toFixed(2));
}

export function calculateFinancialMetrics({
  bessCapexPln = 0,
  pvCapexPln = 0,
  annualSavingsBessOnlyPln = 0,
  annualGridServicesRevenuePln = 0,
  annualSavingsPvOnlyPln = 0,
  annualSavingsCombinedPln = 0,
  annualDischargeKwh = 0,
  annualChargingEnergyCostPln = 0,
  discountRatePct = 7.0,
  projectLifetimeYears = 10,
  enableDegradation = false,
  annualDegradationPct = 1.8,
  omRatePct = 1.0,               // Koszt O&M jako 1.0% CAPEX rocznie
  energyEscalationPct = 3.5,     // Eskalacja cen energii
  cpiInflationPct = 2.5,         // Inflacja kosztów operacyjnych
  enableCitTax = false,
  citTaxRatePct = 19.0,          // Podatek CIT w Polsce (opcjonalny)
  depreciationYears = 10,        // Amortyzacja liniowa [lata]
  pcsReplacementYear = 10,
  pcsReplacementCostPln = 0,
  enableFinancing = false,
  loanSharePct = 80,             // 80% finansowania długiem
  loanInterestRatePct = 7.5,     // Stopa odsetkowa kredytu
  loanTermYears = 7              // Okres spłaty
}) {
  const totalCombinedCapexPln = bessCapexPln + pvCapexPln;
  const effectiveDegPct = enableDegradation ? annualDegradationPct : 0;

  // 1. Prosty okres zwrotu (BEZ sztucznej podłogi 1.0 roku; null gdy brak zwrotu)
  const roiBessYears =
    bessCapexPln > 0 && annualSavingsBessOnlyPln > 0
      ? Number((bessCapexPln / annualSavingsBessOnlyPln).toFixed(1))
      : null;

  const roiCombinedYears =
    totalCombinedCapexPln > 0 && annualSavingsCombinedPln > 0
      ? Number((totalCombinedCapexPln / annualSavingsCombinedPln).toFixed(1))
      : null;

  const roiPvYears =
    pvCapexPln > 0 && annualSavingsPvOnlyPln > 0
      ? Number((pvCapexPln / annualSavingsPvOnlyPln).toFixed(1))
      : null;

  // 2. LCOS (Levelized Cost of Storage) z kosztem energii ładowania, O&M i wymianą PCS
  let discountedTotalCostPln = bessCapexPln;
  let discountedTotalEnergyKwh = 0;
  const r = discountRatePct / 100;

  for (let yr = 1; yr <= projectLifetimeYears; yr++) {
    const discountFactor = Math.pow(1 + r, yr);
    const degradedEnergy = annualDischargeKwh * Math.pow(1 - effectiveDegPct / 100, yr - 1);
    const annualOmCost = (bessCapexPln * (omRatePct / 100)) * Math.pow(1 + cpiInflationPct / 100, yr - 1);
    const annualChargeCost = Math.max(0, annualChargingEnergyCostPln) * Math.pow(1 + energyEscalationPct / 100, yr - 1);
    const replacementCost = yr === pcsReplacementYear ? Math.max(0, pcsReplacementCostPln) : 0;

    discountedTotalCostPln += (annualOmCost + annualChargeCost + replacementCost) / discountFactor;
    discountedTotalEnergyKwh += degradedEnergy / discountFactor;
  }

  const lcosPlnPerKwh = discountedTotalEnergyKwh > 0
    ? Number((discountedTotalCostPln / discountedTotalEnergyKwh).toFixed(3))
    : 0;

  // 3. Rata kredytu (annuitet dla BESS)
  let annualDebtServicePln = 0;
  const targetCapexPln = bessCapexPln;
  const principalPln = enableFinancing ? targetCapexPln * (loanSharePct / 100) : 0;
  const equityCapexPln = targetCapexPln - principalPln;

  if (enableFinancing && principalPln > 0 && loanTermYears > 0) {
    const ir = loanInterestRatePct / 100;
    annualDebtServicePln = ir === 0
      ? principalPln / loanTermYears
      : (principalPln * ir) / (1 - Math.pow(1 + ir, -loanTermYears));
  }

  // 4. Model wieloletniego Cash Flow (NPV, IRR, zdyskontowany zwrot, opcjonalny CIT)
  const cashFlowTimeline = [];
  const irrSeries = [-equityCapexPln];
  let cumulativeCashFlowPln = -equityCapexPln;
  let discountedCumulativeCashFlowPln = -equityCapexPln;
  let discountedPaybackYears = null;
  const annualDepreciationPln = depreciationYears > 0 ? bessCapexPln / depreciationYears : 0;

  for (let yr = 1; yr <= projectLifetimeYears; yr++) {
    const degFactor = Math.pow(1 - effectiveDegPct / 100, yr - 1);
    const escFactor = Math.pow(1 + energyEscalationPct / 100, yr - 1);
    const omInflation = Math.pow(1 + cpiInflationPct / 100, yr - 1);

    const nonGridSavings = annualSavingsBessOnlyPln - annualGridServicesRevenuePln;
    // Przychody z kontraktów stałocenowych (Rynek Mocy / DSR / FCR) nie podlegają corocznej eskalacji cen energii
    const grossSavings = nonGridSavings * degFactor * escFactor + annualGridServicesRevenuePln * degFactor;
    const omCost = (bessCapexPln * (omRatePct / 100)) * omInflation;
    const replacementCost = yr === pcsReplacementYear ? Math.max(0, pcsReplacementCostPln) : 0;
    const debtService = yr <= loanTermYears ? annualDebtServicePln : 0;

    let citTaxPln = 0;
    if (enableCitTax && citTaxRatePct > 0) {
      const depr = yr <= depreciationYears ? annualDepreciationPln : 0;
      const taxableIncome = grossSavings - omCost - depr;
      if (taxableIncome > 0) citTaxPln = taxableIncome * (citTaxRatePct / 100);
    }

    const netCashFlow = grossSavings - omCost - replacementCost - debtService - citTaxPln;
    const prevDiscCum = discountedCumulativeCashFlowPln;

    cumulativeCashFlowPln += netCashFlow;
    const discountFactor = Math.pow(1 + r, yr);
    const discountedNetCashFlow = netCashFlow / discountFactor;
    discountedCumulativeCashFlowPln += discountedNetCashFlow;
    irrSeries.push(netCashFlow);

    if (discountedPaybackYears === null && discountedCumulativeCashFlowPln >= 0 && discountedNetCashFlow > 0) {
      const frac = Math.max(0, -prevDiscCum) / discountedNetCashFlow;
      discountedPaybackYears = Number(((yr - 1) + frac).toFixed(1));
    }

    cashFlowTimeline.push({
      year: yr,
      grossSavingsPln: Math.round(grossSavings),
      omCostPln: Math.round(omCost),
      citTaxPln: Math.round(citTaxPln),
      debtServicePln: Math.round(debtService),
      netCashFlowPln: Math.round(netCashFlow),
      cumulativeCashFlowPln: Math.round(cumulativeCashFlowPln),
      discountedNetCashFlowPln: Math.round(discountedNetCashFlow)
    });
  }

  const npvPln = Math.round(discountedCumulativeCashFlowPln);
  const irrPct = calculateIrrPct(irrSeries);

  return {
    roiBessYears,
    bessOnlyRoiYears: roiBessYears,
    simplePaybackYears: roiBessYears,
    discountedPaybackYears,
    roiCombinedYears,
    combinedRoiYears: roiCombinedYears,
    roiPvYears,
    pvOnlyRoiYears: roiPvYears,
    lcosPlnPerKwh,
    npvPln,
    irrPct,
    totalCombinedCapexPln,
    annualDebtServicePln: Math.round(annualDebtServicePln),
    cashFlowTimeline
  };
}
