# Product Specification: Arcade Agent Take-Home

## Overview

This document scopes an Arcade-powered agentic application for the Arcade.dev engineering interview project. The final submission should demonstrate a working agent that solves a real problem, can be cloned and run by reviewers, and is documented well enough for the implementation decisions to be discussed in an interview.

## Source Requirements

- Build an agent using Arcade that solves a problem in the builder's life.
- Share the agent code in a GitHub repository that reviewers can clone and run.
- Record a short video demo showing the agent in action.
- Recommend one feature Arcade should add to the platform, including the rationale.
- Keep total project work within 6 hours.
- Cite external code, libraries, LLMs, MCP servers, prompts, and agentic tools used.
- Provide clear documentation, including how to run the agent and what external resources were used.

## Product Concept

### Working Title

Apartment Scout

### Problem

Apartment hunting creates a stream of inconsistent emails from Craigslist, Zillow, Apartments.com, Zumper, landlords, and property managers. Each message may contain useful listing details, but comparing them manually is tedious and easy to lose track of. The agent turns rental-listing emails into structured Asana tasks so listings can be reviewed, ranked, followed up on, and tracked in one project.

### Target User

Primary user: a San Francisco apartment hunter who is watching for listings with specific constraints such as budget, neighborhood, parking, laundry, move-in timing, and pet rules.

### Value Proposition

An agent is useful because the workflow mixes unstructured email reading, data extraction, preference-based judgment, and task creation in a project-management system. A simple filter or script can move emails around, but it cannot reliably interpret listing metadata, identify missing fields, score tradeoffs, and create usable Asana records.

## Goals

- Deliver a working Arcade-based agent that imports apartment-listing emails into Asana.
- Demonstrate meaningful tool use across Gmail and Asana.
- Extract enough listing metadata to make each Asana task useful without reopening the original email.
- Keep the implementation small, readable, and demo-stable within the 6-hour limit.
- Provide a dry-run or fixture path so reviewers can understand the workflow without private inbox access.

## Non-Goals

- Building a full apartment-search platform.
- Scraping every rental website.
- Guaranteeing perfect extraction from every possible listing email.
- Making final housing decisions automatically.
- Sending outreach emails without explicit user approval.
- Supporting a multi-user production deployment.

## Core Workflow

1. User starts the agent from the CLI, for example `npm run start -- --query "craigslist apartment"`.
2. Agent searches Gmail for recent apartment-related threads using Arcade's Gmail tools.
3. Agent retrieves matching thread details and extracts listing metadata.
4. Agent compares each listing against local preferences.
5. Agent creates or updates tasks in a configured Asana project using Arcade's Asana tools.
6. Agent attaches the listing metadata to task descriptions and, where available, Asana custom fields.
7. Agent returns a summary of created tasks, skipped duplicates, missing data, and suggested follow-ups.
8. User verifies results in the Asana project and, optionally, in the generated local JSON report.

## Functional Requirements

### Agent Behavior

- Accept a CLI trigger with a Gmail search query, date range, maximum email count, and dry-run flag.
- Search Gmail for apartment-listing emails using Arcade.
- Retrieve full thread content for candidate emails.
- Extract listing metadata:
  - listing title or address
  - source site or sender
  - listing URL
  - price
  - neighborhood or city
  - bedrooms and bathrooms
  - parking availability
  - laundry availability
  - pet policy
  - move-in date or availability date
  - contact name/email when available
  - original Gmail thread ID
- Score or label listings against local preferences, such as budget, neighborhood, parking, and in-unit laundry.
- Create one Asana task per listing in the configured project.
- Avoid obvious duplicates by checking existing task names, listing URLs, or Gmail thread IDs before creating new tasks.
- Include a clear task description with the original email summary, extracted fields, match/miss notes, and source link.
- Populate Asana custom fields when configured and supported by the available Arcade/Asana API tooling.
- Print a structured run summary with created, skipped, and failed items.
- Handle missing configuration with clear error messages.
- Ask for clarification or skip safely when an email does not contain enough listing information.

### Asana Project Requirements

