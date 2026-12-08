import './loadEnv.js' // Load backend/.env regardless of process cwd
import express from 'express'
import compression from 'compression'
import cors from 'cors'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import { createServer } from 'http'
import { Server } from 'socket.io'
import passport from './config/passport.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
import authRoutes from './routes/authRoutes.js'
import atozasAuthRoutes from './routes/atozasAuthRoutes.js'
import { mountAtozasSso } from './config/atozasSso.js'
import testRoutes from './routes/testRoutes.js'
import mapRoutes from './routes/mapRoutes.js'
import safeRouteRoutes from './routes/safeRouteRoutes.js'
import openPlaceRoutes from './routes/openPlaceRoutes.js'
import surveyRoutes from './routes/surveyRoutes.js'
import publicRoutes from './routes/publicRoutes.js'
import apiKeyRoutes from './routes/apiKeyRoutes.js'
import { findActiveApiKey, flushApiKeyUsage } from './services/apiKeyService.js'
import { hasScope, originMatches } from './utils/apiKeyCrypto.js'
import vehicleRoutes from './routes/vehicleRoutes.js'
import adminRoutes from './routes/adminRoutes.js'
import notificationRoutes from './routes/notificationRoutes.js'
import userRoutes from './routes/userRoutes.js'
import feedbackRoutes from './routes/feedbackRoutes.js'
import liveLocationRoutes from './routes/liveLocationRoutes.js'
import reminderRoutes from './routes/reminderRoutes.js'
import {
  pauseOwnerLiveSharesOnDisconnect,
  registerLiveLocationSockets,
} from './lib/liveLocationSockets.js'
import { authenticateSocket } from './middleware/socketAuth.js'
import { validateAdminAuthConfigOrExit } from './middleware/adminAuth.js'
import {
  rateLimitMiddleware,
  validateRedisOrExit,
  ensureRedisReady,
} from './middleware/rateLimit.js'
import prisma from './config/database.js'
import { startPlaceApprovalScheduler } from './services/placeApproval.js'
import { seedAdminBootstrapEmails } from './services/adminAllowlistService.js'
import { setIo } from './lib/socketIo.js'

// Admin OTP sessions require JWT_SECRET; ADMIN_SECRET is no longer used for login.
validateAdminAuthConfigOrExit()
// Production requires Redis so rate limiting cannot be silently disabled.
validateRedisOrExit()

const defaultOrigins = [
  process.env.FRONTEND_URL || 'http://localhost:3000',
  process.env.ADMIN_URL || 'http://localhost:5174',
].filter(Boolean)

const corsOrigin =
  process.env.CORS_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean) || defaultOrigins

const app = express()
app.set('trust proxy', 1)
const httpServer = createServer(app)
const io = new Server(httpServer, {
  cors: {
    origin: corsOrigin.length === 1 ? corsOrigin[0] : corsOrigin,
    methods: ['GET', 'POST'],
    credentials: true,
  },
})

// --- Public Map Platform (no auth, embeddable from any origin) ---
// Mounted BEFORE the restrictive app-wide CORS so the public, read-only data
// API can be consumed by external sites, iframes, the SDK, and mobile apps.
// Private routes (admin/users/notifications/payments/auth) remain protected.
app.use('/api/public', publicRoutes)

// JavaScript SDK loader: <script src="https://maps.umnaapp.com/sdk.js"></script>
const sdkFilePath = path.join(__dirname, 'public', 'sdk.js')
app.get('/sdk.js', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=3600')
  res.sendFile(sdkFilePath, (err) => {
    if (err) res.status(404).send('// UMNAAPP Maps SDK not found')
  })
})

// Allow the public map viewer to be embedded in third-party <iframe>s.
// The test/prod host also injects X-Frame-Options: SAMEORIGIN on every response
// (after this app). CSP frame-ancestors overrides that header in browsers, which
// is why /embedded-map can be framed and the bare site root cannot.
function allowAnyFrameAncestor(res) {
  res.removeHeader('X-Frame-Options')
  res.setHeader('Content-Security-Policy', 'frame-ancestors *')
}

app.use((req, res, next) => {
  if (
    req.path === '/embedded-map' ||
    req.path.startsWith('/embedded-map') ||
    req.path === '/map' ||
    req.path.startsWith('/map/')
  ) {
    allowAnyFrameAncestor(res)
    return next()
  }

  // Other apps iframe https://<host>/ (no /embedded-map). That document is
  // blocked by the host's X-Frame-Options. Send the framed root to the map
  // viewer and mark the redirect itself as embeddable.
  if (req.method === 'GET' && req.path === '/' && String(req.get('sec-fetch-dest') || '') === 'iframe') {
    allowAnyFrameAncestor(res)
    const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : ''
    return res.redirect(302, `/embedded-map${qs}`)
  }
  next()
})

