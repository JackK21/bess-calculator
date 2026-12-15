# Specyfikacja Wdrożeniowa dla Gemini — PowerKeeper Analyst
**Data:** 2026-12-15 · **Źródło audytu:** `RAPORT_ANALIZY_2026-12-15.md`  
**Ścieżka projektu:** `C:\Users\jacek\OneDrive\Workspace\Projects\BESS\BESS_calc\PowerKeeper-Analyst`

---

## 0. Zasady Krytyczne (Przeczytaj PRZED pierwszą edycją)

1. **TRYB WYŁĄCZNIE LOKALNY:**
   - **NIE** publikuj na Netlify (`netlify deploy`).
   - **NIE** wykonuj `git push`.
   - Po każdym etapie uruchamiaj testy (`npx vitest run`), `node scripts/verify_all_profiles.mjs` oraz lokalny build `npm run build:deploy` (kopiuje tylko lokalnie do `../PowerKeeper-Portable-Netlify/index.html` i `../index.html`).
2. **Środowisko Windows PowerShell 5.1:**
   - `node` i `npm` NIE są w domyślnym `PATH`. Zawsze poprzedzaj komendy:
     ```powershell
     $env:PATH = "C:\pinokio\bin\miniforge;" + $env:PATH
     ```
   - Nie używaj `&&` ani `||` w PowerShell 5.1 — używaj `;` i sprawdzaj `$LASTEXITCODE`.
3. **Niezmienniki Produktowe i Fizyczne (ZERO HALUCYNACJI):**
   - Moduł bateryjny PowerKeeper = **zawsze `12.5 kWh` LFP**; minimalna wieża = **4 moduły (`50.0 kWh`)**.
   - Falowniki hybrydowe Sungrow: `SH50CX`, `SH80CX`, `SH100CX`, `SH110CX`, `SH125CX`.
   - **Bilans energii w każdym kroku symulacji** musi się domykać z dokładnością `< 1e-4 kW`:
     `gridAfter + pv + discharge == load + chargePv + chargeGrid + export`
   - **Kompatybilność wsteczna `metrics`:** Nie usuwaj istniejących kluczy z obiektu `metrics` zwracanego przez `runPowerKeeperSimulation` (używają ich `App.jsx`, `KpiGroups.jsx`, `PrintAuditReportModal.jsx`, `excelExportEngine.js`). Nowe wartości dodawaj jako nowe pola lub jawnie aktualizuj wszystkie konsumenty.
4. **Rytm pracy (JEDEN ETAP NA RAZ):**
   - Wykonuj **wyłącznie jeden etap** (Etap 1 → testy → raport → czekaj na potwierdzenie użytkownika → Etap 2 itd.).
   - Nie improwizuj założeń spoza specyfikacji. Jeśli coś jest niejasne — zatrzymaj się i zapytaj.
5. **Domyślne decyzje produktowe (użytkownik może je zmienić przed startem):**
   - **D1 (Kara OSD):** Domyślnie `meterType = 'interval'` (Dz.U. 2026/1182 §53 ust. 3 pkt 1 — suma 10 największych przekroczeń godzinowych w miesiącu), z przełącznikiem na `'non_interval'` (`10 × max`).
   - **D2 (Scenariusz bazowy):** Wynik główny porównuje z **optymalną mocą umowną bez BESS** (`min` kosztu `Pc × SSVn × 12 + kary`); w UI/raporcie pokazujemy też kolumnę „Obecna moc umowna (z karami)” dla porównania.
   - **D3 (Usługi sieciowe):** Domyślnie wyłączone; dostępne jako opcja „przez agregatora” z jawną bramką kwalifikacji (≥ 2 MW lub agregacja, E/P ≥ 4 h, KWD 13,39% dla 2030) i ostrzeżeniem.
   - **D4 („< 10 ms”):** Przeredagować w UI/Help/PDF na „Przełączenie zasilania awaryjnego (EPS / ATS) < 10 ms” (nie jako czas reakcji peak shavingu).

---

## ETAP 1: Testy Automatyczne + Szybkie Poprawki Formuł (P2-1, P0-2, P0-7, P0-8, P0-9)

**Cel:** Postawić sieć bezpieczeństwa (Vitest) i naprawić 4 krytyczne błędy formuł bez zmiany jeszcze modelu bazowego (porównanie przed/po na 7 profilach musi być czytelne).

### 1.1. Instalacja Vitest (`P2-1`)
- **Plik:** `package.json`
- **Zadanie:**
  - Zainstaluj `vitest` jako `devDependency` (`npm install -D vitest`).
  - Dodaj skrypt `"test": "vitest run"` w `package.json`.
  - Utwórz folder `tests/engine/`.

