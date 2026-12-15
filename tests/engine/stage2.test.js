import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseLoadProfileCsv,
  runPowerKeeperSimulation,
  findOptimalContractedPower
} from '../../src/engine/index.js';

function loadSampleRows(filename) {
  const filePath = path.resolve(process.cwd(), 'public/samples', filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  return raw
    .split(/\r?\n/)
    .filter(line => line.trim().length > 0)
    .map(line => line.split(';'));
}

describe('Etap 2 — Atrybucja PV vs BESS (P0-1), Optymalna Moc Umowna (P0-3) i Limit Falownika (P0-4)', () => {
  it('1. Atrybucja P0-1: BESS-only uniknięte kary liczone od scenariusza PV-only, a nie brutto bez PV', () => {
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

    expect(sim.metrics.annualOsdPenaltiesPvOnlyPln).toBeLessThanOrEqual(sim.metrics.annualOsdPenaltiesBeforePln);
    const expectedBessOnly = Math.max(0, sim.metrics.annualOsdPenaltiesPvOnlyPln - sim.metrics.annualOsdPenaltiesAfterPln);
    expect(Math.abs(sim.metrics.annualAvoidedOsdPenaltyBessOnlyPln - expectedBessOnly)).toBeLessThanOrEqual(2);
    expect(sim.metrics.annualAvoidedOsdPenaltyCombinedPln).toBeGreaterThanOrEqual(sim.metrics.annualAvoidedOsdPenaltyBessOnlyPln);
  });

  it('2. Racjonalny baseline P0-3: zysk peak shavingu na Wtryskarkach nie przekracza kosztu podniesienia mocy umownej', () => {
    const parsed = parseLoadProfileCsv(loadSampleRows('1_OSD_PGE_Wtryskarki_Tworzyw_12M_15min.csv'));
    const sim = runPowerKeeperSimulation(parsed, {
      enableBess: true,
      enablePeakShaving: true,
      enableArbitrage: true,
      contractedPowerKw: 120,
      chargeLimitKw: 80,
      osdNetworkRatePlnKwMonth: 25.4,
      pvCapacityKwp: 100,
      powerKeeperModules: 8,
      inverterModelKw: 80,
      bessPowerKw: 80
    });

    // Koszt podniesienia Pc z 120 do 172 kW to ok. 52 * 25.4 * 12 = 15 850 PLN/rok (NIE 143-154 tys. PLN!)
    expect(sim.metrics.optimalContractedPowerNoBessKw).toBeGreaterThan(120);
    expect(sim.metrics.annualPeakShavingSavingsPln).toBeGreaterThan(5000);
    expect(sim.metrics.annualPeakShavingSavingsPln).toBeLessThan(25000);

    // Weryfikacja +10% narzutu przy obniżeniu mocy umownej (§54 ust. 2 Dz.U. 2026/1182)
    const flatMonths = Array.from({ length: 12 }, () => [50, 50, 50]);
    const reduced = findOptimalContractedPower(flatMonths, 100, 25, 'interval', 1.0, {
      allowReduction: true,
      safetyMarginPct: 0
    });
    expect(reduced.optimalPcKw).toBe(50);
    // 50 kW * 25 * 12 * 1.10 = 16 500 PLN
    expect(reduced.annualFixedCostPln).toBe(16500);
  });

  it('3. Limit wspólnego falownika DC-coupled P0-4: PV_AC + rozładowanie baterii <= moc falownika (80 kW)', () => {
    const parsed = parseLoadProfileCsv(loadSampleRows('1_OSD_PGE_Wtryskarki_Tworzyw_12M_15min.csv'));
    const sim = runPowerKeeperSimulation(parsed, {
      enableBess: true,
      enablePeakShaving: true,
      enableArbitrage: true,
      pvCouplingMode: 'dc_hybrid',
      contractedPowerKw: 120,
      chargeLimitKw: 80,
      pvCapacityKwp: 100,
      powerKeeperModules: 8,
      inverterModelKw: 80,
      bessPowerKw: 80
    });

    let maxCombinedAcKw = 0;
    let maxBalanceErr = 0;
    for (const row of sim.chartData) {
      const discharge = row.bessDischargePeakKw + row.bessDischargeArbKw;
      const combinedAc = row.pvAcDeliveredKw + discharge;
      if (combinedAc > maxCombinedAcKw) maxCombinedAcKw = combinedAc;

      // Bilans energii nadal musi się domykać
      const chargePv = Math.abs(row.bessChargePvKw);
      const chargeGrid = Math.abs(row.bessChargeGridKw);
      const exportKw = Math.max(0, row.pvGenKw - row.originalLoadKw - chargePv);
      const err = Math.abs((row.gridPowerKw + row.pvGenKw + discharge) - (row.originalLoadKw + chargePv + chargeGrid + exportKw));
      if (err > maxBalanceErr) maxBalanceErr = err;
    }

    expect(maxCombinedAcKw).toBeLessThanOrEqual(80.05);
    expect(maxBalanceErr).toBeLessThan(0.05);
  });
});
