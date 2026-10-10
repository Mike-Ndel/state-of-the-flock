# State of the Flock — Source Data Analysis, Data Dictionary & Migration Plan

**Source file:** `26_STATE_OF_THE_FLOCK_Master_Sheet_YDE_5168.xlsx`
**Analyzed as of:** Reconciled attendance through **Sun 09 Aug 2026** (Selected Sunday #32 of 52)
**Status:** Read-only analysis. Nothing in the source file has been modified, imported, or transformed.

---

## 1. Workbook Overview

The workbook is a **live, formula-driven Google-Sheets-style attendance tracker**, not a flat export. It has **41 worksheets**, organized in three tiers:

| Tier | Sheets | Role |
|---|---|---|
| **Control / documentation** | `START HERE`, `SETTINGS` | Instructions and the single "Selected Sunday" control cell that drives every summary |
| **Aggregated / derived views** | `DASHBOARD`, `WEEKLY TRACK`, `MASTER PEOPLE`, `GOVERNOR SUMMARY`, `BACENTA SUMMARY`, `OFFICIAL WEEKLY`, `FOLLOW-UP QUEUE` | Read-only rollups computed by formula from the 33 source tabs below |
| **Source of truth (editable)** | 33 individual **governor/unit tabs** (`Ps Marcel`, `Lp Yvette`, … `Ps Mercedes`) | The actual per-person attendance registers. Everything else is derived from these. |

**Critical architectural point for migration:** the true "table" of member records is not `MASTER PEOPLE` — it's the union of the 33 governor tabs. `MASTER PEOPLE` is a formula-linked mirror of them (and currently contains 8 rows of broken `#REF!` formulas that don't exist in the source tabs — see §6). The database migration should treat the **governor tabs as the authoritative person-level source**, and the summary sheets as a specification for what derived views/reports the new system needs to reproduce.

---

## 2. Every Worksheet — Structure and Purpose

| # | Sheet | Dimensions | Purpose |
|---|---|---|---|
| 1 | START HERE | A1:L50 | Usage instructions; **authoritative Area → Governor → Service mapping** (33 rows) |
| 2 | SETTINGS | A1:H61 | Single control cell (`Selected Sunday`), state-classification rules, full 52-Sunday 2026 calendar with Available/Future status |
| 3 | DASHBOARD | A1:Y53 | Org-wide KPI rollup for the Selected Sunday: totals by state, area, service |
| 4 | WEEKLY TRACK | A1:I55 | Named-attendance totals per Sunday, broken out by Area and by Service (52 weeks) |
| 5 | MASTER PEOPLE | A1:BP8304 | Consolidated person register mirroring all 33 governor tabs + full 52-Sunday attendance grid |
| 6 | GOVERNOR SUMMARY | A1:L37 | One row per governor/unit: people, named present, official count, gap, state counts, first timers |
| 7 | BACENTA SUMMARY | A1:K154 | One row per bacenta (sub-group within a governor): same metrics at bacenta granularity |
| 8 | OFFICIAL WEEKLY | A1:E109 | Manually-entered "official" head-count vs. named-tick count, for reconciliation — **only populated for the last 4 Sundays** |
| 9 | FOLLOW-UP QUEUE | A1:L8304 | Filtered/derived view of MASTER PEOPLE for pastoral follow-up (Sheep Seeking / flagged cases) |
| 10–42 | 33 governor/unit tabs | A1:BL~250–303 each | **Source-of-truth person registers.** Editable; every other sheet formula-links from here. |

Each of the 33 governor tabs is provisioned with **at least 250 "ready rows"** (pre-built with auto-incrementing Person IDs and formulas) regardless of how many are actually filled — this is why several tabs run to row 253, 303, etc. even though far fewer people are entered.

---

## 3. Data Dictionary

### 3.1 Governor/Unit tab (source of truth) — e.g. `Ps Marcel`, `Vera`, `Esther`…

Header metadata in rows 1–2 (Area, Service, Selected Sunday, ready-row count). Column headers in row 3; data from row 4.