### 1.2. Formuła kary OSD zgodna z Dz.U. 2026 poz. 1182 §53 (`P0-2`)
- **Pliki:** `src/engine/tariffOsdEngine.js`, `src/engine/bessDispatchEngine.js`, `src/engine/index.js`, `src/App.jsx`, `references/powerkeeper_specs.md`
- **Stan obecny:** `calculateOsdExceedancePenalty(deltaMaxKw, rate)` liczy `deltaMaxKw * rate * 10` (tylko dla liczników bez rejestracji).
- **Wymagana implementacja:**
  1. W `bessDispatchEngine.js`: dla każdego miesiąca (`YYYY-MM`) i każdej **pełnej godziny** (`YYYY-MM-DD HH`) rejestruj maksymalną średnią 15-minutową:
     - `hourlyMaxOrig` (z `loadKw`),
     - `hourlyMaxPvOnly` (z `gridPvOnlyKw`),
     - `hourlyMaxAfterBess` (z `gridPowerAfterKw`).
     *(Przechowuj w `monthlyStats` mapę godzin `hourlyPeaks` lub gotowe tablice przekroczeń — po zakończeniu pętli zachowaj max 10 największych dodatnich wartości `(hourMax - contractedPowerKw)` dla każdego miesiąca i każdej serii).*
  2. W `tariffOsdEngine.js`: dodaj funkcję:
     ```js
     export function calculateOsdExceedancePenaltyFromHours(hourlyMaxList, contractedPowerKw, monthlyNetworkRatePln, meterType = 'interval')
     ```
     - Dla `meterType === 'interval'` (domyślny, §53 ust. 3 pkt 1):
       - Wyznacz `exceedances = hourlyMaxList.map(p => Math.max(0, p - contractedPowerKw)).filter(x => x > 0)`.
       - Posortuj malejąco, weź pierwsze **10** elementów (`top10`), zsumuj: `sumTop10`.
       - Zwróć `sumTop10 * monthlyNetworkRatePln`.
     - Dla `meterType === 'non_interval'` (§53 ust. 3 pkt 2):
       - `maxExc = Math.max(0, ...exceedances, 0)`.
       - Zwróć `maxExc * monthlyNetworkRatePln * 10`.
     - Zachowaj eksport starej `calculateOsdExceedancePenalty` dla kompatybilności wstecznej (oznacz komentarzem `@deprecated`).
  3. W `index.js`: przyjmuj parametr `osdMeterType = 'interval'`; w `monthlyBreakdown` zwróć dodatkowo `exceedanceHoursBefore`, `exceedanceHoursAfter`, `sumTop10BeforeKw`, `sumTop10AfterKw`.
  4. W `App.jsx`: dodaj `osdMeterType: 'interval'` do `params` oraz przełącznik w sekcji taryfowej: `Licznik z rejestracją (suma 10 max, §53)` vs `Licznik bez rejestracji (10 × max)`.
  5. Zaktualizuj `references/powerkeeper_specs.md` sekcja 4 (dodaj oba warianty §53 Dz.U. 2026/1182).

### 1.3. Poprawna annualizacja danych (`P0-7`, `F-18`)
- **Plik:** `src/engine/index.js` (linie ~343–344, ~383–384)
- **Stan obecny:**
  - `datasetSpanDays < 330 ? 365 / span : 1.0` → przy 340 dniach zaniża o 7%; przy 2 latach (730 dniach) **podwaja** roczne zużycie i oszczędności!
  - `annualMonthScale = 12 / monthsCount` liczy niepełne miesiące jako pełne (np. 31 dni na przełomie 2 miesięcy daje `×6` zamiast `×11.8`).
- **Wymagana implementacja:**
  - Wyznacz efektywną liczbę dni z liczby próbek: `effectiveDays = (nSteps * dt) / 24`.
  - `annualMultiplier = effectiveDays > 0 ? 365 / effectiveDays : 1.0` (działa poprawnie dla `< 365`, `== 365` oraz `> 365`, bo dla 730 dni daje `0.5`, czyli średnią roczną!).
  - Dla kar miesięcznych: **nie** mnóż kar niepełnych miesięcy przez `12 / monthsCount` — skaluj kary tym samym `annualMultiplier` (lub sumuj pełne miesiące i skaluj `365 / effectiveDays`) oraz dodaj w `metrics`:
    - `isPartialYear: effectiveDays < 330`
    - `isMultiYear: effectiveDays > 380`
    - `effectiveDays: Number(effectiveDays.toFixed(1))`
  - W `App.jsx`: wyświetl baner ostrzegawczy, gdy `m.isPartialYear` („Dane obejmują < 330 dni — wyniki roczne są ekstrapolacją i mogą być obarczone błędem sezonowym”).

