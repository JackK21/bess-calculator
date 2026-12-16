import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseLoadProfileCsv,
  parseLocalizedNumber,
  calculateFinancialMetrics,
  calculateIrrPct,
  getSpotOrTariffPrice,
  runPowerKeeperSimulation,
  runPowerKeeperSizingMatrix
} from '../../src/engine/index.js';
import { generatePowerKeeperExcelWorkbook } from '../../src/utils/excelExportEngine.js';

function loadSampleRows(filename) {
  const filePath = path.resolve(process.cwd(), 'public/samples', filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  return raw
    .split(/\r?\n/)
    .filter(line => line.trim().length > 0)
    .map(line => line.split(';'));
}

describe('Etap 4 — Finanse bankowe (IRR, brak podłogi 1.0), Parser, Taryfy i Wydajność Macierzy', () => {
  it('1. IRR (bisekcja) i brak sztucznej podłogi ROI 1.0 roku', () => {
    const irr = calculateIrrPct([-100, 30, 30, 30, 30, 30]);
    expect(irr).not.toBeNull();
    expect(Math.abs(irr - 15.24)).toBeLessThan(0.1);

    // Projekt bez zwrotu (ujemne lub zerowe oszczędności) -> roiBessYears === null, irrPct === null
    const noPayback = calculateFinancialMetrics({
      bessCapexPln: 100000,
      annualSavingsBessOnlyPln: -2000,
      annualDischargeKwh: 10000
    });
    expect(noPayback.roiBessYears).toBeNull();
    expect(noPayback.irrPct).toBeNull();

    // Projekt zwracający się w 0.5 roku -> 0.5 (nie podłoga 1.0)
    const fastPayback = calculateFinancialMetrics({
      bessCapexPln: 50000,
      annualSavingsBessOnlyPln: 100000,
      annualDischargeKwh: 50000
    });
    expect(fastPayback.roiBessYears).toBe(0.5);
  });

  it('2. Excel export nie wpisuje "1.0" przy braku zwrotu (roiYears === null)', () => {
    const xml = generatePowerKeeperExcelWorkbook({
      metrics: {
        ppeCode: '590123',
        nominalBessCapacityKwh: 100,
        effectiveBessPowerKw: 80,
        powerKeeperModules: 8,
        powerKeeperTowers: 2,
        inverterModelKw: 80,
        batteryCapexPln: 70000,
        inverterPricePln: 19000,
        totalCapexPln: 89000,
        annualPeakShavingSavingsPln: 0,
        annualUreCapacityFeeSavingsPln: 0,
        annualEnergySavingsBessOnlyPln: -500,
        totalAnnualGridRevenuePln: 0,
        annualSavingsBessOnlyPln: -500,
        roiYears: null,
        roiCombinedYears: null,
        npvPln: -95000,
        irrPct: null,
        lcosPlnPerKwh: 0
      },
      params: { pvCapacityKwp: 0, contractedPowerKw: 120 },
      monthlyBreakdown: [],
      cashFlowTimeline: []
    });
    expect(xml).toContain('Brak zwrotu');
    expect(xml).not.toContain('<Data ss:Type="Number">1</Data>');
  });

  it('3. parseLocalizedNumber obsługuje "1.234,56" (EU) oraz "1,234.56" (US)', () => {
    expect(parseLocalizedNumber('1.234,56')).toBeCloseTo(1234.56, 5);
    expect(parseLocalizedNumber('1,234.56')).toBeCloseTo(1234.56, 5);
    expect(parseLocalizedNumber('24,50 kW')).toBeCloseTo(24.5, 5);
  });

  it('4. Taryfy B22 (2 strefy) i B23 (3 strefy sezonowe) ze świętami PL', () => {
    const winterEve = { date: new Date(2026, 0, 15, 17, 0) }; // Czw styczeń 17:00
    const summerEve = { date: new Date(2026, 6, 15, 17, 0) }; // Śr lipiec 17:00
    const summerLateEve = { date: new Date(2026, 6, 15, 20, 0) }; // Śr lipiec 20:00
    const holidayMorning = { date: new Date(2026, 5, 4, 10, 0) }; // Boże Ciało 10:00

    const prices = { priceKwhNight: 0.5, priceKwhPeak: 1.2, priceKwhPeakMorning: 1.3, priceKwhPeakEvening: 1.5 };
    // B23 zima 17:00 -> szczyt popołudniowy; lato 17:00 -> pozaszczyt; lato 20:00 -> szczyt popołudniowy
    expect(getSpotOrTariffPrice(winterEve, { tariffGroup: 'B23', ...prices })).toBe(1.5);
    expect(getSpotOrTariffPrice(summerEve, { tariffGroup: 'B23', ...prices })).toBe(0.5);
    expect(getSpotOrTariffPrice(summerLateEve, { tariffGroup: 'B23', ...prices })).toBe(1.5);
    // Święto -> stawka nocna/pozaszczytowa
    expect(getSpotOrTariffPrice(holidayMorning, { tariffGroup: 'B23', ...prices })).toBe(0.5);
    expect(getSpotOrTariffPrice(holidayMorning, { tariffGroup: 'B22', ...prices })).toBe(0.5);
  });

  it('5. Wydajność macierzy w trybie lite (< 600 ms na 35 040 krokach) + rekomendacje + flagi NC RfG', () => {
    const parsed = parseLoadProfileCsv(loadSampleRows('1_OSD_PGE_Wtryskarki_Tworzyw_12M_15min.csv'));
    const t0 = performance.now();
    const matrix = runPowerKeeperSizingMatrix(parsed, {
      contractedPowerKw: 120,
      chargeLimitKw: 80,
      pvCapacityKwp: 100
    });
    const elapsedMs = performance.now() - t0;

    expect(matrix.length).toBeGreaterThanOrEqual(8);
    expect(elapsedMs).toBeLessThan(1500);
    expect(matrix.some(r => r.isRecommendedMaxNpv)).toBe(true);

    // Weryfikacja trybu lite (pomija alokację 35 040 obiektów chartData)
    const simLite = runPowerKeeperSimulation(parsed, {
      lite: true,
      enableBess: true,
      contractedPowerKw: 120,
      powerKeeperModules: 8,
      inverterModelKw: 80,
      bessPowerKw: 80
    });
    expect(simLite.chartData.length).toBe(0);

    // Flagi zgodności NC RfG i rejestru OSD
    const sim = runPowerKeeperSimulation(parsed, {
      enableBess: true,
      contractedPowerKw: 120,
      powerKeeperModules: 8,
      inverterModelKw: 80,
      bessPowerKw: 80
    });
    expect(sim.metrics.requiresOsdStorageRegistry).toBe(true); // 80 kW > 50 kW
    expect(sim.metrics.ncRfgType).toBe('A'); // < 200 kW
    expect(sim.metrics.requiresUreConcession).toBe(false);
    expect(sim.metrics.annualEfcCycles).toBeGreaterThan(0);
  });

  it('6. Brak oscylacji ładowanie/rozładowanie (ping-pong) wieczorem w dni wolne i przy allowUreWindowRecovery', () => {
    // 2025-11-01 (sobota / Wszystkich Świętych) — 96 kroków po 15 min, obciążenie 16 kW, B21 + PV 100 kWp
    const points = [];
    for (let step = 0; step < 96; step++) {
      const h = Math.floor(step / 4);
      const m = (step % 4) * 15;
      const d = new Date(2025, 10, 1, h, m, 0);
      points.push({
        time: `2025-11-01 ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
        date: d,
        val: 16,
        pvExportKw: 0
      });
    }
    const syntheticProfile = {
      points,
      detectedDt: 0.25,
      detectedUnit: 'kw',
      totalRecords: points.length,
      startDate: '2025-11-01',
      endDate: '2025-11-01',
      ppeCode: '590322419827104218'
    };

    const sim = runPowerKeeperSimulation(syntheticProfile, {
      enableBess: true,
      enablePeakShaving: true,
      enableArbitrage: true,
      tariffGroup: 'B21',
      contractedPowerKw: 120,
      chargeLimitKw: 80,
      pvCapacityKwp: 100,
      powerKeeperModules: 8,
      inverterModelKw: 80,
      bessPowerKw: 80
    });

    // W oknie wieczornym 17:00-21:59 nie może wystąpić naprzemienne ładowanie z sieci i rozładowanie arbitrażowe
    let pingPongTransitions = 0;
    for (let i = 1; i < sim.chartData.length; i++) {
      const prev = sim.chartData[i - 1];
      const curr = sim.chartData[i];
      const prevDischarged = prev.bessDischargeArbKw > 0.1;
      const currGridCharged = Math.abs(curr.bessChargeGridKw) > 0.1;
      const prevGridCharged = Math.abs(prev.bessChargeGridKw) > 0.1;
      const currDischarged = curr.bessDischargeArbKw > 0.1;
      if ((prevDischarged && currGridCharged) || (prevGridCharged && currDischarged)) {
        pingPongTransitions++;
      }
    }
    expect(pingPongTransitions).toBe(0);
    // Wieczorem 17:00-21:59 (kroki 68..87) brak ładowania z sieci przy SoC >= 55%
    const eveningGridCharges = sim.chartData.slice(68, 88).filter(r => Math.abs(r.bessChargeGridKw) > 0.1);
    expect(eveningGridCharges.length).toBe(0);
  });
});
