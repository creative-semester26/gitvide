"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Search, Star, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { AvatarFallbackCircle } from "@/components/avatar-fallback-circle";
import { apiGet } from "@/lib/api";
import type { Repository } from "@/lib/domains/github";
import { cn } from "@/lib/utils";

export default function GithubConnectPage() {
  const [query, setQuery] = useState("");
  const [connectedId, setConnectedId] = useState<string | null>("r1");
  const [repositories, setRepositories] = useState<Repository[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<Repository[]>("/api/github/repositories").then((data) => {
      if (!cancelled) setRepositories(data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = (repositories ?? []).filter((repo) =>
    repo.name.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-6 text-2xl font-semibold text-foreground">
        GitHub Repository 연결
      </h1>

      <div className="mb-6 flex items-center gap-3 rounded-md border border-border bg-card px-4 py-3">
        <AvatarFallbackCircle label="나" className="h-9 w-9" />
        <div>
          <p className="text-sm font-medium text-foreground">testuser</p>
          <p className="text-xs text-muted-foreground">GitHub 계정 연동됨</p>
        </div>
      </div>

      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Repository 검색"
          className="pl-9"
        />
      </div>

      <div className="space-y-3">
        {repositories === null &&
          Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="border-border bg-card">
              <CardContent className="flex items-center justify-between gap-4 pt-6">
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-full max-w-xs" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <Skeleton className="h-8 w-16 shrink-0" />
              </CardContent>
            </Card>
          ))}
        {repositories !== null &&
          filtered.map((repo) => {
          const connected = connectedId === repo.id;
          return (
            <Card key={repo.id} className="border-border bg-card">
              <CardContent className="flex items-center justify-between gap-4 pt-6">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {repo.name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {repo.description}
                  </p>
                  <div className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
                    <Badge variant="outline" className="border-border text-muted-foreground">
                      {repo.language}
                    </Badge>
                    <span className="flex items-center gap-1">
                      <Star className="h-3 w-3" />
                      {repo.stars}
                    </span>
                    <span>{repo.updatedAt}</span>
                  </div>
                </div>
                <Button
                  onClick={() => setConnectedId(connected ? null : repo.id)}
                  variant={connected ? "outline" : "default"}
                  className={cn(
                    "shrink-0 gap-1.5",
                    connected
                      ? "border-primary/40 text-primary hover:bg-accent hover:text-accent-foreground"
                      : "bg-primary text-primary-foreground hover:bg-primary/90"
                  )}
                >
                  {connected && <Check className="h-4 w-4" />}
                  {connected ? "연결됨" : "연결"}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Button
        disabled={!connectedId}
        onClick={() => {
          const repo = (repositories ?? []).find((r) => r.id === connectedId);
          toast.success(`${repo?.name ?? "Repository"} 연결을 확인했어요`);
        }}
        className="mt-6 w-full bg-primary text-primary-foreground hover:bg-primary/90"
      >
        연결 확인
      </Button>
    </div>
  );
}