### 1.4. Naprawa limitu ładowania nocnego i ukrytych strat sprawności (`P0-8`)
- **Pliki:** `src/engine/bessDispatchEngine.js` (linia ~151), `src/engine/index.js` (linie ~410–411)
- **Wymagana implementacja:**
  1. W `bessDispatchEngine.js` linia ~151 (Priorytet 3 — ładowanie nocne):
     - Zmień `Math.max(chargeLimitKw, contractedPowerKw * 0.85)` na **`Math.min(chargeLimitKw, contractedPowerKw * 0.85)`** (tak jak w 3B).
     - Popraw też `lookAheadSteps`: zamiast na sztywno `96`, użyj **`Math.min(Math.round(24 / dt), len - i)`** (dla danych godzinowych 96 kroków to było 96 godzin zamiast 24h!). Zoptymalizuj pętlę look-ahead tablicą sum prefiksowych (`prefixPvKwh`) — zmiana z $O(96 \cdot N)$ na $O(N)$.
  2. W `index.js` linie ~409–412:
     - **Usuń `Math.max(0, ...)`** z `rawEnergySavingsBessOnlyPln`! Zapisz ze znakiem:
       `const rawEnergySavingsBessOnlyPln = (energyCostPvOnlyPln - energyCostWithPowerKeeperPln) * annualMultiplier;`
     - **Zawsze** wliczaj koszt energii ładowania/strat do `annualSavingsBessOnlyPln` (nawet gdy `enableArbitrage === false`, bo ładowanie pod peak shaving ma koszt energii i straty RTE!). Gdy `enableArbitrage === false`, energia nie powinna być arbitralnie zerowana na 0, jeśli wynik jest ujemny (koszt strat RTE jest realnym kosztem peak shavingu).

### 1.5. Naprawa podwójnego liczenia PV w trybie `client_actual` (`P0-9`)
- **Plik:** `src/engine/pvPlantEngine.js` (linie ~220–240)
- **Stan obecny:** w `CLIENT_ACTUAL` i `CLIENT_PLUS_EXPANSION`, w każdym kroku gdzie `measured === 0`, kod dodaje `calculateAnalyticalPvKw(date, existingPvKwp)` — mimo że pobór OSD jest już poborem **netto** po autokonsumpcji istniejącego PV!
- **Wymagana implementacja:**
  - Sprawdź przed pętlą: `const hasExportData = points.some(pt => (pt.exportKw || pt.pvActualKw || pt.exportVal || pt.exportKwh || 0) > 0);`
  - W `CLIENT_ACTUAL`:
    - Jeśli `hasExportData === true`: używaj wyłącznie `measured` (`0` w kroku bez eksportu oznacza brak nadwyżki, NIE brak danych!).
    - Jeśli `hasExportData === false`: ustaw flagę `pvFallbackUsed = true` i użyj `calculateAnalyticalPvKw` tylko jeśli `existingPvKwp > 0` (zwróć `pvFallbackUsed` do `metrics`, żeby UI pokazał ostrzeżenie „Plik CSV nie zawierał kolumny oddania PV — użyto symulacji analitycznej”).
  - Analogicznie w `CLIENT_PLUS_EXPANSION` dla `baseActual`.

### 1.6. Testy akceptacyjne Etapu 1 (MUSZĄ PRZEJŚĆ)
Utwórz `tests/engine/stage1.test.js`:
1. **Bilans energii:** na 1_OSD_PGE_Wtryskarki max błąd `|grid + pv + discharge - load - chargePv - chargeGrid - export| < 1e-4` w każdym z 35 040 kroków.
2. **Kara §53:** syntetyczny miesiąc z 3 godzinami przekroczeń (+10, +20, +30 kW), stawka 25 PLN → dla `'interval'` wynik = `(10+20+30)*25 = 1500 PLN` (NIE `30*25*10 = 7500 PLN`); dla `'non_interval'` = `7500 PLN`. Miesiąc z 15 godzinami przekroczeń bierze dokładnie sumę 10 największych.
3. **Annualizacja:** identyczny plik powielony na 2 lata (730 dni) daje identyczne roczne `totalLoadKwh` i `annualTotalSavingsPln` jak plik 1-roczny (±1%). Plik 340-dniowy jest skalowany ×(365/340).
4. **Limit ładowania:** przy `chargeLimitKw = 60` i `contractedPowerKw = 120`, w godzinach 00:00–05:00 moc poboru z sieci nigdy nie przekracza `60 kW`.
5. **Straty RTE ze znakiem:** przy płaskiej taryfie (B21) i wyłączonym peak shavingu (sam arbitraż/cykl), `rawEnergySavingsBessOnlyPln <= 0` (nie jest maskowane do 0).
6. **`client_actual` bez podwójnego liczenia:** plik z kolumną `Oddanie PV [kW]` (gdzie w dzień bez słońca jest `0`, a w południe `10`) nie dodaje w krokach zerowych generacji analitycznej.
- Uruchom: `npx vitest run` ; `node scripts/verify_all_profiles.mjs` ; `npm run build:deploy`. **Zatrzymaj się i zaraportuj tabelę przed/po na 7 profilach.**

---

## ETAP 2: Atrybucja PV vs BESS, Scenariusz Bazowy i Limit Falownika (P0-1, P0-3, P0-4)

**Cel:** Usunąć główne źródła zawyżenia ROI (przypisywanie PV do BESS, nierealny baseline „płać kary w nieskończoność”, przekraczanie mocy wspólnego falownika).

