# Appendix C — Change Log

| Version | Date | Change | Affected IDs | Reason |
|---|---|---|---|---|
| 1.0 | 2026-12-09 | Initial as-built baseline reverse-engineered from repository commit 7b257a0 (code, tests, migrations, `docs/`). All chapters 1–17 and Appendices A–D created. | all | Request to review the solution and create a complete specification |
| 1.1 | 2026-12-09 | Updated to `main` at bec4d2f (PR #178): CSV export of results (times view) and attendance (sessions, admin attendance overview). New FR-069, FR-089, FR-146; FR-087 AC1; FR-085 corrected (athletes see all club results in the times list); US-044, US-045; BR-034..BR-036; NFR-SEC-011, NFR-PRIV-006; TC-046; RISK-012; OQ-015, OQ-016; finding Q-m10; SCR-017/021/023, Ch. 7.5, 12.5, 12.6, 14.1, 15.1/15.2, 16.4, 17.1, Appendices A and D updated. | FR-069, FR-085, FR-087, FR-089, FR-146, US-044, US-045, BR-034..036, NFR-SEC-011, NFR-PRIV-006, TC-046, RISK-012, OQ-015, OQ-016, Q-m10 | New feature merged to `main` |
| 1.2 | 2026-12-10 | UC-006, UC-007, UC-008 rewritten in the standard use-case table layout (actors, trigger, preconditions, main and alternative flows, postconditions, FRs), checked against code; API-008 response corrected (adds `qrSvg`). | UC-006, UC-007, UC-008, API-008 | Consistent use-case format |
| 1.3 | 2026-12-10 | UC-003, UC-004, UC-005 completed in the standard layout (trigger, preconditions, postconditions added; flows checked against code). UC-003 corrected: user maps unknown races to events (not competitions), athlete matching by national ID then name/birth year, import into an existing competition, pull before and push after writing. WF-05 diagram fixed (a `;` in a Note broke the Mermaid parser); all 19 diagrams now parse. | UC-003, UC-004, UC-005, WF-05 | Consistent use-case format; diagram rendering |
| 1.4 | 2026-12-10 | Owner decisions on account deletion: require current password; announce and confirm loss of unsynced changes. Findings Q-M06 (Major) and Q-m11 (Minor); OQ-017, OQ-018 recorded as decided; FR-132 AC3/AC4, FR-005 AC3 (existing logout warning documented), UC-004, API-015, Ch. 12.2 re-authentication row, TC-106, TC-107, IU-114, IU-115 added. | FR-005, FR-132, UC-004, API-015, Q-M06, Q-m11, OQ-017, OQ-018, TC-106, TC-107, IU-114, IU-115 | Owner decision |
| 1.5 | 2026-12-10 | Owner decision: account deletion also requires a second factor (TOTP or recovery code) when MFA is enabled. FR-132 AC3, UC-004, API-015, Ch. 12.2, TC-106, IU-114, OQ-017, Q-M06 updated. | FR-132, UC-004, API-015, TC-106, IU-114, OQ-017, Q-M06 | Owner decision |
| 1.6 | 2026-12-10 | Diagrams added for WF-08 (flowchart), WF-09 (flowchart) and WF-10 (sequence), checked against the job and referee code. WF-08 and FR-109 corrected: push goes only to the member (not admins); renewal-course skip, catch-up of several thresholds and retry rules documented. All 22 diagrams parse. | WF-08, WF-09, WF-10, FR-109 | Completeness of workflow diagrams |

## Versioning rules

- Minor version (1.x) for each substantive change; record affected IDs.
- The next minor version after owner ratification of the baseline resolves AS-001 (and
  decisions on Ch. 16.3 open questions).
- IDs are never renumbered; removed items are marked `(withdrawn)`.
