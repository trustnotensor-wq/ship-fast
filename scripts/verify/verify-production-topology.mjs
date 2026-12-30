#!/usr/bin/env node
/**
 * Read-only production topology check.
 *
 * Reports which build is deployed, whether it is healthy, whether every
 * customer-critical capability is configured, and whether any bypass flag or
 * self-hosted Convex path is present. It never writes anything and never prints
 * a secret value — only names, presence, and non-secret flag values.
 *
 *   node scripts/verify/verify-production-topology.mjs
 *   node scripts/verify/verify-production-topology.mjs --url https://staging.example
 *   node scripts/verify/verify-production-topology.mjs --skip-service   # health only
 *
 * Reading the service environment needs SSH to the Dokploy host. Without it the
 * check still reports health and release, and says plainly that the
 * configuration half was not evaluated — it does not pretend to have passed.
 */
import { execFileSync } from 'node:child_process'

import { evaluateProductionTopology } from '../lib/production-topology-lib.mjs'
import { redactServiceEnv } from '../lib/production-topology-redact.mjs'

const argv = process.argv.slice(2)
const flag = (name, fallback) => {
  const index = argv.indexOf(`--${name}`)
  return index === -1 ? fallback : argv[index + 1]
}

const RELEASE_URL = (flag('url', 'https://ship-fast.ai') ?? '').replace(
  /\/+$/,
  '',
)
const SSH_HOST = flag('host', process.env.SHIP_FAST_SSH_HOST ?? '')
const SERVICE = flag('service', process.env.SHIP_FAST_DOKPLOY_SERVICE ?? '')
const skipService = argv.includes('--skip-service')

const label = (text) => `\n── ${text}`

async function fetchHealth() {
  try {
    const response = await fetch(`${RELEASE_URL}/api/health`, {
      headers: { 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(20_000),
    })
    let body = null
    try {
      body = await response.json()
    } catch {
      body = null
    }
    return { status: response.status, body }
  } catch (error) {
    return { status: null, body: null, error: String(error) }
  }
}

function readServiceFacts() {
  const raw = execFileSync(
    'ssh',
    [
      '-o',
      'BatchMode=yes',
      SSH_HOST,
      `sudo docker service inspect ${SERVICE} --format '{{json .Spec.TaskTemplate.ContainerSpec.Env}}' && echo '---' && sudo docker service ls --filter name=${SERVICE} --format '{{.Replicas}}\t{{.Image}}'`,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 },
  )
  const [envJson, summary = ''] = raw.split('\n---\n')
  // Redact immediately: the raw array is the live production environment and
  // must not outlive this expression.
  const env = redactServiceEnv(
    Object.fromEntries(
      JSON.parse(envJson).map((entry) => {
        const separator = entry.indexOf('=')
        return [entry.slice(0, separator), entry.slice(separator + 1)]
      }),
    ),
  )
  const [replicas, image] = summary.trim().split('\t')
  return { env, serviceReplicas: replicas, image }
}

const health = await fetchHealth()

let service = { env: null, serviceReplicas: undefined, image: undefined }
let serviceError = null
if (!skipService) {
  try {
    service = readServiceFacts()
  } catch (error) {
    serviceError = error instanceof Error ? error.message : String(error)
  }
}

const report = evaluateProductionTopology({
  env: service.env ?? {},
  configurationAvailable: serviceError === null && service.env !== null,
  health: health.body,
  healthStatus: health.status,
  serviceReplicas: service.serviceReplicas,
})

console.log(label('Release'))
console.log(`  url        ${RELEASE_URL}`)
console.log(`  release    ${report.release}`)
console.log(
  `  health     ${health.status ?? 'unreachable'} ${JSON.stringify(health.body ?? {})}`,
)
if (service.image) console.log(`  image      ${service.image}`)
if (service.serviceReplicas)
  console.log(`  replicas   ${service.serviceReplicas}`)

if (service.env) {
  console.log(label('Configuration (names and non-secret flags only)'))
  console.log(`  variables  ${Object.keys(service.env).length}`)
  for (const name of [
    'DISABLE_PAYWALL',
    'DISABLE_LIMIT',
    'STRIPE_ENABLED',
    'BILLING_CREDIT_PACKS_ENABLED',
    'NODE_ENV',
  ]) {
    console.log(`  ${name.padEnd(28)} ${service.env[name] ?? '<absent>'}`)
  }
}

if (report.warnings.length > 0) {
  console.log(label('Warnings'))
  for (const warning of report.warnings) console.log(`  ! ${warning}`)
}

if (serviceError !== null) {
  console.log(label('Not evaluated'))
  console.log(
    `  ! service environment unreadable (${serviceError.split('\n')[0]})`,
  )
  console.log('  ! configuration checks were SKIPPED, not passed')
}

if (!report.ok) {
  console.log(label('Failures'))
  for (const error of report.errors) console.log(`  ✗ ${error}`)
  process.exit(1)
}

if (skipService || serviceError !== null) {
  console.log(label('Result'))
  console.log('  health verified; configuration NOT evaluated')
  process.exit(2)
}

console.log(label('Result'))
console.log('  ✓ production topology and configuration verified')
