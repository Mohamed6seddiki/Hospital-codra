import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useHospital, BACKEND_ACCOUNTS, BACKEND_PASSWORD } from '../lib/store.jsx'
import { USERS } from '../lib/perms.js'
import { Button, Field, Input, Select } from '../components/ui.jsx'

export default function Login() {
  const { a, s } = useHospital()
  const nav = useNavigate()
  const [mode, setMode] = useState('mock') // 'mock' | 'backend'
  const [id, setId] = useState('u-doc')
  const [username, setUsername] = useState('doctor1')
  const [pw, setPw] = useState('demo')
  const [otp, setOtp] = useState('')
  const [tries, setTries] = useState(0)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const needsOtp = id === 'u-admin'
  const site = s.hospitals.find((h) => h.id === s.siteId)
  const submit = async (e) => {
    e.preventDefault()
    if (mode === 'backend') {
      setBusy(true)
      setErr('')
      try {
        await a.loginBackend(username, pw)
        nav('/')
      } catch (ex) {
        setErr(ex.status === 401 ? 'Invalid username or password.' : ex.message + ' (Is the backend running on :3000?)')
      } finally {
        setBusy(false)
      }
      return
    }
    if (tries >= 5) { setErr('This account is locked for 10 minutes.'); return }
    if (pw !== 'demo' || (needsOtp && otp !== '123456')) {
      const n = tries + 1
      setTries(n)
      setErr(n >= 5 ? 'This account is locked for 10 minutes.' : 'Username or password is wrong. After 5 tries this account locks for 10 minutes.')
      return
    }
    a.login(id)
    nav('/')
  }
  const tab = (m, label) => (
    <button type="button" onClick={() => { setMode(m); setErr('') }} aria-pressed={mode === m}
      className={`flex-1 rounded-field px-3 py-2 text-sm font-bold ${mode === m ? 'bg-sea text-white' : 'bg-mist text-slate'}`}>
      {label}
    </button>
  )
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-porcelain">
      <form onSubmit={submit} className="bg-paper rounded-card border border-mist p-6 w-full max-w-md text-center sm:text-left">
        <div className="edge edge-final mb-5">
          <h1 className="text-[32px] leading-[38px] font-extrabold">Sijil</h1>
          <p className="text-slate-soft">Hospital records that stay true when the network doesn't.</p>
        </div>
        <div className="flex gap-2 mb-4">
          {tab('mock', 'Demo (offline mock)')}
          {tab('backend', 'Hospital node (API)')}
        </div>
        {mode === 'mock' ? (
          <div className="space-y-4 text-left">
            <Field label="Username">
              <Select value={id} onChange={(e) => setId(e.target.value)}>
                {USERS.map((u) => <option key={u.id} value={u.id}>{u.name}, {u.roleLabel}</option>)}
              </Select>
            </Field>
            <Field label="Password" hint="Demo accounts use the password: demo">
              <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
            </Field>
            {needsOtp && (
              <Field label="One-time code" hint="This account has a second step. Demo code: 123456">
                <Input inputMode="numeric" value={otp} onChange={(e) => setOtp(e.target.value)} />
              </Field>
            )}
          </div>
        ) : (
          <div className="space-y-4 text-left">
            <Field label="Account">
              <Select value={username} onChange={(e) => setUsername(e.target.value)}>
                {BACKEND_ACCOUNTS.map((u) => <option key={u.username} value={u.username}>{u.username} — {u.label}</option>)}
              </Select>
            </Field>
            <Field label="Password" hint={`Seeded demo password: ${BACKEND_PASSWORD}`}>
              <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
            </Field>
          </div>
        )}
        {err && <p role="alert" className="text-alarm font-medium mt-4">{err}</p>}
        <Button type="submit" className="w-full mt-4" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        <p className="text-sm text-slate-soft mt-5">
          {mode === 'mock'
            ? <>Signed in to {site.name}. Works without internet.</>
            : <>Sign in to the hospital node. The API must be running (npm run dev in apps/node, or docker compose up).</>}
        </p>
      </form>
    </div>
  )
}
