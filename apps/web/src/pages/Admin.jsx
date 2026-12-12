import React, { useRef } from 'react'
import { useHospital } from '../lib/store.jsx'
import { USERS, PERMS } from '../lib/perms.js'
import { Button, Callout, Card, PageHeader } from '../components/ui.jsx'
import { fmtDateTime } from '../lib/util.js'

export default function Admin() {
  const { s, a } = useHospital()
  const file = useRef(null)
  const onFile = (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    f.text().then((t) => { try { const j = JSON.parse(t); if (j.version !== 1) throw new Error(); a.restore(j); a.toast('Restored from backup') } catch { a.toast('That file is not a valid backup') } })
    e.target.value = ''
  }
  return (
    <>
      <PageHeader title="Admin" sub="Accounts, roles, backups and recovery for this hospital." />
      <div className="grid xl:grid-cols-2 gap-5">
        <Card className="!p-0 overflow-x-auto xl:col-span-2">
          <h2 className="font-bold p-4 pb-2">Accounts and what each role can open</h2>
          <table className="tbl">
            <thead><tr><th>Name</th><th>Role</th><th>Second step</th><th>Can open</th></tr></thead>
            <tbody>{USERS.map((u) => <tr key={u.id}><td>{u.name}</td><td>{u.roleLabel}</td><td>{u.role === 'admin' ? 'On' : 'Off'}</td><td className="text-[14px]">{PERMS[u.role].join(', ')}</td></tr>)}</tbody>
          </table>
          <p className="text-sm text-slate-soft p-4 pt-2">The hospital admin keeps the system running but cannot read patient files. Access is limited by role and logged.</p>
        </Card>
        <Card>
          <h2 className="font-bold text-lg mb-2">Backup and restore</h2>
          <p className="mb-3">Last backup: {s.lastBackupAt ? fmtDateTime(s.lastBackupAt) : 'none yet'}. Store backups on an encrypted drive kept off site.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { a.backup(); a.toast('Backup downloaded') }}>Create backup</Button>
            <Button variant="secondary" onClick={() => file.current?.click()}>Restore from file</Button>
            <input ref={file} type="file" accept="application/json" className="hidden" onChange={onFile} aria-label="Backup file" />
          </div>
          <div className="mt-3"><Callout tone="hold">Restoring replaces all data on this instance. Peers will bring it up to date after.</Callout></div>
        </Card>
        <Card>
          <h2 className="font-bold text-lg mb-2">Troubleshooting</h2>
          <ul className="list-disc pl-5 space-y-1 text-[15px]">
            <li>Node bar says peers are unreachable: check the hospital network cable and switch, then open Network.</li>
            <li>Items stay "Waiting for peers": open Sync to see attempts. They send by themselves when enough hospitals are reachable.</li>
            <li>Audit shows a gap: stop and call the security officer. Do not restore over it.</li>
            <li>Screen is slow: close other browser tabs. Target is 4 GB of memory.</li>
          </ul>
        </Card>
      </div>
    </>
  )
}