The target Asana project should include custom fields for the most useful listing metadata. Proposed fields:

| Field | Type | Example |
| --- | --- | --- |
| Source | enum or text | Craigslist |
| Listing URL | text | `https://sfbay.craigslist.org/...` |
| Price | number | `3200` |
| Neighborhood | text | Mission Dolores |
| Bedrooms | number | `1` |
| Bathrooms | number | `1` |
| Parking | enum | included, available, none, unknown |
| Laundry | enum | in-unit, in-building, none, unknown |
| Pet Policy | enum or text | cats ok, dogs ok, unknown |
| Availability | date or text | `2026-07-01` |
| Match Score | number | `82` |
| Gmail Thread ID | text | Gmail thread identifier |
| Status | enum | new, contacted, tour scheduled, rejected |

MVP behavior may store these fields in the task description if custom-field writes are not available through the selected Arcade tool. The stretch goal is to resolve the project custom-field IDs and set field values through Arcade's Asana API tools.

### Documentation

- `README.md` must explain:
  - What apartment-hunting problem the agent solves.
  - How to install dependencies.
  - How to configure Arcade credentials.
  - How to configure the Asana project, workspace, and custom fields.
  - How to run Gmail import, dry-run, and fixture modes.
  - What external resources, libraries, prompts, MCP servers, skills, or LLMs were used.
  - Known limitations and tradeoffs.
- The repository should include this product specification or a finalized version of it.

### Demo Video

- The video should show the agent finding at least one apartment email in Gmail.
- It should show the agent creating or updating an Asana task in the configured project.
- It should show the resulting task description and any populated custom fields.
- It should include the final run summary.
- It should mention the recommended Arcade platform feature and why it matters.

## User Stories

- As an apartment hunter, I want listing emails converted into Asana tasks so I can compare options in one place.
- As an apartment hunter, I want key listing details extracted automatically so I do not have to reopen every email.
- As an apartment hunter, I want duplicate listings skipped so my project does not become noisy.
- As an apartment hunter, I want listings scored against my preferences so the best options surface first.
- As an apartment hunter, I want follow-up context in the task so I can contact landlords quickly.
- As a reviewer, I want a fixture or dry-run mode so I can understand the workflow without accessing the builder's inbox.
- As a reviewer, I want to understand exactly which Arcade tools were used and why.

## Acceptance Criteria

- A reviewer can clone the repository and run the documented dry-run or fixture mode.
- With Arcade credentials configured, the agent can search Gmail for apartment emails.
- With Asana authorization configured, the agent can create at least one task in the target Asana project.
- The created task contains extracted listing metadata and a link or reference back to the source email/listing.
- The agent avoids creating duplicates for the same listing on repeated runs.
- The README documents required environment variables, Asana project setup, and limitations.
- The project includes a clear recommendation for one new Arcade platform feature.
- The demo video shows the live Gmail-to-Asana workflow, not just code or slides.

## Technical Approach

### Candidate Stack

- Runtime: Node.js with TypeScript
- Arcade integration: `@arcadeai/arcadejs` TypeScript SDK
- Arcade tools:
  - `Gmail.SearchThreads`
  - `Gmail.GetThread`
  - `Asana.CreateTask`
  - `Asana.GetTasksWithoutId` or equivalent duplicate-check task search
  - Asana API tools for custom-field discovery/write support as a stretch goal
- LLM/model: optional. MVP can use deterministic parsing plus simple scoring; an LLM step can improve messy email extraction if time allows.
- External services: Gmail and Asana through Arcade; optional listing websites only as email sources.
- Interface: CLI.

### Architecture Sketch

```text
User command
  -> load preferences and Asana project config
  -> Gmail.SearchThreads
  -> Gmail.GetThread for each candidate
  -> parse and score listing metadata
  -> check Asana for duplicates
  -> Asana.CreateTask
  -> optional Asana API custom-field updates
  -> run summary and local report
```

### Data and Permissions

- Required credentials:
  - `ARCADE_API_KEY`
  - `ARCADE_USER_ID`
  - `ASANA_WORKSPACE_ID` or workspace name
  - `ASANA_PROJECT_ID` or project name
