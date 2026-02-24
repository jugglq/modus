import type { ChangeKind, ChangeOperation } from "@modus/shared-types";

const hasKind = (value: string): value is ChangeKind => {
  return value === "move" || value === "replace" || value === "remove";
};

export const parseChange = (command: string): ChangeOperation => {
  const tokens = command.trim().split(/\s+/);
  const kindToken = tokens[0] ?? "replace";
  const kind: ChangeKind = hasKind(kindToken) ? kindToken : "replace";

  const targetToken = tokens.find((token) => token.startsWith("field="));
  const valueToken = tokens.find((token) => token.startsWith("value="));

  const operation: ChangeOperation = {
    kind,
    target: targetToken?.slice("field=".length) ?? "unknown"
  };

  const value = valueToken?.slice("value=".length);
  if (value !== undefined) {
    operation.value = value;
  }

  return operation;
};
