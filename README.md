# Arcade Focus Brief

Arcade Focus Brief is a small take-home scaffold for an Arcade-powered agentic workflow. It turns a topic and local priorities into a concise action brief, using Arcade-hosted tools for live context and optional follow-up actions.

The default workflow:

1. Read local priorities from `data/priorities.example.md`.
2. Use Arcade's `GoogleNews.SearchNewsStories` tool to gather current signals for a topic.
3. Generate a Markdown focus brief.
4. Optionally create a Google Doc with `GoogleDocs.CreateDocumentFromText`.
5. Optionally email the result with `Gmail.SendEmail`.

## Setup

Install dependencies with `uv`:

```bash
uv sync --no-editable
```

Create a local env file:

```bash
cp .env.example .env
```

Then fill in:

- `ARCADE_API_KEY`: create one at `https://app.arcade.dev/api-keys`.
- `ARCADE_USER_ID`: a stable user identifier. For a single-user demo, your email address is fine.

The CLI automatically reads `.env` from the project root.

## Run

Dry run, no Arcade credentials required:

```bash
uv run arcade-focus-brief --dry-run --topic "Arcade.dev SDK"
```

Live Arcade news search:

```bash
uv run arcade-focus-brief --topic "Arcade.dev SDK"
```

Live search plus Google Doc creation:

```bash
uv run arcade-focus-brief --topic "Arcade.dev SDK" --create-doc
```

Live search, document creation, and email:

```bash
uv run arcade-focus-brief --topic "Arcade.dev SDK" --create-doc --email
```

The generated brief is written to `brief.md` by default.

## Why This Is Agentic

The scaffold keeps the workflow narrow, but it still demonstrates the important agent pieces:

- It gathers external context with an Arcade tool.
- It combines external context with local user priorities.
- It produces a decision-ready artifact.
- It can take follow-up action through Arcade by creating and sending the brief.
- It prints step-by-step progress that can be discussed in the demo.

## Tests

The unit tests cover the non-network briefing logic:

```bash
uv run python -m unittest discover -s tests
```

## External Resources and Assistance

- Arcade documentation: "Calling tools in your agent with Arcade", especially the `arcadepy` install step and the `tools.authorize` / `tools.execute` flow.
- Arcade SDK package: `arcadepy`.
- AI/tooling assistance: scaffolded with OpenAI Codex in this local workspace.

## Known Limitations

- The brief synthesis is deterministic and lightweight. A fuller version could add an LLM reasoning step after tool retrieval.
- Google Docs and Gmail actions require OAuth authorization during the first live run.
- The dry-run mode uses sample data and only proves local control flow.

## Recommended Arcade Platform Feature

Arcade should add a first-party local "tool contract recorder" for take-home and demo workflows. It would capture a successful tool call's schema, sanitized inputs, sanitized outputs, auth status, and timing in a replayable fixture. That would make it easier to build reliable demo modes without manually inventing sample outputs, while still keeping secrets and personal data out of the repository.