- First-run OAuth authorization:
  - Gmail read/search access.
  - Asana task/project access.
  - Asana custom-field scopes if the custom-field stretch goal is implemented.
- Sensitive data handled:
  - Personal Gmail message content.
  - Apartment listing addresses and contact details.
  - Asana project/task data.
- Local persistence:
  - Optional run report such as `apartment-import-report.json`.
  - Optional fixture data for demo/testing.
  - No long-term database in MVP.

## Scope Plan

### Must Have

- Search Gmail for apartment-related threads.
- Parse at least one Craigslist or listing email into structured metadata.
- Create Asana tasks in a configured project.
- Include extracted listing metadata in each task description.
- Avoid duplicate task creation on repeated runs.
- Provide dry-run or fixture mode.
- Provide setup/run documentation.

### Should Have

- Store high-value metadata in Asana custom fields.
- Score listings against local preferences.
- Generate a local JSON import report.
- Support multiple search queries or source filters.
- Add tests for parsing and duplicate-key generation.

### Could Have

- Draft follow-up emails for top listings.
- Scrape listing URLs with Bright Data or another Arcade-supported web tool.
- Add sections or tags in Asana based on match quality.
- Create missing Asana custom fields automatically.

## Suggested 6-Hour Execution Plan

| Timebox | Activity | Output |
| --- | --- | --- |
| 30 min | Finalize Asana project fields and local preferences | Config file and project setup |
| 60 min | Replace generic scaffold with apartment CLI and parser | Runnable fixture mode |
| 90 min | Implement Gmail search/thread ingestion through Arcade | Live Gmail candidate extraction |
| 90 min | Implement Asana task creation and duplicate handling | Live Asana import |
| 45 min | Add reports, tests, and error handling | Demo-stable implementation |
| 45 min | Write README and feature recommendation | Reviewer-ready docs |
| 30 min | Record demo and polish | Submission assets |
| 30 min | Buffer | Fixes and fallback |

## Risks and Mitigations

- Risk: Not enough real apartment emails arrive before the demo.
  - Mitigation: Use seeded Gmail fixture emails and document them as demo data.
- Risk: Asana custom-field writes take too long.
  - Mitigation: Store metadata in task descriptions for MVP and treat custom-field writes as stretch.
- Risk: Listing emails are inconsistent and hard to parse.
  - Mitigation: Start with Craigslist and one or two known sender formats, then fall back to task descriptions for ambiguous fields.
- Risk: Reviewer setup depends on private accounts.
  - Mitigation: Include dry-run fixture mode and screenshots or demo video for the live path.
- Risk: Arcade OAuth authorization takes time during the demo.
  - Mitigation: Authorize Gmail and Asana before recording, then mention first-run auth in the README.

## Platform Feature Recommendation

### Proposed Feature

Replayable Tool Contract Recorder

### Rationale

Demo-oriented agent projects need a way to prove tool orchestration without requiring reviewers to authorize private Gmail and Asana accounts. A recorder that captures sanitized tool schemas, inputs, outputs, auth status, timing, and redacted data shapes would help builders produce honest dry-run fixtures without hand-writing fake responses.

### Example Impact

For Apartment Scout, the feature would allow a sanitized replay of `Gmail.SearchThreads`, `Gmail.GetThread`, and `Asana.CreateTask` from a successful live run. Reviewers could run the workflow locally, inspect the agent's decisions, and understand Arcade's role without seeing private email content or needing access to the builder's Asana workspace.

## Submission Checklist

- [ ] Agent solves a specific real-life apartment-hunting problem.
- [ ] Agent uses Arcade meaningfully for Gmail and Asana.
- [ ] Code is pushed to a public or private GitHub repository.
- [ ] Repository can be cloned and run from README instructions.
- [ ] Asana project setup and custom-field mapping are documented.
- [ ] External resources and AI/tooling assistance are cited.
- [ ] Demo video is recorded.
- [ ] Platform feature recommendation is included.
- [ ] Repository link is emailed to `homework@arcade.dev`.