| Column | Type | Notes |
|---|---|---|
| Person ID | Text, `STF-#####` | Auto-generated, sequential across the whole workbook (not per-tab) |
| Full Name | Text | Free text; no enforced format |
| Bacenta Group | Text | Free text sub-group name within this governor's unit |
| Phone | Text (digits) | Cameroonian 9-digit local format, no country code; **mostly blank** |
| First Timer? | Text, `"First Timer"` or blank | Separate boolean-like flag; explicitly **not** a Current State value |
| Current State | Formula → Text | `Sheep` / `Goat` / `Deer` (rule-based, see §3.4) — **never `Review`** per design note |
| First Present | Formula → Text | Earliest Sunday label with a recorded presence |
| Latest Present | Formula → Text | Most recent Sunday label with a recorded presence |
| Total Presents | Formula → Integer | Count of all `1`s across the 52-week grid |
| Present Last 6 | Formula → Integer | Count of `1`s in the last 6 Sundays |
| Missed Last 2 | Formula → Integer/Boolean-ish | Used for follow-up flagging |
| Follow-up Flag | Formula → Text/blank | Marks pastoral follow-up cases |
| Sun 04 Jan 2026 … Sun 27 Dec 2026 | Integer (`1`) or blank | **52 columns, one per Sunday of 2026.** `1` = present, blank = absent/no data (never `0`) |

### 3.2 MASTER PEOPLE (mirrors all governor tabs + adds context columns)

Row 4 = headers, data from row 5. 68 columns total.

| Column | Type | Notes |
|---|---|---|
| Person ID | Text | Same ID as source governor tab |
| Full Name | Text | |
| Area | Text | `Area 1` / `Area 2` |
| Governor / Unit | Text | Links to the 33 governor tabs |
| Service | Text | `EXPERIENCE` / `JES` / `GES` / `FES` / `FLES` |
| Bacenta Group | Text | |
| Phone | Text | |
| First Timer? | Text/blank | |
| Current State | Text | Sheep/Goat/Deer |
| First Present, Latest Present | Text (Sunday label) | **Not stored as real dates** — stored as formatted strings like `"Sun 19 Jul 2026"` |
| Total Presents, Present Last 6, Missed Last 2 | Integer | |
| Follow-up Flag | Text/blank | |
| Selected Present | Integer (0/1) | Attendance flag for whatever Sunday is currently selected in SETTINGS |
| Sun 04 Jan 2026 … Sun 27 Dec 2026 | Integer(1)/blank | 52 weekly attendance columns, identical grid to the governor tabs |

### 3.3 Summary sheets (GOVERNOR SUMMARY, BACENTA SUMMARY, OFFICIAL WEEKLY, WEEKLY TRACK, FOLLOW-UP QUEUE, DASHBOARD)

All are computed aggregates. Their columns (People, Named Present, Official, Gap, Sheep/Goat/Deer counts, Sheep Seeking, First Timers) are **reporting fields, not source data** — useful as a spec for what dashboard views/reports the new database schema needs to reproduce, but should not be migrated as base tables.

### 3.4 Business rules encoded in SETTINGS (must be re-implemented in the new system, not hardcoded)

- **Sheep**: Present ≥ 4 of last 6 Sundays
- **Goat**: Present = exactly 3 of last 6 Sundays
- **Deer**: Present = 0–2 of last 6 Sundays
- **First Timer** is a separate identifying flag, independent of Current State
- There is **no "Review" state** by design — three states only
- Attendance is entered as presence-only (`1`); absence is never explicitly recorded, only inferred from a blank cell

---

## 4. Record Counts

| Metric | Count | Source |
|---|---|---|
| People — true count (sum across all 33 governor tabs) | **3,131** | Matches DASHBOARD's own "People" KPI exactly |
| MASTER PEOPLE non-blank rows | 3,139 | 8 more than true count — these 8 are broken `#REF!` rows, not real people (§6) |
| Governor/Unit tabs (people-holding) | 33 | Matches "Governor / Unit Tabs" cell on MASTER PEOPLE |
| Areas | 2 (Area 1, Area 2) | **No Area 3 or Area 4 exist in this data** — not invented |
| Services | 5 (EXPERIENCE, JES, GES, FES, FLES) | |
| Bacenta rows in BACENTA SUMMARY | 150 rows / **147 distinct raw strings** | See §7 for near-duplicate names |
| Sundays tracked | 52 (all of 2026) — 32 marked "Available" (history), 20 marked "Future" | As of Selected Sunday = 09 Aug 2026 |
| Named attendance ticks (Selected Sunday) | 266 of 3,131 people (≈8.5%) | Per DASHBOARD |
| First Timers flagged | 859 | |
| Sheep / Goat / Deer split | 186 / 84 / 2,861 | Deer = 91.4% of the roster |

**Discrepancy flagged, not resolved:** BACENTA SUMMARY's own "People" column sums to **3,223**, not 3,131 — a 92-record gap versus the governor-tab count. This likely comes from "ready rows" that have a Bacenta Group pre-assigned but no name yet being counted in that formula. This should be investigated against the live formulas before migration, not assumed.

