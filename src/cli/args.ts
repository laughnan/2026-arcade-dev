const DEFAULT_FIXTURE = "fixtures/craigslist_listing_email.txt";
const DEFAULT_QUERY = "";

export interface CliArgs {
  query: string;
  maxThreads: number;
  dryRun: boolean;
  listThreads: boolean;
  fixture?: string;
  asanaFromReport?: string;
  openaiModel?: string;
  agentTimeout: number;
  output: string;
}

export function parseArgs(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): CliArgs {
  const args: CliArgs = {
    query: DEFAULT_QUERY,
    maxThreads: Number.parseInt(env.MAX_THREADS || "10", 10),
    dryRun: false,
    listThreads: false,
    openaiModel: env.OPENAI_MODEL || undefined,
    agentTimeout: Number.parseInt(env.AGENT_PARSE_TIMEOUT || "120", 10),
    output: "apartment-import-report.json",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--query") args.query = requireValue(argv, ++index, arg);
    else if (arg === "--max-threads")
      args.maxThreads = Number.parseInt(requireValue(argv, ++index, arg), 10);
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--list-threads") args.listThreads = true;
    else if (arg === "--dry-run-asana")
      args.asanaFromReport =
        argv[index + 1] && !argv[index + 1].startsWith("--") ? argv[++index] : args.output;
    else if (arg === "--fixture")
      args.fixture =
        argv[index + 1] && !argv[index + 1].startsWith("--") ? argv[++index] : DEFAULT_FIXTURE;
    else if (arg === "--openai-model") args.openaiModel = requireValue(argv, ++index, arg);
    else if (arg === "--agent-timeout")
      args.agentTimeout = Number.parseInt(requireValue(argv, ++index, arg), 10);
    else if (arg === "--output") args.output = requireValue(argv, ++index, arg);
    else if (arg === "-h" || arg === "--help") {
      printHelp();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function requireValue(argv: string[], index: number, flag: string): string {
  const value = argv[index];
  if (!value || value.startsWith("--")) throw new Error(`Missing value for ${flag}`);
  return value;
}

function printHelp(): void {
  console.log(`Usage: apartment-scout [options]

Options:
  --max-threads <n>           Maximum unread inbox threads to inspect (default: 10)
  --query <query>             Optional Gmail body keyword filter; omitted means all unread inbox threads
  --list-threads              List unread inbox threads from Gmail and exit (1 tool call, no OpenAI)
  --dry-run                   Write report without creating Asana tasks or trashing threads
  --dry-run-asana [path]      Push listings from an existing JSON report to Asana (skips Gmail)
  --fixture [path]            Parse a local fixture email file (no Gmail or OpenAI required)
  --openai-model <model>      OpenAI model for listing extraction
  --agent-timeout <seconds>   Per-thread timeout for OpenAI extraction (default: 120)
  --output <path>             JSON report path
`);
}
