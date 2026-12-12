import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '../lib/store.jsx'
import { Button, Loaded, PageHeader, Select, StateChip, Table } from '../components/ui.jsx'
import { ago } from '../lib/util.js'

export default function Queue() {
  const nav = useNavigate()
  const q = useQuery('/queue', { every: 5000 })
  const [filter, setFilter] = useState('mine')

  return (
    <>
      <PageHeader
        title="Work queue"
        sub="What needs a person now, most urgent first."
        action={
          <div className="w-56">
            <Select aria-label="Filter the queue" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="mine">Waiting on me</option>
              <option value="all">Everything I can see</option>
            </Select>
          </div>
        }
      />
      <Loaded q={q}>
        {({ items }) => (
          <Table label="Work queue" head={['Item', 'Waiting on', 'Age', 'State', '']}
            empty={filter === 'mine' && items.length ? 'Nothing is waiting on you. Switch to "Everything I can see" for the rest.' : 'Nothing waiting for you. New requests appear here.'}>
            {items.filter((i) => filter === 'all' || i.mine).map((i) => (
              <tr key={i.id}>
                <td className="font-medium">{i.urgency === 0 && <span className="text-alarm font-bold">Urgent. </span>}{i.title}</td>
                <td>{i.owner}</td>
                <td className="whitespace-nowrap">{ago(i.at)}</td>
                <td><StateChip state={i.state} detail={i.detail} /></td>
                <td><Button variant="secondary" onClick={() => nav(i.to)}>{i.action}</Button></td>
              </tr>
            ))}
          </Table>
        )}
      </Loaded>
    </>
  )
}