// Middleware
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true)
      if (corsOrigin.includes(origin)) return callback(null, true)
      callback(null, false)
    },
    credentials: true,
  })
)
// Gzip (via Accept-Encoding) for JSON, JS, CSS, HTML — skip already-compressed tiles/images.
// Precompressed .br/.gz siblings from the Vite build can also be served by nginx static modules.
app.use(
  compression({
    threshold: 1024,
    filter: (req, res) => {
      if (req.headers['x-no-compression']) return false
      const type = res.getHeader('Content-Type')
      if (typeof type === 'string' && /image\/(png|jpeg|webp|avif|gif)|octet-stream/i.test(type)) {
        return false
      }
      return compression.filter(req, res)
    },
  })
)
app.use(express.json({ limit: '5mb' }))
app.use(express.urlencoded({ extended: true, limit: '5mb' }))
app.use(passport.initialize())

// ATOZAS OIDC client routes must be mounted before the SPA catch-all.
// When ATOZAS_SSO_ENABLED=false these return JSON 404 and existing auth is unchanged.
mountAtozasSso(app)

// Routes
app.use('/api/auth', rateLimitMiddleware('auth', 40, 60), authRoutes)
app.use('/api', atozasAuthRoutes) // Atozas Auth Kit routes (/api/email/send-otp, /api/email/verify-otp, /api/me)
// Dev-only SMTP/debug helpers — never mount in production.
if (process.env.NODE_ENV !== 'production') {
  app.use('/api/test', testRoutes)
} else {
  console.log('🔒 /api/test disabled (NODE_ENV=production)')
}
app.use('/api/map', mapRoutes) // Map services (routing, search, reverse geocoding)
app.use('/api/map', safeRouteRoutes) // Safe Route scoring + community hazard reports
app.use('/api/map', openPlaceRoutes) // Open-data place catalogue for the Place Extractor
app.use('/api/map', surveyRoutes) // Quick Survey: signboard photo → place name + category
app.use('/api/vehicles', vehicleRoutes) // Vehicle management
app.use('/api/admin', adminRoutes) // Database admin (OTP to pre-approved Gmail + httpOnly session)
app.use('/api/notifications', rateLimitMiddleware('notifications', 120, 60), notificationRoutes)
app.use('/api/users', userRoutes) // Public profiles + My Contributions center
app.use('/api/api-keys', rateLimitMiddleware('api-keys', 60, 60), apiKeyRoutes)
app.use('/api/feedback', feedbackRoutes)
app.use('/api/live-location', liveLocationRoutes) // Timed live-location sharing
app.use('/api/reminders', reminderRoutes) // Daily reminder email unsubscribe/resubscribe (public, token-signed)

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'UMNAAPP API is running' })
})