### 2.1. Poprawna atrybucja korzyści BESS vs PV (`P0-1`)
- **Pliki:** `src/engine/index.js` (linie ~350–425), `src/components/KpiGroups.jsx`, `src/components/PrintAuditReportModal.jsx`
- **Stan obecny:** `deltaPBefore` i `penaltyBeforePln` liczone od `maxKwOrig` (bez PV), a `penaltyAfterPln` od `maxKwAfterBess` (z PV + BESS).
- **Wymagana implementacja:**
  1. W `index.js` wyliczaj 3 spójne scenariusze dla każdego miesiąca:
     - **Baseline (Bez PV, Bez BESS):** kary od `hourlyMaxOrig` (`penaltyBaselinePln`).
     - **Samo PV (Bez BESS):** kary od `hourlyMaxPvOnly` (`penaltyPvOnlyPln`).
     - **PV + BESS:** kary od `hourlyMaxAfterBess` (`penaltyAfterBessPln`).
  2. Oszczędność na karach **BESS-Only** = `Math.max(0, totalPenaltiesPvOnly - totalPenaltiesAfterBess) * annualMultiplier` (czyli efekt dodania BESS do obiektu z PV).
  3. Oszczędność na karach **Łączna (PV + BESS)** = `Math.max(0, totalPenaltiesBaseline - totalPenaltiesAfterBess) * annualMultiplier`.
  4. Zachowaj w `metrics` nowe pola: `annualOsdPenaltiesPvOnlyPln`, `annualAvoidedOsdPenaltyBessOnlyPln`, `annualAvoidedOsdPenaltyCombinedPln`, `maxKwPvOnly`.

### 2.2. Racjonalny scenariusz bazowy — optymalna moc umowna (`P0-3`, `F-05`)
- **Pliki:** `src/engine/tariffOsdEngine.js`, `src/engine/index.js`, `src/App.jsx`
- **Stan obecny:**
  - Zakłada, że klient bez BESS płaci 10× kary w nieskończoność zamiast podnieść moc umowną.
  - `annualContractedPowerSavingsPln` przypisuje BESS istniejący wcześniej zapas mocy umownej (i tylko gdy kary przed = 0).
- **Wymagana implementacja:**
  1. W `tariffOsdEngine.js` dodaj funkcję optymalizacji mocy umownej:
     ```js
     export function findOptimalContractedPower(monthlyHourlyPeaksMap, currentPcKw, monthlyNetworkRatePln, meterType = 'interval', annualMultiplier = 1.0)
     ```
     - Przeszukaj kandydatów `Pc` (np. od `currentPcKw` w górę co `1 kW` do `ceil(globalMaxKw)` — oraz osobno dla wariantu „obniżenie mocy umownej z BESS” od `ceil(maxAfterBess * 1.05)` do `currentPcKw`, pamiętając o **+10% składnika stałego** z §54 ust. 2 Dz.U. 2026/1182 przy obniżeniu za zgodą OSD w trakcie roku).
     - Dla każdego kandydata oblicz koszt roczny: `Pc * monthlyNetworkRatePln * 12 + annualPenalties(Pc)`.
     - Zwróć `{ optimalPcKw, annualFixedCostPln, annualPenaltyPln, totalAnnualPowerCostPln }`.
  2. Wylicz koszt mocy w 3 wariantach:
     - `powerCostCurrentNoBess` (przy obecnym `Pc`, płacąc kary — tylko informacyjnie dla porównania „gdyby nic nie robić”),
     - `powerCostOptimalPvOnly` (racjonalny klient bez BESS podnosi `Pc` do optimum),
     - `powerCostOptimalWithBess` (klient z BESS utrzymuje `Pc` lub obniża z marginesem bezpieczeństwa).
  3. Domyślny zysk z peak shavingu (`annualPeakShavingSavingsPln`) = **`Math.max(0, powerCostOptimalPvOnly.totalAnnualPowerCostPln - powerCostOptimalWithBess.totalAnnualPowerCostPln)`**.
  4. Usuń wadliwą gałąź `potentialContractedReductionKw` opartą na `totalOsdPenaltiesBeforePln === 0`.
  5. W `metrics` zwróć też `annualPeakShavingVsRawPenaltiesPln` (wariant „bez podnoszenia mocy umownej”), żeby UI mógł pokazać oba widoki w przełączniku/tooltipie.
  6. W `index.js` napraw `annualTotalCostWithBessPln` — używaj spójnego kosztu mocy z `powerCostOptimalWithBess`.

### 2.3. Wspólny limit mocy AC falownika hybrydowego DC-coupled (`P0-4`)
- **Pliki:** `src/engine/bessDispatchEngine.js`, `src/engine/index.js`, `src/App.jsx`
- **Stan obecny:** PV (`pvKw`) i rozładowanie baterii (`pOutPeakShavingKw` / `pOutArbitrageKw`) nie są ograniczone łączną mocą falownika hybrydowego (`effectiveInverterKw`).
- **Wymagana implementacja:**
  1. Dodaj parametr `pvCouplingMode = 'dc_hybrid'` (`'dc_hybrid' | 'ac_separate'`).
  2. W `bessDispatchEngine.js`:
     - Gdy `pvCouplingMode === 'dc_hybrid'`:
       - Jeśli `pvKw > 0`, dostępna moc AC falownika na rozładowanie baterii to:
         `const availableInverterDischargeKw = Math.max(0, effectiveInverterKw - Math.min(pvKw, effectiveInverterKw));`
       - W Priorytecie 1 (Peak Shaving) i Priorytecie 4 (Arbitraż) ogranicz moc rozładowania przez `Math.min(..., availableInverterDischargeKw)`.
       - Nadwyżka PV ponad moc AC falownika (`Math.max(0, pvKw - effectiveInverterKw)`) w układzie DC-coupled może bezpośrednio ładować baterię po szynie DC (do limitu C-rate baterii i pojemności SoC)!
     - Gdy `pvCouplingMode === 'ac_separate'` (istniejące PV na osobnym falowniku on-grid): bateria może rozładowywać do pełnej `effectivePowerKw` niezależnie od `pvKw`.
  3. W `App.jsx`: dodaj przełącznik w sekcji PV: `Sprzężenie PV: DC-Coupled (wspólny falownik PowerKeeper)` vs `AC-Coupled (istniejący osobny falownik PV)`.

