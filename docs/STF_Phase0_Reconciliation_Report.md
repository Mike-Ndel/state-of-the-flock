# State of the Flock — Phase 0 Reconciliation Report (Updated)

**Source file:** `26_STATE_OF_THE_FLOCK_Master_Sheet_YDE_5168.xlsx`
**Supersedes:** Data Issues §6–7, §14 of the initial Data Dictionary & Migration Plan
**Status:** Reconciliation only. No data has been imported. No application code has been written.

This report incorporates the organizational clarifications you've now provided and updates Phase 0 accordingly. It does not begin Stage 2 (extraction) or Stage 4 (import) from the original migration plan.

---

## A. Final Data Issues List

| # | Issue | Scope | Status |
|---|---|---|---|
| 1 | 6 records with literal `"null"` Person ID (Vera / Marché TKC / Princewill) | 6 people | **Resolved** — migration ID generation strategy defined (§F) |
| 2 | 8 `#REF!` corrupted rows in MASTER PEOPLE / FOLLOW-UP QUEUE | 8 rows | **Deferred, not resolved** — retained as unresolved records (§C) |
| 3 | "Damas" appears under both Noella and Ps Samuel | 2 bacentas, same display name | **Resolved** — confirmed as two legitimate, distinct units (§D) |
| 4 | "Ekounou" appears under both Annie Grace and Ruth | 2 bacentas, same display name | **Resolved** — confirmed as historical split, two legitimate units (§E) |
| 5 | ~12 other near-duplicate bacenta name pairs (`/` vs `~`, capitalization — see original report §7.3) | ~12 pairs | **Still open** — these were flagged as likely *typos of the same unit*, not confirmed distinct units like Damas/Ekounou. Needs separate case-by-case owner confirmation. |
| 6 | 10 exact-duplicate name+governor+bacenta pairs | 10 pairs | **Still open** — not addressed by this clarification round |
| 7 | 116 rows sharing a phone number across different governors/bacentas | 116 rows | **Still open** — not addressed by this clarification round |
| 8 | 92-person gap between BACENTA SUMMARY total (3,223) and governor-tab count (3,131) | Aggregate discrepancy | **Still open** |
| 9 | Area 3 / Area 4 do not exist in source data | Schema-level | **Resolved** — confirmed not to create; architecture must support future Areas (§H) |
| 10 | No Ministry data in source | Schema-level | **Resolved** — confirmed not to invent; module stays reserved in architecture (§H) |
| 11 | Full Name has no first/last split anywhere in source | Schema-level | **Still open** — not addressed by this clarification round |
| 12 | First Present / Latest Present stored as text labels, not real dates | Schema-level | **Still open** — not addressed by this clarification round |

---

## B. Resolved Issues (this round)

1. **Person IDs for the 6 "null" records** — will be generated during migration, not left blank. Strategy in §F.
2. **Damas (Noella vs. Ps Samuel)** — confirmed two distinct, legitimate Bacenta records that happen to share a display name. Not a data error. Database representation in §D.
3. **Ekounou (Annie Grace vs. Ruth)** — confirmed a historical split of one original unit into two, with Annie Grace becoming Governor of one resulting portion. Not a data error. Database representation in §E, historical strategy in §G.
4. **Area 3 / Area 4** — confirmed absent from source and must not be fabricated. Confirmed the application must support adding new Areas at the Super Admin level going forward. See §H.
5. **Ministries** — confirmed absent from source and must not be fabricated. Confirmed the Ministry module stays reserved in the architecture for future data entry. See §H.
6. **Source of truth** — confirmed: the 33 Governor/Unit worksheets are the primary migration source; MASTER PEOPLE and all summary sheets remain derived/reporting only, per the original recommendation. No change needed, just formally confirmed.
7. **#REF! records disposition** — confirmed these are not to be discarded yet; they move into a holding/reconciliation state rather than being dropped or migrated as real people. See §C.

---

## C. Remaining Unresolved Issues

These require further owner input before Stage 2 (extraction) can be considered complete — they were **not** addressed by this clarification round:

1. **~12 near-duplicate bacenta name pairs** (§A.5) — unlike Damas/Ekounou, these have not been confirmed as intentionally distinct units. Each pair (e.g. `Bless Bacenta` / `Bless bacenta` under Clifford, `Léa's Bacenta` / `Léa's bacenta` under Rev Tracey) needs a yes/no: *typo of one unit* vs. *two real units that happen to differ only in punctuation/casing*. Treating these the same way as Damas/Ekounou without confirmation would be an assumption, not a fact.
2. **10 exact-duplicate name+governor+bacenta pairs** — still ambiguous whether these are the same person entered twice or two people who share a name within a small group.
3. **116 shared-phone-number rows** — still needs owner review, especially the handful of strong candidates (e.g. `John Tabe` appearing under two different governors with the same phone number).
4. **92-person gap** between BACENTA SUMMARY's People total and the governor-tab count — needs to be traced in the live workbook formulas.
5. **Full Name field structure** — single free-text field vs. first/last split — no decision made yet.
6. **First Present / Latest Present date parsing** — format confirmed as text labels (`"Sun 19 Jul 2026"`), but the parsing/validation pass itself hasn't been run yet.

