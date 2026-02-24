import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";
import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getLatestWorldSnapshot, listEvidence, listProjects } from "@/lib/api";

const sourceOrder = ["tool_result", "mcp_result", "manual", "assistant_message", "user_message"] as const;
const sourceLabels: Record<(typeof sourceOrder)[number], string> = {
  tool_result: "Tool",
  mcp_result: "MCP",
  manual: "Manual",
  assistant_message: "Assistant",
  user_message: "User"
};

const evidenceChartConfig = {
  total: {
    label: "Evidence",
    color: "hsl(var(--chart-1))"
  }
} satisfies ChartConfig;

const formatDate = (isoTime: string) => {
  const value = Date.parse(isoTime);
  if (Number.isNaN(value)) {
    return isoTime;
  }

  return new Date(value).toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
};

export const DashboardPage = () => {
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: listProjects
  });
  const projects = projectsQuery.data ?? [];

  useEffect(() => {
    if (projects.length === 0) {
      setActiveProjectId(null);
      return;
    }

    setActiveProjectId((previous) => {
      if (previous && projects.some((project) => project.id === previous)) {
        return previous;
      }

      return projects[0]?.id ?? null;
    });
  }, [projects]);

  const activeProject = useMemo(() => {
    if (!activeProjectId) {
      return null;
    }

    return projects.find((project) => project.id === activeProjectId) ?? null;
  }, [activeProjectId, projects]);

  const evidenceQuery = useQuery({
    queryKey: ["evidence", activeProjectId],
    enabled: Boolean(activeProjectId),
    queryFn: async () => {
      if (!activeProjectId) {
        return [];
      }

      const payload = await listEvidence(activeProjectId);
      return payload.evidence;
    }
  });

  const worldQuery = useQuery({
    queryKey: ["world", activeProjectId, "latest"],
    enabled: Boolean(activeProjectId),
    queryFn: async () => {
      if (!activeProjectId) {
        return null;
      }

      return getLatestWorldSnapshot(activeProjectId);
    }
  });

  const evidence = evidenceQuery.data ?? [];
  const world = worldQuery.data ?? null;
  const externalEvidenceCount = evidence.filter(
    (item) => item.sourceType === "tool_result" || item.sourceType === "mcp_result"
  ).length;
  const linkedSourcesCount = evidence.filter((item) => Boolean(item.sourceUrl)).length;
  const latestEvidence = evidence[0];

  const evidenceBySource = useMemo(() => {
    return sourceOrder
      .map((sourceType) => {
        return {
          sourceType,
          sourceLabel: sourceLabels[sourceType],
          total: evidence.filter((item) => item.sourceType === sourceType).length
        };
      })
      .filter((item) => item.total > 0);
  }, [evidence]);

  const chartData = evidenceBySource.length > 0 ? evidenceBySource : [];

  return (
    <main className="@container/main flex flex-1 flex-col gap-4 py-4 md:gap-6 md:py-6">
      <div className="px-4 lg:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/90 px-4 py-3 shadow-sm backdrop-blur">
          <div className="space-y-1">
            <p className="text-sm font-semibold">Modus Real-Time Dashboard</p>
            <p className="text-xs text-muted-foreground">
              下面卡片与图表来自真实接口：Projects / Evidence / World Snapshot。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select
              value={activeProjectId ?? ""}
              onValueChange={(value) => setActiveProjectId(value)}
              disabled={projects.length === 0}
            >
              <SelectTrigger className="w-[280px]">
                <SelectValue placeholder="选择一个 Project" />
              </SelectTrigger>
              <SelectContent>
                {projects.map((project) => (
                  <SelectItem key={project.id} value={project.id}>
                    {project.prompt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button asChild size="sm" variant="outline">
              <Link to="/projects">Manage Projects</Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 px-4 lg:grid-cols-2 xl:grid-cols-4 lg:px-6">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Projects</CardDescription>
                  <CardTitle className="text-3xl">{projects.length}</CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  当前 workspace 下总项目数量
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Evidence (Active Project)</CardDescription>
                  <CardTitle className="text-3xl">{evidence.length}</CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  外部证据 {externalEvidenceCount} 条，含来源链接 {linkedSourcesCount} 条
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>World Snapshot</CardDescription>
                  <CardTitle className="text-3xl">
                    {world ? `v${world.version}` : "--"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  实体 {world?.entities.length ?? 0} 个，关系 {world?.edges.length ?? 0} 条
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Last Evidence Time</CardDescription>
                  <CardTitle className="text-xl">
                    {latestEvidence ? formatDate(latestEvidence.createdAt) : "--"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="truncate text-xs text-muted-foreground">
                  {latestEvidence?.title ?? "暂无 evidence"}
                </CardContent>
              </Card>
      </div>

      <div className="grid gap-4 px-4 lg:grid-cols-5 lg:px-6">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Evidence By Source</CardTitle>
            <CardDescription>
              {activeProject
                ? `Project: ${activeProject.prompt}`
                : "选择 Project 后查看 evidence 分布"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {evidenceQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading evidence...</p>
            ) : evidenceQuery.error ? (
              <p className="text-sm text-destructive">evidence 拉取失败</p>
            ) : chartData.length === 0 ? (
              <p className="text-sm text-muted-foreground">暂无 evidence 数据</p>
            ) : (
              <ChartContainer config={evidenceChartConfig} className="h-[280px] w-full">
                <BarChart data={chartData}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="sourceLabel" tickLine={false} axisLine={false} tickMargin={10} />
                  <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
                  <Bar dataKey="total" fill="var(--color-total)" radius={8} />
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Active Project</CardTitle>
            <CardDescription>当前选中项目的关键信息</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!activeProject ? (
              <p className="text-muted-foreground">暂无项目</p>
            ) : (
              <>
                <div>
                  <p className="text-xs text-muted-foreground">Prompt</p>
                  <p className="font-medium">{activeProject.prompt}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Created</p>
                  <p>{formatDate(activeProject.createdAt)}</p>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {sourceOrder.map((sourceType) => {
                    const total = evidence.filter((item) => item.sourceType === sourceType).length;
                    if (total === 0) {
                      return null;
                    }
                    return (
                      <Badge key={sourceType} variant="secondary">
                        {sourceLabels[sourceType]}: {total}
                      </Badge>
                    );
                  })}
                </div>
                <div className="pt-2">
                  <Button asChild className="w-full">
                    <Link to={`/projects/${activeProject.id}`}>Open Workspace</Link>
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="px-4 lg:px-6">
        <Card>
          <CardHeader>
            <CardTitle>Projects Snapshot</CardTitle>
            <CardDescription>快速查看并跳转到项目工作区</CardDescription>
          </CardHeader>
          <CardContent>
            {projectsQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading projects...</p>
            ) : projectsQuery.error ? (
              <p className="text-sm text-destructive">project 列表拉取失败</p>
            ) : projects.length === 0 ? (
              <p className="text-sm text-muted-foreground">暂无 project，请先创建。</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Prompt</TableHead>
                    <TableHead className="hidden lg:table-cell">Prompt (Full)</TableHead>
                    <TableHead className="hidden md:table-cell">Created At</TableHead>
                    <TableHead className="w-[140px] text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {projects.map((project) => {
                    const isActive = project.id === activeProjectId;
                    return (
                      <TableRow key={project.id}>
                        <TableCell className="max-w-[480px]">
                          <div className="flex items-center gap-2">
                            {isActive ? <Badge variant="outline">Active</Badge> : null}
                            <span className="truncate font-medium">{project.prompt}</span>
                          </div>
                        </TableCell>
                        <TableCell className="hidden max-w-[280px] truncate lg:table-cell">
                          {project.prompt}
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          {formatDate(project.createdAt)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button asChild size="sm" variant="outline">
                            <Link to={`/projects/${project.id}`}>Open</Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
};
