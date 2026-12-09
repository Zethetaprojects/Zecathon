# AI interview rounds (ZIOS)

An organiser can make any round an **AI interview** round (Rounds page → Round type). Each member of the
round's teams records a timed video interview on ZIOS; ZIOS suggests marks with reasons and quotes. The
marks are suggestions for organisers and judges: nothing passes, fails or selects anyone automatically.

## Flow

1. **Draft**: on the round's interview page the organiser pastes a problem statement (prefilled from the
   contest's statements) and options. ZIOS drafts the question sets (`POST /v1/assessments`,
   `external_ref` `zk-h<id>-r<n>`, `event_ref` `zk-h<id>`).
2. **Review and publish**: edit questions and rubrics (marks must add up), rewrite a question or a set with
   AI (with Undo), reorder, set time limit / screenshots / narration, then publish every set.
3. **Candidates**: participants press **Start my interview** on the hackathon page while the round is open.
   Their interview is made on first press (`POST /v1/interviews`, `send_invite: false`, external_ref
   `zk-u<user id>`, sets spread evenly, `return_url` = the contest page `#round-<n>`, `callback_url` =
   `/api/zios/webhook`). Organisers can also make every link in one go, reissue or cancel.
4. **Evaluate**: choose stages (transcription, scoring, behaviour) for everyone or selected people; the cost
   estimate comes from `GET /v1/credits`.
5. **Marks**: a list ordered by AI-suggested total, and a page per person with marks per criterion, reasons,
   quotes that play the video, summary, cohort percentile, integrity flags and delivery measurements.

Code: `backend/app/services/zios.py` (client, signature check), `backend/app/routers/interviews.py`,
`frontend/src/pages/InterviewRound.tsx`, `InterviewResult.tsx`, `components/InterviewRounds.tsx`.

## Settings (backend environment)

| Variable | Value |
| --- | --- |
| `ZIOS_API` | e.g. `https://interview-api.zetheta.online` |
| `ZIOS_KEY` | `zios_test_…` while testing, then `zios_live_…`. Scopes: `assessments:read`, `assessments:write`, `interviews:read`, `interviews:write`, `kits:read`, `evaluations:write`, `media:read`, `credits:read` |
| `ZIOS_WEBHOOK_SECRET` | the key's webhook secret (signs `callback_url` deliveries) |
| `ZIOS_ENDPOINT_SECRET` | optional: the signing secret of a company endpoint registered for `https://www.zeckathon.com/api/zios/webhook` |

Ask the ZIOS team to register **`https://www.zeckathon.com`** as the key's return origin, or creating
interviews fails with `RETURN_URL_NOT_ALLOWED`. Company-level events (`assessment.ready`, batch done) only go
to a registered endpoint; without one the pages read the state from ZIOS when opened, so nothing is missed.
