# Sijil: a hospital node that keeps working when the network doesn't

DevFest Algiers 2026 (GDG Algiers).

**Solution document:** _link to be added_
**Demo video:** _link to be added_

## The problem

A hospital cannot stop admitting patients, ordering tests or dispensing medication because an internet link, a partner hospital or one department is down. It also has to share some facts with other hospitals without handing over everything, and be able to show who did what.

Sijil gives each hospital its own server (a **node**) that:

- runs admission, emergency, beds, laboratory, pharmacy, radiology, surgery, referrals and audit on its own, with no cloud service or outside login;
- records each clinical fact in an append-only, signed, hash-chained log, so later edits can be detected;
- queues anything meant for another hospital and delivers it when that hospital can be reached;
- checks every action against a role permission matrix and logs access.

Not built: voting or consensus between hospitals, a maternity module, a transfer screen, and a real laboratory gateway.

## Contents

[Architecture](#architecture) · [Prerequisites](#prerequisites) · [Install and run](#install-and-run) · [Configuration](#configuration) · [Synthetic fixtures](#synthetic-fixtures) · [Peer enrollment](#peer-enrollment) · [Normal operation](#normal-operation) · [Outage and recovery](#outage-and-recovery) · [Backups and restores](#backups-and-restores) · [Troubleshooting](#troubleshooting) · [Privacy and security audit](#privacy-and-security-audit) · [Tests](#tests) · [Dependencies, credits and license](#dependencies-credits-and-license)

## Architecture

```mermaid
flowchart LR
  subgraph A["Hospital A"]
    UI["Web app (React)"] -->|"REST with session token"| API["API: login, permissions, audit"]
    API --> MOD["Department modules"]
    MOD <--> EQ["Event queue"]
    MOD --> DB[("SQLite: signed log and current-state tables")]
    MOD --> OUT["Outbox"]
    SYNC["Delivery loop, every 3 s"] --> OUT
    KEYS["Node keys on disk"] -.->|"sign entries"| MOD
  end
  subgraph B["Hospital B"]
    APIB["Peer endpoints: check token and signature"] --> INB["Inbox, ignores duplicates"]
    INB --> DBB[("Hospital B database")]
  end
  SYNC -->|"signed entries and shared peer token"| APIB
```

Each node owns its data. Only referrals and their answers travel between hospitals from the screens. Delivery is point to point.

| Path | What it is |
|---|---|
| `apps/node` | Hospital node: Express, SQLite (better-sqlite3), TypeScript |
| `apps/web` | Staff web app: React, Vite, Tailwind ([details](apps/web/README.md)) |
| `packages/shared` | Permission matrix and shared types |
| `apps/mock-lab-gateway` | Placeholder service with only a health check |

Design background: [architecture](docs/ARCHITECTURE.md), [product requirements](docs/PRD.md), [interface design](apps/web/FRONTEND_DESIGN.md). The architecture and requirements documents describe more than is built; this README describes what runs.

## Prerequisites

- **Node.js** 20.19 or later in the 20 line, or 22.12 or later. Tested with 22.14.
- **npm** 10.
- If `npm install` cannot download prebuilt `better-sqlite3` or `argon2` binaries, a C++ build toolchain (Visual Studio Build Tools on Windows; `python3 make g++` on Linux).
- Docker, only for the container setup.

Tested on Windows 11.

## Install and run

```powershell
npm install
```

Start two connected hospitals (A is seeded with synthetic records, B is empty):

```powershell
npm run dev:hospitals
```

In a second terminal, start the web app:

```powershell
npm run dev:web
```

Open http://localhost:5173. Sign in with one of the [development accounts](#synthetic-fixtures).

To see Hospital B's screens too, start another web server pointed at it (PowerShell, from the repository root), then open http://localhost:5174:

```powershell
cd apps/web; $env:NODE_URL = 'http://localhost:3001'; npx vite --port 5174 --bypass-lock
```

`dev:web` listens on your network, not only on your machine. Use it on a trusted network.

To run a single node without the development script:

```powershell
npm start --workspace=apps/node
```

### Docker

The containers run the node's API. They do **not** build or serve the web app. These steps were checked with `docker compose config` only; the images have not been built and run.

```powershell
docker compose up --build
```

For two connected nodes on ports 3001 and 3002, set a shared secret first:

```powershell
$env:PEER_TOKEN = node -e "process.stdout.write(require('crypto').randomBytes(24).toString('hex'))"
```

```powershell
docker compose -f docker-compose.multi.yml up --build
```

## Configuration

The node is configured with environment variables. Paths are relative to `apps/node` when you start it through npm.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `ORG_ID` | `org-hospital-a` | Unique, permanent ID of this hospital |
| `ORG_NAME` | `Hospital A` | Name shown to staff and peers |
| `DB_PATH` | `apps/node/hospital.db` | SQLite database |
| `KEYS_DIR` | `apps/node/.dev-keys` | Node keys; created on first start |
| `BACKUP_DIR` | `apps/node/backups` | Where backups are written |
| `PEERS` | empty | `org-id=http://host:port`, comma separated |
| `PEER_TOKEN` | empty | Secret shared with peers. Empty disables peer endpoints |
| `SYNC_INTERVAL_MS` | `3000` | How often queued entries are delivered |

Web app: `NODE_URL` sets which node the development server talks to; `VITE_API_BASE` sets the node address at build time.

The node speaks plain HTTP. Outside a single development machine, put it behind a TLS reverse proxy.

## Synthetic fixtures

Every start creates any missing reference data and accounts: four wards with beds, a lab test and imaging catalogue, and one account per role. All accounts use the password `Demo#2026`.

| Account | Role |
|---|---|
| `doctor1` | Doctor |
| `clerk1` | Admissions clerk |
| `triage1` | Triage nurse |
| `labtech1`, `labtech2` | Lab technicians (one enters, the other verifies) |
| `pharma1` | Pharmacist |
| `radio1`, `surgery1` | Radiology and theatre staff |
| `admin1` | Hospital admin |

> These accounts are created on **every** start, including in production mode. Remove that before any real deployment.

The demo records (invented patients, admissions, notes, lab orders, stock, one scheduled operation and one emergency arrival) are added by `dev:hospitals`, or by hand:

```powershell
npm run seed:demo --workspace=apps/node
```

It does nothing if the database already has patients.

## Peer enrollment

Two hospitals are enrolled by configuration.

1. Give each node its own `ORG_ID`, `ORG_NAME`, database and key folder.
2. Agree on one long random `PEER_TOKEN` and set it on both. Exchange it privately.
3. On each node, list the other in `PEERS`. Hospital A:

```powershell
$env:ORG_ID='org-hospital-a'; $env:PEERS='org-hospital-b=http://10.0.0.2:3000'; $env:PEER_TOKEN='paste-the-shared-secret'; npm start --workspace=apps/node
```

4. Sign in on each and open **Network**. When a node first reaches a peer it saves that peer's public key. Compare the fingerprints by phone: each side's own fingerprint must match what the other side shows for it.

The saved key is pinned: a peer that later presents a different key is shown as unreachable. To re-enroll after a planned key change, or to remove a peer, stop the node, delete the saved row, then restart (remove it from `PEERS` first if you are removing it):

```powershell
node -e "require('better-sqlite3')(process.argv[1]).prepare('DELETE FROM peer_registry WHERE org_id = ?').run(process.argv[2])" .data/org-hospital-a.db org-hospital-b
```

## Normal operation

- **Work queue** is the home screen: what is waiting, on whom, and for how long.
- **Admission:** search first, register only if there is no match, then admit to a free bed.
- **Beds:** move, discharge, then mark the bed clean.
- **Laboratory:** collect, analyse, enter a result; a second technician releases it.
- **Pharmacy:** dispensing uses the earliest-expiry batch; another batch needs a reason.
- **Referrals:** the sender attaches released results; the receiver accepts or declines.
- **Audit** (admin): who did what, and whether the log still verifies.

The bar at the top always shows whether partners are reachable and how many items are queued. Sessions lock after 5 minutes without activity.

Health check:

```powershell
Invoke-RestMethod http://localhost:3000/api/v1/system/health
```

## Outage and recovery

| What happens | What staff see | What still works | Recovery |
|---|---|---|---|
| Partner or outside network down | "Unreachable" in the top bar, items queued | All local work; referrals are saved | Automatic. Delivery retries with growing delays, at most 60 s apart |
| Lab service off | Banner: lab not responding | Orders and result entry; release is held | Restore the service; held work continues |
| Node restarts or crashes | Screens cannot reach the server | Nothing until it returns | Start it again; unfinished events are picked up |
| Log fails verification | "Read-only: record check failed" | Reading only; changes are refused | Investigate, then [restore a backup](#backups-and-restores) |
| Disk or database lost | Server will not start or is empty | Nothing | Restore the keys, then the latest backup |

While a node is down there is no offline mode in the browser. Plan paper downtime procedures.

### Try the drill

1. `admin1`, **Admin**: cut the network and stop the lab service. These switches really stop delivery and release on that node.
2. `doctor1`: add a note, order a test, send a referral to Hospital B. It shows as waiting and appears under **Sync**.
3. `admin1`: restore both. The referral is delivered within about a minute.
4. On Hospital B, `clerk1` accepts it. Hospital A shows the answer.

## Backups and restores

A backup is one encrypted file (AES-256-GCM, key derived from your passphrase with scrypt). It contains the database, **not the node keys**.

### Back up

1. Sign in as `admin1`, open **Admin**, enter a passphrase of at least 8 characters (use a long one), press **Back up now**.
2. The file is written on the server to `BACKUP_DIR`. Copy it to another machine or drive.
3. Once, and after any key change, copy the `KEYS_DIR` folder to separate, access-controlled offline storage. Without the keys a restored log cannot be verified.

Keep the passphrase somewhere other than the backup. It cannot be recovered.

> Files made before the current format (they start with `HBKP`) contain their own decryption key. Treat them as unencrypted, make a new backup, and destroy the old ones.

Backups are not scheduled automatically.

### Restore

1. **Stop the node.**
2. If the keys were lost too, copy them back into `KEYS_DIR`.
3. Run the restore with **absolute paths**. For Hospital A from `dev:hospitals`:

```powershell
$env:KEYS_DIR="$PWD/.data/org-hospital-a-keys"; npm run restore-backup --workspace=apps/node -- "$PWD/.data/org-hospital-a-backups/FILE.hbkp" "your passphrase" "$PWD/.data/org-hospital-a.db"
```

4. Check for `chains verified`, start the node, and sign in.

The database being replaced is kept beside it as `*.before-restore-<time>`. Delete it once you are satisfied, since it holds patient data. Anything recorded after the backup is not in the restored database. The passphrase typed on a command line stays in your shell history; clear it.

For a node started with `npm start`, omit `KEYS_DIR` and the last argument.

> Do **not** run `npm run rebuild-projections`. It deletes beds and patient details and cannot rebuild them. A restore does not need it.

## Troubleshooting

| Symptom | Check |
|---|---|
| "Port already in use" | `Get-NetTCPConnection -LocalPort 3000` shows the process ID |
| Screens say the server is not answering | Is the node running? Does the health check above reply? Is `NODE_URL` right? |
| "Account locked for 10 minutes" | Five wrong passwords. Wait, or restart the node |
| Partner stays "Unreachable" | Same `PEER_TOKEN` on both? `ORG_ID` in `PEERS` matches the peer's? URL and firewall? Isolation switch off? Key changed (see [peer enrollment](#peer-enrollment))? |
| Items stay queued | The partner is unreachable or refusing them. **Sync** shows the failed attempts |
| "Node is read-only" | The log failed verification. Do not edit the database; keep a copy and restore |
| Restore says "no node keys" | Set `KEYS_DIR` to the folder holding `node_signing_key.pem` |
| Restore says chains failed | Those keys do not match this backup |
| No patients on screen | Run `npm run seed:demo --workspace=apps/node` against the same `DB_PATH` |
| `better-sqlite3` fails to load | Node version changed. Run `npm rebuild` |

To start the development hospitals from nothing, stop them and delete the `.data` folder. This erases both databases, keys and backups.

## Privacy and security audit

Full table: [docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md). This is a self-assessment, not an independent audit or a legal review (Algerian Law 18-07 applies to real personal data).

**In place**

- Passwords hashed with argon2id; account lockout after five failures.
- Server-side role permissions on actions; reads and refusals written to the audit log.
- Append-only, Ed25519-signed, hash-chained log, checked at start and by the health check; read-only mode if it fails.
- Peer endpoints need a shared secret; pushed entries must be signed by the pinned peer key.
- A referral carries name, sex, birth date, record number, allergies, the summary and the chosen verified results, not the whole file or the national ID.
- The browser cache holds the app, never API responses; the session token ends with the tab.
- Encrypted backups.

**Open risks, not fixed**

| Risk | Severity |
|---|---|
| Demo accounts with a public password are seeded on every start | Critical for any real use |
| No TLS in the app: traffic, including referrals, is readable on the network without a proxy | High |
| The database is not encrypted at rest | High |
| Access is by role only: any doctor can open any patient | High |
| One shared peer token; its holder can pull any hospital's queued entries | High |
| The first contact with a peer is trusted until fingerprints are compared | Medium |
| Sessions last 8 hours and cannot be revoked; sign-ins are not audited | Medium |
| Lockout is held in memory and can be used to lock a colleague out | Medium |
| Dependency advisories: `npm audit` reports 7, one of them (`zod`, high) in runtime packages | Medium |
| Emergency "break-glass" is recorded but grants no extra access | Low |

## Tests

```powershell
npm test
```

```powershell
npm run typecheck
```

The tests cover the permission matrix, the node's HTTP API (including backup and restore), a referral between two nodes over HTTP, and the web screens against two real nodes on temporary databases.

## Dependencies, credits and license

| Package | Version | License | Used for |
|---|---|---|---|
| express | 4.22 | MIT | HTTP API |
| better-sqlite3 | 11.10 | MIT | Database |
| argon2 | 0.41 | MIT | Password hashing |
| jose | 5.10 | MIT | Session tokens |
| zod | 3.25 | MIT | Input validation |
| ulid | 2.4 | MIT | IDs |
| swagger-ui-express | 5.0 | MIT | API docs at `/api/docs` (not fully up to date) |
| react, react-dom | 19.3 | MIT | Web app |
| react-router-dom | 7.18 | MIT | Routing |
| lucide-react | 1.90 | ISC | Icons |
| Atkinson Hyperlegible Next and Mono (`@fontsource`) | 5.3 | OFL-1.1 | Fonts, by the Braille Institute |
| vite, @vitejs/plugin-react | 8.4, 6.3 | MIT | Web build |
| tailwindcss, postcss, autoprefixer | 3.4, 8.5, 10.7 | MIT | Styling |
| typescript | 5.9 | Apache-2.0 | Type checking |
| tsx | 4.23 | MIT | Running TypeScript |
| vitest, jsdom, Testing Library | various | MIT | Tests |

Transitive packages are listed in `package-lock.json` with their own licenses.

**Credits** (from the commit history): Mohamed6seddiki, zaki-him, Himrane Zakaria. Parts of the code and documentation were written with AI assistance (Claude).

**License:** none has been chosen yet, so the authors keep all rights. Add a `LICENSE` file before inviting others to reuse the code.
