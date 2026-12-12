// Screen behaviour against a stubbed server: states that are hard to provoke for real.
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashRouter } from 'react-router-dom'
import App from '../src/App.jsx'
import { AppProvider } from '../src/lib/store.jsx'
import { plainMessage, setToken } from '../src/lib/api.js'
import { ago } from '../src/lib/util.js'

const ME = {
  user_id: 'u1', username: 'pharma1', name: 'Karim M.', role: 'pharmacist', department: 'pharmacy',
  permissions: ['medication_request:read'], org: { id: 'a', name: 'Hospital A' },
}
const NETWORK = { org: ME.org, isolated: false, lab_enabled: true, queued: 0, peers: [], outbox: [], conflicts: [] }

function serve(routes) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const path = String(url).replace(/^.*\/api\/v1/, '').split('?')[0]
    const [status, body] = routes[path] ?? [404, { error: 'NOT_FOUND: route' }]
    return new Response(JSON.stringify(body), { status })
  }))
}
const open = (hash = '#/') => {
  window.location.hash = hash
  return render(<AppProvider><HashRouter><App /></HashRouter></AppProvider>)
}

beforeEach(() => setToken('a-token'))
afterEach(() => { cleanup(); setToken(null); vi.unstubAllGlobals() })

describe('helpers', () => {
  it('turns server codes into sentences', () => {
    expect(plainMessage('BED_NOT_FREE: bed C1 is occupied')).toBe('Bed C1 is occupied')
    expect(plainMessage('forbidden')).toBe('Forbidden')
  })
  it('describes age', () => {
    const now = Date.parse('2026-01-02T12:00:00Z')
    expect(ago('2026-01-02T11:59:50Z', now)).toBe('just now')
    expect(ago('2026-01-02T09:00:00Z', now)).toBe('3 h')
  })
})

describe('shell', () => {
  it('shows the empty work queue and only the areas the role may open', async () => {
    serve({ '/me': [200, ME], '/network': [200, NETWORK], '/queue': [200, { items: [] }] })
    open()
    expect(await screen.findByText(/Nothing waiting for you/)).toBeTruthy()
    const areas = screen.getByRole('navigation', { name: 'Work areas' }).textContent
    expect(areas).toContain('Pharmacy')
    expect(areas).not.toContain('Audit')
  })

  it('refuses a screen the role may not open', async () => {
    serve({ '/me': [200, ME], '/network': [200, NETWORK] })
    open('#/audit')
    expect(await screen.findByText(/You don't have access to this/)).toBeTruthy()
  })

  it('returns to sign-in when the session has ended', async () => {
    serve({ '/me': [200, ME], '/network': [200, NETWORK], '/queue': [401, { error: 'authentication required' }] })
    open()
    expect(await screen.findByText(/Your session ended/)).toBeTruthy()
    expect(sessionStorage.length).toBe(0)
  })

  it('says so when the hospital server does not answer', async () => {
    setToken(null)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('connect refused') }))
    open()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Username'), 'doctor1')
    await user.type(screen.getByLabelText('Password'), 'x')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/not answering/)
  })
})