### 2.4. Testy akceptacyjne Etapu 2 (MUSZĄ PRZEJŚĆ)
Utwórz `tests/engine/stage2.test.js`:
1. **Atrybucja:** Dla profilu 1 (`Wtryskarki`) z PV 100 kWp, `annualAvoidedOsdPenaltyBessOnlyPln` jest liczone od `maxKwPvOnly` i zgadza się z różnicą (PV-only minus PV+BESS).
2. **Baseline optymalnej mocy umownej:** Zysk peak shavingu na profilu 1 nie przekracza kosztu podniesienia mocy umownej dla pokrycia pików (rząd ~15–25 tys. PLN/rok, NIE 143 tys. PLN/rok).
3. **Limit falownika DC-coupled:** Przy `pvCapacityKwp = 100`, `inverterModelKw = 80`, `pvCouplingMode = 'dc_hybrid'`, w żadnym kroku `pvAcDeliveredKw + totalDischargeKw` nie przekracza `80 kW` (`+1e-3`).
- Uruchom: `npx vitest run` ; `node scripts/verify_all_profiles.mjs` ; `npm run build:deploy`. **Zatrzymaj się i zaraportuj nowe wartości ROI/oszczędności na 7 profilach.**

---

## ETAP 3: Opłata Mocowa Per Dzień Roboczy + Bramka Usług Sieciowych (P0-5, P0-6)

**Cel:** Pełna zgodność z ustawą o rynku mocy (art. 70a, art. 16, art. 19) i rozporządzeniem aukcyjnym Dz.U. 2025 poz. 1066.

### 3.1. Polski kalendarz świąt + ΔS per dzień roboczy (`P0-5`)
- **Nowy plik:** `src/engine/polishHolidays.js`
- **Pliki modyfikowane:** `src/engine/tariffOsdEngine.js`, `src/engine/bessDispatchEngine.js`, `src/engine/index.js`
- **Wymagana implementacja:**
  1. W `src/engine/polishHolidays.js` zaimplementuj deterministyczną funkcję `isPolishPublicHoliday(date)` (dla dowolnego roku `YYYY`):
     - Stałe święta: 1.01, 6.01, 1.05, 3.05, 15.08, 1.11, 11.11, **24.12 (Wigilia — od 2025 dzień ustawowo wolny w PL!)**, 25.12, 26.12.
     - Ruchome (algorytm Meeusa/Butchera dla Wielkanocy): Niedziela Wielkanocna, Poniedziałek Wielkanocny (`+1`), Zielone Świątki (`+49`), Boże Ciało (`+60`).
     - Funkcja pomocnicza: `isPolishWorkday(date)` = `day >= 1 && day <= 5 && !isPolishPublicHoliday(date)`.
  2. W `tariffOsdEngine.js` dodaj funkcję per-day:
     ```js
     export function calculateDailyCapacityFee(dailyWorkdayRecords, quarterlyRates = { q1: 0.2194, q2: 0.2194, q3: 0.2194, q4: 0.2194 })
     ```
     - Dla **każdego dnia roboczego** (`isPolishWorkday(date)`):
       - `peakHours` = godziny `07:00–21:59` (`hour >= 7 && hour < 22`), `offPeakHours` = pozostałe godziny **tego samego dnia roboczego** (`00:00–06:59` oraz `22:00–23:59`). Weekendy i święta **nie wchodzą** do żadnej z tych sum i mają opłatę `0 PLN`.
       - `avgPeak = peakKwh / peakHoursCount`, `avgOffPeak = offPeakKwh / offPeakHoursCount`.
       - Jeśli `offPeakKwh <= 0.001` (0,000 MWh wg art. 70a ust. 5) → Koszyk **K4** (`A = 1.00`).
       - W przeciwnym razie `deltaSPct = ((avgPeak / avgOffPeak) - 1) * 100`:
         - `< 5%` → K1 (`A = 0.17`), `< 10%` → K2 (`A = 0.50`), `< 15%` → K3 (`A = 0.83`), `>= 15%` → K4 (`A = 1.00`).
       - Opłata dzienna = `A * peakKwh * rateForQuarter(month)`.
     - Zwróć sumę opłat, rozkład liczby dni w K1/K2/K3/K4, dominujący koszyk oraz średnie ważone `A` i `deltaSPct`.
  3. W `index.js`: użyj `calculateDailyCapacityFee` dla 3 scenariuszy (Baseline, PV-only, PV+BESS).
  4. W `bessDispatchEngine.js`: użyj `isPolishWorkday(pt.date)` zamiast `dayOfWeek >= 1 && dayOfWeek <= 5`.

