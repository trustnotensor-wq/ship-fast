import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import net from 'node:net'
import crypto from 'node:crypto'

const execAsync = promisify(exec)

const SHARED_NETWORK = 'medusa_default'
const SHARED_POSTGRES_CONTAINER = 'medusa-postgres-1'
const SHARED_DB_USER = process.env.MEDUSA_DB_USER ?? 'medusa'
const TENANT_IMAGE = 'ship-fast-medusa-tenant:latest'
// Name of the pre-migrated template database. It is created once (out of
// band) by running the full Medusa migrations + bootstrap into it, then
// frozen. Fresh session DBs are cloned from it via
// `CREATE DATABASE ... TEMPLATE`, which skips the per-session migration
// cost (the dominant cold-start bottleneck).
const TEMPLATE_DB_NAME =
  process.env.MEDUSA_TEMPLATE_DB_NAME ?? 'medusa_session_template'

function getSharedDbPassword(): string {
  const password = process.env.MEDUSA_DB_PASSWORD
  if (!password) {
    throw new Error(
      'MEDUSA_DB_PASSWORD must be set — hardcoded fallback removed for security',
    )
  }
  return password
}
const PORT_RANGE_START = 9100
const HEALTH_CHECK_TIMEOUT_MS = 120_000
// Tightened from 2s to 500ms so we notice readiness within half a second
// instead of up to 2s after the container is actually ready.
const HEALTH_CHECK_INTERVAL_MS = 500

export type MedusaContainerProvision = {
  backendUrl: string
  adminUrl: string
  storefrontUrl: string
  containerName: string
  port: number
  databaseName: string
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function dbToken(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'session'
  )
}

function shortToken(value: string, length = 12): string {
  return (
    slugify(value)
      .slice(0, length)
      .replace(/[_-]+$/, '') || 'session'
  )
}

function generateSecret(length = 32): string {
  return crypto
    .randomBytes(Math.ceil(length / 2))
    .toString('hex')
    .slice(0, length)
}