**Migration should not proceed past Phase 0 until items 1–2 above are resolved**, since they directly affect whether the Bacenta and Person tables end up correctly deduplicated. Items 3–6 affect data quality and reporting accuracy but do not block schema design.

---

## D. Recommended Database Representation — Damas

Damas is now confirmed as **two organizationally distinct Bacenta records that share a display name by coincidence**, not an error.

**Representation:**

```
bacentas
---------
id (PK, system-generated, e.g. UUID or surrogate int)
name              -- "Damas" for both rows; NOT unique across the table
governor_id (FK)  -- distinguishes them: one row governor_id = Noella, other = Ps Samuel
area_id (FK)
service_id (FK)
```

- **`name` is explicitly NOT a unique or identifying column.** Uniqueness is enforced only on `id`.
- Uniqueness constraint (if any) should be scoped to `(name, governor_id)`, not `(name)` alone — this permits two "Damas" rows under two different governors while still catching an accidental true duplicate entry under the *same* governor.
- No renaming to "Damas A"/"Damas B" or similar — the church's own naming (`Damas`, unqualified) is preserved as-is on both rows; disambiguation lives entirely in the `governor_id` relationship, not in the label.
- People records link to `bacenta_id`, never to a bacenta by name, so a person under Noella's Damas can never be confused with a person under Ps Samuel's Damas at the data level, even though both display "Damas" in the UI.

---

## E. Recommended Database Representation — Ekounou

