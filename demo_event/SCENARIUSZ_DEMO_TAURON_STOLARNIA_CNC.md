# Scenariusz Demo na Event: Analiza Krok po Kroku na Pliku TAURON 15-min (kWh)

**Plik CSV do wgrania na żywo:** [TAURON_15min_kWh_Stolarnia_CNC_Drewmet_12M.csv](file:///C:/Users/jacek/OneDrive/Workspace/Projects/BESS/BESS_calc/PowerKeeper-Analyst/demo_event/TAURON_15min_kWh_Stolarnia_CNC_Drewmet_12M.csv)  
**Obiekt przykładowy:** **DREWMET Sp. z o.o. — Stolarnia CNC i Lakiernia Przemysłowa** (Bielsko-Biała, woj. śląskie)  
**Dane z faktury klienta:** OSD **TAURON Dystrybucja S.A.**, PPE `590322419827104218`, taryfa **B23** (3-strefowa C&I), moc umowna **`110 kW`**, stawka stała OSD **`24,80 PLN/kW/mc`**, zużycie roczne **`~380 MWh/rok`**.  
**Charakterystyka pracy:** 1,5 zmiany (06:00–18:00 Pn–Pt), centra obróbcze CNC, odciągi trocin, nagrzewnica kabiny lakierniczej, suszarnia komorowa drewna. 3 wyraźne piki technologiczne dziennie (08:15, 11:30, 16:30) wybijające moc do **`167,8 kW`** (o **`57,8 kW`** ponad moc umowną!).

> [!TIP]
> **Dlaczego ten plik robi wrażenie na sali?**  
> Jest zapisany w dokładnie takim formacie, jaki polscy klienci dostają z portalu **TAURON eLicznik**: **96 kolumn kwadransowych**, **polski przecinek dziesiętny**, **35 040 rekordów (pełny rok)** oraz **energia w `[kWh]` zamiast mocy w `[kW]`** — więc od pierwszej sekundy pokazujesz na żywo, jak kalkulator rozwiązuje najczęstszy błąd projektantów w Polsce!

---

## KROK 1: Wgranie pliku CSV od TAURON i kontrola jednostek (`kWh → kW`)

### Co robisz w aplikacji:
1. Otwórz **PowerKeeper Analyst** (w trybie **Dashboard Projektanta**).
2. Przeciągnij plik `TAURON_15min_kWh_Stolarnia_CNC_Drewmet_12M.csv` do strefy upuszczania w lewym panelu (Sekcja 1).
3. Wskaż na ekranie ramkę **„Jednostka pliku OSD (CSV)”** pod strefą upuszczania.

### Co zobaczysz (zweryfikowane w silniku):
- Wykryty PPE: **`590322419827104218`** · **`35 040` rekordów** · **`15 min (dt = 0,25 h)`**.
- Przycisk **`Auto (kWh)`** aktywny automatycznie; ramka pokazuje:
  - **Konwersja:** `kWh → kW (×4)` (`P = E / dt`)
  - **Pik przed BESS:** **`167,8 kW`**
  - **Zużycie roczne:** **`379,5 MWh/rok`**

### Co mówisz do publiczności:
> *„Zaczynamy dokładnie tak, jak wygląda prawdziwa praca projektanta: klient przysłał nam roczny plik 15-minutowy z Taurona. Pierwsza pułapka, na której wykłada się połowa arkuszy w Excelu: w środku nie ma kilowatów, tylko kilowatogodziny zużyte w ciągu każdego kwadransa (np. 41,95 kWh).*  
> *PowerKeeper Analyst sam rozpoznał w nagłówku `Jednostka: kWh`, przemnożył dane przez 4 i od razu podaje nam dwie liczby kontrolne: **Pik 167,8 kW** oraz **379,5 MWh rocznie**. Zawsze porównujemy to z roczną fakturą klienta — jeśli się zgadza, mamy pewność, że dane są czyste i możemy projektować.”*

---

## KROK 2: Wprowadzenie parametrów z faktury klienta (OSD, Taryfa, Moc Umowna)

### Co ustawiasz w lewym panelu:
| Sekcja w panelu | Parametr | Wartość do ustawienia |
|---|---|---|
| **3. Fotowoltaika (PV)** | Tryb PV / Sprzężenie / Moc / Region | **Symulacja** · **DC-Coupled (wspólny)** · **`80 kWp`** · **Południe (Bielsko-Biała)** |
| **4. Moc Umowna & Kary OSD** | Moc umowna ($P_{\text{um}}$) | **`110 kW`** |
| **4. Moc Umowna & Kary OSD** | Limit ładowania nocnego | **`75 kW`** |
| **4. Moc Umowna & Kary OSD** | Stawka stała OSD / Typ licznika | **`24,80 PLN/kW/mc`** · **Z rejestracją (Σ10 max, §53)** |
| **5. Taryfa Energii** | Operator / Grupa taryfowa | **TAURON Dystrybucja** · **B23** (Noc `0,52` / Szczyt przedpoł. `1,35` / Szczyt popoł. `1,45 PLN/kWh`) |

### Co mówisz do publiczności:
> *„Przepisujemy cztery liczby z faktury klienta: moc umowna **110 kW**, stawka stała Tauron **24,80 zł/kW**, taryfa **B23** i licznik z rejestracją 15-minutową — czyli rozliczamy kary ściśle według nowego rozporządzenia z września 2026 roku (**§53 Dz.U. 2026/1182**: suma 10 największych przekroczeń godzinowych w miesiącu).*  
> *Dodatkowo zakład planuje **80 kWp fotowoltaiki na dachu hali** na Południe — ustawiamy sprzężenie **DC-Coupled**, żeby silnik pilnował wspólnego limitu mocy falownika hybrydowego.”*

---

## KROK 3: Diagnoza problemu bez magazynu (co widać na wykresie liniowym)

### Co pokazujesz na ekranie:
1. Wskaż **czerwony przebieg (pobór przed BESS)** i przerywaną **czerwoną linię mocy umownej (`110 kW`)** na głównym wykresie liniowym (wybierz dzień roboczy zimowy, np. listopad/styczeń, gdzie nagrzewnica lakierni podbija piki).
2. Wskaż trzy iglice o godz. **08:15**, **11:30** i **16:30** sięgające **160–167,8 kW**.

### Co mówisz do publiczności:
> *„Spójrzcie na wykres — to jest typowa polska stolarnia z CNC i lakiernią. Przez 90% dnia zakład pobiera spokojnie 70–80 kW. Ale trzy razy dziennie, gdy jednocześnie startują centra CNC, odciągi i nagrzewnica lakierni, pobór wyskakuje na kwadrans do **167,8 kW**.*  
> *Gdyby klient nic z tym nie zrobił, płaciłby ponad **91 tys. zł kar rocznie** (nawet po zamontowaniu PV 80 kWp, bo piki o 08:15 i 16:30 występują, gdy słońce jest nisko!). Racjonalny dyrektor finansowy musiałby więc podnieść moc umowną ze **110 aż do 166 kW** — płacąc Tauronowi za 56 kW dodatkowej mocy stałej przez cały rok, tylko po to, żeby pokryć trzy krótkie szpilki dziennie.”*

---

## KROK 4: Dobór konfiguracji PowerKeeper w Matrycy 12,5 kWh (Decyzja Inżynierska!)

### Co robisz w aplikacji:
Kliknij zakładkę **„Dobór Modułów (12,5 kWh)”** w górnym pasku.

### Tabela wyników z silnika (dokładne liczby dla DREWMET):

| Wariant PowerKeeper | Falownik | CAPEX BESS | Szczyt po BESS | Przekroczenie ΔP | Wyczerpania SoC | Oszczędności BESS/rok | ROI | NPV (10 lat) | IRR | Werdykt |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **50 kWh** (1 wieża) | `SH50CX` (50 kW) | 50 000 PLN | 130,5 kW | **+20,5 kW** | **79 razy/rok!** | 7 934 PLN | 6,3 r. | +10 254 PLN | 11,0% | ❌ **Za mały** |
| **100 kWh** (2 wieże) | `SH80CX` (80 kW) | **89 000 PLN** | **104,5 kW** | **0,0 kW** | **0 razy** | **23 234 PLN** | **3,8 r.** | **+91 906 PLN** | **24,75%** | ✅ **OPTYMALNY** (`MIN CAPEX` + `MAX NPV`) |
| **150 kWh** (3 wieże) | `SH125CX` (125 kW) | 130 000 PLN | 104,5 kW | 0,0 kW | 0 razy | 26 202 PLN | 5,0 r. | +71 715 PLN | 17,11% | ⚠️ Przewymiarowany |
| **200 kWh** (4 wieże) | `SH125CX` (125 kW) | 165 000 PLN | 104,5 kW | 0,0 kW | 0 razy | 28 412 PLN | 5,8 r. | +51 859 PLN | 13,0% | ⚠️ Przewymiarowany |

### Co mówisz do publiczności (jak wytłumaczyć wybór w 60 sekund):
> *„Tu widać siłę naszego podejścia. Porównujemy trzy konkretne warianty wieżowe PowerKeeper (moduły po 12,5 kWh):*
> 1. ***Dlaczego odrzucamy 50 kWh (1 wieża + SH50CX)?*** *Niby jest najtańszy (50 tys. zł), ale spójrzcie na dwie kolumny: falownik 50 kW nie pokrywa szpilki +58 kW, a bateria **79 razy w roku rozładowuje się do dna** między kolejnymi pikami. Zostaje 20,5 kW przekroczenia, a bilans energii wychodzi na minus. To byłby bubel projektowy.*
> 2. ***Dlaczego wybieramy 100 kWh (2 wieże + SH80CX)?*** *Kosztuje **89 000 PLN**, ale **w 100% gasi wszystkie 619 zdarzeń pikowych w roku** — szczyt spada do **104,5 kW** (z 5% marginesem bezpieczeństwa poniżej 110 kW), **zero wyczerpań SoC**, i wygrywa jednocześnie dwa kryteria: **najniższy CAPEX z zerowymi karami** oraz **najwyższe NPV (+91 906 PLN)**!*
> 3. ***Dlaczego NIE wciskamy klientowi 150 kWh (3 wieże)?*** *Dołożenie trzeciej wieży kosztuje aż +41 000 PLN, a daje tylko +2 968 PLN/rok dodatkowego zysku — bo na mocy umownej nie ma już czego ścinać. Zwrot pogarsza się z **3,8** do **5,0 lat**, a NPV spada o 20 tys. zł. Klient widzi, że nie sprzedajemy mu „jak największej baterii”, tylko **optymalny inżyniersko dobór**.”*

---

## KROK 5: Dashboard Inwestora — skąd biorą się pieniądze? (Rozmowa z CFO)

### Co robisz w aplikacji:
Wybierz wariant **100 kWh / SH80CX (2 wieże)** i przejdź na zakładkę **„Dashboard Inwestora (ROI)”**.

### Rozbicie rocznych oszczędności BESS-only (`23 234 PLN/rok`):
| Strumień wartości | Kwota / rok | Skąd pochodzi (bez lukru!) |
|---|---:|---|
| **1. Optymalizacja mocy umownej (Peak Shaving)** | **16 867 PLN** | Zamiast podnosić moc ze `110` do `166 kW` u Taurona, zakład zostaje na `110 kW` z **0 PLN kar §53**. |
| **2. Ulga w Opłacie Mocowej URE 2026** | **5 038 PLN** | Spłaszczenie dobowe w dni robocze: **44 dni w Koszyku K1 (-83%)** i **38 dni w K3 (-17%)** (opłata spada z `39 497` do `34 459 PLN/rok`). |
| **3. Arbitraż B23 + Autokonsumpcja DC** | **1 329 PLN** | Ładowanie z PV (DC ~93,1%) i nocnej strefy `0,52 zł` → rozładowanie w szczycie `1,45 zł` (**już po odjęciu strat RTE, potrzeb własnych BMS/HVAC i utraconego eksportu PV**). |
| **SUMA ROCZNA (BESS-Only)** | **23 234 PLN** | **Prosty ROI: 3,8 roku** · **Zdyskontowany: 4,5 roku** · **NPV (10 lat, WACC 7%): +91 906 PLN** · **IRR: 24,75%** |

### Co mówisz do publiczności:
> *„Zwróćcie uwagę na jakość tej liczby: **3,8 roku prostego zwrotu i 24,75% IRR** — to NIE jest wynik podbity sztucznymi karami 10× ani przypisaniem fotowoltaiki magazynowi. To jest twardy zysk samego magazynu PowerKeeper 100 kWh.*  
> *Do tego bateria wykonuje zaledwie **89,8 pełnych cykli (EFC) rocznie** — przy żywotności LFP liczonej w tysiącach cykli oznacza to ogromny zapas trwałości i stabilną pracę ponad 10–15 lat.*  
> *A jeśli klient zapyta o zasilanie awaryjne: ile kosztuje go jedno nieplanowane zatrzymanie centrum CNC w połowie obróbki frontu meblowego albo wyłączenie lakierni? Przełączenie **EPS / ATS < 10 ms** ma w cenie falownika SH80CX — a w naszym modelu nawet nie wpisaliśmy ani złotówki za uniknięte przestoje!”*

---

## KROK 6: Zgodność formalna dla instalatora + Eksport Raportów

### Co sprawdzasz na koniec:
1. **Formalności u OSD (automatyczne flagi z silnika):**
   - Moc falownika `80 kW > 50 kW` → **wymagany wpis do rejestru magazynów energii TAURON Dystrybucja** (zgłoszenie w ciągu 7 dni od uruchomienia).
   - Kategoria przyłączeniowa: **NC RfG Typ A** (`< 200 kW`).
   - Koncesja URE: **nie wymagana** (`< 10 MW`).
2. **Wygenerowanie pakietu dla klienta:**
   - Kliknij **„Drukuj Raport / PDF”** (dokument dla zarządu DREWMET).
   - Kliknij **„Eksportuj Audyt Excel”** (4-arkuszowy model z NPV, IRR, bilansem 12M i koszykami URE dla banku / leasingodawcy).

### Zdanie zamykające demo:
> *„W niecałe 5 minut przeszliśmy drogę od surowego pliku CSV w kilowatogodzinach od Taurona, przez wykrycie 79 wyczerpań na zbyt małym magazynie, do w pełni udokumentowanej rekomendacji **PowerKeeper 100 kWh + SH80CX** z **IRR 24,75%**, listą wymogów formalnych i gotowym pakietem PDF + Excel dla klienta. I dokładnie tak możecie pracować od jutra w swojej firmie.”*