---

## 5. Data Types (as stored in the file)

| Field | Stored as | Migration implication |
|---|---|---|
| Person ID | Text string `STF-#####` | Fine as a natural/business key, but see §6 for collisions |
| Full Name | Free text, single field (no first/last split) | Will need a decision: keep single `full_name` or split — cannot be split reliably (many single-word names, some multi-word, inconsistent) |
| Phone | Text, 9-digit local format, **no country code, no formatting** | Should be normalized/validated on import; ~79% of records have no phone at all |
| First Timer? | Text (`"First Timer"`) or blank | Should become a proper boolean |
| Current State | Text (`Sheep`/`Goat`/`Deer`) | Should be a computed field or enum recalculated by the new system's own attendance rules, not stored verbatim, since it depends on a rolling 6-week window relative to whichever Sunday is "selected" |
| First Present / Latest Present | **Text label**, e.g. `"Sun 19 Jul 2026"` | Not a real date type — will need parsing into actual `DATE` values |
| Weekly attendance cells | Integer `1` or blank (never `0`, never `FALSE`) | Should become a proper `attendance` fact table (`person_id`, `sunday_date`, `present boolean`) rather than 52 wide columns |
| Area / Service / Governor / Bacenta | Free text | Should become normalized lookup tables / foreign keys (see §11) |

---

## 6. Missing Values & Data-Quality Errors

| Field | Missing / bad count | Detail |
|---|---|---|
| Phone | 2,472 of 3,139 blank (≈79%) | Expected — phone collection is clearly optional/inconsistent |
| First Timer? | 2,272 blank (expected — most people are not first timers) | |
| **`#REF!` broken formula rows** | **8 rows**, 544 corrupted cells in MASTER PEOPLE, 96 in FOLLOW-UP QUEUE | Person ID, Name, Area, Governor, Bacenta, State all read `#REF!`. These come from a deleted row/column somewhere upstream and should be **excluded from migration entirely** — they are not real people. |
| Person ID stored as literal text `"null"` | 6 rows, all under **Vera / Marché TKC / Princewill** | Not a true blank — the string `"null"` was typed/generated instead of a real ID. Needs correction at source before Person ID can be trusted as a primary key. |
| OFFICIAL WEEKLY | Only 4 of 52 Sundays populated, and only 30 of 33 governors per Sunday | This reconciliation sheet is being kept up manually and is clearly incomplete/in-progress, not a full historical record |

---

## 7. Duplicate Records & Naming Inconsistencies

### 7.1 True structural duplicates
- **Person ID collisions:** Aside from the 8 `#REF!` rows and 6 literal `"null"` rows above, **no numeric `STF-#####` ID is reused.** IDs are unique once errors are excluded.
- **Exact-match duplicates** (same Full Name + Governor + Bacenta): 10 genuine pairs found, e.g. two "Diana" / two "Gerald" / two "Indira" all under Ps Marcel → Camp Sonel. These read as the same person entered twice under two different Person IDs, but **could also be two different people who share a first name in the same small group** — cannot be resolved without asking the data owner.

### 7.2 Likely duplicate *people* (same phone number, different governor/bacenta/ID)
116 rows share a phone number with at least one other row. Most look like coincidence (family members sharing a phone) but several are strong candidates for the same person entered twice under different leaders, e.g.:
- `John Tabe` (Ps Mercedes / Siantou-Coron) and `John Tabe` (Bongeh / Mvog-Betsi) — same phone, same full name, different governor.
- `Boneke` (Reward / Nsam) and `Wirba Theodore Boneke Nsam` (Ps Samuel / Damas-Superette) — same phone; the second name appears to have absorbed the bacenta name into the person's name field.
- `Princesse Fortuna` and `Princesse Fortuna:65711233` — same phone, the second record has the **phone number typed directly into the Full Name field**.

These should be reviewed by the church data owner before migration — not silently merged or dropped by Claude.

### 7.3 Bacenta naming inconsistencies (needs owner review before building a lookup table)
147 distinct raw bacenta strings resolve to only ~133 truly distinct bacentas once trivial formatting differences are normalized. Examples of the same bacenta recorded multiple ways:

