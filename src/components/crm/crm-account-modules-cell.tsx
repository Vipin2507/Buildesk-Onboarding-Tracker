type ModuleChip = { key: string; label: string; progress: number };

type Props = {
  modules: ModuleChip[];
};

function barTone(value: number) {
  if (value >= 100) return "bg-success";
  if (value >= 60) return "bg-primary";
  if (value >= 30) return "bg-warning";
  return "bg-destructive";
}

export function CrmAccountModulesCell({ modules }: Props) {
  if (modules.length === 0) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }

  return (
    <div className="w-full min-w-[11rem] space-y-1.5 text-left">
      {modules.map((mod) => {
        const progress = Math.max(0, Math.min(100, Math.round(mod.progress)));
        return (
          <div key={mod.key} className="min-w-0" title={`${mod.label} · ${progress}%`}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="min-w-0 truncate text-[11px] font-medium leading-4 text-foreground">
                {mod.label}
              </span>
              <span className="shrink-0 text-[10px] font-medium tabular-nums text-muted-foreground">
                {progress}%
              </span>
            </div>
            <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full ${barTone(progress)}`}
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
