// The real screens driving two real hospital servers (apps/node) on temporary databases.
import React from 'react'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashRouter } from 'react-router-dom'

const nodeApp = resolve(process.cwd(), '../node')
const dir = mkdtempSync(join(tmpdir(), 'sijil-ui-'))
const children = []
const WAIT = { timeout: 20000 }
let App, AppProvider, setToken, urlA, urlB

const freePort = () => new Promise((done) => {
  const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => done(port)) })
})

async function until(check, ms = 30000) {
  const end = Date.now() + ms
  for (;;) {
    try { const v = await check(); if (v) return v } catch {}
    if (Date.now() > end) throw new Error('timed out waiting for the server')
    await new Promise((r) => setTimeout(r, 250))
  }
}

async function request(base, path, { token, body } = {}) {
  const res = await fetch(`${base}/api/v1${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return res.json()
}
const tokenFor = async (base, username) => (await request(base, '/auth/login', { body: { username, password: 'Demo#2026' } })).token

beforeAll(async () => {
  const [portA, portB] = [await freePort(), await freePort()]
  urlA = `http://127.0.0.1:${portA}`
  urlB = `http://127.0.0.1:${portB}`
  const env = (id, name, port, peer) => ({
    ...process.env, NODE_ENV: 'test', ORG_ID: id, ORG_NAME: name, PORT: String(port), PEERS: peer,
    PEER_TOKEN: 'ui-test-token', SYNC_INTERVAL_MS: '300',
    DB_PATH: join(dir, `${id}.db`), KEYS_DIR: join(dir, `${id}-keys`), BACKUP_DIR: join(dir, 'backups'),
  })
  const a = env('org-hospital-a', 'Hospital A', portA, `org-hospital-b=${urlB}`)
  const b = env('org-hospital-b', 'Hospital B', portB, `org-hospital-a=${urlA}`)
  const seeded = spawnSync(process.execPath, ['--import', 'tsx', 'src/seed/demo-data.ts'], { cwd: nodeApp, env: a, encoding: 'utf8' })
  if (seeded.status !== 0) throw new Error(seeded.stderr)
  for (const e of [a, b]) children.push(spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: nodeApp, env: e, stdio: 'ignore' }))
  await until(() => tokenFor(urlA, 'doctor1'))
  await until(() => tokenFor(urlB, 'clerk1'))

  vi.stubEnv('VITE_API_BASE', urlA)
  App = (await import('../src/App.jsx')).default
  ;({ AppProvider } = await import('../src/lib/store.jsx'))
  ;({ setToken } = await import('../src/lib/api.js'))
}, 90000)

afterEach(() => { cleanup(); setToken(null) })

afterAll(async () => {
  await Promise.all(children.map((c) => new Promise((done) => { c.once('exit', done); c.kill() })))
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  vi.unstubAllEnvs()
})

async function signIn(username, hash = '#/', password = 'Demo#2026') {
  window.location.hash = hash
  render(<AppProvider><HashRouter><App /></HashRouter></AppProvider>)
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Username'), username)
  await user.type(screen.getByLabelText('Password'), password)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  return user
}

describe('screens connected to the hospital server', () => {
  it('rejects a wrong password with the server answer', async () => {
    await signIn('doctor1', '#/', 'wrong')
    expect((await screen.findByRole('alert', {}, WAIT)).textContent).toMatch(/wrong/)
  })

  it('fills the work queue and node bar from the database', async () => {
    const user = await signIn('doctor1')
    await user.selectOptions(await screen.findByLabelText('Filter the queue', {}, WAIT), 'all')
    expect((await screen.findAllByText(/Yasmine Haddad/, {}, WAIT)).length).toBeGreaterThan(0)
    expect(await screen.findByText(/All partner hospitals reachable/, {}, WAIT)).toBeTruthy()
  })

  it('registers a patient that the server then knows about', async () => {
    const user = await signIn('clerk1', '#/admission')
    await user.click(await screen.findByRole('button', { name: 'Register new patient' }, WAIT))
    await user.type(screen.getByLabelText('Full name'), 'Lina Test')
    await user.type(screen.getByLabelText('Date of birth'), '1992-04-05')
    await user.click(screen.getByRole('button', { name: 'Register patient' }))
    expect(await screen.findByText('Patient registered', {}, WAIT)).toBeTruthy()
    const token = await tokenFor(urlA, 'clerk1')
    const { patients } = await request(urlA, '/patients/find?q=Lina%20Test', { token })
    expect(patients).toHaveLength(1)
  })

  it('shows the server refusal when a role opens a forbidden screen', async () => {
    await signIn('pharma1', '#/audit')
    expect(await screen.findByText(/You don't have access to this/, {}, WAIT)).toBeTruthy()
  })

  it('sends a referral from one hospital and the other receives it', async () => {
    const token = await tokenFor(urlA, 'doctor1')
    const { patients } = await request(urlA, '/patients/options', { token })
    const patient = patients.find((p) => p.mrn === 'MRN-1024')

    const user = await signIn('doctor1', `#/referrals?patient=${patient.patient_id}`)
    const hospital = await screen.findByLabelText('Receiving hospital', {}, WAIT)
    await within(hospital).findByRole('option', { name: /Hospital B/ }, WAIT)
    await user.selectOptions(hospital, 'org-hospital-b')
    await user.type(screen.getByLabelText(/Reason and summary/), 'Needs cardiology today')
    await user.click(await screen.findByRole('checkbox', { name: /Result: Troponin/ }, WAIT))
    await user.click(screen.getByRole('button', { name: 'Review and send' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send referral' }))

    // The other hospital really has it...
    const clerkB = await tokenFor(urlB, 'clerk1')
    const received = await until(async () => (await request(urlB, '/referrals', { token: clerkB })).referrals[0])
    expect(received.patient.name).toBe('Yasmine Haddad')
    expect(received.results).toHaveLength(1)
    // ...and this screen reports delivery.
    await waitFor(() => expect(screen.getByText(/Delivered\. Waiting for Hospital B/)).toBeTruthy(), WAIT)
  })
})
