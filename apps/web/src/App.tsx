import { Navigate, Route, Routes } from "react-router-dom";

import { WorkspaceShell } from "@/layouts/workspace-shell.js";
import { DashboardPage } from "@/pages/dashboard-page.js";
import { HomePage } from "@/pages/home-page.js";
import { ProjectWorkspacePage } from "@/pages/project-workspace-page.js";

export const App = () => {
  return (
    <Routes>
      <Route path="/" element={<WorkspaceShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="projects" element={<HomePage />} />
        <Route path="projects/:projectId" element={<ProjectWorkspacePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};
