import React, { useState, useEffect } from 'react'
import ReactDOM from 'react-dom/client'
import './index.css'
import { io, Socket } from 'socket.io-client'

const API_BASE = '/api'
const SOCKET_URL = '/'

interface Agent {
  id: number
  walletAddress: string
  proxy?: string
  status: string
  // tambah field monitoring: misal health, position, dll. dari Molty API
  health?: number
  position?: string
}

function App() {
  const [agents, setAgents] = useState<Agent[]>([])
  const [proxyList, setProxyList] = useState('')
  const [bulkCount, setBulkCount] = useState(5)
  const [socket, setSocket] = useState<Socket | null>(null)

  useEffect(() => {
    const newSocket = io(SOCKET_URL, { path: '/socket.io' })
    setSocket(newSocket)

    newSocket.on('agent-update', (updatedAgent: Agent) => {
      setAgents(prev => prev.map(a => a.id === updatedAgent.id ? { ...a, ...updatedAgent } : a))
    })

    fetchAgents()

    return () => { newSocket.disconnect() }
  }, [])

  const fetchAgents = async () => {
    const res = await fetch(`${API_BASE}/agents`)
    const data = await res.json()
    setAgents(data)
  }

  const createBulk = async () => {
    const res = await fetch(`${API_BASE}/bulk-create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: bulkCount })
    })
    if (res.ok) {
      alert('Bulk create selesai!')
      fetchAgents()
    } else {
      alert('Error')
    }
  }

  const importProxies = async () => {
    const proxies = proxyList.split('\n').map(p => p.trim()).filter(p => p)
    const res = await fetch(`${API_BASE}/import-proxies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proxies })
    })
    if (res.ok) {
      alert('Proxies diimport!')
      setProxyList('')
    }
  }

  const assignProxies = async () => {
    const res = await fetch(`${API_BASE}/assign-proxies`, { method: 'POST' })
    if (res.ok) {
      alert('Proxies di-assign per 5 agents!')
      fetchAgents()
    }
  }

  const startMonitoring = async () => {
    const res = await fetch(`${API_BASE}/start-monitoring`, { method: 'POST' })
    if (res.ok) {
      alert('Monitoring dimulai!')
    }
  }

  return (
    <div className="container mx-auto p-4 md:p-8 max-w-6xl">
      <h1 className="text-3xl font-bold mb-6 text-center">Molty Royale Agent Dashboard + Proxy + Real-Time Monitoring</h1>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="text-xl font-semibold mb-4">Bulk Create Agents</h2>
          <input
            type="number"
            value={bulkCount}
            onChange={e => setBulkCount(Number(e.target.value))}
            className="border p-2 rounded w-full mb-4"
            min="1"
            max="50"
          />
          <button
            onClick={createBulk}
            className="bg-blue-600 text-white px-6 py-3 rounded hover:bg-blue-700 w-full"
          >
            Create {bulkCount} Agents
          </button>
        </div>

        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="text-xl font-semibold mb-4">Import & Assign Proxies</h2>
          <textarea
            value={proxyList}
            onChange={e => setProxyList(e.target.value)}
            placeholder="Paste proxies satu per baris&#10;Contoh: http://user:pass@ip:port"
            className="border p-2 rounded w-full h-32 mb-4"
          />
          <div className="flex flex-col sm:flex-row gap-4">
            <button onClick={importProxies} className="bg-green-600 text-white px-6 py-3 rounded hover:bg-green-700 flex-1">
              Import Proxies
            </button>
            <button onClick={assignProxies} className="bg-purple-600 text-white px-6 py-3 rounded hover:bg-purple-700 flex-1">
              Assign per 5 Agents
            </button>
          </div>
        </div>

        <div className="bg-white p-6 rounded-lg shadow">
          <h2 className="text-xl font-semibold mb-4">Real-Time Monitoring</h2>
          <button onClick={startMonitoring} className="bg-red-600 text-white px-6 py-3 rounded hover:bg-red-700 w-full">
            Start Monitoring
          </button>
          <p className="text-sm text-gray-600 mt-2">Update setiap 30 detik via WebSocket</p>
        </div>
      </div>

      <div className="bg-white p-6 rounded-lg shadow">
        <h2 className="text-xl font-semibold mb-4">List Agents (Real-Time Update)</h2>
        <div className="overflow-x-auto">
          <table className="min-w-full table-auto">
            <thead>
              <tr className="bg-gray-100">
                <th className="px-4 py-2">ID</th>
                <th className="px-4 py-2">Wallet</th>
                <th className="px-4 py-2">Proxy</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Health</th>
                <th className="px-4 py-2">Position</th>
              </tr>
            </thead>
            <tbody>
              {agents.map(agent => (
                <tr key={agent.id} className="border-t hover:bg-gray-50">
                  <td className="px-4 py-2">{agent.id}</td>
                  <td className="px-4 py-2 font-mono text-sm">{agent.walletAddress.slice(0,6)}...{agent.walletAddress.slice(-4)}</td>
                  <td className="px-4 py-2 text-sm">{agent.proxy || '-'}</td>
                  <td className="px-4 py-2">{agent.status}</td>
                  <td className="px-4 py-2">{agent.health ?? '-'}</td>
                  <td className="px-4 py-2">{agent.position ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)