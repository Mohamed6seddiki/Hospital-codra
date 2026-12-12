// Regression tests for screen defects found in code review.
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HashRouter } from 'react-router-dom'
import App from '../src/App.jsx'
import { AppProvider } from '../src/lib/store.jsx'
import { ACTIVE_KEY, LOCK_KEY, setToken } from '../src/lib/api.js'

const ME = {
  user_id: 'u1', username: 'clerk1', name: 'Nadia S.', role: 'admission_clerk', department: 'admissions',
  permissions: ['admission_encounter_bed:read', 'admission_encounter_bed:propose', 'patient_demographics:read'],
  org: { id: 'a', name: 'Hospital A' },
}
const ROUTES = {
  '/me': ME,
  '/network': { org: ME.org, isolated: false, lab_enabled: true, queued: 0, peers: [], outbox: [], conflicts: [] },
  '/queue': { items: [] },
  '/beds/board': {
    wards: [{ ward_id: 'w1', name: 'Medicine' }],
    beds: [{ bed_id: 'M1', ward_id: 'w1', status: 'reserved' }, { bed_id: 'M2', ward_id: 'w1', status: 'cleaning' }],
  },
  '/staff': { physicians: [] },
  '/patients/options': { patients: [], more: false },
}
const open = (hash = '#/') => {
  window.location.hash = hash
  return render(<AppProvider><HashRouter><App /></HashRouter></AppProvider>)
}

beforeEach(() => {
  setToken('a-token')
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const path = String(url).replace(/^.*\/api\/v1/, '').split('?')[0]
    return new Response(JSON.stringify(ROUTES[path] ?? {}), { status: 200 })
  }))
})
afterEach(() => { cleanup(); setToken(null); vi.unstubAllGlobals() })

describe('idle lock', () => {
  it('is still there after the page is reloaded', async () => {
    sessionStorage.setItem(LOCK_KEY, '1')
    open()
    expect(await screen.findByRole('dialog', { name: 'Session locked' })).toBeTruthy()
  })

  it('locks on load when the tab has been idle too long', async () => {
    sessionStorage.setItem(ACTIVE_KEY, String(Date.now() - 6 * 60 * 1000))
    open()
    expect(await screen.findByRole('dialog', { name: 'Session locked' })).toBeTruthy()
  })

  it('stays open for a tab in use', async () => {
    open()
    expect(await screen.findByText(/Nothing waiting for you/)).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Session locked' })).toBeNull()
  })
})

describe('admission', () => {
  it('offers reserved beds, labelled, but not beds being cleaned', async () => {
    open('#/admission')
    const user = userEvent.setup()
    await screen.findByRole('option', { name: 'Medicine' })
    await user.selectOptions(screen.getByLabelText('Ward'), 'w1')
    expect(screen.getByRole('option', { name: 'M1 (reserved)' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'M2' })).toBeNull()
  })
})
