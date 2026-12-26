# WorkLens reports for Zeckathon submissions (plan)

Status: agreed design, not built yet (26 Dec 2026). Today Zeckathon scores submissions with its own AI scorer
(`backend/app/services/scoring/`); the word "WorkLens" on its pages is only a label. The backend never calls
the WorkLens service.

## Decisions (26 Dec 2026)

| Topic | Decision |
| --- | --- |
| Official score | **WorkLens** gives the one official AI score and the PDF report for each submission. |
| Zeckathon's scorer | Kept only to write a **judge brief**: questions for the panel, red flags, authenticity and admissibility checks. **It has no score of its own**, so nothing contradicts WorkLens. If WorkLens can't assess a submission, Zeckathon's scorer gives a *provisional* score that is never sent to ZeTheta. |
| Who it's for | **One report per team.** Game scores stay individual. **Only the team leader submits** (done, Zeckathon). Every member does the AI interview. |
| Students on ZeTheta | See the **score only**. The PDF unlocks automatically when they pay, the same paid report unlock as role projects. |
| Employers on ZeTheta | See the **PDF**, presented with the candidate's individual results (game scores, AI interview) and the judges' placing, as one "Zeckathon" block, not two reports. |
| ZT Score | The team's WorkLens score counts towards **each member's individual ZT Score**, as their WorkLens (ZT²) part. |
| Judge brief | Organisers and judges only, on Zeckathon. Never shown to students or employers. |
| Rubric | WorkLens's categories by default; a contest may adjust them a little (sent with each request from the problem statement's rubric). |
| PDF | Exactly the same look as ZeTheta's WorkLens report PDF. |
| Winners | Judges' marks still decide, combined with the AI score by the round's judge weight. |

## Flow

1. **Run.** Once a round's submissions close, staff press **Run WorkLens** for the round (or one submission). Zeckathon calls WorkLens in the background, one or two at a time, and records the status: running, done, failed or not assessable.
   - Tech submissions (GitHub repo) go to WorkLens's repo analysis.
   - Ideathon submissions (PDF/PPTX) go to its document analysis, using the file's public link.
   - Identity sent:
     - `user_id = zk-sub-<submission id>`, so reports never overwrite each other;
     - `course_number = ZK<hackathon>-R<round>-PS<statement>`;
     - the team name and the problem statement text;
     - no CV checks, because it's team work.
2. **Judge brief.** A short AI step reads the WorkLens result plus the repo or deck, and writes the questions, flags and checks into the submission's Evaluation record, next to the WorkLens score.
3. **Keep.** Zeckathon stores the WorkLens score, categories and feedback, and a copy of the PDF, against the submission (WorkLens overwrites its own copy on a re-run).
4. **Show in Zeckathon.**
   - Staff and judges see the score, the PDF and the judge brief.
   - Participants see the score once the round's results are published.
5. **Send to ZeTheta.** A new ZeTheta endpoint, `POST /api/v1/reports/import`, uses Zeckathon's client credentials and a new `reports:import` scope. Body: `{sub, externalId: "zeckathon:sub:<id>", title, score, maxScore: 1000, verdict, categories, reportUrl, data: {competition: {hackathon, round, track, team, members}}}`.
   - Sent once per team member who has linked ZeTheta, only after results are published.
   - Members who link later get it then, as game results already do.
6. **On ZeTheta.** The report is stored in a new `ExternalReport` record, with a copy of the PDF.
   - The student sees the score and an "Unlock the report" button (paid; unlocks automatically after payment).
   - Employers see the PDF in the candidate's Zeckathon block.
   - The score feeds the member's ZT² / ZT Score.

## Work needed

| Repo | Changes | Rough size |
| --- | --- | --- |
| WorkLens | Access control (API key) and HTTPS before Zeckathon calls it; accept problem-statement text and an optional rubric on the repo and document analysis; read more than the first attachment (doc + deck). ZeTheta's evaluator then sends the key too. | 0.5–1.5 days |
| Zeckathon | Settings (`WORKLENS_URL`, key, timeout); report table per submission; `services/worklens.py` (request, call, poll, map, copy PDF); judge-brief step; run, bulk-run and status endpoints; send to ZeTheta when results are published and when a member links; buttons and report links on Teams, Judge reports and the participant contest page. | 3 days |
| ZeTheta website | `ExternalReport` model + migration; `api/v1/reports/import`; `reports:import` scope for the Zeckathon client; PDF copy; ZT² includes team reports; the paid report unlock for hackathon reports; employer view of the Zeckathon block; integration doc. | 2–3 days |

**Cost:** about $0.01 per report on WorkLens's default model (Gemini Flash-Lite), so about $2 for 200 teams, plus about the same for the judge briefs.

**Time:** 1–10 minutes per report; a bulk run queues and should avoid ZeTheta's nightly evaluation run.

## Still open

1. Production WorkLens is the `enterprise/infra` branch (the only one CI deploys). Still to confirm: its host and domain, who adds the API key and HTTPS, and which model and key pays for hackathon runs.
2. Price of the hackathon report unlock (the same as role projects?).
