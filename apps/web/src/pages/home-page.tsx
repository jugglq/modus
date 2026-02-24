import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button.js";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.js";
import { Textarea } from "@/components/ui/textarea.js";
import { createProject, deleteProject, listProjects, updateProject } from "@/lib/api.js";
import { createProjectInputSchema, updateProjectInputSchema } from "@/lib/schemas.js";
import { useUiStore } from "@/store/ui-store.js";

export const HomePage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setProjectContext = useUiStore((state) => state.setProjectContext);

  const [prompt, setPrompt] = useState(
    "预算 20 万左右，在中国买一辆空间大的新能源 SUV，重点看能耗、智驾和保值率。"
  );

  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editPrompt, setEditPrompt] = useState("");

  const [formError, setFormError] = useState<string | null>(null);
  const [manageError, setManageError] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: listProjects
  });

  const createProjectMutation = useMutation({
    mutationFn: createProject,
    onSuccess: async (project) => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      setProjectContext(project.id);
      void navigate(`/projects/${project.id}`);
    },
    onError: (error) => {
      setFormError(error instanceof Error ? error.message : "project_create_failed");
    }
  });

  const handleCreateProject = () => {
    setFormError(null);
    const parsed = createProjectInputSchema.safeParse({ prompt });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "invalid_project_input");
      return;
    }

    createProjectMutation.mutate(parsed.data);
  };

  const updateProjectMutation = useMutation({
    mutationFn: async (projectId: string) => {
      const parsed = updateProjectInputSchema.safeParse({ prompt: editPrompt });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? "invalid_project_input");
      }

      return updateProject(projectId, parsed.data);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      setEditingProjectId(null);
      setManageError(null);
    },
    onError: (error) => {
      setManageError(error instanceof Error ? error.message : "project_update_failed");
    }
  });

  const deleteProjectMutation = useMutation({
    mutationFn: deleteProject,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      setManageError(null);
    },
    onError: (error) => {
      setManageError(error instanceof Error ? error.message : "project_delete_failed");
    }
  });

  const openWorkspace = (projectId: string) => {
    setProjectContext(projectId);
    void navigate(`/projects/${projectId}`);
  };

  const beginEditProject = (project: { id: string; prompt: string }) => {
    setEditingProjectId(project.id);
    setEditPrompt(project.prompt);
    setManageError(null);
  };

  const confirmDeleteProject = (projectId: string) => {
    const ok = window.confirm("确认删除这个 Project 吗？这会清除其 Conversation/Evidence/World 数据。");
    if (!ok) {
      return;
    }
    deleteProjectMutation.mutate(projectId);
  };

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10">
      <Card className="mb-6 w-full border-slate-200/80 bg-white/90 backdrop-blur">
        <CardHeader>
          <CardTitle className="text-2xl">Modus Workspace</CardTitle>
          <CardDescription>
            输入一段需求 Prompt，创建 Project，然后进入 Chat / Evidence / World 工作区。
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid gap-2 text-sm font-medium">
            <p>Prompt</p>
            <Textarea
              aria-label="Prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
            />
          </div>
          {formError ? <p className="text-sm text-red-600">{formError}</p> : null}
          <div>
            <Button onClick={handleCreateProject} disabled={createProjectMutation.isPending}>
              {createProjectMutation.isPending ? "Creating..." : "Create Project"}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="w-full border-slate-200/80 bg-white/90 backdrop-blur">
        <CardHeader>
          <CardTitle>Projects</CardTitle>
          <CardDescription>在这里做 Project 的增删改查，并进入工作区触发 agent 对话。</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {projectsQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading projects...</p> : null}
          {manageError ? <p className="text-sm text-red-600">{manageError}</p> : null}

          {(projectsQuery.data ?? []).map((project) => {
            const isEditing = editingProjectId === project.id;
            return (
              <div key={project.id} className="rounded-lg border border-border bg-white p-4">
                {isEditing ? (
                  <div className="grid gap-2">
                    <Textarea value={editPrompt} onChange={(event) => setEditPrompt(event.target.value)} />
                    <div className="flex gap-2">
                      <Button
                        onClick={() => updateProjectMutation.mutate(project.id)}
                        disabled={updateProjectMutation.isPending}
                      >
                        {updateProjectMutation.isPending ? "Saving..." : "Save"}
                      </Button>
                      <Button variant="outline" onClick={() => setEditingProjectId(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-2">
                    <p className="text-xs text-muted-foreground">{project.id}</p>
                    <p className="text-base font-semibold">{project.prompt}</p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button size="sm" onClick={() => openWorkspace(project.id)}>
                        Open Workspace
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => beginEditProject(project)}>
                        <Pencil className="mr-1 h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => confirmDeleteProject(project.id)}>
                        <Trash2 className="mr-1 h-3.5 w-3.5" />
                        Delete
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {projectsQuery.data && projectsQuery.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">暂无 project。先创建一个。</p>
          ) : null}
        </CardContent>
      </Card>
    </main>
  );
};
