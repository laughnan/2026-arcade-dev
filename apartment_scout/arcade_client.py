from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


class ArcadeLike(Protocol):
    tools: Any
    auth: Any


@dataclass(frozen=True)
class ToolCall:
    name: str
    input: dict[str, Any]


def extract_output_value(response: Any) -> Any:
    """Normalize Arcade SDK response output objects for this CLI."""
    output = getattr(response, "output", None)
    if output is not None and hasattr(output, "value"):
        return output.value
    if isinstance(response, dict):
        output_dict = response.get("output")
        if isinstance(output_dict, dict) and "value" in output_dict:
            return output_dict["value"]
    return response


def authorize_and_run_tool(client: ArcadeLike, tool_name: str, input: dict[str, Any], user_id: str) -> Any:
    auth_response = client.tools.authorize(tool_name=tool_name, user_id=user_id)

    if getattr(auth_response, "status", None) != "completed":
        url = getattr(auth_response, "url", None)
        if url:
            print(
                f"Click this link to authorize {tool_name}:\n{url}\n"
                "The process will continue once authorization completes."
            )
        client.auth.wait_for_completion(getattr(auth_response, "id"))

    response = client.tools.execute(tool_name=tool_name, input=input, user_id=user_id)
    return extract_output_value(response)


def build_arcade_client(api_key: str | None = None) -> ArcadeLike:
    from arcadepy import Arcade

    if api_key:
        return Arcade(api_key=api_key)
    return Arcade()

