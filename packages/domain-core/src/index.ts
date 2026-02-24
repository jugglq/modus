import type { Project } from "@modus/shared-types";

type ProjectInput = {
  prompt: string;
  goal?: string;
  scope?: string;
  context?: string;
};

const createProjectId = () => {
  return `prj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
};

export const createProject = (input: ProjectInput): Project => {
  const normalizedPrompt = input.prompt.trim();
  const legacyValue = normalizedPrompt;

  return {
    id: createProjectId(),
    prompt: normalizedPrompt,
    goal: input.goal?.trim() || legacyValue,
    scope: input.scope?.trim() || legacyValue,
    context: input.context?.trim() || legacyValue,
    createdAt: new Date().toISOString()
  };
};
