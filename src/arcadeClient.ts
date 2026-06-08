import Arcade from "@arcadeai/arcadejs";

export type ArcadeClient = InstanceType<typeof Arcade>;

export function buildArcadeClient(apiKey?: string): ArcadeClient {
  return new Arcade(apiKey ? { apiKey } : undefined);
}

export async function authorizeAndRunTool(
  client: ArcadeClient,
  toolName: string,
  input: Record<string, unknown>,
  userId: string,
): Promise<unknown> {
  const authResponse = await client.tools.authorize({ tool_name: toolName, user_id: userId });
  if (authResponse.status !== "completed") {
    if (authResponse.url) {
      console.log(`Click this link to authorize ${toolName}:\n${authResponse.url}\nThe process will continue once authorization completes.`);
    }
    if (authResponse.id) await client.auth.waitForCompletion(authResponse.id);
  }
  const response = await client.tools.execute({ tool_name: toolName, input, user_id: userId });
  return extractOutputValue(response);
}

function extractOutputValue(response: unknown): unknown {
  if (isRecord(response) && isRecord(response.output) && "value" in response.output) {
    return response.output.value;
  }
  return response;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
