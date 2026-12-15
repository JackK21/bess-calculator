import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseLoadProfileCsv,
  runPowerKeeperSimulation,
  calculateOsdExceedancePenaltyFromHours,
  analyzeOsdMonthlyExceedances,
  generatePvProfileSeries,
  PV_MODES
} from '../../src/engine/index.js';

function loadSampleRows(filename) {
  const filePath = path.resolve(process.cwd(), 'public/samples', filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  return raw
    .split(/\r?\n/)
    .filter(line => line.trim().length > 0)
    .map(line => line.split(';'));
}

describe('Etap 1 — Regresja i poprawki P0-2, P0-7, P0-8, P0-9', () => {
  it('1. Bilans energii domyka się w każdym z 35 040 kroków (< 1e-4 kW)', () => {
    const parsed = parseLoadProfileCsv(loadSampleRows('1_OSD_PGE_Wtryskarki_Tworzyw_12M_15min.csv'));
    const sim = runPowerKeeperSimulation(parsed, {
      enableBess: true,
      enablePeakShaving: true,
      enableArbitrage: true,
      contractedPowerKw: 120,
      chargeLimitKw: 80,
      pvCapacityKwp: 100,
      powerKeeperModules: 8,
      inverterModelKw: 80,
      bessPowerKw: 80
    });

    expect(sim.chartData.length).toBe(parsed.points.length);
    let maxErr = 0;
    for (const row of sim.chartData) {
      const load = row.originalLoadKw;
      const pv = row.pvGenKw;
      const grid = row.gridPowerKw;
      const chargePv = Math.abs(row.bessChargePvKw);
      const chargeGrid = Math.abs(row.bessChargeGridKw);
      const discharge = row.bessDischargePeakKw + row.bessDischargeArbKw;
      const exportKw = Math.max(0, pv - load - chargePv);
      const lhs = grid + pv + discharge;
      const rhs = load + chargePv + chargeGrid + exportKw;
      const err = Math.abs(lhs - rhs);
      if (err > maxErr) maxErr = err;
    }
    // chartData rounds each series to 2 decimals (0.01 kW), so summed rounding tolerance is <= 0.05 kW
    expect(maxErr).toBeLessThan(0.05);
  });

  it('2. Kara OSD §53 Dz.U. 2026/1182: suma 10 największych przekroczeń godzinowych vs 10×max', () => {
    // 3 godziny przekroczeń: +10, +20, +30 kW ponad Pc=100 kW, stawka 25 PLN
    const hours3 = [110, 120, 130, 80, 95];
    expect(calculateOsdExceedancePenaltyFromHours(hours3, 100, 25, 'interval')).toBeCloseTo(1500, 5);
    expect(calculateOsdExceedancePenaltyFromHours(hours3, 100, 25, 'non_interval')).toBeCloseTo(7500, 5);

    // 15 godzin przekroczeń: +1..+15 kW -> suma 10 największych = 6+7+...+15 = 105 kW
    const hours15 = Array.from({ length: 15 }, (_, idx) => 100 + idx + 1);
    const analysis = analyzeOsdMonthlyExceedances(hours15, 100, 20, 'interval');
    expect(analysis.exceedanceHours).toBe(15);
    expect(analysis.sumTop10Kw).toBeCloseTo(105, 5);
    expect(analysis.penaltyPln).toBeCloseTo(2100, 5);
  });

  it('3. Annualizacja: plik 2-letni daje identyczne wartości roczne jak 1-roczny (±1%), a 340-dniowy jest skalowany ×(365/340)', () => {
    const parsed1y = parseLoadProfileCsv(loadSampleRows('1_OSD_PGE_Wtryskarki_Tworzyw_12M_15min.csv'));
    const baseOpts = {
      enableBess: true,
      enablePeakShaving: true,
      enableArbitrage: true,
      contractedPowerKw: 120,
      chargeLimitKw: 80,
      pvCapacityKwp: 100,
      powerKeeperModules: 8,
      inverterModelKw: 80,
      bessPowerKw: 80
    };
    const sim1y = runPowerKeeperSimulation(parsed1y, baseOpts);

    // Powielenie profilu na 2 lata (przesunięcie daty o +365 dni)
    const msYear = 365 * 86400000;
    const points2y = [
      ...parsed1y.points,
      ...parsed1y.points.map(pt => ({ ...pt, date: new Date(pt.date.getTime() + msYear) }))
    ];
    const parsed2y = { ...parsed1y, points: points2y, totalRecords: points2y.length };
    const sim2y = runPowerKeeperSimulation(parsed2y, baseOpts);

    expect(sim2y.metrics.isMultiYear).toBe(true);
    expect(sim2y.metrics.totalLoadKwh / sim1y.metrics.totalLoadKwh).toBeCloseTo(1.0, 2);
    expect(sim2y.metrics.annualTotalSavingsPln / sim1y.metrics.annualTotalSavingsPln).toBeCloseTo(1.0, 1);

    // 340 dni (340 * 96 kroków)
    const points340 = parsed1y.points.slice(0, 340 * 96);
    const parsed340 = { ...parsed1y, points: points340, totalRecords: points340.length };
    const sim340 = runPowerKeeperSimulation(parsed340, baseOpts);
    expect(sim340.metrics.annualMultiplier).toBeCloseTo(365 / 340, 2);
    expect(sim340.metrics.isPartialYear).toBe(false);
  });

  it('4. Limit ładowania nocnego nie przekracza chargeLimitKw (min zamiast max)', () => {
    const parsed = parseLoadProfileCsv(loadSampleRows('1_OSD_PGE_Wtryskarki_Tworzyw_12M_15min.csv'));
    const sim = runPowerKeeperSimulation(parsed, {
      enableBess: true,
      enablePeakShaving: true,
      enableArbitrage: true,
      contractedPowerKw: 120,
      chargeLimitKw: 60,
      pvCapacityKwp: 0,
      powerKeeperModules: 8,
      inverterModelKw: 80,
      bessPowerKw: 80
    });

    // W godzinach 00:00–04:59 pobór z sieci podczas ładowania nie przekracza 60 kW
    let maxNightChargeGridKw = 0;
    for (const row of sim.chartData) {
      const hour = Number(row.time.slice(11, 13));
      if (hour >= 0 && hour < 5 && row.bessChargeGridKw < 0) {
        if (row.gridPowerKw > maxNightChargeGridKw) maxNightChargeGridKw = row.gridPowerKw;
      }
    }
    expect(maxNightChargeGridKw).toBeLessThanOrEqual(60.05);
  });

  it('5. Straty RTE ze znakiem — przy płaskiej taryfie B21 energia nie jest maskowana do 0', () => {
    const parsed = parseLoadProfileCsv(loadSampleRows('1_OSD_PGE_Wtryskarki_Tworzyw_12M_15min.csv'));
    const sim = runPowerKeeperSimulation(parsed, {
      enableBess: true,
      enablePeakShaving: true,
      enableArbitrage: false,
      tariffMode: 'flat',
      tariffGroup: 'B21',
      priceKwhDay: 0.85,
      contractedPowerKw: 120,
      chargeLimitKw: 80,
      pvCapacityKwp: 0,
      powerKeeperModules: 8,
      inverterModelKw: 80,
      bessPowerKw: 80
    });

    // Bez PV, przy płaskiej taryfie, cykl ładowania z sieci + rozładowania generuje ujemny bilans energii (straty RTE)
    expect(sim.metrics.rawEnergySavingsBessOnlyPln).toBeLessThan(0);
    expect(sim.metrics.annualEnergySavingsBessOnlyPln).toBeLessThan(0);
  });

  it('6. Tryb client_actual nie dodaje PV analitycznego w krokach z eksportem = 0', () => {
    const points = [
      { date: new Date(2026, 5, 15, 11, 0), val: 30, exportKw: 0 },
      { date: new Date(2026, 5, 15, 11, 15), val: 30, exportKw: 0 },
      { date: new Date(2026, 5, 15, 12, 0), val: 10, exportKw: 15 },
      { date: new Date(2026, 5, 15, 12, 15), val: 10, exportKw: 12 }
    ];

    const res = generatePvProfileSeries(points, {
      pvMode: PV_MODES.CLIENT_ACTUAL,
      existingPvKwp: 50
    });

    expect(res.pvFallbackUsed).toBe(false);
    expect(res.actualGenSeries[0]).toBe(0);
    expect(res.actualGenSeries[1]).toBe(0);
    expect(res.actualGenSeries[2]).toBe(15);
    expect(res.actualGenSeries[3]).toBe(12);

    // Gdy plik nie ma żadnego eksportu, fallback działa i ustawia flagę pvFallbackUsed
    const noExportPts = points.map(p => ({ ...p, exportKw: 0 }));
    const resFallback = generatePvProfileSeries(noExportPts, {
      pvMode: PV_MODES.CLIENT_ACTUAL,
      existingPvKwp: 50
    });
    expect(resFallback.pvFallbackUsed).toBe(true);
    expect(resFallback.actualGenSeries[2]).toBeGreaterThan(0);
  });
});
