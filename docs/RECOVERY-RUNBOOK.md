# Customer-project recovery runbook

One practical path back from catastrophic project loss. This is deliberately not
a disaster-recovery programme: there is no RTO target, no cross-region
architecture, and no incident process here. It answers one question — _can we
get a customer's project back?_ — and it is written so a second engineer can run
it without asking anyone anything.

## What is authoritative

Everything a customer would call "my project" lives in Convex Cloud
(`enduring-rat-447`). There is no second store to reconcile with.

| Record             | Table                                              | Why it matters                        |
| ------------------ | -------------------------------------------------- | ------------------------------------- |
| The project itself | `sessions`                                         | Prompt, visibility, ownership         |
| Rendered output    | `previews`, `generatedModules`, `siteSpecs`        | What the customer sees                |
| Downloads          | `exports`, `exportArtifacts`                       | What the customer paid for            |
| Live sites         | `deployments`                                      | Published URLs                        |
| Entitlement        | `subscriptions`, `customerCredits`, `creditLedger` | Whether they can edit and export      |
| Edit history       | `edits`, `sessionData`                             | Inline edits applied after generation |
| Diagnostics        | `tasks`, `generationEvents`                        | Why a run behaved as it did           |

Ownership is `sessions.userId` for signed-in customers and
`sessions.anonOwnerSecretHash` for anonymous ones. **Both must survive a restore
or the project comes back unreachable**, which is why the drill checks for them
explicitly rather than only counting rows.

## Taking a snapshot

Convex Cloud's snapshot export is the backup mechanism. It is server-side; the
CLI triggers it and downloads the result.

```bash
CONVEX_DEPLOY_KEY=<production deploy key> bunx convex export --path snapshot.zip
```

The command prints a snapshot timestamp — that is the backup ID, and it is the
thing to record. Snapshots are also listed at
`https://dashboard.convex.dev/d/enduring-rat-447/settings/snapshot-export`.

Add `--include-file-storage` if stored files are in scope; the drill below does
not need them.

> **The snapshot contains real customer prompts and email addresses.** Keep it
> off shared storage, and delete it when the drill is finished. Nothing in this
> runbook copies it anywhere.

## Verifying the snapshot is actually recoverable

A restore that exits zero has proved nothing. Run the drill:

```bash
node scripts/verify/verify-project-recovery.mjs --snapshot snapshot.zip
```

It picks the project that exercised the most of the customer journey, extracts
that project in isolation, and reports ten oracles. It is read-only against
every deployment — it never imports.

The two that matter most, because a row count would pass while the customer is
still stuck:

- **artifact is substantive** — the generated module has real content, not an
  empty string or a placeholder fragment.
- **no cross-tenant rows** — the extracted bundle contains no other customer's
  data. This is what makes a single-project restore safe to hand back.

Every oracle is verified in both directions by
`scripts/recovery-oracles.test.ts`: a healthy bundle passes, and a bundle broken
in exactly one way fails on exactly that check.

## Restoring

Restoring **overwrites data**, so it is an operator action and no script here
performs it.

Whole deployment, when the deployment itself is lost:

```bash
CONVEX_DEPLOY_KEY=<target deploy key> bunx convex import --replace-all snapshot.zip
```

Single table, when one table was damaged:

```bash
CONVEX_DEPLOY_KEY=<target deploy key> \
  bunx convex import --table sessions --replace sessions.jsonl
```

**Restore into an isolated deployment first and re-run the drill against a fresh
export of it.** Importing straight into production replaces live data with a
snapshot that is, by definition, older than the incident.

After a restore, confirm the product actually reads the data — not just that
rows exist:

```bash
bun run verify:production-topology --url <restored deployment url>
```

## Recording the outcome

An entry is only useful if somebody else can tell what was proved. Record:

- snapshot timestamp (the backup ID) and file size,
- the session id of the representative project and whether it is owned or
  anonymous,
- the drill's ten oracle results,
- the release identifier reported by `/api/health` at the time,
- start and finish times of the restore.

## Drill of record

| Field                  | Value                                                                     |
| ---------------------- | ------------------------------------------------------------------------- |
| Date                   | 2026-08-03                                                                |
| Deployment             | `enduring-rat-447` (Convex Cloud)                                         |
| Snapshot ID            | `1785703879309574886`                                                     |
| Snapshot size          | 8,325,235 bytes, 59 tables, 80 sessions                                   |
| Representative project | `kh70hp250y94h6ckr3xcb40ns98bp5en`, signed-in owner, public               |
| Artifact               | 1 preview, 1 generated module (5,830 chars), 1 export, 4 export artifacts |
| Oracles                | 10/10 passed, bundle single-tenant                                        |
| Result                 | Representative project recovers intact                                    |

The snapshot taken for this drill was deleted afterwards.