function shellArg(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`
}

function requireProvisionCredential(
  label: string,
  value: string | undefined,
): string {
  const normalized = value?.trim()
  if (normalized) return normalized
  throw new Error(`${label} is required to provision a Medusa tenant`)
}

function parseDockerPublishedPort(value: string): number | undefined {
  const normalized = value.trim()
  const candidates = normalized.split(/\s+/).filter(Boolean)

  for (const candidate of candidates) {
    const port = Number(candidate)
    if (Number.isInteger(port) && port > 0 && port <= 65_535) return port
  }

  if (
    normalized.length % 2 === 0 &&
    normalized.slice(0, normalized.length / 2) ===
      normalized.slice(normalized.length / 2)
  ) {
    const deduped = Number(normalized.slice(0, normalized.length / 2))
    if (Number.isInteger(deduped) && deduped > 0 && deduped <= 65_535) {
      return deduped
    }
  }

  return undefined
}

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.unref()
    server.once('error', () => resolve(false))
    server.once('listening', () => server.close(() => resolve(true)))
    server.listen({ port, host: '0.0.0.0' })
  })
}

async function findAvailablePort(
  startPort = PORT_RANGE_START,
): Promise<number> {
  for (let port = startPort; port < 65535; port += 1) {
    if (await isPortFree(port)) return port
  }
  throw new Error(`No available port found starting at ${startPort}`)
}

async function ensureSharedInfra(): Promise<void> {
  try {
    await execAsync(`docker inspect ${SHARED_POSTGRES_CONTAINER}`)
  } catch {
    throw new Error(
      `Shared Postgres container "${SHARED_POSTGRES_CONTAINER}" is not running. Start it with: docker compose -f infra/medusa/docker-compose.yml up -d postgres redis`,
    )
  }
}

async function execPsql(
  sql: string,
): Promise<{ stdout: string; stderr: string }> {
  return execAsync(
    `docker exec ${SHARED_POSTGRES_CONTAINER} psql -U ${SHARED_DB_USER} -tAc "${sql}"`,
  )
}

function sessionDatabaseExistsResult(stdout: string): boolean {
  // psql -tA returns a single row with the count; '1' means exists.
  return stdout.trim() === '1'
}

async function sessionDatabaseExists(dbName: string): Promise<boolean> {
  try {
    const { stdout } = await execPsql(
      `SELECT 1 FROM pg_database WHERE datname='${dbName}';`,
    )
    return sessionDatabaseExistsResult(stdout)
  } catch {
    // If the lookup itself fails, assume the DB does not exist so the
    // caller falls back to creating it.
    return false
  }
}

async function templateDatabaseExists(): Promise<boolean> {
  return sessionDatabaseExists(TEMPLATE_DB_NAME)
}

async function createSessionDatabase(dbName: string): Promise<void> {
  // Clone from the pre-migrated template when available. This skips the
  // full Medusa migration run inside the container (the dominant
  // cold-start cost). Falls back to a plain CREATE DATABASE when the
  // template is absent (e.g. first run before the template is seeded).
  const useTemplate = await templateDatabaseExists()
  const sql = useTemplate
    ? `CREATE DATABASE ${dbName} TEMPLATE ${TEMPLATE_DB_NAME};`
    : `CREATE DATABASE ${dbName};`
  await execAsync(
    `docker exec ${SHARED_POSTGRES_CONTAINER} psql -U ${SHARED_DB_USER} -c "${sql}"`,
  )
}

async function waitForHealth(
  backendUrl: string,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  const deadline = Date.now() + HEALTH_CHECK_TIMEOUT_MS
  while (Date.now() < deadline) {
    try {
      const response = await fetchImpl(`${backendUrl}/health`)
      if (response.ok) return true
    } catch {
      // container still booting
    }
    await new Promise((resolve) =>
      setTimeout(resolve, HEALTH_CHECK_INTERVAL_MS),
    )
  }
  return false
}

/**
 * Provision an isolated Medusa v2 container for a single session. Each
 * session gets its own:
 *   - Docker container (medusa-session-<token>)
 *   - Postgres database (medusa_session_<token>)
 *   - Port (9100+)
 *   - Admin UI, products, sales channels, publishable keys
 *
 * The container attaches to the shared medusa_default network so it can
 * reach the shared Postgres and Redis. The entrypoint handles migrations
 * and admin user seeding automatically.
 *
 * Provisioning is optimized to skip the dominant cold-start costs:
 *   - The session DB is cloned from a pre-migrated template
 *     (`medusa_session_template`) when available, so the container does
 *     not re-run the full Medusa migration set per session.
 *   - On re-provision (DB already exists), the container is started with
 *     `RUN_MIGRATIONS=false` and `RUN_BOOTSTRAP=false` since the schema
 *     and bootstrap data are already present.
 *   - Port allocation and DB existence check run in parallel.
 *
 * Returns the URLs the caller should use to talk to this tenant's Medusa.
 */
export async function provisionSessionMedusaContainer(
  sessionId: string,
  options: {
    fetch?: typeof fetch
    adminEmail?: string
    adminPassword?: string
    razorpayKeyId?: string
    razorpayKeySecret?: string
    razorpayWebhookSecret?: string
    storeCors?: string
    adminCors?: string
    authCors?: string
  } = {},
): Promise<MedusaContainerProvision> {
  const adminEmail = requireProvisionCredential(
    'Medusa admin email',
    options.adminEmail,
  )
  const adminPassword = requireProvisionCredential(
    'Medusa admin password',
    options.adminPassword,
  )

  await ensureSharedInfra()

  const token = shortToken(sessionId, 16)
  const containerName = `medusa-session-${token}`
  const databaseName = `medusa_session_${dbToken(sessionId)}`

  // Run port allocation and DB existence check in parallel — they are
  // independent and previously ran sequentially.
  const [port, dbAlreadyExists] = await Promise.all([
    findAvailablePort(),
    sessionDatabaseExists(databaseName),
  ])

  const backendUrl = `http://localhost:${port}`
  const adminUrl = `${backendUrl}/app`
  const storefrontUrl = backendUrl
  const fetchImpl = options.fetch ?? fetch

  // Create the session database only when it does not already exist.
  // On re-provision of an existing session we reuse the DB as-is.
  if (!dbAlreadyExists) {
    try {
      await createSessionDatabase(databaseName)
    } catch {
      // A concurrent provision may have created it between our check and
      // CREATE; tolerate and continue.
    }
  }

  // Remove any stale container with the same name from a previous run.
  try {
    await execAsync(`docker rm -f ${containerName}`)
  } catch {
    // no existing container — fine
  }

  const jwtSecret = generateSecret(32)
  const cookieSecret = generateSecret(32)
  const storeCors =
    options.storeCors ??
    'http://localhost:3000,http://localhost:7420,http://localhost:7430,http://127.0.0.1:3000,http://127.0.0.1:7420,http://127.0.0.1:7430'
  const adminCors =
    options.adminCors ??
    `http://localhost:${port},http://127.0.0.1:${port},http://localhost:3000,http://127.0.0.1:3000,http://localhost:7420,http://127.0.0.1:7420`
  const authCors =
    options.authCors ??
    `http://localhost:${port},http://127.0.0.1:${port},http://localhost:3000,http://127.0.0.1:3000,http://localhost:7420,http://127.0.0.1:7420`

  // Skip migrations and bootstrap when the DB already existed before this
  // provision call. Two cases:
  //   1. Re-provision of an existing session — schema + bootstrap data
  //      are already present from the previous run.
  //   2. Fresh DB cloned from the template — migrations and bootstrap
  //      were baked into the template, so re-running them is wasted work.
  // We only let the entrypoint run migrations/bootstrap when the DB was
  // freshly created WITHOUT a template (first-ever run, no template yet).
  const skipMigrations = dbAlreadyExists
  const templateAvailable = await templateDatabaseExists()
  const skipBootstrap = dbAlreadyExists || templateAvailable

  const envFlags = [
    `-e DATABASE_URL=postgres://${SHARED_DB_USER}:${getSharedDbPassword()}@postgres:5432/${databaseName}?sslmode=disable`,
    `-e REDIS_URL=redis://redis:6379`,
    `-e PORT=${port}`,
    `-e MEDUSA_BACKEND_URL=${backendUrl}`,
    `-e JWT_SECRET=${jwtSecret}`,
    `-e COOKIE_SECRET=${cookieSecret}`,
    `-e STORE_CORS=${storeCors}`,
    `-e ADMIN_CORS=${adminCors}`,
    `-e AUTH_CORS=${authCors}`,
    `-e MEDUSA_SEED_ADMIN_EMAIL=${shellArg(adminEmail)}`,
    `-e MEDUSA_SEED_ADMIN_PASSWORD=${shellArg(adminPassword)}`,
    ...(skipMigrations ? [`-e RUN_MIGRATIONS=false`] : []),
    ...(skipBootstrap ? [`-e RUN_BOOTSTRAP=false`] : []),
    ...(options.razorpayKeyId?.trim() && options.razorpayKeySecret?.trim()
      ? [
          `-e RAZORPAY_ID=${shellArg(options.razorpayKeyId.trim())}`,
          `-e RAZORPAY_SECRET=${shellArg(options.razorpayKeySecret.trim())}`,
          ...(options.razorpayWebhookSecret?.trim()
            ? [
                `-e RAZORPAY_WEBHOOK_SECRET=${shellArg(options.razorpayWebhookSecret.trim())}`,
              ]
            : []),
        ]
      : []),
  ]

  await execAsync(
    `docker run -d --name ${containerName} --network ${SHARED_NETWORK} -p ${port}:${port} ${envFlags.join(' ')} ${TENANT_IMAGE}`,
  )

  const healthy = await waitForHealth(backendUrl, fetchImpl)
  if (!healthy) {
    // Capture logs for debugging before throwing.
    try {
      const { stdout } = await execAsync(
        `docker logs ${containerName} 2>&1 | tail -20`,
      )
      throw new Error(
        `Medusa container ${containerName} did not become healthy within ${HEALTH_CHECK_TIMEOUT_MS / 1000}s. Last logs:\n${stdout}`,
      )
    } catch (logError) {
      throw new Error(
        `Medusa container ${containerName} did not become healthy within ${HEALTH_CHECK_TIMEOUT_MS / 1000}s.`,
      )
    }
  }

  return {
    adminUrl,
    backendUrl,
    containerName,
    databaseName,
    port,
    storefrontUrl,
  }
}

/**
 * Check whether a session container is already running. Returns the
 * backend URL if it is, undefined otherwise. Used to reuse an existing
 * container on re-provision instead of spinning up a new one.
 */
export async function findRunningSessionContainer(
  sessionId: string,
): Promise<MedusaContainerProvision | undefined> {
  const token = shortToken(sessionId, 16)
  const containerName = `medusa-session-${token}`

  try {
    const { stdout } = await execAsync(
      `docker inspect ${containerName} --format '{{.State.Running}}:{{range .NetworkSettings.Ports}}{{range .}}{{.HostPort}}{{"\\n"}}{{end}}{{end}}'`,
    )
    const [running, portStr] = stdout.trim().split(':')
    if (running !== 'true') return undefined
    const port = parseDockerPublishedPort(portStr ?? '')
    if (port === undefined) return undefined

    const backendUrl = `http://localhost:${port}`
    return {
      adminUrl: `${backendUrl}/app`,
      backendUrl,
      containerName,
      databaseName: `medusa_session_${dbToken(sessionId)}`,
      port,
      storefrontUrl: backendUrl,
    }
  } catch {
    return undefined
  }
}