### 3.2. Usługi sieciowe z bramką kwalifikacji i bez podwójnego liczenia (`P0-6`)
- **Pliki:** `src/engine/tariffOsdEngine.js`, `src/engine/bessDispatchEngine.js`, `src/engine/index.js`, `src/App.jsx`
- **Wymagana implementacja:**
  1. W `tariffOsdEngine.js`:
     - Domyślny współczynnik korekcyjny (KWD) magazynu dla Rynku Mocy (aukcja główna 2030, Dz.U. 2025/1066 §10 pkt 9): **`0.1339`** (13,39%, edytowalny parametr `capacityMarketDeratingFactor`).
     - Warunek kwalifikacji Rynku Mocy: `durationHours = nominalCapacityKwh / effectivePowerKw >= 4.0` (art. 19 ust. 1 pkt 5 ustawy o rynku mocy). Jeśli `< 4.0 h` → przychód RM = `0` + flaga `capacityMarketIneligibleReason`.
     - **Zakaz łączenia DSR + Rynek Mocy na tej samej mocy** (wzajemne wykluczanie lub podział mocy).
     - **Prowizja agregatora:** dla jednostek `< 2000 kW` (`< 2 MW`, art. 16 ustawy o rynku mocy) wymagana agregacja — domyślnie `aggregatorFeePct = 20%` (edytowalne) + flaga `requiresAggregator: true`.
     - **Rezerwacja mocy pod FCR:** jeśli `enableFcr === true`, zarezerwuj `fcrReservedPowerKw` (np. 30–50% PCS) oraz pasmo SoC (np. 35%–65%) — odejmij tę moc od mocy dostępnej dla peak shavingu/arbitrażu w `bessDispatchEngine.js`!
     - W `financialEngine.js`: przychody z usług sieciowych **nie** podlegają corocznej eskalacji cen energii (`escFactor = 1.0` dla kontraktów stałocenowych).
  2. W `App.jsx`: domyślnie wszystkie usługi sieciowe wyłączone; pokaż jasny status kwalifikacji (np. „Wymaga agregatora (< 2 MW)”, „Wymaga ≥ 4 h pojemności dla Rynku Mocy”).

### 3.3. Testy akceptacyjne Etapu 3 (MUSZĄ PRZEJŚĆ)
Utwórz `tests/engine/stage3.test.js`:
1. **Święta PL:** 2026-01-01, 2026-04-06 (Poniedziałek Wielkanocny), 2026-06-04 (Boże Ciało), 2026-12-24 (Wigilia) zwracają `isPolishWorkday === false` i opłatę mocową `0 PLN`.
2. **ΔS per dzień:** Dzień 1 płaski (10 kW całą dobę → K1, `A=0.17`), Dzień 2 pikowy (20 kW w 07–22, 10 kW w 00–07 i 22–24 → ΔS=100% → K4, `A=1.00`), Sobota nie wpływa na ΔS żadnego z tych dni.
3. **Bramka RM:** BESS 100 kWh / 80 kW (`1.25 h < 4 h`) → Rynek Mocy zwraca `0 PLN` + komunikat o niespełnieniu wymogu 4 h. BESS 400 kWh / 100 kW (`4.0 h`) → liczy z `KWD = 0.1339` i potrąca prowizję agregatora.
- Uruchom: `npx vitest run` ; `node scripts/verify_all_profiles.mjs` ; `npm run build:deploy`. **Zatrzymaj się i zaraportuj wyniki.**

---

## ETAP 4: Realizm Sterowania, Finanse Bankowe, Taryfy i Porządki (P1-1 – P1-11, P2-2 – P2-7)

**Cel:** Podnieść wiarygodność symulacji do standardu narzędzi profesjonalnych (REopt / Gridcog / HOMER Grid) i usunąć wszystkie niespójności UI ↔ silnik.

### 4.1. Realizm Peak Shavingu i Dispatchu (`P1-1`, `P1-2`, `P1-3`, `P1-4`)
- **Pliki:** `src/engine/bessDispatchEngine.js`, `src/engine/index.js`
- **Zadania:**
  1. **Margines bezpieczeństwa peak shavingu (`P1-1`):** dodaj parametr `peakShavingSafetyMarginPct = 5` (domyślnie 5%, tj. próg wyzwalania `targetKw = contractedPowerKw * (1 - margin/100)`), oraz opcjonalny współczynnik korekty niepewności prognozy (do wyboru w UI: `Optymistyczny 0%`, `Realistyczny 5%`, `Konserwatywny 10%`).
  2. **Raport ciągów pików (`P1-2`):** eksportuj w `metrics` statystyki zdarzeń pikowych: `peakEventsCount`, `maxSingleEventKwh`, `p95EventKwh`, `socDepletionEventsCount` (ile razy bateria spadła do `minSoc` podczas piku — sygnał niedowymiarowania pojemności!).
  3. **Ochrona okna URE w 3B (`P1-3`):** Priorytet 3B (odzyskiwanie rezerwy) **nie może** ładować z sieci w oknie `isUrePeakHour` (dni robocze 07:00–22:00), chyba że użytkownik jawnie włączy tryb awaryjnego doładowania.
  4. **Dispatch świadomy cen (`P1-4`):**
     - Usuń martwą zmienną `peakReserveSoc = 0.55` (ujednolić z aktywną rezerwą).
     - Przekaż wektor cen (`priceSeries`) do `runBessDispatch`: ładuj w godzinach poniżej 25. percentyla ceny dobowej (w tym przy cenach ujemnych RDN!), rozładowuj w arbitrażu wyłącznie gdy `currentPrice > avgChargePrice / roundTripEff` (zysk netto po stratach!). Nie rozładowuj arbitrażowo w weekendy w taryfach B22/B23.

