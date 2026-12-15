# Lane 1 — Software Requirements Specification (SRS)

| | |
|---|---|
| **System** | Lane 1 — training management for swimming clubs (offline-first PWA + Node.js backend) |
| **Spec version** | 1.24 (Wave 0 implemented; as-built baseline + CSV export; owner decisions on account deletion, privacy, retention, operations targets, versioning, browsers/accessibility, performance targets, commercial model, health data minimisation; implementation plan feedback) |
| **Date** | 2026-12-15 |
| **Status** | Draft — in review (reconstructed from the implementation; awaiting owner ratification, see AS-001) |
| **Baseline** | Repository `lane4swim/mono`, commit `bec4d2f` (branch `main`, merge of PR #178); initial baseline v1.0 at `7b257a0` (PR #177) |
| **Language** | English. German domain terms are kept where the product uses them and are explained in Ch. 17. |

## Purpose of this document

This specification is a **reverse-engineered, as-built SRS**. It describes what
the Lane 1 software does today, why it is built the way it is, and what is still
open. It is meant to be the single source of truth for:

- developers and AI coding agents changing the system (Ch. 7.12, Ch. 15),
- reviewers checking whether a change keeps the documented guarantees
  (security, tenancy, privacy, sync correctness),
- product decisions on the backlog (Ch. 15.4, Ch. 16).

The existing German project documents (`README.md`, `docs/handbuch.md`,
`docs/rollenhandbuch.html`, `docs/Plans/*.md`, `docs/deployment/*.md`) remain
valid as detailed background. Where they disagree with the code, this
specification follows the code and records the discrepancy (Appendix D).

## Chapters

| # | Chapter | File | Status |
|---|---|---|---|
| 1 | Executive Summary | [01-executive-summary.md](01-executive-summary.md) | 🟡 draft |
| 2 | Stakeholders and User Roles | [02-stakeholders-and-roles.md](02-stakeholders-and-roles.md) | 🟡 draft |
| 3 | Functional Requirements | [03-functional-requirements.md](03-functional-requirements.md) | 🟡 draft |
| 4 | User Stories and Use Cases | [04-user-stories-and-use-cases.md](04-user-stories-and-use-cases.md) | 🟡 draft |
| 5 | Business Processes and Workflows | [05-workflows.md](05-workflows.md) | 🟡 draft |
| 6 | Non-Functional Requirements | [06-non-functional-requirements.md](06-non-functional-requirements.md) | 🟡 draft |
| 7 | System Architecture | [07-architecture.md](07-architecture.md) | 🟡 draft |
| 8 | Data Architecture and Database Design | [08-data-model.md](08-data-model.md) | 🟡 draft |
| 9 | API and Interface Specifications | [09-api.md](09-api.md) | 🟡 draft |
| 10 | User Interface and User Experience | [10-ui-ux.md](10-ui-ux.md) | 🟡 draft |
| 11 | Application State and Business Logic | [11-state-and-business-logic.md](11-state-and-business-logic.md) | 🟡 draft |
| 12 | Security and Authorization | [12-security.md](12-security.md) | 🟡 draft |
| 13 | Deployment and Infrastructure | [13-deployment.md](13-deployment.md) | 🟡 draft |
| 14 | Testing and Quality Assurance | [14-testing.md](14-testing.md) | 🟡 draft |
| 15 | Implementation Plan | [15-implementation-plan.md](15-implementation-plan.md) | 🟡 draft |
| 16 | Risks, Assumptions, Open Questions | [16-risks-assumptions-open-questions.md](16-risks-assumptions-open-questions.md) | 🟡 draft |
| 17 | Glossary and References | [17-glossary-and-references.md](17-glossary-and-references.md) | 🟡 draft |
| A | Traceability Matrix | [appendix-a-traceability.md](appendix-a-traceability.md) | ✅ |
| B | ADR Log | [appendix-b-adr-log.md](appendix-b-adr-log.md) | ✅ |
| C | Change Log | [appendix-c-change-log.md](appendix-c-change-log.md) | ✅ |
| D | Quality Report | [appendix-d-quality-report.md](appendix-d-quality-report.md) | ✅ |

All chapters are "draft" only because the owner has not yet ratified the
baseline. Content-wise every chapter is complete for the as-built scope.

## Status tags

Because this specification was reconstructed from code, the tags have the
following precise meaning here:

| Tag | Meaning in this document |
|---|---|
| `[CONFIRMED]` | Implemented and verified in the source at the baseline commit (file references given). It describes **actual** behaviour. That it is also **intended** behaviour is assumption AS-001 until the owner ratifies the baseline. |
| `[PROPOSED]` | Suggested by the spec author; not implemented, not decided. |
| `[RECOMMENDATION]` | Architectural advice with rationale. |
| `[ASSUMPTION]` | Taken as true for now; listed in Ch. 16.2 with an `AS-` ID. |
| `[OPEN]` | Open question; listed in Ch. 16.3 with an `OQ-` ID. |
| `[DEFERRED]` | Consciously postponed by the project (documented in `docs/handbuch.md` §15 or plans). |

Statements without a tag in chapters 3–14 are `[CONFIRMED]`.

## Identifier scheme

IDs are stable. Deleted items are marked `(withdrawn)`, never renumbered.

| Item | Pattern | Item | Pattern |
|---|---|---|---|
| Business objective | `BO-01` | Screen | `SCR-001` |
| Functional requirement | `FR-001` | Workflow | `WF-01` |
| Non-functional requirement | `NFR-<CAT>-001` (PERF, SCAL, AVAIL, SEC, PRIV, MAINT, COMP, A11Y, USE, PORT) | Entity | `ENT-<Name>` |
| User story | `US-001` | API endpoint | `API-001` |
| Use case | `UC-001` | Business rule | `BR-001` |
| Test case | `TC-001` | ADR | `ADR-001` |
| Epic / feature | `EP-01` / `FT-01` | Implementation unit | `IU-001` |
| Risk / assumption / open question | `RISK-001` / `AS-001` / `OQ-001` | Role | `ROLE-<name>` |

Priorities use MoSCoW. For as-built functionality, the priority expresses how
essential the capability is to the product, derived from the plans and the
handbook.

## Project status

```
PROJECT STATUS — Lane 1 — spec v1.28 — 2026-12-15
Context: Multi-tenant, offline-first training management PWA for swimming clubs; all
         planned phases (backend plan 0–4, GDPR, MFA, modules, parents, referees,
         qualifications, required times, load tests, CSV export) are implemented.
Chapters: 1 🟡 2 🟡 3 🟡 4 🟡 5 🟡 6 🟡 7 🟡 8 🟡 9 🟡 10 🟡 11 🟡 12 🟡 13 🟡 14 🟡 15 🟡 16 🟡 17 🟡
          (complete for as-built scope; pending owner ratification)
Confirmed decisions: 15 ADRs (ADR-001 … ADR-014 reconstructed from code/plans; ADR-015 owner decision)
Open questions: 20 — 20 decided, 0 open
                (no blockers; Lenex IU-111 deferred; legal review of OQ-005 pending, AS-011)
Assumptions awaiting validation: 7 (key: AS-001 "as-built = as-intended";
                AS-009/AS-010 RTO 24 h, availability > 95 %)
Top risks: RISK-002 rate limit on shared IP (per-user limits since v1.27; multi-instance store open; RISK-001 resolved by IU-101),
           RISK-004 RPO/RTO and monitoring decided but not implemented,
           RISK-013 2 vCPU reference hardware may miss targets
Quality: 0 Critical, 6 Major, 11 Minor findings, 1 Minor closed (Appendix D)
Next step: Wave 2 of the implementation plan (Wave 1 done: IU-102, IU-103, IU-117, IU-118);
           in parallel legal review of OQ-005 (AS-011) and baseline ratification (AS-001).
```

## How to use this specification for changes

1. Find the affected requirement IDs (Ch. 3) and follow the traceability chain
   (Appendix A) to the API, data, UI, tests and code paths.
2. Check the fixed decisions (Appendix B) and implementation constraints (Ch. 7.12).
3. For a change, run a change impact analysis: update every affected chapter,
   bump the spec version and add a line to Appendix C.
4. AI coding agents: start from Ch. 15.6 (agent context) and the IU you were given.
