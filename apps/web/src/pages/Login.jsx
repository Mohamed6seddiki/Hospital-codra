import React, { useState } from 'react'
import { useApp } from '../lib/store.jsx'
import { Button, Callout, Field, Input } from '../components/ui.jsx'

export default function Login() {
  const { login, notice } = useApp()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      await login(username.trim(), password)
    } catch (x) {
      setErr(x.status === 401 ? 'Username or password is wrong. After 5 tries this account locks for 10 minutes.' : x.message)
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-porcelain">
      <form onSubmit={submit} className="bg-paper rounded-card border border-mist p-6 w-full max-w-md">
        <div className="edge edge-final mb-5">
          <h1 className="text-[32px] leading-[38px] font-extrabold">Sijil</h1>
          <p className="text-slate-soft">Hospital records that stay true when the network doesn't.</p>
        </div>
        {notice && <div className="mb-4"><Callout tone="hold">{notice}</Callout></div>}
        <div className="space-y-4">
          <Field label="Username"><Input autoFocus required autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
          <Field label="Password"><Input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        </div>
        {err && <p role="alert" className="text-alarm font-medium mt-4">{err}</p>}
        <Button type="submit" className="w-full mt-4" busy={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        <p className="text-sm text-slate-soft mt-5">Sign-in is checked by this hospital's own server. It works without internet.</p>
        {import.meta.env.DEV && (
          <p className="text-sm text-slate-soft mt-2">
            Development accounts: <span className="font-mono">doctor1, clerk1, triage1, labtech1, labtech2, pharma1, radio1, surgery1, admin1</span>. Password <span className="font-mono">Demo#2026</span>.
          </p>
        )}
      </form>
    </main>
  )
}