### 4.2. Sprawności, Potrzeby Własne, Eksport PV i Strefy Taryfowe (`P1-5`, `P1-7`, `P1-9`)
- **Pliki:** `src/engine/bessConfig.js`, `src/engine/bessDispatchEngine.js`, `src/engine/tariffOsdEngine.js`, `src/engine/index.js`
- **Zadania:**
  1. **Sprawności i potrzeby własne (`P1-7`):**
     - Ustaw realistyczne domyślne sprawności (zgodne z REopt / kartami C&I): `acGridEfficiency = 0.94` (AC-AC RTE ≈ `0.884`), `dcCoupledEfficiency = 0.965` (DC-AC ≈ `0.931`); popraw błędne pole `roundTripEfficiency: 0.975` w `bessConfig.js:289` na rzeczywiste `dcRoundTripEfficiency` i `acRoundTripEfficiency`.
     - Dodaj parametr `auxStandbyPowerKw` (domyślnie np. `0.25%` pojemności znamionowej, tj. `0.25 kW` dla 100 kWh na BMS/HVAC) odejmowany w każdym kroku.
  2. **Wycena eksportu PV (`P1-9`):**
     - Dodaj `pvExportPricePlnKwh` (domyślnie `0.35 PLN/kWh` dla > 50 kW lub `RCE` z uwzględnieniem `0 PLN` przy cenach ujemnych dla mikroinstalacji ≤ 50 kW).
     - Uwzględnij przychód z eksportu w bilansie PV-only i PV+BESS (dzięki temu ładowanie BESS z nadwyżki PV uwzględnia koszt utraconego eksportu!).
  3. **Strefy taryfowe (`P1-5`):**
     - Popraw `getSpotOrTariffPrice`: B22/C22a mają **2** strefy (szczyt / pozaszczyt), B23 ma **3** strefy (szczyt przedpołudniowy, popołudniowy, pozostałe godziny doby) z przełącznikiem sezonowym lato/zima oraz świętami z `polishHolidays.js`.
     - Przekazuj znormalizowane `params` (z domyślnym `tariffGroup`) z `index.js` do `getSpotOrTariffPrice`. Ujednolić 1 zestaw domyślnych cen w jednym miejscu (`tariffOsdEngine.js`).

### 4.3. Finanse Bankowe i Jedno Źródło Prawdy (`P1-6`, `P1-8`, `P1-10`)
- **Pliki:** `src/engine/financialEngine.js`, `src/App.jsx`, `src/utils/excelExportEngine.js`, `src/components/PrintAuditReportModal.jsx`, `src/components/KpiGroups.jsx`
- **Zadania:**
  1. **Usuń podłogę `1.0` roku** dla ROI — zwracaj rzeczywistą wartość (lub `null` / `Infinity` gdy brak zwrotu; w Excelu i UI wyświetlaj `Brak zwrotu` zamiast `1.0`!).
  2. **Dodaj IRR** (metoda bisekcji na `cashFlowTimeline`, dokładność `1e-5`) oraz **Zdyskontowany okres zwrotu (`discountedPaybackYears`)**.
  3. **Podatki i cykl życia:** dodaj opcjonalne parametry `citTaxRatePct = 19`, `depreciationYears = 10`, `discountRatePct = 7.0`, `pcsReplacementYear = 10`, `pcsReplacementCostPct = 0` (lub koszt falownika), oraz `chargingEnergyCostPln` w liczniku **LCOS**.
  4. **Degradacja (`P1-8`):** nie degraduj podwójnie roku 1 (`index.js` + `financialEngine.js`); respektuj przełącznik `enableDegradation`; pokaż w `metrics` roczną liczbę cykli EFC (`annualEfcCycles`) i prognozowany rok osiągnięcia limitu gwarancyjnego (np. `8760 cykli` lub `10 lat`).
  5. **Jedno źródło prawdy w UI (`P1-10`):** usuń zduplikowany model finansowy w `App.jsx` (linie ~808–858) i zasilaj zakładkę prognozy bezpośrednio z `financialEngine.js`; ustaw `avoidedDowntimePln` domyślnie na `0` (użytkownik sam wpisuje, jeśli chce modelować EPS/backup).
  6. **Korekty UI/Raportów (`P1-11`, `P2-7`):**
     - `KpiGroups.jsx`: popraw metrykę autokonsumpcji (nie licz energii z sieci rozładowanej z BESS jako „autokonsumpcja PV”!).
     - `PrintAuditReportModal.jsx`: usuń na sztywno wpisane teksty „kary do 0 PLN” i „Przeskok z Koszyka K4” — generuj je dynamicznie z `metrics`.
     - Usuń wprowadzający w błąd „+bonus DC 6,5%” z karty arbitrażu w `App.jsx` (lub opisz jako informacyjne porównanie względem AC-coupled).
     - Przeredaguj „< 10 ms DSO Guard” na „Przełączenie awaryjne (EPS / ATS) < 10 ms” w `App.jsx`, `HelpManualView.jsx`, `PrintAuditReportModal.jsx`, `references/powerkeeper_specs.md`.
     - Dodaj ostrzeżenie wiarygodności jednostki (`P1-11`): gdy `maxKwBefore < contractedPowerKw * 0.35` przy `effectiveInputUnit === 'kw'`, wyświetl podpowiedź „Szczyt jest znacznie niższy od mocy umownej — sprawdź, czy plik CSV nie jest w kWh!”. Oznacz też `unitDetectionSource === 'metadata_hint'` jako `isUnitAmbiguous = true`.
     - Dodaj flagi zgodności regulacyjnej (`P2-6`): `> 50 kW` → „Wymagany wpis do rejestru magazynów OSD”, typ `NC RfG` (`A < 200 kW`, `B < 10 MW`, `C < 75 MW`, `D ≥ 75 MW`), `> 10 MW` → „Wymagana koncesja URE”.
     - Napraw `parseLocalizedNumber` dla formatu `"1.234,56"` (`P2-7`) oraz centralną stałą `EUR_PLN_RATE`.

