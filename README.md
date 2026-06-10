# Apartment Scout

Apartment Scout is an Arcade-powered CLI agent for apartment hunting. It reads matching unread threads from your Gmail inbox only, uses OpenAI to extract rental-listing metadata, scores each listing against simple preferences, creates Asana tasks in an existing apartment-search project, and moves processed emails to Trash so your inbox stays clean.

Live run workflow:

1. Fetch matching unread threads from the Gmail inbox via Arcade. Archived and already-read mail is ignored.
2. Pass each thread to OpenAI for structured listing extraction.
3. Score each listing against preferences (budget, neighborhood, parking, laundry).
4. Write a local JSON report.
5. Create one Asana task per listing with metadata in the task description.
6. Move each successfully handled email thread to Gmail Trash.

## Setup

Install dependencies with npm:

```bash
npm install
```

Create a local env file:

```bash
cp .env.example .env
```

Fill in:

- `ARCADE_API_KEY`: create one at `https://app.arcade.dev/api-keys`.
- `ARCADE_USER_ID`: a stable Arcade user identifier. For a single-user demo, your email address is fine.
- `OPENAI_API_KEY`: required for live Gmail runs. Not needed for fixture mode.
- `OPENAI_MODEL`: optional model override; defaults to `gpt-5.4`.
- `AGENT_PARSE_TIMEOUT`: optional per-thread timeout in seconds; defaults to `120`.
- `ASANA_PROJECT_ID`: the existing Asana project where listing tasks should be created.
- `MAX_THREADS`: optional cap for unread inbox threads to inspect; defaults to `10`.

The CLI reads `.env` automatically.

This project runs the TypeScript source directly with the local `tsx` dependency. Imports use extensionless local paths with TypeScript's bundler-style resolver, so `npm run build` is a typecheck; it does not create a `dist` directory.

## Asana Project

Create or choose an Asana project for apartment scouting and copy its project ID into `ASANA_PROJECT_ID`. Tasks are created with no assignee and placed in the project's default section. Extracted fields are stored in the task description.

## Run

Fixture dry run — no Arcade or OpenAI credentials required:

```bash
npm run start -- --fixture --dry-run --output apartment-import-report.json
```

Live inbox dry run — fetches and parses unread inbox threads with OpenAI but does not create Asana tasks or trash emails:

```bash
npm run start -- --dry-run --max-threads 5
```

Live inbox run — full workflow: parse unread inbox threads, create Asana tasks, move successfully handled emails to Trash:

```bash
npm run start -- --max-threads 10
```

The script sends `label_ids: ["INBOX", "UNREAD"]` to Arcade Gmail search, so archived, trashed, and already-read mail should not be returned. Use `--query` only as an optional body keyword filter.

On the first live run, Arcade may print OAuth authorization links for Gmail and Asana. Complete those prompts in the browser; the CLI waits for authorization and then continues.

The generated report is written to `apartment-import-report.json` by default.

## What Gets Created

Each Asana task is named:

```text
[Source] $Price - Title or Neighborhood
```

The task description includes:

- Extracted metadata table.
- Match score and scoring reasons.
- Original listing URL.
- Gmail thread ID.
- Short source email summary.

The CLI creates one Asana task per parsed listing. It does not search existing Asana tasks before writing.

After tasks are created, each message in the source Gmail thread is moved to Trash with `Gmail.TrashEmail`. Threads that produced no recognized listings, or where any Asana create failed, are left in the inbox for manual review.

## Tests

Run the unit tests:

```bash
npm test
```

Typecheck the source and tests:

```bash
npm run build
```

The tests cover:

- Craigslist-style listing parsing.
- Unknown defaults for missing optional fields.
- Craigslist digest splitting into individual listing URLs.
- Preference scoring.
- Stable Asana task names and descriptions.
- Asana task payloads with no assignee and structured metadata in the description.
- CLI smoke behavior for fixture mode, missing Arcade credentials, and missing OpenAI key.

## Known Limitations

- OpenAI extraction quality depends on email structure; heavily obfuscated or image-only emails may yield no listings.
- Asana custom fields are not written in the current CLI because the available Arcade optimized Asana task-create tool does not expose that path here. Metadata is stored in the task description instead.
- The CLI does not perform live duplicate checking because the available Arcade Asana read/search path is unreliable for this workflow. Re-running against the same unprocessed thread may create duplicate tasks.
- `Gmail.TrashEmail` moves messages to Trash, not Archive. This is intentionally used because Arcade does not expose an archive-thread tool in this setup.
- No long-term local database is used.

## External Resources and Assistance

- Arcade Gmail tools: `Gmail.SearchThreads`, `Gmail.GetThread`, and `Gmail.TrashEmail`.
- Arcade Asana tools: `Asana.CreateTask`.
- OpenAI Agents SDK: structured listing extraction for all live Gmail runs.
- TypeScript packages: `@arcadeai/arcadejs`, `@openai/agents`, `zod`, `dotenv`.
- AI/tooling assistance: implemented with Claude Code in this local workspace.

## Recommended Arcade Platform Feature

Arcade should add replayable sanitized tool-call fixtures for local development and demos. A recorder could capture a successful tool call's schema, sanitized inputs, sanitized outputs, auth state, and timing, then replay it offline. That would make take-home projects and demos more reliable without requiring private Gmail or Asana data in the repository.
