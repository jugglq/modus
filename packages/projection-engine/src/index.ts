import type { Project, ProjectSummary } from "@modus/shared-types";

export const projectSummaryView = (project: Project): ProjectSummary => {
  return {
    prompt: project.prompt,
    versionCount: 1
  };
};