### 4.4. Wydajność i Optymalizator Macierzy (`P2-2`, `P2-3`)
- **Pliki:** `src/engine/index.js`, `src/App.jsx`
- **Zadania:**
  - Dodaj opcję `lite: true` w `runPowerKeeperSimulation` (pomija alokację 35 040 obiektów `chartData` podczas liczenia macierzy doboru — przyspieszenie ok. 3–5×).
  - W `runPowerKeeperSizingMatrix`: zwróć `npvPln`, `irrPct`, `annualEfcCycles`, `socDepletionEventsCount` oraz wyznacz rekomendacje:
    - `recommendedMinCapexZeroPenalty` (najtańszy wariant bez przekroczeń),
    - `recommendedMaxNpv` (najwyższe NPV).
  - Dodaj prosty debounce (`150 ms`) na suwaki w `App.jsx` lub `useDeferredValue` dla macierzy doboru.

### 4.5. Testy akceptacyjne Etapu 4 (MUSZĄ PRZEJŚĆ)
Utwórz `tests/engine/stage4.test.js`:
1. **IRR & brak podłogi ROI:** Dla projektu o ujemnych przepływach `roiBessYears === null` (nie `1.0`); dla przepływów `[-100, +30, +30, +30, +30, +30]` IRR ≈ `15.24%` (±0.1%).
2. **Spójność UI/Excel:** `excelExportEngine.js` nigdy nie wypisuje `1.0` przy `roiYears === null`.
3. **Parse `"1.234,56"`:** `parseLocalizedNumber("1.234,56") === 1234.56`.
4. **Wydajność macierzy:** `runPowerKeeperSizingMatrix` w trybie `lite: true` kończy 9 wariantów na 35 040 punktach w `< 500 ms`.
- Uruchom pełny zestaw: `npx vitest run` ; `node scripts/verify_all_profiles.mjs` ; `npm run build:deploy`.

---

## Gotowy Prompt Startowy dla Gemini (Skopiuj i Wklej w Nowej Sesji)

> Pracujemy nad projektem `PowerKeeper-Analyst` w katalogu:
> `C:\Users\jacek\OneDrive\Workspace\Projects\BESS\BESS_calc\PowerKeeper-Analyst`
>
> Przeczytaj uważnie dwa pliki w tym katalogu:
> 1. `HANDOFF_SPEC_GEMINI_2026-12-15.md` (Twoja dokładna instrukcja krok po kroku)
> 2. `RAPORT_ANALIZY_2026-12-15.md` (kontekst audytu i przepisów)
>
> Zasady bezwzględne:
> - Pracujesz **WYŁĄCZNIE LOKALNIE** — NIE rób `netlify deploy` ani `git push`.
> - Na Windows PowerShell 5.1 zawsze ustawiaj `$env:PATH = "C:\pinokio\bin\miniforge;" + $env:PATH;` przed `node`/`npm`/`npx` i nie używaj `&&`.
> - Wykonuj **TYLKO JEDEN ETAP NA RAZ**. Zacznij teraz od **ETAPU 1** (`1.1`–`1.6`).
> - Po zakończeniu Etapu 1 uruchom `npx vitest run`, `node scripts/verify_all_profiles.mjs` oraz `npm run build:deploy`.
> - Zatrzymaj się po Etapie 1, pokaż wyniki testów oraz tabelę porównawczą 7 profili przed/po i czekaj na moje „dalej” przed rozpoczęciem Etapu 2.
