# Privacy and security audit

**Scope:** the code in this repository, run with synthetic data. **Legal context:** Algerian Law 18-07 (protection of natural persons in the processing of personal data).

This is a self-assessment of a hackathon prototype. It is not a penetration test, an independent audit or legal advice. Legal and clinical sign-off is required before any real use.

| Area | Data touched | Who has access, and why | Main risks | Controls in place | Evidence | Remaining risk |
|---|---|---|---|---|---|---|
| Sign-in and sessions | Usernames, password hashes, session tokens | Staff, to use the node | Guessing, stolen or shared sessions | argon2id; 10 minute lockout after 5 failures; 8 hour signed token in `sessionStorage`; screen lock after 5 minutes | `apps/node/tests/api.test.ts` (lockout) | Public demo password seeded on every start; no token revocation; sign-ins not audited; lockout is in memory and can be abused against a user |
| Authorisation and audit | Who accessed what | Admins review | Snooping, privilege escalation | Server-side role matrix; allow and deny entries in the local log | `rbac.test.ts`, `api.test.ts` | No care-relationship check: a permitted role can open any patient. Break-glass is recorded but grants nothing |
| Patient identity | Name, birth date, phone, allergies, national ID, keyed hash of national ID and birth date | Admissions and clinicians | Exposure, wrong-patient merge | Search returns initials and birth year; links are only proposed and a person confirms them; record view does not return the national ID | `api.test.ts` (partial identity) | National ID stored in clear in the database and in a local log entry. Patient pick-lists show full names to any role that may read demographics |
| Log integrity | Clinical entries, author IDs | Node; admins verify | Silent edits or deletion | Hash chain with Ed25519 signatures; stored bodies re-hashed; node goes read-only on failure | `tamper.test.ts`, `api.test.ts` (edited body, read-only) | Someone holding the node's signing key can forge a consistent log |
| Hospital-to-hospital delivery | Referral: name, sex, birth date, record number, allergies, summary, chosen verified results | The receiving hospital, to treat the patient | Eavesdropping, forged or injected records, impersonation | Shared peer token; signature check against a pinned key; duplicates ignored; isolation switch | `two-hospitals.test.ts` | **No encryption by the application**: use TLS. First contact trusts the key shown. One token for all peers, and its holder can pull queued entries for any of them. No recall after delivery |
| Database at rest | Everything | OS account running the node | Theft of disk or file | File permissions on key files (POSIX only; not enforced on Windows) | None | The database is not encrypted |
| Backups | Full database | Hospital admin | Leak of backup file, loss of data | AES-256-GCM, scrypt-derived key that is not stored in the file; destination set by the server, admin only; restore keeps the replaced database | `backup-restore.test.ts`, `api.test.ts` | Backups made in the older `HBKP` format contain their key. Keys must be backed up separately. No schedule |
| Browser | Records on screen | Signed-in staff | Data left on shared computers | No API responses cached; token cleared on sign-out or tab close | Manual review of `apps/web/public/sw.js` | No protection against a compromised workstation |
| Dependencies | n/a | n/a | Known vulnerabilities | Lock file | `npm audit`, December 2026: 7 advisories (2 critical, 2 high, 3 moderate). Without development packages: 1 high (`zod`) | Not yet upgraded |

## Before any real deployment

1. Stop seeding demo accounts and add real account management.
2. Serve only over TLS, including between hospitals.
3. Encrypt the database or the disk.
4. Limit access to patients in the user's care.
5. Replace the shared peer token with per-peer credentials.
6. Upgrade the flagged dependencies.
7. Obtain legal review under Law 18-07.