Ekounou is confirmed as **one original organizational unit that was later split into two**, with Annie Grace becoming Governor of one of the resulting portions (the other apparently remaining with, or passing to, Ruth's unit based on current data).

This is different from Damas: Damas was always two independent units that coincidentally share a name. Ekounou is one lineage that forked. The schema needs to represent both the **current** two units and the **historical relationship** between them.

**Representation:**

```
bacentas
---------
id (PK)
name              -- "Ekounou" on both current rows
governor_id (FK)  -- Annie Grace on one row, Ruth on the other
area_id (FK)
service_id (FK)
predecessor_bacenta_id (FK, nullable, self-referencing)
split_from_event_id (FK, nullable) -- see org_events below

org_events
----------
id (PK)
event_type        -- e.g. 'SPLIT'
occurred_on        -- date if known, else nullable/approximate
description         -- free text, e.g. "Ekounou split; Annie Grace became Governor of one resulting portion"
source_note         -- how this was recorded (owner clarification, not inferred)
```

- Both current "Ekounou" rows get their own `id`, exactly like Damas — no name suffixing.
- The **fork relationship** is captured via `predecessor_bacenta_id` (or a many-to-many `bacenta_lineage` join table if the original single Ekounou record should also be preserved as a distinct, now-inactive row rather than reused as one of the two current rows — see §G for the recommended approach).
- **No invented labels** ("Ekounou A"/"Ekounou B") are introduced anywhere in stored data; both rows display "Ekounou" and are disambiguated by `governor_id` in the same way as Damas.
- People currently in Ruth's or Annie Grace's Ekounou link to the correct current `bacenta_id`; no member records are migrated against the old, pre-split unit — that unit becomes historical-only (§G).

---

## F. Person ID Generation Strategy

**Existing format confirmed from the workbook:** `STF-#####` — a literal prefix `STF-` followed by a **zero-padded 5-digit sequential number**. Observed range in the current data: `STF-00001` through `STF-04145` (3,125 real IDs in use; the sequence has gaps, likely from historical deletions or reserved-but-unused template rows — this is expected and not an error).

**Strategy for the 6 unidentified people (Vera / Marché TKC / Princewill, currently stored as literal `"null"`):**

1. **Do not reuse any gap in the existing sequence.** Gaps may correspond to IDs already reserved by the live, still-in-use workbook (e.g. unfilled "ready rows" that could be filled in later and collide with a migration-assigned ID).
2. **Allocate new IDs starting immediately after the highest existing valid ID** (`STF-04145` → next available is `STF-04146`), continuing sequentially for each of the 6 records: `STF-04146` through `STF-04151`.
3. **Uniqueness check:** before final assignment, re-scan the live workbook (in case it has been edited since this analysis) to confirm no ID in the `STF-04146`–`STF-04151` range has since been created in the source file. If any collision is found, shift the whole block forward past the new maximum rather than filling gaps.
4. **Traceability record** — each generated ID is logged in a dedicated migration audit table (not merged silently into the person record as if it were original data):

```
person_id_generation_log
-------------------------
person_id (FK)              -- newly assigned STF-##### value
generated_during_migration  -- boolean, TRUE
source_worksheet            -- "Vera"
source_bacenta_group        -- "Marché TKC / Princewill"
source_row_reference         -- original Excel row number in the "Vera" tab / MASTER PEOPLE
original_id_value            -- literal string "null" (preserved for audit)
generated_on                 -- migration timestamp
generated_by                 -- migration process/operator identifier
```

5. **`people.stf_code` itself stores only the clean, final ID** (`STF-04146`, etc.) — the fact that it was migration-generated lives in the audit table, not as a flag baked into the code string itself, so the ID format stays indistinguishable from organically-created ones in normal use.
6. **All 3,125 existing valid `STF-#####` IDs are migrated unchanged** — no re-numbering, no re-formatting.

---

## G. Historical Organizational Relationship Strategy

The Ekounou split is the concrete case in hand, but the underlying requirement — *the system must represent organizational change over time without destroying prior relationships* — is general and should be built as reusable infrastructure, not a one-off fix.

**Approach:**

1. **Bacentas (and, if it recurs, Governors) are never overwritten in place when they change.** A structural change (split, merge, re-assignment to a new governor, closure) creates a new event record and, where the identity of the unit genuinely changes, a new row — it does not edit history out of an existing row.
2. **For a split** (Ekounou's case): the original unit's row is preserved (marked inactive/historical, not deleted), and the two resulting current units each store `predecessor_bacenta_id` pointing back to it, plus a shared `org_events` record documenting the split (§E). Members are re-linked going forward to whichever current unit they actually belong to; their historical attendance under the original unit is **not retroactively reassigned** — it stays attributed to the original (now-historical) unit as it actually happened.
3. **For a governor re-assignment or bacenta renaming**, the same pattern applies generally: an `org_events` table logs `event_type` (`SPLIT`, `MERGE`, `RENAME`, `GOVERNOR_CHANGE`, `CLOSED`), `occurred_on` (nullable/approximate where the exact date isn't known — as with Ekounou, where no split date is given in your clarification), and a `description`/`source_note` capturing how the change was recorded, so future changes don't rely on tribal knowledge.
4. **This is deliberately generic** so it doesn't need to be redesigned the next time a bacenta splits, merges, or changes governor — which your description of Ekounou suggests is a real, recurring pattern in how this church organizes bacentas over time, not a one-off.
5. **No historical data is invented.** Where the source clarification doesn't give an exact split date (as here), `occurred_on` is left null rather than guessed, and the event is still fully recorded via `description`/`source_note`.

---

## H. Final Migration-Readiness Checklist

**Confirmed / resolved — safe to reflect in schema design:**
- [x] Source of truth = 33 Governor/Unit worksheets (summaries are derived/reporting only)
- [x] Person ID format confirmed (`STF-#####`) and generation strategy defined for the 6 unidentified records
- [x] Damas (Noella / Ps Samuel) confirmed as two legitimate units — representation defined
- [x] Ekounou (Annie Grace / Ruth) confirmed as a historical split — representation and history strategy defined
- [x] Bacenta names confirmed as non-unique; uniqueness enforced by system-generated IDs plus `(name, governor_id)` scoping, not by name alone
- [x] Area 3/4 confirmed absent from source, not to be created; Super Admin "add Area" capability required in architecture
- [x] Ministries confirmed absent from source, not to be invented; Ministry module to remain reserved in architecture
- [x] `#REF!` records confirmed held, not deleted, pending recoverability review

**Still open — must be resolved before Stage 2 (extraction) proceeds:**
- [ ] Case-by-case confirmation for the ~12 remaining near-duplicate bacenta name pairs (typo vs. genuinely distinct units, per unit)
- [ ] Disposition of the 10 exact-duplicate name+governor+bacenta pairs
- [ ] Disposition of the 116 shared-phone-number rows (at minimum the strongest candidates, e.g. `John Tabe`)
- [ ] Investigation of the 92-person gap between BACENTA SUMMARY and the governor-tab count
- [ ] Decision on Full Name structure (single field vs. split)
- [ ] Decision/plan for parsing First Present / Latest Present into real dates

**Explicitly NOT started (per your instruction):**
- [ ] Data extraction/transformation scripts
- [ ] Any import into a target database
- [ ] Any application code or schema migration files

Recommendation: proceed to resolve the remaining open items in §C before Stage 2 begins. The Damas/Ekounou-style clarifications you've just provided are exactly the kind of input needed for the ~12 open bacenta-name pairs and the 10 exact-duplicate pairs — worth requesting in the same format (confirmed distinct vs. confirmed same, plus any organizational history) so Phase 0 can close out in one more pass rather than being revisited piecemeal.

---

*This document is a reconciliation and planning update only. No data has been imported, transformed, or modified in the source spreadsheet, and no application implementation has begun.*