app.get('/api/health/db', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`
    res.json({ status: 'ok', database: 'connected' })
  } catch (err) {
    console.error('Database health check failed:', err)
    res.status(503).json({ status: 'error', database: 'disconnected', error: err.message })
  }
})

// Admin panel at /admin: env, or ../admin/dist (repo), or ./admin/dist (common on server under backend/)
const adminBuildPath = (() => {
  if (process.env.ADMIN_BUILD_PATH) return process.env.ADMIN_BUILD_PATH
  const sibling = path.join(__dirname, '../admin/dist')
  if (fs.existsSync(sibling)) return sibling
  const insideBackend = path.join(__dirname, 'admin/dist')
  if (fs.existsSync(insideBackend)) return insideBackend
  return path.join(__dirname, 'admin-dist')
})()
const adminIndexFile = path.join(adminBuildPath, 'index.html')
console.log(
  `📁 Admin UI: ${adminBuildPath} (exists: ${fs.existsSync(adminBuildPath)}, index.html: ${fs.existsSync(adminIndexFile)})`
)
const staticCacheHeaders = (res, filePath) => {
  const base = path.basename(filePath)
  // HTML, SW, and manifest must revalidate so clients pick up new deploys.
  if (
    base === 'index.html' ||
    base === 'sw.js' ||
    base === 'workbox-window.js' ||
    base.endsWith('.webmanifest') ||
    base === 'manifest.json' ||
    base === 'registerSW.js'
  ) {
    res.setHeader('Cache-Control', 'no-cache')
    return
  }
  // Vite hashed assets under assets/ are content-addressed — cache long-term.
  if (filePath.includes(`${path.sep}assets${path.sep}`) || /\.[a-f0-9]{8,}\./i.test(base)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    return
  }
  res.setHeader('Cache-Control', 'public, max-age=86400')
}

app.use(
  '/admin',
  express.static(adminBuildPath, {
    setHeaders: staticCacheHeaders,
  })
)

// Serve frontend build (production: set FRONTEND_BUILD_PATH)
const buildPath = process.env.FRONTEND_BUILD_PATH || 
  (fs.existsSync(path.join(__dirname, 'build')) ? path.join(__dirname, 'build') :
   fs.existsSync(path.join(__dirname, '../frontend/dist')) ? path.join(__dirname, '../frontend/dist') :
   path.join(__dirname, 'dist'))
const indexFile = path.join(buildPath, 'index.html')
console.log(`📁 Serving frontend from: ${buildPath} (exists: ${fs.existsSync(buildPath)}, index.html: ${fs.existsSync(indexFile)})`)
app.use(
  express.static(buildPath, {
    setHeaders: staticCacheHeaders,
  })
)
// Explicit root + SPA fallback
const serveIndex = (req, res, next) => {
  res.setHeader('Cache-Control', 'no-cache')
  res.sendFile(indexFile, (err) => {
    if (err) {
      console.error('sendFile error:', err.message)
      res.status(500).send('Frontend build not found. Run: cd frontend && npm run build (creates frontend/dist)')
    }
  })
}
const serveAdminIndex = (req, res, next) => {
  if (!fs.existsSync(adminIndexFile)) {
    return res
      .status(503)
      .send('Admin build not found. Run: cd admin && npm run build (creates admin/dist), or set ADMIN_BUILD_PATH.')
  }
  res.setHeader('Cache-Control', 'no-cache')
  res.sendFile(adminIndexFile, (err) => {
    if (err) {
      console.error('sendFile admin error:', err.message)
      res.status(500).send('Failed to serve admin UI')
    }
  })
}
app.get('/', serveIndex)
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next()
  if (req.path.startsWith('/auth')) return next()
  if (req.path === '/admin' || req.path.startsWith('/admin/')) {
    return serveAdminIndex(req, res, next)
  }
  serveIndex(req, res, next)
})

setIo(io)

// Real-time namespace for embedded maps. Requires an API key with Map enabled.
// It only ever receives broadcasts of approved-place changes (no private data).
const publicMapsNsp = io.of('/public-maps')
publicMapsNsp.use(async (socket, next) => {
  try {
    const raw = socket.handshake.auth?.key || socket.handshake.query?.key
    const row = await findActiveApiKey(typeof raw === 'string' ? raw : '')
    if (!hasScope(row, 'map')) {
      return next(new Error('A valid API key with the Map feature is required'))
    }
    // Website restrictions: the embed page reports the site that framed it.
    const parent = socket.handshake.auth?.parent || socket.handshake.headers?.origin || ''
    if (!originMatches(row.allowedOrigins, typeof parent === 'string' ? parent : '')) {
      return next(new Error('This API key is not allowed from this origin'))
    }
    socket.data.apiKeyId = row.id
    return next()
  } catch (error) {
    return next(new Error('API key authentication failed'))
  }
})
publicMapsNsp.on('connection', (socket) => {
  socket.emit('connected', { namespace: '/public-maps' })
  socket.on('ping', () => socket.emit('pong', { timestamp: Date.now() }))
})

// Socket.io connection handling
io.use(authenticateSocket)

io.on('connection', async (socket) => {
  console.log(`User connected: ${socket.userId}`)

  // Join user's personal room
  socket.join(`user:${socket.userId}`)

  // Emit connection status
  socket.emit('connected', {
    message: 'Connected to UMNAAPP',
    userId: socket.userId,
  })

  // Vehicle tracking: Join vehicle room
  socket.on('vehicle:join', async (data) => {
    const { vehicleId } = data || {}
    if (!vehicleId || typeof vehicleId !== 'string') {
      return socket.emit('error', { message: 'Vehicle ID required' })
    }

    // Verify user owns the vehicle
    let vehicle
    try {
      vehicle = await prisma.vehicle.findFirst({
        where: {
          id: vehicleId,
          userId: socket.userId,
        },
      })
    } catch (error) {
      console.error('vehicle:join error:', error?.message || error)
      return socket.emit('error', { message: 'Failed to join vehicle room' })
    }

    if (!vehicle) {
      return socket.emit('error', { message: 'Vehicle not found or access denied' })
    }

    socket.join(`vehicle:${vehicleId}`)
    socket.emit('vehicle:joined', { vehicleId })
    console.log(`User ${socket.userId} joined vehicle room: ${vehicleId}`)
  })

  // Vehicle tracking: Leave vehicle room
  socket.on('vehicle:leave', (data) => {
    const { vehicleId } = data || {}
    if (vehicleId && typeof vehicleId === 'string') {
      socket.leave(`vehicle:${vehicleId}`)
      socket.emit('vehicle:left', { vehicleId })
    }
  })

  // Vehicle location update (from mobile/device)
  socket.on('vehicle:location', async (data) => {
    const { vehicleId, latitude, longitude, accuracy, speed, heading } = data || {}

    if (
      !vehicleId ||
      typeof vehicleId !== 'string' ||
      !Number.isFinite(parseFloat(latitude)) ||
      !Number.isFinite(parseFloat(longitude))
    ) {
      return socket.emit('error', { message: 'Missing required location data' })
    }

    try {
      // Verify vehicle ownership
      const vehicle = await prisma.vehicle.findFirst({
        where: {
          id: vehicleId,
          userId: socket.userId,
        },
      })

      if (!vehicle) {
        return socket.emit('error', { message: 'Vehicle not found or access denied' })
      }

      // Save location to database
      const location = await prisma.location.create({
        data: {
          vehicleId,
          latitude: parseFloat(latitude),
          longitude: parseFloat(longitude),
          accuracy: accuracy ? parseFloat(accuracy) : null,
          speed: speed ? parseFloat(speed) : null,
          heading: heading ? parseFloat(heading) : null,
          timestamp: new Date(),
        },
      })

      // Update vehicle status if needed
      if (vehicle.status === 'idle') {
        await prisma.vehicle.update({
          where: { id: vehicleId },
          data: { status: 'active' },
        })
      }

      // Broadcast location to all clients tracking this vehicle
      const locationData = {
        vehicleId,
        location: {
          id: location.id,
          latitude: location.latitude,
          longitude: location.longitude,
          accuracy: location.accuracy,
          speed: location.speed,
          heading: location.heading,
          timestamp: location.timestamp,
        },
      }

      io.to(`vehicle:${vehicleId}`).emit('vehicle:location:update', locationData)
      console.log(`Location update for vehicle ${vehicleId}:`, locationData.location)
    } catch (error) {
      console.error('Vehicle location error:', error)
      socket.emit('error', { message: 'Failed to update vehicle location', error: error.message })
    }
  })

  // Get active vehicles for user
  socket.on('vehicles:list', async () => {
    try {
      const vehicles = await prisma.vehicle.findMany({
        where: { userId: socket.userId },
        include: {
          locations: {
            orderBy: { timestamp: 'desc' },
            take: 1,
          },
        },
      })

      socket.emit('vehicles:list', { vehicles })
    } catch (error) {
      console.error('Get vehicles error:', error)
      socket.emit('error', { message: 'Failed to fetch vehicles' })
    }
  })

  registerLiveLocationSockets(io, socket)

  // Handle disconnection
  socket.on('disconnect', () => {
    pauseOwnerLiveSharesOnDisconnect(socket.userId).catch(() => {})
    console.log(`User disconnected: ${socket.userId}`)
  })

  // Handle custom events
  socket.on('ping', () => {
    socket.emit('pong', { timestamp: Date.now() })
  })
})

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Error:', err)
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
  })
})

const PORT = process.env.PORT || 5000

async function startServer() {
  // Connect Redis before accepting traffic. In production this exits on failure.
  // In development without REDIS_URL, rate limiting stays explicitly disabled.
  try {
    await ensureRedisReady()
  } catch (err) {
    if (process.env.NODE_ENV === 'production') {
      // ensureRedisReady already exits in production; keep as a hard stop.
      process.exit(1)
    }
    console.warn(
      '⚠️  Redis unavailable in development. Rate-limited routes will return 503 until Redis is reachable (throttling will not be bypassed).'
    )
  }

  try {
    await seedAdminBootstrapEmails()
  } catch (err) {
    console.warn('⚠️  Admin allowlist bootstrap skipped:', err.message)
  }

  httpServer.listen(PORT, () => {
    startPlaceApprovalScheduler()
    console.log(`🚀 UMNAAPP Server running on port ${PORT}`)
    console.log(`📡 Socket.io server ready`)
  })
}

startServer().catch((err) => {
  console.error('Failed to start server:', err)
  process.exit(1)
})

// An async route/socket handler that throws without a try/catch must not take
// the whole server down (Node exits on unhandled rejections by default).
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason)
})

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully')
  await flushApiKeyUsage().catch(() => {})
  await prisma.$disconnect()
  httpServer.close(() => {
    console.log('Server closed')
    process.exit(0)
  })
})

