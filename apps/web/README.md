# Sijil frontend

Staff-facing screens for the DevFest Algiers 2026 hospital challenge. React + Vite + Tailwind, installable as a PWA, English only. Follows `FRONTEND_DESIGN.md`.

Every record on screen comes from the hospital node (`apps/node`). The browser holds no patient data of its own, and all records in development are synthetic.

## Run

From the repository root:

```bash
npm install
npm run dev:hospitals   # Hospital A on :3000 (seeded), Hospital B on :3001 (empty)
npm run dev:web         # http://localhost:5173, talks to Hospital A
```

To open Hospital B's screens too, start a second web server pointed at it (PowerShell):

```powershell
cd apps/web; $env:NODE_URL = 'http://localhost:3001'; npx vite --port 5174
```

Node data lives in `.data/`; delete that folder to start over.

In production set `VITE_API_BASE` to the node's origin at build time. Fonts and icons are bundled; nothing is loaded from the internet.

## Development accounts (password `Demo#2026`)

| Account | Role | Use it to |
|---|---|---|
| `doctor1` | Doctor | Notes, orders, referrals |
| `clerk1` | Admissions | Register, admit, move, discharge, answer referrals |
| `triage1` | Triage nurse | Emergency intake |
| `labtech1`, `labtech2` | Lab technician | One enters a result, the other releases it |
| `pharma1` | Pharmacist | Stock and dispensing |
| `radio1`, `surgery1` | Radiology, theatre | Reports, scheduling, handover |
| `admin1` | Hospital admin | Audit, backup, outage drill |

These accounts and the shared password are seeded by the node. Change that before any real deployment.

## Outage drill

1. `admin1`, **Admin**: cut the network and stop the lab service.
2. `doctor1`: add a note, order a test, send a referral. The referral shows **Waiting** and queues under **Sync**; lab release is held.
3. `admin1`: restore both. The referral is delivered within a few seconds.
4. On Hospital B, `clerk1` accepts it, and Hospital A shows the answer.

## Tests

```bash
npm test --workspace=apps/web
```

`tests/screens.test.jsx` stubs the server. `tests/connection.test.jsx` starts two real nodes on temporary databases and drives the screens against them.

## Structure

```
src/lib/api.js      REST client (JWT bearer, /api/v1)
src/lib/store.jsx   session, permissions, node status, data loading
src/lib/nav.js      work areas and the permissions that open them
src/components/     state chip, trust edge, layout, form pieces
src/pages/          one screen per operation
```

The server decides permissions and trust state; the screens only hide or disable.

## Known limits

- Delivery between hospitals is point to point. There is no voting or consensus.
- No maternity screens: the node has no maternity module.
- Transfers have node endpoints but no screen yet.
- The work queue and lists poll every few seconds; there is no push channel.
