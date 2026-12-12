import React, { useState } from 'react'
import { useApp, useAction, useQuery, ROLE_LABEL } from '../lib/store.jsx'
import { post } from '../lib/api.js'
import { Button, Card, Field, Input, Loaded, PageHeader, Table } from '../components/ui.jsx'

export default function Admin() {
  const { network, refreshNetwork, can } = useApp()
  const users = useQuery('/users', { every: 0 })
  const [passphrase, setPassphrase] = useState('')
  const [saved, setSaved] = useState('')
  const [run, busy] = useAction()
  const toggle = (name, enabled, done) => run(() => post(`/admin/modules/${name}/toggle`, { enabled }), { done, then: refreshNetwork })

  return (
    <>
      <PageHeader title="Admin" sub="Accounts, backups and outage drills." />
      <div className="grid lg:grid-cols-2 gap-5 mb-5 items-start">
        {network && can('local_audit_break_glass:toggle') && (
          <Card>
            <h2 className="font-bold text-lg mb-1">Outage drill</h2>
            <p className="text-slate-soft mb-3">These switches really stop delivery and lab release on this server. Every change is logged.</p>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>Outside network: <strong>{network.isolated ? 'cut' : 'connected'}</strong></span>
              <Button variant={network.isolated ? 'primary' : 'secondary'} busy={busy} onClick={() => toggle('network', network.isolated, network.isolated ? 'Network restored' : 'Network cut')}>{network.isolated ? 'Restore network' : 'Cut network'}</Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2 border-t border-mist">
              <span>Lab service: <strong>{network.lab_enabled ? 'running' : 'stopped'}</strong></span>
              <Button variant={network.lab_enabled ? 'secondary' : 'primary'} busy={busy} onClick={() => toggle('lab', !network.lab_enabled, network.lab_enabled ? 'Lab service stopped' : 'Lab service restored')}>{network.lab_enabled ? 'Stop lab service' : 'Restore lab service'}</Button>
            </div>
          </Card>
        )}
        <Card>
          <h2 className="font-bold text-lg mb-1">Encrypted backup</h2>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => post('/admin/backup', { passphrase }), { done: 'Backup created on the server', then: (r) => { setPassphrase(''); setSaved(r.path ?? r.backupPath ?? r.file ?? '') } }) }}>
            <Field label="Passphrase" hint="At least 8 characters. Without it the backup cannot be restored."><Input required minLength={8} type="password" autoComplete="new-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} /></Field>
            <Button type="submit" busy={busy}>Back up now</Button>
            {saved && <p className="text-sm font-mono break-all">{saved}</p>}
          </form>
        </Card>
      </div>
      <h2 className="font-bold text-lg mb-2">Accounts</h2>
      <Loaded q={users}>
        {(d) => (
          <Table label="Accounts" head={['Name', 'Username', 'Role', 'Department']}>
            {d.users.map((u) => <tr key={u.username}><td>{u.name}</td><td className="font-mono text-sm">{u.username}</td><td>{ROLE_LABEL[u.role] ?? u.role}</td><td>{u.department?.replace(/_/g, ' ')}</td></tr>)}
          </Table>
        )}
      </Loaded>
    </>
  )
}