| Governor | Variant A | Variant B |
|---|---|---|
| Vera | `Abenga / Vera` | `Abenga~ Vera` |
| Vera | `Marché Mendong / Vera` | `Marché mendong~ Vera` |
| Lp Lydia | `Ahala / Tropicana / Odza` | `Ahala/ Tropicana/ Odza` |
| Clifford | `Bless Bacenta` | `Bless bacenta` |
| Clifford | `Clifford's Bacenta` | `Clifford's bacenta` |
| Clifford | `Roline's Bacenta` | `Roline's bacenta` |
| Rev Tracey | `Léa's Bacenta` | `Léa's bacenta` |
| Rev Tracey | `Ps T's Governorship` | `PsT's governorship` |
| Esther | `Tropicana / Wolfie` | `Tropicana Wolfie` |
| Esther | `Petite Marche Odza / Esther` | `Petite Marche Odza Esther` |
| Noella | `Tam Tam` | `TamTam` |

The recurring pattern is **`/` vs `~` as a separator, and inconsistent capitalization** — almost certainly the same underlying bacenta typed differently on different weeks. There are also two pairs (`Damas` under both Noella and Ps Samuel; `Ekounu` under both Annie Grace and Ruth) where the **same name is reused for what may be two genuinely different bacentas under different leaders** — this is ambiguous and should not be auto-merged.

### 7.4 Name-field pollution
- One record's name contains an emoji: `Raissa Obama 🔄`
- Another has the phone number embedded in the name: `Princesse Fortuna:65711233`
- Several "Total"/"*04/07/26*"-style placeholder strings appear in the Full Name column (2 rows) — these look like leftover subtotal-row labels accidentally captured as if they were person records.

---

## 8. Areas Currently Present

Only **Area 1** and **Area 2** exist in this workbook. Area 1 has 4 governor/units (358 people); Area 2 has 29 governor/units (2,773 people). **Area 3 and Area 4 are not present anywhere in the file** — per your note, this has not been invented or assumed.

## 9. Services Currently Present

| Service | People | Governors/units offering it |
|---|---|---|
| EXPERIENCE | 1,927 | 19 |
| JES | 515 | 5 |
| GES | 282 | 2 |
| FLES | 206 | 1 (Ps Dexter) |
| FES | 201 | 3 |

Per the START HERE notes, these five services are kept deliberately separate, and **Daline/Mbalgon vs. Ps Samuel's Mbalgong** records are deliberately kept as two distinct entities despite the similar name — a manual override worth preserving, not merging, in the new schema.

## 10. Bacentas Currently Present

147 distinct bacenta-group strings across the 33 governor units (see §7.3 for the ~14 pairs that look like the same bacenta recorded two ways, and 2 pairs where the same bacenta name is legitimately reused under two different governors).

## 11. Leaders / Governors Currently Present

All 33, with Area and Service, exactly as declared on START HERE (this is the authoritative list — nowhere else in the workbook contradicts it):

**Area 1** — Ps Marcel (JES), Lp Yvette (JES), Lp Nora (JES), Akongnwi (EXPERIENCE)

**Area 2** — Vera, Ps Clovis, Ps Clovis - Eloumdem, Daline, Noella, Marco, Ps Aimé, Emmanuel Glory, Erika, Lp Sandrine, Lp Cynthia, Ruth, Esther, Reward, Lp Priscilla, Mukete, Bongeh, Rayon (all EXPERIENCE); Rev Tracey, Clifford (GES); Ps Samuel, Lp Lydia (JES); Ps Dexter (FLES); Rev Akime, Rosa Joy, Ricardo (FES); Annie Grace, Christian, Ps Mercedes (EXPERIENCE)

Note: "Ps Clovis" and "Ps Clovis - Eloumdem" are two **separate** governor tabs/entities, not a typo — same pattern as the Daline/Ps Samuel Mbalgong distinction above.

## 12. Ministries Currently Present

**None.** The word "ministry"/"ministries" does not appear anywhere in the workbook — no ministry-level grouping exists in this data at all. If the target schema needs a Ministries table, that structure will need to be defined from scratch with the church, not inferred from this file.

---

## 13. Relationships Between Records

```
Area (1:many) → Governor/Unit (1:many) → Bacenta Group (1:many) → Person
Area (1:many) → Service   (a Governor/Unit has exactly one Service; a Service can span multiple Governor/Units)
Person (1:many) → Weekly Attendance record (one per Sunday, 52/year)
Person (1) → Current State (derived, not stored independently — computed from a rolling 6-week window)
```

