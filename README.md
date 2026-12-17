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
| `REQUIRE_CAMERA` | `false` makes the webcam optional (default: required) |
| `SNAP_DIR` | Where webcam photos are stored (default `data/snapshots`) |
| `HOST` | Address to listen on (default `127.0.0.1`, this computer only) |
| `TRUST_PROXY` | `true` when nginx is in front, so each visitor's real address is used for rate limits |

**Putting it online:** see [deploy/DEPLOY.md](deploy/DEPLOY.md) for the step-by-step guide to running it at assessment.aligngrad.com.

### Check it without a server

`assessment-test.html` is the whole app in one file, webcam and face detection included. Download it, then open it in Chrome or Edge by double-clicking it. Results are kept in that browser only, and camera photos are lost when you close the page, so use it for checking and demos, not real tests. The recruiter password is `demo`.

`demo.html` is a smaller version without face detection, used for the online preview.

`node scripts/build-demo.js` rebuilds both files after you change the code.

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
| Someone else in the room, or the candidate walking away | Webcam check before the test, then a face check every 5 seconds and photos at random times. |
| Turning the camera off | Counted as a warning. The test asks them to turn it back on. |
| Seeing or changing the answer key | Correct answers never leave the server. Scoring happens on the server. |

Each result gets an integrity rating:
- **High:** no warnings.
- **Medium:** 1–2 warnings, many blocked actions, a missing face, or no camera photo for over 2 minutes.
- **Low:** auto-submitted, or more than one face in view.

## Webcam monitoring

1. **Before the test:** the candidate turns on the camera. The Start button stays off until exactly one face is in view.
2. **At the start:** a reference photo is taken.
3. **During the test:**
   - A small live preview shows the candidate they are on camera.
   - Every 5 seconds the browser counts the faces in view.
   - No face for about 10 seconds, or more than one face, is flagged, recorded with a photo and shown to the candidate.
   - A random photo is taken every 20–40 seconds.
4. **Camera turned off or unplugged:** this counts as a warning (the same as leaving the tab), and the test asks the candidate to turn it back on.
5. **Recruiter view:** each candidate's photos appear in a grid, with flagged photos outlined in red.

Face detection uses [face-api](https://github.com/vladmandic/face-api) (MIT licence, in `public/vendor/`). It runs **in the candidate's browser**, so video never leaves their computer. Only the small photos are sent to your server.

The browser's face count is a helper, not proof. A skilled cheater could tamper with their own browser. The photos are the evidence, and the server separately flags long gaps with no photos. Have a recruiter look at the photos before rejecting anyone.

**Privacy:** photos of candidates are personal data. Tell candidates before they apply (the rules screen already does), keep photos only as long as you need them, delete them after the hiring decision, and follow the data protection law that applies to you, such as India's DPDP Act 2023. Photos are stored in `data/snapshots/`, one folder per attempt.

## Limits to know

A web page cannot see a phone under the desk, a second screen, or someone just out of the camera's view. The webcam makes these harder, but it can't rule them out.

## Before going live

1. Put it on HTTPS at a subdomain, such as `assessment.aligngrad.com` (see [deploy/DEPLOY.md](deploy/DEPLOY.md)).
2. Replace the JSON file with a real database (PostgreSQL or MySQL) if you expect many students at once.
3. Set strong `ADMIN_PASSWORD` and `HANDOFF_KEY`, and set `SELF_APPLY=false`.
4. Write a larger question bank: at least 3× the questions per test.
5. Set up automatic deletion of old webcam photos.
6. Optional next steps: coding questions, admin accounts for each recruiter, and sending results back to AlignGrad by webhook.
