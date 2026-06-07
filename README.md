# Apartment Scout

Apartment Scout is a small Arcade-powered CLI agent for apartment hunting. It searches Gmail for rental-listing threads, extracts listing metadata, scores each listing against simple preferences, and creates Asana tasks in an existing apartment-search project.

The first working version favors reliability over breadth:

1. Read candidate listing emails from a fixture or Gmail.
2. Extract fields such as price, source, URL, beds, baths, parking, laundry, pet policy, availability, contact, and Gmail thread ID.
3. Score each listing with deterministic preferences for budget, neighborhoods, parking, and laundry.
4. Write a local Markdown import report.
5. In live mode, create one Asana task per parsed listing with all metadata in the task description.

Asana custom-field writes are intentionally left as a stretch pass. The task description is the source of truth for the MVP.

## Setup

Install dependencies with `uv`:

```bash
uv sync --no-editable
```

Create a local env file:

```bash
cp .env.example .env
```

Fill in:

- `ARCADE_API_KEY`: create one at `https://app.arcade.dev/api-keys`.
- `ARCADE_USER_ID`: a stable Arcade user identifier. For a single-user demo, your email address is fine.
- `ASANA_PROJECT_ID`: the existing Asana project where listing tasks should be created.
- `APARTMENT_SEARCH_QUERY`: optional Gmail query used when `--query` is omitted.
- `MAX_THREADS`: optional cap for Gmail threads to inspect.

The CLI reads `.env` automatically.

## Asana Project

Create or choose an Asana project for apartment scouting and copy its project ID into `ASANA_PROJECT_ID`.

Recommended project fields for a later custom-field pass:

| Field | Example |
| --- | --- |
| Source | Craigslist |
| Listing URL | `https://sfbay.craigslist.org/...` |
| Price | `3200` |
| Neighborhood | Mission Dolores |
| Bedrooms | `1` |
| Bathrooms | `1` |
| Parking | included |
| Laundry | in-unit |
| Pet Policy | cats ok |
| Availability | `7/1` |
| Match Score | `96` |
| Gmail Thread ID | Gmail thread identifier |
| Status | new |

For the MVP, these values are written into the task description. Custom field mapping can be added later with an `asana-fields.example.json` style config once the live Gmail-to-Asana path is proven.

## Run

Fixture dry run, no Arcade credentials required:

```bash
uv run --no-editable apartment-scout --fixture --dry-run --output apartment-import-report.md
```

Live Gmail import dry run. This uses Arcade Gmail tools but does not create Asana tasks:

```bash
uv run --no-editable apartment-scout --dry-run --query 'craigslist apartment' --max-threads 5
```

Live Gmail-to-Asana write:

```bash
uv run --no-editable apartment-scout --query 'craigslist apartment' --max-threads 5
```

On the first live run, Arcade may print OAuth authorization links for Gmail and Asana. Complete those prompts in the browser; the CLI waits for authorization and then continues.

The generated report is written to `apartment-import-report.md` by default.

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

Before creating tasks, the CLI tries `Asana.GetTasksWithoutId` and then `Asana.SearchTasks` to find existing project tasks. Duplicate prevention is best-effort: if an existing task name or description contains the same listing URL or Gmail thread ID, the listing is skipped. If Arcade's available Asana task-list tool differs, the task still includes URL and thread ID so duplicates can be identified manually.

## Tests

Run the unit tests:

```bash
uv run --no-editable python -m unittest discover -s tests
```

The tests cover:

- Craigslist-style listing parsing.
- Unknown defaults for missing optional fields.
- Choosing likely listing URLs over tracking URLs.
- Preference scoring.
- Stable Asana task names and descriptions.
- CLI smoke behavior for fixture mode and missing live credentials.

## Known Limitations

- Parsing is deterministic and tuned for common Craigslist/listing email patterns, not every rental email format.
- Live duplicate checking depends on the Asana task-list/search tool available in Arcade.
- `--query` is currently mapped to Gmail body keywords because the current Arcade Gmail `SearchThreads` tool exposes field filters instead of a raw Gmail search string.
- Custom fields are not populated yet. Metadata is stored in the Asana task description.
- No long-term local database is used.

## External Resources and Assistance

- Arcade Gmail tools: `Gmail.SearchThreads` and `Gmail.GetThread`.
- Arcade Asana tools: `Asana.CreateTask` plus best-effort task-list/search tools for duplicate checks.
- Python packages: `arcadepy`, `python-dotenv`.
- AI/tooling assistance: implemented with OpenAI Codex in this local workspace.

## Recommended Arcade Platform Feature

Arcade should add replayable sanitized tool-call fixtures for local development and demos. A recorder could capture a successful tool call's schema, sanitized inputs, sanitized outputs, auth state, and timing, then replay it offline. That would make take-home projects and demos more reliable without requiring private Gmail or Asana data in the repository.
