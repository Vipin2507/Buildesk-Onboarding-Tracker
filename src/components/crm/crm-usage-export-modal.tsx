import { useEffect, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  CRM_USAGE_EXPORT_COLUMNS,
  CRM_USAGE_EXPORT_DEFAULT_COLUMN_IDS,
  downloadCrmUsageExport,
  type CrmUsageExportColumnId,
  type CrmUsageExportRow,
} from "@/lib/crm-usage-export";
import { cn } from "@/lib/utils";

export function CrmUsageExportModal({
  open,
  onOpenChange,
  rows,
  range,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rows: CrmUsageExportRow[];
  range: { from: string; to: string };
}) {
  const [selected, setSelected] = useState<Set<CrmUsageExportColumnId>>(
    () => new Set(CRM_USAGE_EXPORT_DEFAULT_COLUMN_IDS),
  );

  useEffect(() => {
    if (open) setSelected(new Set(CRM_USAGE_EXPORT_DEFAULT_COLUMN_IDS));
  }, [open]);

  const allSelected = selected.size === CRM_USAGE_EXPORT_COLUMNS.length;
  const noneSelected = selected.size === 0;

  function toggleColumn(id: CrmUsageExportColumnId, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function handleExport() {
    if (!rows.length) {
      toast.error("No accounts to export", {
        description: "Adjust the window or filters to include accounts in the export.",
      });
      return;
    }
    if (!selected.size) {
      toast.error("Select at least one column");
      return;
    }
    try {
      const columnIds = CRM_USAGE_EXPORT_COLUMNS.filter((column) => selected.has(column.id)).map(
        (column) => column.id,
      );
      downloadCrmUsageExport(rows, columnIds, range);
      toast.success(`Exported ${rows.length} ${rows.length === 1 ? "account" : "accounts"}`);
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Export failed");
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="flex max-h-[90vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
        <AlertDialogHeader className="shrink-0 border-b px-5 py-4 text-left">
          <AlertDialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4" />
            Export usage
          </AlertDialogTitle>
          <AlertDialogDescription>
            Choose columns to include. The file uses the current window ({range.from} to {range.to}) and filters
            {rows.length === 1 ? " (1 account)" : ` (${rows.length} accounts)`}.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs"
              disabled={allSelected}
              onClick={() => setSelected(new Set(CRM_USAGE_EXPORT_COLUMNS.map((column) => column.id)))}
            >
              Select all
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs"
              disabled={noneSelected}
              onClick={() => setSelected(new Set())}
            >
              Clear all
            </Button>
            <span className="text-xs text-muted-foreground">
              {selected.size} of {CRM_USAGE_EXPORT_COLUMNS.length} columns selected
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {CRM_USAGE_EXPORT_COLUMNS.map((column) => {
              const checked = selected.has(column.id);
              return (
                <label
                  key={column.id}
                  htmlFor={`usage-export-${column.id}`}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors",
                    checked ? "border-primary/40 bg-primary/5" : "border-border",
                  )}
                >
                  <Checkbox
                    id={`usage-export-${column.id}`}
                    checked={checked}
                    onCheckedChange={(value) => toggleColumn(column.id, value === true)}
                  />
                  <Label htmlFor={`usage-export-${column.id}`} className="cursor-pointer font-normal">
                    {column.label}
                  </Label>
                </label>
              );
            })}
          </div>
        </div>

        <AlertDialogFooter className="shrink-0 border-t px-5 py-3">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button type="button" className="gap-1.5" disabled={!rows.length || noneSelected} onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            Export Excel
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
