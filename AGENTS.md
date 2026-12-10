# Project agent instructions

## Priorities and scope

- Prioritize correctness, security, and data integrity, then task requirements, compatibility, project conventions, the smallest coherent diff, and style. Preserve unrelated work and avoid unrelated refactors, dependency changes, public API changes, and formatting churn.
- Before nontrivial changes, inspect callers, contracts, tests, nearby code, module boundaries, `package.json`, `eslint.config.mjs`, and the applicable TypeScript configs. Check installed versions and consult their official documentation when behavior depends on an external library or runtime.
- Keep `src/core`, the adapters, the bundled TypeORM fork, its extensions, and the NestJS integration within their existing ownership boundaries. Preserve consumer entry points and ESM/CommonJS compatibility. Read [fork maintenance](docs/TYPEORM_FORK.md) before changing `src/typeorm`; follow its provenance and regression-test rules. Read both adapters and their callers before changing a shared contract.

## MemPalace and task workflow

- Use the configured local MemPalace at `~/.config/mempalace/palace`, wing `typeorm-procedure-kit`. Keep requirements, specifications, plans, architecture decisions, review findings, verification, and continuity there. Consult the project wing before relying on a past decision or starting substantial work.
- For substantial work, save or update the specification first and then the plan that references it. State the expected behavior, scope, acceptance criteria, assumptions, open decisions, and verification. Record material alternatives and obtain a decision when the work needs a new product or compatibility choice. Proceed within the approved scope without asking again.
- Record meaningful checkpoints, including changed contracts, actual verification, findings, blockers, and remaining work. Mark proposals, approvals, and superseded records explicitly. Verify durable writes by reading back records. If MemPalace is unavailable, report the failure and recover where authorized without creating a competing knowledge store.
- Keep repository documentation and the agent bootstrap in their normal files. MemPalace is the project record for planning and decisions. Never file credentials, tokens, private keys, or sensitive personal data.
- Inspect relevant installed skills, plugins, and MCP tools before nontrivial or delegated work. Match guidance to the actual task and installed versions. When delegation is authorized, give each subagent a clear scope, file ownership, expected result, and verification. Use at most five active subagents across the task plus the primary agent, subject to tighter environment limits. The primary agent verifies results and records the relevant evidence. Use the MemPalace logstream for formal cross-agent handoffs when available.
- Use the main project or a persistent workspace for medium or large implementation work. This applies to worktrees, implementation files, designs, required artifacts, and delegated work. Inspect Git state before isolating work and reuse a task-specific branch where suitable.

## TypeScript and documentation in code

- Use strict types, inference, narrowing, and explicit contracts. Avoid `any`, double assertions, unjustified non-null assertions, and suppressed checks. If an external typing genuinely requires a workaround, isolate it and document why a safe alternative is unavailable. Use existing runtime validation at trust boundaries and preserve runtime protections for external values.
- Follow the repository's configured naming and ESLint rules while preserving vendor and public identifiers. Document every new or changed method and complex function with concise English JSDoc. Record applicable parameters, results, errors, side effects, resource ownership, and lifecycle. Use English comments for nonobvious intent or invariants. Keep documentation updates within the affected scope.
- Use idiomatic TypeScript for the configured target and supported Node versions. Preserve module boundaries, NodeNext-compatible `.js` paths, published declarations, and both module formats. Use existing scripts, package manager, and lockfile. New npm dependencies require explicit user approval.
- Preserve documented error strings, codes, causes, and public result shapes unless the task changes the contract. Keep technical errors and internal diagnostics safe to share with consumers. Preserve structured logs, query and trace IDs, and useful error context without logging secrets, sensitive records, or bind values that require redaction.

## Backend and database changes

- Use bound SQL parameters for values and the established identifier policy for names. Respect database-specific semantics, existing transaction boundaries, pool capacity, locks, isolation, and migration behavior. Prefer compatible schema changes in stages when deployments overlap.
- Use readable `async`/`await` and bounded concurrency where work is independent. Check timeouts, retries, cancellation, ordering, duplicates, partial failures, and shutdown when relevant. Treat an uncertain outcome as potentially executed before retrying a non-idempotent operation. Release connections, cursors, LOBs, and subscriptions on every relevant exit path.
- Prefer cohesive functions, guard clauses, and existing abstractions. Choose data structures and I/O patterns that fit the workload. Measure material performance changes with representative input and report observed results and limits.

## Verification and release discipline

- Run repository ESLint on changed code at minimum. Run the full lint scopes for lint configuration, shared, or cross-cutting changes. Use `npm run typecheck`, `npm run typecheck:test`, `npm test`, and `npm run check:runtime` as applicable. A documented baseline exception applies only to its approved scope. Record the commands, scope, passed checks, failures, and skips.
- For driver behavior, SQL, transactions, migrations, result materialization, or notifications, run the relevant integration tests on real databases. Cover Oracle Thin/Thick as applicable. For exports, dependency ranges, or packaging, verify installed-package use in both ESM and CommonJS with the relevant peer scenarios. A skipped database suite or a successful local import does not establish integration or install success.
- Arrange an independent review when required and available under the environment's rules. Otherwise review the final diff separately against the specification, compatibility, data integrity, failure paths, and verification evidence. Remove accidental changes and temporary task files you created.
- Never commit, push, change versions, tag, or publish without authorization. Preserve unrelated staged work and avoid destructive Git operations. For authorized commits, use an English Conventional Commit subject and a body explaining rationale and checks. Mark public breaking changes and document the migration. Apply SemVer to the actual compatibility impact.
