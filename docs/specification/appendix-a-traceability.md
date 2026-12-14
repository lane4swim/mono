# Appendix A — Traceability Matrix

Chain: Business objective → FR → User story → UI (SCR) / API / Data (ENT) →
Test case → Epic / IU. "sync" = API-060/061 with the listed store.

| FR | BO | US | SCR | API | ENT | TC | EP / IU |
|---|---|---|---|---|---|---|---|
| FR-001 | BO-04 | US-001 | SCR-002 | API-001 | Invitation, User | TC-001, TC-007 | EP-01 |
| FR-002 | BO-05 | US-001 | SCR-002 | API-030, API-001 | Invitation, User | TC-001, TC-032 | EP-01 |
| FR-003 | BO-04 | US-002 | SCR-001 | API-002 | User | TC-001, TC-002 | EP-01 |
| FR-004 | BO-04 | US-002 | — | API-004 | RefreshToken | TC-001, TC-003, TC-031 | EP-01 |
| FR-005 | BO-05 | US-041 | SCR-005 | API-005 | RefreshToken | TC-001, TC-030 | EP-01 |
| FR-006 | BO-04 | US-003 | SCR-003 | API-006, API-007 | PasswordResetToken | TC-001, TC-032 | EP-01 |
| FR-007 | BO-04 | US-006 | SCR-005 | API-012 | User | TC-001 | EP-01 |
| FR-008 | BO-04 | US-006 | SCR-005 | API-013 | User | TC-001 | EP-01 |
| FR-009 | BO-03 | US-006, US-042 | SCR-005 | API-010, API-011 | User | TC-001 | EP-01 |
| FR-010 | BO-04 | US-004 | SCR-005 | API-016..018 | User, MfaRecoveryCode | TC-005, TC-006 | EP-01 |
| FR-011 | BO-04 | US-004 | SCR-004 | API-002, API-003 | User | TC-005, TC-032 | EP-01 |
| FR-012 | BO-04 | US-004 | SCR-005 | API-019, API-020 | MfaRecoveryCode | TC-005 | EP-01 |
| FR-013 | BO-04 | US-005 | SCR-004 | API-008, API-009 | User, Club | TC-005, TC-032 | EP-01 |
| FR-014 | BO-06 | US-014 | SCR-032 | API-044 | User | TC-005 | EP-01 |
| FR-015 | BO-07 | — | — | CLI | User | TC-027 | EP-01 |
| FR-016 | BO-04 | US-006 | — | (mail) | — | TC-026 | EP-01 |
| FR-017 | BO-04 | — | — | all password endpoints | — | TC-004 | EP-01 |
| FR-020 | BO-04 | US-007 | SCR-050 | API-031 | Club, Invitation | TC-007 | EP-02 |
| FR-021 | BO-04 | US-007 | SCR-050 | API-032 | Club, User | TC-007 | EP-02 |
| FR-022 | BO-04 | US-008 | SCR-050 | API-033 | Club | TC-007, TC-025, TC-030 | EP-02 |
| FR-023 | BO-07 | US-009 | SCR-050, SCR-032 | API-046 | ScheduledJobState | TC-020, TC-040 | EP-02 |
| FR-024 | BO-04 | US-007 | SCR-050 | — | — | TC-043, TC-042 | EP-02 |
| FR-025 | BO-04 | US-007 | SCR-050 | API-038..041 | Invitation | TC-007 | EP-02 |
| FR-030 | BO-06 | US-010 | SCR-032 | API-038 | Invitation, Athlete | TC-007, TC-008 | EP-03 |
| FR-031 | BO-06 | US-010 | SCR-032 | API-039, API-040 | Invitation | TC-007 | EP-03 |
| FR-032 | BO-06 | US-011 | SCR-032 | API-041 | User | TC-001 | EP-03 |
| FR-033 | BO-06 | US-011 | SCR-032 | API-042 | User | TC-001 | EP-03 |
| FR-034 | BO-02 | US-031 | SCR-032 | API-034 | Club | TC-007 | EP-03 |
| FR-035 | BO-05 | US-012 | SCR-032, SCR-006 | API-035, API-036 | Club | TC-009, TC-110 | EP-03, IU-117 |
| FR-036 | BO-06 | US-013 | SCR-033 | API-045 | AuditLogEntry | TC-010, TC-040 | EP-03 |
| FR-037 | BO-04 | US-014 | SCR-032 | API-037 | Club | TC-005 | EP-03 |
| FR-038 | BO-05 | US-015 | SCR-012, SCR-032 | sync athletes, API-038 | Athlete | TC-007, TC-040 | EP-03 |
| FR-039 | BO-06 | US-013 | — | (all audited) | AuditLogEntry | TC-010 | EP-03 |
| FR-040 | BO-01 | US-015 | SCR-012 | sync athletes | Athlete | TC-011, TC-012 | EP-04 |
| FR-041 | BO-01 | US-016 | SCR-012 | sync groups, API-043 | Group | TC-011 | EP-04 |
| FR-042 | BO-03 | US-015 | SCR-012 | — | Athlete, Result, ActionItem | TC-037 | EP-04 |
| FR-043 | BO-05 | US-025 | — | sync athletes | Athlete | TC-011 | EP-04 |
| FR-050 | BO-01 | US-017, US-023 | SCR-013 | sync plans | Plan | TC-034 | EP-05 |
| FR-051 | BO-01 | US-017 | SCR-013 | sync plans/templates | Plan, Template | TC-016, TC-034 | EP-05 |
| FR-052 | BO-01 | US-017 | SCR-013 | — | Plan | TC-034, TC-036 | EP-05 |
| FR-053 | BO-01 | US-018 | SCR-014 | sync templates | Template | TC-034 | EP-05 |
| FR-054 | BO-01 | US-018 | SCR-015 | sync sectionTemplates | SectionTemplate | TC-034 | EP-05 |
| FR-055 | BO-01 | US-018 | SCR-016 | sync exercises | Exercise | TC-034 | EP-05 |
| FR-056 | BO-01 | US-019 | SCR-013b | sync planCycles, plans | PlanCycle, Plan | TC-034 | EP-05, IU-110 |
| FR-057 | BO-01 | US-020 | SCR-013a | — | Plan | TC-034, TC-045 | EP-05 |
| FR-058 | BO-01 | US-021 | SCR-013 | — | Plan | manual | EP-05 |
| FR-059 | BO-01 | US-022 | SCR-013 | — | Plan, Exercise | TC-034 | EP-05 |
| FR-060 | BO-01 | US-022 | SCR-014..016 | — | Template, SectionTemplate, Exercise | TC-034 | EP-05 |
| FR-061 | BO-01 | US-023 | SCR-013, SCR-016 | sync comments | Comment | TC-011, TC-035 | EP-05 |
| FR-065 | BO-01 | US-024 | SCR-017 | sync sessions | TrainingSession | TC-011, TC-036 | EP-06, IU-110 |
| FR-066 | BO-01 | US-024 | SCR-017 | sync sessions | TrainingSession, Plan | TC-036 | EP-06 |
| FR-067 | BO-05 | US-025 | SCR-017 | sync sessions | TrainingSession | TC-011 | EP-06 |
| FR-068 | BO-01 | US-026 | SCR-018 | sync actionItems, API-043 | ActionItem | TC-011 | EP-06 |
| FR-069 | BO-03 | US-045 | SCR-017 | — (client-side) | TrainingSession, Athlete, Group | TC-046 | EP-06 |
| FR-070 | BO-02 | US-027 | SCR-020 | sync competitions | Competition | TC-037 | EP-07 |
| FR-071 | BO-02 | US-028 | SCR-020 | sync competitions | Competition | TC-038 | EP-07 |
| FR-072 | BO-02 | US-027 | SCR-020 | sync entries | StartlistEntry | TC-037 | EP-07 |
| FR-073 | BO-02 | US-029 | SCR-020 | — | Competition, Result | TC-037 | EP-07 |
| FR-074 | BO-02 | US-029 | SCR-020 | sync competitions | Competition | TC-037, TC-016 | EP-07 |
| FR-075 | BO-02 | US-029 | SCR-020b | sync requiredTimeSets | RequiredTimeSet | TC-037 | EP-07, IU-110 |
| FR-076 | BO-02 | US-029 | SCR-020 | sync entries | StartlistEntry, Result | TC-037 | EP-07 |
| FR-077 | BO-03 | US-032 | SCR-020, SCR-021 | sync results | Result | TC-011, TC-015, TC-045 | EP-07, IU-113 |
| FR-078 | BO-02 | US-030 | SCR-020 | — | Result | TC-037 | EP-07 |
| FR-079 | BO-02 | US-030 | SCR-020a | sync results, actionItems | Result, ActionItem | TC-037 | EP-07 |
| FR-080 | BO-02 | US-031 | SCR-020c | sync results, competitions | Result, Competition, Club | TC-038 | EP-07, IU-111 |
| FR-081 | BO-06 | US-038 | SCR-020 | sync competitions, API-086 | Competition, RefereeAssignment | TC-037 | EP-07 |
| FR-085 | BO-03 | US-032 | SCR-021 | sync results | Result | TC-045, TC-108 | EP-08, IU-116 |
| FR-086 | BO-03 | US-033 | SCR-022 | — | TrainingSession, Result | TC-036 | EP-08 |
| FR-087 | BO-03 | US-033, US-045 | SCR-023 | — | TrainingSession | TC-036, TC-046 | EP-08 |
| FR-088 | BO-03 | US-033 | SCR-010 | — | several | TC-033 | EP-08 |
| FR-102 | BO-03 | US-033 | SCR-022 | API-117, API-118 | Club | TC-116 | EP-08, IU-122 |
| FR-089 | BO-03 | US-044 | SCR-021 | — (client-side) | Result, Athlete, Competition | TC-046, TC-108 | EP-08, IU-116 |
| FR-090 | BO-01 | US-034 | SCR-011 | sync + API-070, API-080 | several | TC-039 | EP-09 |
| FR-091 | BO-01 | US-034 | SCR-011 | sync calendarEntries | CalendarEntry | TC-039, TC-016 | EP-09 |
| FR-092 | BO-01 | US-016, US-034 | SCR-011 | — | Group | TC-039 | EP-09 |
| FR-093 | BO-01 | US-034 | SCR-011 | sync plans | Plan | manual | EP-09 |
| FR-095 | BO-06 | US-035 | SCR-040, SCR-010 | sync announcements | Announcement | TC-011, TC-024 | EP-10 |
| FR-096 | BO-06 | US-035 | SCR-005 | API-110..112 | PushSubscription | TC-024 | EP-10 |
| FR-097 | BO-06 | US-035 | — | (jobs, push) | SessionReminderLog | TC-024, TC-112 | EP-10, IU-120 |
| FR-098 | BO-06 | US-036 | SCR-032 | API-102..104 | ParentLink | TC-023 | EP-10 |
| FR-099 | BO-05 | US-036 | SCR-041 | API-100, API-101 | ParentLink, Athlete | TC-023, TC-040 | EP-10 |
| FR-100 | BO-06 | US-035, US-036 | SCR-041, SCR-042 | API-114 | Announcement, ParentLink | TC-113 | EP-10, IU-120 |
| FR-101 | BO-06 | US-035 | SCR-005 | API-115, API-116 | User.pushPreferences | TC-114 | EP-10, IU-121 |
| FR-105 | BO-06 | US-037 | SCR-030 | API-071..074 | UserQualification | TC-021 | EP-11 |
| FR-106 | BO-06 | US-037 | SCR-030, SCR-031 | API-070 | UserQualification | TC-021 | EP-11 |
| FR-107 | BO-06 | US-037 | SCR-030 | — | UserQualification | TC-040 | EP-11 |
| FR-108 | BO-06 | US-037 | SCR-030 | API-075, API-076 | ClubQualificationReminderSetting | TC-021 | EP-11 |
| FR-109 | BO-06 | US-037 | — | (job) | QualificationReminderLog | TC-021 | EP-11 |
| FR-110 | BO-06 | US-038 | SCR-031 | API-080..084 | RefereeAssignment | TC-022 | EP-12 |
| FR-111 | BO-06 | US-038 | SCR-031 | API-085..090 | RefereeAssignment | TC-022 | EP-12 |
| FR-112 | BO-06 | US-038 | SCR-031 | API-083 | RefereeAssignment | TC-022, TC-040 | EP-12 |
| FR-113 | BO-06 | US-038 | — | (push) | PushSubscription | TC-022 | EP-12 |
| FR-120 | BO-01 | US-039 | all domain | — | IndexedDB | TC-028, TC-042 | EP-13 |
| FR-121 | BO-01 | US-039 | — | — | syncQueue | TC-028 | EP-13 |
| FR-122 | BO-01 | US-039 | SCR-034 | API-060 | SyncedEvent | TC-011, TC-018, TC-029 | EP-13, IU-101 |
| FR-123 | BO-01 | US-039 | — | API-061 | all synced | TC-014, TC-018, TC-029 | EP-13, IU-103 |
| FR-124 | BO-01 | US-039 | — | API-060 | all synced | TC-011, TC-015 | EP-13, IU-101 |
| FR-125 | BO-05 | US-039 | — | API-061 | SyncTombstone | TC-014, TC-019 | EP-13 |
| FR-126 | BO-01 | US-039 | SCR-034 | — | syncQueue | TC-029 | EP-13 |
| FR-127 | BO-01 | US-039 | header | — | — | TC-029 | EP-13 |
| FR-128 | BO-01 | — | — | — | — | TC-042 | EP-13 |
| FR-129 | BO-05 | US-041 | — | — | IndexedDB meta | TC-030 | EP-13 |
| FR-130 | BO-05 | US-001 | SCR-002 | API-001 | User | TC-032 | EP-14 |
| FR-131 | BO-05 | US-040 | SCR-005 | API-014 | many | TC-019 | EP-14 |
| FR-132 | BO-05 | US-040 | SCR-005 | API-015 | User, DataDeletionRequest | TC-019, TC-106, TC-107 | EP-14, IU-102, IU-114, IU-115 |
| FR-133 | BO-05 | US-040 | — | (job) | many, SyncTombstone | TC-019 | EP-14, IU-105 |
| FR-134 | BO-05 | US-040 | — | (job) | AuditLogEntry, SyncedEvent, SyncTombstone | TC-010, TC-019 | EP-14 |
| FR-135 | BO-05 | US-022 | SCR-013..016 | — | — | TC-034 | EP-14 |
| FR-140 | BO-03 | US-042 | all | — | User.locale | TC-041 | EP-15 |
| FR-141 | BO-03 | — | SCR-007 | — | — | TC-033 | EP-15 |
| FR-142 | BO-04 | US-008 | all | all package routes, sync | Club.enabledModules | TC-012, TC-025, TC-033 | EP-15 |
| FR-143 | BO-07 | US-043 | SCR-060 | — | — | TC-044, TC-027 | EP-15 |
| FR-144 | BO-03 | — | SCR-070 | — | — | manual | EP-15 |
| FR-145 | BO-07 | US-009 | — | API-047 | ScheduledJobState | TC-020 | EP-15 |
| FR-146 | BO-03 | US-044, US-045 | SCR-017, SCR-021, SCR-023 | API-113 | AuditLogEntry | TC-046, TC-109 | EP-15, IU-117 |
| FR-147 | BO-01 | — | banner | all API | — | TC-121 | IU-125 |
| FR-148 | BO-07 | — | SCR-005 | API-047 | — | TC-122 | IU-124 |
| FR-149 | BO-01 | — | notice page | — | — | TC-124 | IU-127 |
| FR-152 | BO-05 | — | SCR-001, SCR-006 | API-010 | — | TC-125 | IU-127 |
| FR-153 | BO-05 | — | SCR-010 sessions, athletes, action items | sync sessions, actionItems | TrainingSession, ActionItem | TC-128 | IU-130 |
| FR-150 | BO-07 | US-009 | — | — | ScheduledJobState | TC-020 | EP-16, IU-107 |
| FR-151 | BO-07 | — | — | CLI | ScheduledJobState | TC-020 | EP-16 |

Retention rule BR-037 / NFR-PRIV-002 → TC-111 → IU-118. Availability targets NFR-AVAIL-002 → IU-119 (restore drill).

## Reverse checks

- **Entities without FR:** none. `User.role` (legacy column) has no FR → IU-104.
- **Endpoints without FR:** none.
- **Must FRs without automated TC:** none. Should/Could with manual coverage
  only: FR-058, FR-093, FR-144.
- **User stories without FR:** none.
