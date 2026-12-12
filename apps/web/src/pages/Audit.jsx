import React, { useState } from 'react'
import { useQuery, ROLE_LABEL } from '../lib/store.jsx'
import { Button, Callout, Input, Loaded, PageHeader, Table } from '../components/ui.jsx'
import { fmtDateTime } from '../lib/util.js'

const describe = (e) => {
  const p = e.payload
  if (e.type === 'ModuleToggled') return `${p.enabled ? 'Switched on' : 'Switched off'} ${p.module}`
  if (e.type === 'BreakGlass') return `Emergency access: ${p.reason}`
  return `${p.action} ${String(p.resource).replace(/_/g, ' ')}`
}

export default function Audit() {
  // Reading the log is itself logged, so it refreshes only when asked.
  const q = useQuery('/admin/audit?limit=300', { every: 0 })
  const health = useQuery('/system/health', { every: 30000 })
  const [filter, setFilter] = useState('')
  const term = filter.trim().toLowerCase()
  const chain = health.data?.chain_status

  return (
    <>
      <PageHeader title="Audit" sub="Who did what, newest first. Entries are append-only and signed." action={<Button variant="secondary" onClick={q.reload}>Refresh</Button>} />
      {chain && (
        <div className="mb-4">
          {chain.local_verified && chain.share_verified
            ? <Callout tone="ok">Log verified: no gaps and no edited entries.</Callout>
            : <Callout tone="alarm">The log failed verification. This hospital server is read-only until it is investigated.</Callout>}
        </div>
      )}
      <div className="max-w-sm mb-3"><Input type="search" aria-label="Filter the log" placeholder="Filter by person, action or result" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
      <Loaded q={q}>
        {({ entries }) => (
          <Table label="Audit log" head={['When', 'Who', 'What', 'Result']} empty="Nothing matches.">
            {entries
              .filter((e) => !term || `${e.author} ${e.role} ${describe(e)} ${e.payload.decision ?? ''}`.toLowerCase().includes(term))
              .map((e) => (
                <tr key={e.entryId} className={e.type === 'BreakGlass' ? 'font-bold' : ''}>
                  <td className="whitespace-nowrap">{fmtDateTime(e.createdAt)}</td>
                  <td>{e.author ?? 'Unknown'}<div className="text-sm text-slate-soft">{ROLE_LABEL[e.role] ?? e.role}</div></td>
                  <td>{describe(e)}</td>
                  <td className={e.payload.decision === 'DENY' ? 'text-alarm font-bold' : ''}>{e.payload.decision === 'DENY' ? 'Denied' : 'Allowed'}</td>
                </tr>
              ))}
          </Table>
        )}
      </Loaded>
    </>
  )
}
