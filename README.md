# Apartment Scout

Apartment Scout is an Arcade-powered CLI agent for apartment hunting. It reads every thread in your Gmail inbox, uses OpenAI to extract rental-listing metadata, scores each listing against simple preferences, creates Asana tasks in an existing apartment-search project, and archives the processed threads so your inbox stays clean.

Live run workflow:

1. Fetch all threads from the Gmail inbox via Arcade.
2. Pass each thread to OpenAI for structured listing extraction.
3. Score each listing against preferences (budget, neighborhood, parking, laundry).
4. Write a local JSON report.
5. Create one Asana task per listing with metadata in the description and in configured custom fields.
6. Archive each processed thread in Gmail.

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
- `ASANA_METADATA_FILE`: Asana project metadata JSON used to map custom fields; defaults to `asana_project_metadata.json`.
- `MAX_THREADS`: optional cap for inbox threads to inspect; defaults to `10`.

The CLI reads `.env` automatically.

## Asana Project

Create or choose an Asana project for apartment scouting and copy its project ID into `ASANA_PROJECT_ID`.

The following custom fields are populated directly on each task via `asana_project_metadata.json`:

| Field | Type | Value |
| --- | --- | --- |
| Source | enum | Craigslist, Zillow, Apartments.com, Zumper, or Manual |
| Rent Cost | number | Monthly rent in USD |
| Neighborhood | text | Extracted neighborhood name |
| Unique ID | text | Listing URL (deduplication key) |
| Gmail Thread ID | text | Source Gmail thread identifier |

All other extracted fields (bedrooms, bathrooms, parking, laundry, pet policy, availability, match score, contact) are included in the task description.

Tasks are created with no assignee and placed in the project's default section.

## Run

Fixture dry run — no Arcade or OpenAI credentials required:

```bash
npm run build
npm run start -- --fixture --dry-run --output apartment-import-report.json
```

Live inbox dry run — fetches and parses inbox threads with OpenAI but does not create Asana tasks or archive threads:

```bash
npm run start -- --dry-run --max-threads 5
```

Live inbox run — full workflow: parse, create Asana tasks, archive processed threads:

```bash
npm run start -- --max-threads 10
```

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

Before creating a task, the CLI checks the `Unique ID` custom field on existing project tasks. If any task already has the same listing URL, the listing is skipped as a duplicate. The fallback is a text search of existing task names and descriptions.

After tasks are created (or skipped as duplicates), the source Gmail thread is archived so it no longer appears in the inbox. Threads that produced no recognized listings are left in the inbox for manual review.

## Tests

Run the unit tests:

```bash
npm test
npm run build
```

The tests cover:

- Craigslist-style listing parsing.
- Unknown defaults for missing optional fields.
- Craigslist digest splitting into individual listing URLs.
- Preference scoring.
- Stable Asana task names and descriptions.
- Asana API custom-field payloads for Source, Rent Cost, Neighborhood, Unique ID, and Gmail Thread ID.
- CLI smoke behavior for fixture mode, missing Arcade credentials, and missing OpenAI key.

## Known Limitations

- OpenAI extraction quality depends on email structure; heavily obfuscated or image-only emails may yield no listings.
- Live duplicate checking uses the `Unique ID` Asana custom field when available, falling back to full-text search if the field is not returned by Arcade's task-list tool.
- `Gmail.ArchiveThread` is the expected Arcade tool name for archiving; if Arcade uses a different name, update `archiveThread()` in `src/cli.ts`.
- No long-term local database is used.

## External Resources and Assistance

- Arcade Gmail tools: `Gmail.SearchThreads`, `Gmail.GetThread`, and `Gmail.ArchiveThread`.
- Arcade Asana tools: `AsanaApi.AddAsanaTask` for metadata-backed task creation, `Asana.CreateTask` as a fallback, plus best-effort task-list/search tools for duplicate checks.
- OpenAI Agents SDK: structured listing extraction for all live Gmail runs.
- TypeScript packages: `@arcadeai/arcadejs`, `@openai/agents`, `zod`, `dotenv`.
- AI/tooling assistance: implemented with Claude Code in this local workspace.

## Recommended Arcade Platform Feature

Arcade should add replayable sanitized tool-call fixtures for local development and demos. A recorder could capture a successful tool call's schema, sanitized inputs, sanitized outputs, auth state, and timing, then replay it offline. That would make take-home projects and demos more reliable without requiring private Gmail or Asana data in the repository.
