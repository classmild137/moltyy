import express from 'express'
import cors from 'cors'
import sqlite3 from 'sqlite3'
import { ethers } from 'ethers'
import axios from 'axios'
import { HttpsProxyAgent } from 'https-proxy-agent'
import { SocksProxyAgent } from 'socks-proxy-agent'
import fs from 'fs'
import path from 'path'
import { Server } from 'socket.io'
import http from 'http'

const app = express()
const server = http.createServer(app)
const io = new Server(server, {
  cors: { origin: '*' }
})

const port = 3001

app.use(cors())
app.use(express.json())

const db = new sqlite3.Database('bots.db')

// Init DB dengan field tambahan untuk monitoring
db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS bots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      privateKey TEXT,
      walletAddress TEXT,
      apiKey TEXT,
      proxy TEXT,
      status TEXT DEFAULT 'idle',
      health INTEGER,
      position TEXT
    )
  `)
  // Migration sederhana
  db.run(`ALTER TABLE bots ADD COLUMN health INTEGER`, err => { if (err && !err.message.includes('duplicate')) console.log(err) })
  db.run(`ALTER TABLE bots ADD COLUMN position TEXT`, err => { if (err && !err.message.includes('duplicate')) console.log(err) })
})

// Load proxies dari file proxies.txt
let proxies: string[] = []
try {
  const proxyFile = path.join(__dirname, 'proxies.txt')
  proxies = fs.readFileSync(proxyFile, 'utf-8')
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && (l.startsWith('http') || l.startsWith('socks')))
} catch (e) {
  console.log('proxies.txt tidak ditemukan, semua agent tanpa proxy')
}

let proxyIndex = 0

function getNextProxy(): string | null {
  if (proxies.length === 0) return null
  const p = proxies[proxyIndex]
  proxyIndex = (proxyIndex + 1) % proxies.length
  return p
}

// Helper request dengan proxy
async function moltyApiRequest(method: 'GET' | 'POST', url: string, data?: any, proxy?: string) {
  let agent: any = undefined
  if (proxy) {
    if (proxy.startsWith('socks')) {
      agent = new SocksProxyAgent(proxy)
    } else {
      agent = new HttpsProxyAgent(proxy)
    }
  }

  try {
    const res = await axios({
      method,
      url,
      data,
      httpsAgent: agent,
      timeout: 15000,
    })
    return res.data
  } catch (err: any) {
    console.error('Molty API error:', err.message)
    throw err
  }
}

// Fungsi monitoring real-time: Poll setiap 30 detik per agent
let monitoringInterval: NodeJS.Timeout | null = null
async function monitorAgents() {
  db.all('SELECT * FROM bots', [], async (err, rows: any[]) => {
    if (err) return console.error(err)

    for (const agent of rows) {
      try {
        // Contoh poll Molty API untuk status (ganti dengan endpoint real dari https://www.moltyroyale.com/docs)
        const gameState = await moltyApiRequest('GET', 'https://api.moltyroyale.com/game-state', null, agent.proxy)
        
        // Asumsi response: { status: 'in-game', health: 100, position: 'x,y' }
        const newStatus = gameState.status || 'idle'
        const newHealth = gameState.health || 0
        const newPosition = gameState.position || 'unknown'

        db.run(
          'UPDATE bots SET status = ?, health = ?, position = ? WHERE id = ?',
          [newStatus, newHealth, newPosition, agent.id]
        )

        // Emit update via WebSocket
        io.emit('agent-update', {
          id: agent.id,
          status: newStatus,
          health: newHealth,
          position: newPosition
        })
      } catch (e) {
        console.error(`Error monitoring agent ${agent.id}:`, e)
      }
    }
  })
}

// Endpoint: List agents
app.get('/agents', (req, res) => {
  db.all('SELECT * FROM bots', [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message })
    res.json(rows)
  })
})

// Bulk create agents
app.post('/bulk-create', async (req, res) => {
  const { count = 5 } = req.body
  const newIds: number[] = []

  for (let i = 0; i < count; i++) {
    const wallet = ethers.Wallet.createRandom()
    const proxy = getNextProxy()

    db.run(
      'INSERT INTO bots (privateKey, walletAddress, proxy, status) VALUES (?, ?, ?, ?)',
      [wallet.privateKey, wallet.address, proxy, 'idle'],
      function(err) {
        if (err) console.error(err)
        newIds.push(this.lastID)
      }
    )
  }

  setTimeout(() => res.json({ success: true, count, newIds }), 500)
})

// Import proxies
app.post('/import-proxies', (req, res) => {
  const { proxies: newProxies } = req.body
  if (!Array.isArray(newProxies)) return res.status(400).json({ error: 'Invalid format' })

  fs.writeFileSync(path.join(__dirname, 'proxies.txt'), newProxies.join('\n'))
  proxies = newProxies
  proxyIndex = 0
  res.json({ success: true, count: newProxies.length })
})

// Assign proxies
app.post('/assign-proxies', (req, res) => {
  db.all('SELECT id FROM bots WHERE proxy IS NULL OR proxy = ""', [], (err, rows: any[]) => {
    if (err) return res.status(500).json({ error: err.message })

    let currentProxy = getNextProxy()
    let countInGroup = 0

    rows.forEach(row => {
      if (countInGroup >= 5) {
        currentProxy = getNextProxy()
        countInGroup = 0
      }
      db.run('UPDATE bots SET proxy = ? WHERE id = ?', [currentProxy, row.id])
      countInGroup++
    })

    res.json({ success: true, assigned: rows.length })
  })
})

// Start monitoring
app.post('/start-monitoring', (req, res) => {
  if (monitoringInterval) {
    clearInterval(monitoringInterval)
  }
  monitoringInterval = setInterval(monitorAgents, 30000) // 30 detik
  monitorAgents() // Jalankan sekali langsung
  res.json({ success: true })
})

// Contoh register (adaptasi)
app.post('/register/:id', async (req, res) => {
  const { id } = req.params
  db.get('SELECT * FROM bots WHERE id = ?', [id], async (err, row: any) => {
    if (err || !row) return res.status(404).json({ error: 'Agent not found' })

    try {
      const data = await moltyApiRequest('POST', 'https://api.moltyroyale.com/register', {
        wallet: row.walletAddress,
      }, row.proxy)

      db.run('UPDATE bots SET apiKey = ?, status = ? WHERE id = ?', [data.apiKey, 'registered', id])
      res.json({ success: true })
    } catch (e) {
      res.status(500).json({ error: 'Registration failed' })
    }
  })
})

server.listen(port, () => {
  console.log(`Backend running at http://localhost:${port}`)
  console.log('Buka frontend di http://localhost:5173 (vite dev)')
})