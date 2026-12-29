# Classroom rehearsal

## Recovery checks

Run npm test for the simulated API, JSON, math, answer-key and offline recovery checks. Run node scripts/assessment-retry.cjs for the screen handler test. Run npm run test:classroom to exercise both database scripts locally. None of these tests need a live API key.

A synthetic response with a missing comma at position 6566 reproduced the parser error. Another test combined a missing comma, a cut-off item, an incomplete explanation, a malformed reviewer reply and a rejected answer. The app kept 12 accepted questions and requested three replacements. A separate run exercised 80 concurrent synthetic quiz preparations using 240 mocked five-item batches. These tests check code behavior and cannot establish the cause of the original response or guarantee live response times.

## Local results from this release

The simulated students queued calls against one local PGlite PostgreSQL backend. Times include its queue and are measured from the start of each burst until 95% of calls completed. Drafts were ready before opening. Grading used a full snapshot of 15 answers. These are local database measurements only.

| Learners | Prepared quiz open p95 | Final grading p95 | Answers checked |
|---:|---:|---:|---:|
| 10 | 201 ms | 93 ms | 150 |
| 20 | 127 ms | 64 ms | 300 |
| 40 | 227 ms | 520 ms | 600 |
| 80 | 464 ms | 209 ms | 1,200 |
| 100 | 1306 ms | 442 ms | 1,500 |

The script applied classroom.sql twice against the relevant tables from schema.sql. It checked ownership, duplicate reservation handling, the 24-slot cap, rejection of identical answer sequences and reordered question sets, repeat starts, incomplete attempts, delayed updates, scores of 12–15, mastery status and repeated grading. Each repeated submission returned the original result message. The simulated chat test used mock responses at all five cohort sizes and checked that each learner received the expected reply. A separate device-storage mock checked offline restore, profile isolation and a new answer arriving during a pending sync.

The web, iOS and Android bundles exported and the frontend type check passed. No live student data, API credits or cloud deployments were used. A single backend does not reproduce production database parallelism, radio signal, browser rendering, video traffic, cloud cold starts or actual AI latency.

## Live pilot checklist

Use test accounts on the intended devices and a staging project. Real API calls and video delivery consume your quotas. Rehearse at 10, 20, 40 and 80 learners with the expected Wi-Fi and mobile data mix. For each step record elapsed seconds, failed requests, retries and the 95th percentile. Keep identifiers and message content out of timing records.

| Step | Time from and to | Goal |
|---|---|---|
| Dashboard | Sign-in completed to usable assignments | 1–3 s |
| Playback | Play to first moving frame, also record stalls | 2–5 s |
| Chat | Send to complete ordinary reply | 4–12 s |
| Math | Send to complete typeset explanation | 6–18 s |
| Prepared quiz | Start after ready to quiz instructions | 2–5 s |
| Save | Save and Continue to next item, record server sync separately | Under 2 s |
| Score | Final submit online to visible grade | 1–3 s |
| Feedback | Grade to saved personalized feedback | 5–15 s |

Also time a student pressing Start immediately after choosing a language. Record the fraction of students still waiting for preparation separately. Test a Supabase upload and a YouTube link, pause and resume, then check the 95% gate. Try English and Hiligaynon, an unrelated question and a relevant diagram. Disconnect after item 4, save several answers, reconnect and check every answer. Repeat with an offline final submit. Confirm just one attempt, the correct score and eventual teacher feedback. Verify that two accounts cannot read each other's information before any student rollout. Reduce or stagger the class if these targets are missed. No live timing target has been verified by the local tests.