- **Governor/Unit is the true parent entity** — every person belongs to exactly one, and it's the unit the physical Excel tab represents.
- **Bacenta Group is a free-text sub-grouping within a Governor/Unit**, not a separate governed entity with its own metadata (no bacenta leader, address, or capacity field exists anywhere).
- **Area and Service are both attributes of the Governor/Unit**, not independent hierarchies — every person's Area/Service in MASTER PEOPLE is inherited from their governor tab's header, never set at the person level.
- **Weekly attendance is fundamentally a fact table** (person × Sunday × present) currently flattened into 52 wide columns per person — this is the single most important structural change for the new database (see §14).
- **Current State, First Present, Latest Present, Total Presents, Follow-up Flag** are all **derived/computed fields**, not independent facts. They should be computed by the application/database from the attendance fact table and the SETTINGS business rules — not migrated as static values, or they will silently go stale.

## 14. Ambiguous Information Requiring Owner Decisions Before Migration

1. **The 10 exact-duplicate name+governor+bacenta pairs** (§7.1) — same person twice, or two people sharing a first name? Needs confirmation per case.
2. **The 116 shared-phone-number rows** (§7.2) — family members, or duplicate entries? At least 3 look like strong duplicate candidates and should be reviewed first.
3. **The ~14 near-duplicate bacenta name pairs** (§7.3) — safe to merge as one canonical spelling, but the canonical spelling should be chosen by the church, not assumed by Claude.
4. **`Damas` (Noella vs. Ps Samuel) and `Ekounu` (Annie Grace vs. Ruth)** — same bacenta name under two different governors: genuinely two bacentas, or a person/record that should belong to only one governor?
5. **The 92-person gap between BACENTA SUMMARY's People total (3,223) and the governor-tab count (3,131)** — needs to be traced in the live formulas; not something to resolve by inference.
6. **The 6 "null"-ID records under Vera / Marché TKC / Princewill** — need a real Person ID assigned, or clarification on why they were left as literal "null".
7. **The 8 `#REF!` rows** — safe to treat as pure formula corruption and exclude entirely, but flagging in case they point to an accidental row deletion elsewhere in the workbook that the church would want to know about.
8. **Full Name has no first/last split anywhere in the source** — decide whether the new schema keeps a single `full_name` field (matches source, no error risk) or splits it (cleaner for reporting, but would require inventing a splitting rule the current data doesn't support consistently).
9. **First Present / Latest Present are text labels, not real dates** — need to be reparsed once, with an audit of the parse for the "Sun DD Mon YYYY" format.

---

## 15. Proposed Migration Plan (staged, no data written yet)

### Stage 0 — Data-quality resolution (blocking, requires church/owner input)
Resolve items 1–8 in §14 with the data owner. Nothing downstream should proceed until Person ID is confirmed unique/trustworthy as a business key.

### Stage 1 — Schema design (matches your existing Campus Marketplace course stack: PostgreSQL + Prisma)
Proposed normalized tables:
- `areas` (id, name)
- `services` (id, name)
- `governors` (id, name, area_id, service_id) — one row per current governor tab
- `bacentas` (id, governor_id, name) — canonical, de-duplicated names from §7.3
- `people` (id, stf_code, full_name, phone, is_first_timer, bacenta_id, created_at)
- `attendance` (id, person_id, sunday_date, present boolean) — replaces the 52 wide columns; one row per person per Sunday actually recorded
- Computed, not stored: current_state, first_present, latest_present, total_presents, present_last_6, follow_up_flag — implemented as queries/views applying the SETTINGS business rules (§3.4) against `attendance`

### Stage 2 — Extraction & cleaning script (per governor tab, the true source of truth)
- Read all 33 governor tabs (not MASTER PEOPLE)
- Skip rows with no name and no attendance (the "ready row" padding)
- Exclude the 8 `#REF!` rows
- Flag (don't silently fix) the 10 exact-duplicate and 116 shared-phone rows for manual review
- Normalize bacenta names using an owner-approved mapping table for the §7.3 pairs
- Parse the 52 weekly columns into long-format attendance rows

### Stage 3 — Validation
- Re-derive Current State per person from the cleaned attendance data using the SETTINGS rules, and compare against the source `Current State` column — mismatches indicate either a stale formula in the source or a bug in the migration logic, and must be reconciled before go-live.
- Re-derive Governor Summary / Bacenta Summary / Dashboard totals from the migrated data and compare line-by-line against the current sheet's numbers.

### Stage 4 — Import
Only after Stages 0–3 are signed off, run the actual import into the target Campus Marketplace / STF database.

---

*This document is an analysis and plan only. No data has been imported, transformed, or modified in the source spreadsheet.*
