# AlignGrad Assessment (prototype)

A secure, timed online test that students take when they apply for a job on AlignGrad.

## Run it

Needs Node.js 18 or newer. There are no packages to install.

```bash
ADMIN_PASSWORD='choose-a-strong-one' HANDOFF_KEY='long-random-secret' node server.js
```

- Candidate page: http://localhost:3000
- Recruiter results: http://localhost:3000/admin

Settings (environment variables):

| Variable | Meaning |
|---|---|
| `PORT` | Port to listen on (default 3000) |
| `BASE_URL` | Public address, such as `https://assessment.aligngrad.com`, used in test links |
| `ADMIN_PASSWORD` | Password for the recruiter results page |
| `HANDOFF_KEY` | Secret that AlignGrad's server uses to create test links |
| `SELF_APPLY` | `false` turns off the demo apply form, so tests start only from AlignGrad |
| `DB_FILE` | Where results are stored (default `data/db.json`) |

`node scripts/build-demo.js` rebuilds `demo.html`, a single file that runs the whole app in the browser with no server, for showing people.

## Connecting it to AlignGrad

When a student clicks **Apply**, AlignGrad's **server** (never the browser, because the key is secret) calls:

```
POST https://assessment.aligngrad.com/api/handoff
x-api-key: <HANDOFF_KEY>
content-type: application/json

{ "name": "Priya Sharma", "email": "priya@example.com", "jobId": "python-dev", "applicationId": "APP-1042" }
```

The reply holds a one-time `url`. Send the student to it. The same student and job always get the same link, so they get only one attempt.

## What it protects against

| Risk | How |
|---|---|
| Switching tabs or apps | Detected and logged. A warning each time; the 3rd submits the test. |
| Leaving full screen | Detected, logged and counted as a warning. |
| Copy, paste, right-click, developer shortcuts | Blocked and logged. |
| Sharing questions | 8 random questions from a bank of 12+ per job, options shuffled per candidate. |
| Changing the clock | The deadline is kept on the server. Late answers are refused. |
| Two windows, or a friend on another computer | Only the newest window can answer; older ones are shut out. |
| Seeing or changing the answer key | Correct answers never leave the server. Scoring happens on the server. |

Each result gets an integrity rating: **High** (no warnings), **Medium** (1–2 warnings or many blocked actions), **Low** (auto-submitted).

## Limits to know

A web page cannot see a phone, a second computer or someone in the room. For more protection, add webcam snapshots (next step below).

## Before going live

1. Put it on HTTPS at a subdomain, such as `assessment.aligngrad.com`.
2. Replace the JSON file with a real database (PostgreSQL or MySQL) if you expect many students at once.
3. Set strong `ADMIN_PASSWORD` and `HANDOFF_KEY`, and set `SELF_APPLY=false`.
4. Write a larger question bank: at least 3× the questions per test.
5. Optional next steps: webcam snapshots with face checks, coding questions, admin accounts per recruiter, and sending results back to AlignGrad by webhook.
