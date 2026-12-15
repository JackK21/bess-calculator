import { describe, it, expect } from 'vitest';
import {
  isPolishPublicHoliday,
  isPolishWorkday,
  calculateDailyCapacityFee,
  calculateGridServicesRevenue,
  runPowerKeeperSimulation
} from '../../src/engine/index.js';

describe('Etap 3 — Opłata Mocowa per dzień roboczy (P0-5) & Bramka Usług Sieciowych (P0-6)', () => {
  it('1. Polski kalendarz świąt 2026: 1.01, Pon. Wielkanocny 6.04, Boże Ciało 4.06, Wigilia 24.12 są wolne od pracy', () => {
    const holidays2026 = [
      new Date(2026, 0, 1, 12, 0),  // Nowy Rok
      new Date(2026, 3, 6, 12, 0),  // Poniedziałek Wielkanocny 2026
      new Date(2026, 5, 4, 12, 0),  // Boże Ciało 2026
      new Date(2026, 11, 24, 12, 0) // Wigilia (wolna od 2025)
    ];
    for (const d of holidays2026) {
      expect(isPolishPublicHoliday(d)).toBe(true);
      expect(isPolishWorkday(d)).toBe(false);
    }

    // Zwykły wtorek 2026-06-09 jest dniem roboczym
    expect(isPolishWorkday(new Date(2026, 5, 9, 12, 0))).toBe(true);
    // Sobota 2026-06-06 nie jest dniem roboczym
    expect(isPolishWorkday(new Date(2026, 5, 6, 12, 0))).toBe(false);

    // Symulacja wyłącznie w święto (2026-06-04 Boże Ciało) -> opłata mocowa = 0 PLN
    const holidayPoints = Array.from({ length: 96 }, (_, idx) => ({
      date: new Date(2026, 5, 4, Math.floor(idx / 4), (idx % 4) * 15),
      val: 100
    }));
    const simHoliday = runPowerKeeperSimulation(
      { error: false, ppeCode: 'TEST', detectedUnit: 'kw', detectedDt: 0.25, points: holidayPoints },
      { enableBess: false, pvCapacityKwp: 0 }
    );
    expect(simHoliday.metrics.annualUreCapacityFeeBeforePln).toBe(0);
    expect(simHoliday.metrics.annualUreCapacityFeeAfterPln).toBe(0);
  });

  it('2. ΔS per dzień roboczy (art. 70a): dzień płaski K1 (0.17), dzień pikowy K4 (1.00), sobota nie wpływa na ΔS', () => {
    const rate = 0.2194;
    const res = calculateDailyCapacityFee(
      [
        // Dzień 1: płaski 10 kW całą dobę -> avgPeak=10, avgOffPeak=10, ΔS=0% -> K1 (0.17)
        { dateKey: '2026-06-08', month: 6, peakKwh: 150, peakHoursCount: 15, offPeakKwh: 90, offPeakHoursCount: 9 },
        // Dzień 2: 20 kW w 07–22, 10 kW w 00–07 & 22–24 -> ΔS=100% -> K4 (1.00)
        { dateKey: '2026-06-09', month: 6, peakKwh: 300, peakHoursCount: 15, offPeakKwh: 90, offPeakHoursCount: 9 }
      ],
      rate
    );

    expect(res.basketCounts).toEqual({ K1: 1, K2: 0, K3: 0, K4: 1 });
    const expectedFee = 0.17 * 150 * rate + 1.0 * 300 * rate;
    expect(res.totalFeePln).toBeCloseTo(expectedFee, 4);

    // Weryfikacja end-to-end z sobotą o dużym poborze — nie może obniżyć ΔS dni roboczych
    const points = [];
    // Pon 2026-06-08 (płaski 10 kW)
    for (let h = 0; h < 24; h++) points.push({ date: new Date(2026, 5, 8, h, 0), val: 10 });
    // Wt 2026-06-09 (pikowy: 20 kW w 07-21, 10 kW poza)
    for (let h = 0; h < 24; h++) points.push({ date: new Date(2026, 5, 9, h, 0), val: h >= 7 && h < 22 ? 20 : 10 });
    // Sob 2026-06-13 (ogromny pobór 500 kW — nie może obniżyć ΔS dni roboczych!)
    for (let h = 0; h < 24; h++) points.push({ date: new Date(2026, 5, 13, h, 0), val: 500 });

    const sim = runPowerKeeperSimulation(
      { error: false, ppeCode: 'TEST', detectedUnit: 'kw', detectedDt: 1.0, points },
      { enableBess: false, pvCapacityKwp: 0, ureCapacityFeeBasePlnKwh: rate }
    );
    expect(sim.metrics.basketCountsBefore).toEqual({ K1: 1, K2: 0, K3: 0, K4: 1 });
  });

  it('3. Bramka Rynku Mocy (4 h, KWD 13,39%, prowizja agregatora) i wykluczanie DSR+RM', () => {
    // 100 kWh / 80 kW = 1.25 h < 4 h -> nie kwalifikuje się do Rynku Mocy
    const ineligible = calculateGridServicesRevenue({
      nominalCapacityKwh: 100,
      effectivePowerKw: 80,
      enableCapacityMarket: true,
      capacityMarketRatePlnPerKwYr: 465.02
    });
    expect(ineligible.annualCapacityMarketRevenuePln).toBe(0);
    expect(ineligible.capacityMarketIneligibleReason).toBeTruthy();

    // 400 kWh / 100 kW = 4.0 h -> kwalifikuje się, KWD = 0.1339, < 2 MW -> prowizja agregatora 20%
    const eligible = calculateGridServicesRevenue({
      nominalCapacityKwh: 400,
      effectivePowerKw: 100,
      enableCapacityMarket: true,
      enableDsr: true, // DSR musi być wykluczony przy aktywnym RM
      capacityMarketRatePlnPerKwYr: 465.02,
      capacityMarketDeratingFactor: 0.1339,
      aggregatorFeePct: 20
    });
    expect(eligible.capacityMarketIneligibleReason).toBeNull();
    expect(eligible.requiresAggregator).toBe(true);
    expect(eligible.dsrExcludedDueToCapacityMarket).toBe(true);
    expect(eligible.annualDsrRevenuePln).toBe(0);
    const expectedRm = Math.round(100 * 0.1339 * 465.02 * 0.80);
    expect(eligible.annualCapacityMarketRevenuePln).toBe(expectedRm);
  });
});
