import Arcade from "@arcadeai/arcadejs";

export type ArcadeClient = InstanceType<typeof Arcade>;

export function buildArcadeClient(apiKey?: string): ArcadeClient {
  return new Arcade(apiKey ? { apiKey } : undefined);
}

const authorizedTools = new Set<string>();

export async function authorizeAndRunTool(
  client: ArcadeClient,
  toolName: string,
  input: Record<string, unknown>,
  userId: string,
): Promise<unknown> {
  const authKey = `${userId}:${toolName}`;
  if (!authorizedTools.has(authKey)) {
    const authResponse = await client.tools.authorize({ tool_name: toolName, user_id: userId });
    if (authResponse.status !== "completed") {
      if (authResponse.url) {
        console.log(
          `Click this link to authorize ${toolName}:\n${authResponse.url}\nThe process will continue once authorization completes.`,
        );
      }
      if (authResponse.id) await client.auth.waitForCompletion(authResponse.id);
    }
    authorizedTools.add(authKey);
  }
  const response = await client.tools.execute({ tool_name: toolName, input, user_id: userId });
  return extractOutputValue(response);
}

function extractOutputValue(response: unknown): unknown {
  if (isRecord(response) && isRecord(response.output)) {
    if (isRecord(response.output.error)) {
      const msg = String(response.output.error.message ?? JSON.stringify(response.output.error));
      throw new Error(msg);
    }
    if ("value" in response.output) return response.output.value;
  }
  return response;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
