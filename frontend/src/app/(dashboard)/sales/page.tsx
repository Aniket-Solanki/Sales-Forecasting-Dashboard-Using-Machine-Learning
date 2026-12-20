"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import {
  BarChart3,
  Plus,
  Search,
  Loader2,
  X,
  Download,
  Upload,
  Pencil,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { format, parseISO } from "date-fns";

interface Product {
  id: string;
  sku: string;
  name: string;
}

interface Sale {
  id: number;
  product_id: string;
  date: string;
  units_sold: number;
  revenue: string;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export default function SalesPage() {
  const [sales, setSales] = useState<Sale[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Sale | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [productFilter, setProductFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [productId, setProductId] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [units, setUnits] = useState("");
  const [revenue, setRevenue] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [s, p] = await Promise.all([
        api.get("/sales/?limit=500"),
        api.get("/products/?limit=500"),
      ]);
      setSales(s.data);
      setProducts(p.data);
    } catch {
      toast.error("Failed to load data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const productName = (id: string) =>
    productMap.get(id)?.name || id.slice(0, 8);

  const productSku = (id: string) => productMap.get(id)?.sku || "";

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      if (productFilter && s.product_id !== productFilter) return false;
      if (startDate && s.date < startDate) return false;
      if (endDate && s.date > endDate) return false;
      if (q) {
        const pn = productName(s.product_id).toLowerCase();
        const ps = productSku(s.product_id).toLowerCase();
        return pn.includes(q) || ps.includes(q) || s.date.includes(q);
      }
      return true;
    });
  }, [sales, search, productFilter, startDate, endDate, productMap]);

  const totalUnits = filtered.reduce((a, s) => a + s.units_sold, 0);
  const totalRev = filtered.reduce((a, s) => a + +s.revenue, 0);

  const openAddForm = () => {
    setEditingSale(null);
    setProductId(products[0]?.id || "");
    setDate(new Date().toISOString().slice(0, 10));
    setUnits("");
    setRevenue("");
    setShowForm(true);
  };

  const openEditForm = (sale: Sale) => {
    setEditingSale(sale);
    setProductId(sale.product_id);
    setDate(sale.date);
    setUnits(String(sale.units_sold));
    setRevenue(String(sale.revenue));
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingSale(null);
    setProductId("");
    setDate(new Date().toISOString().slice(0, 10));
    setUnits("");
    setRevenue("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        product_id: productId,
        date,
        units_sold: Math.max(0, parseInt(units, 10) || 0),
        revenue: Math.max(0, parseFloat(revenue) || 0),
      };
      if (editingSale) {
        await api.put(`/sales/${editingSale.id}`, payload);
        toast.success("Sales record updated.");
      } else {
        await api.post("/sales/", payload);
        toast.success("Sales record added.");
      }
      closeForm();
      load();
    } catch (err: any) {
      toast.error(
        err.response?.data?.detail ||
          `Failed to ${editingSale ? "update" : "add"} sales record.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/sales/${deleteTarget.id}`);
      toast.success("Sales record deleted.");
      setDeleteTarget(null);
      if (editingSale?.id === deleteTarget.id) closeForm();
      load();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "Failed to delete record.");
    } finally {
      setDeleting(false);
    }
  };

  const handleImportCSV = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        toast.error("CSV must include a header row and at least one data row.");
        return;
      }

      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const skuIdx =
        headers.indexOf("sku") !== -1
          ? headers.indexOf("sku")
          : headers.indexOf("product_sku");
      const idIdx = headers.indexOf("product_id");
      const dateIdx = headers.indexOf("date");
      const unitsIdx =
        headers.indexOf("units_sold") !== -1
          ? headers.indexOf("units_sold")
          : headers.indexOf("units");
      const revIdx = headers.indexOf("revenue");

      if ((skuIdx === -1 && idIdx === -1) || dateIdx === -1 || unitsIdx === -1 || revIdx === -1) {
        toast.error(
          "CSV must include columns: sku (or product_id), date, units_sold, revenue."
        );
        return;
      }

      const skuToId = new Map<string, string>();
      for (const p of products) skuToId.set(p.sku.toLowerCase(), p.id);

      const items: {
        product_id: string;
        date: string;
        units_sold: number;
        revenue: number;
      }[] = [];

      let unresolved = 0;
      for (const line of lines.slice(1)) {
        const cols = parseCsvLine(line);
        const resolvedId =
          idIdx !== -1 && cols[idIdx]
            ? cols[idIdx]
            : skuIdx !== -1
            ? skuToId.get((cols[skuIdx] || "").toLowerCase())
            : undefined;
        if (!resolvedId) {
          unresolved++;
          continue;
        }
        const rowDate = cols[dateIdx];
        const rowUnits = parseInt(cols[unitsIdx], 10);
        const rowRev = parseFloat(cols[revIdx]);
        if (!rowDate || isNaN(rowUnits) || isNaN(rowRev)) {
          unresolved++;
          continue;
        }
        items.push({
          product_id: resolvedId,
          date: rowDate,
          units_sold: Math.max(0, rowUnits),
          revenue: Math.max(0, rowRev),
        });
      }

      if (items.length === 0) {
        toast.error(
          "No valid sales rows matched existing products. Check your SKUs and format."
        );
        return;
      }

      const res = await api.post("/sales/bulk?upsert=true", items);
      const { created, updated, skipped } = res.data;
      toast.success(
        `Imported: ${created} added, ${updated} updated${
          skipped + unresolved > 0 ? `, ${skipped + unresolved} skipped` : ""
        }.`
      );
      load();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "Failed to import sales CSV.");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const downloadCSV = () => {
    if (filtered.length === 0) {
      toast.error("No data to export");
      return;
    }
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const headers = ["SKU", "Product", "Date", "Units Sold", "Revenue"];
    const csvContent = [
      headers.join(","),
      ...filtered.map(
        (s) =>
          `${esc(productSku(s.product_id))},${esc(
            productName(s.product_id)
          )},${esc(s.date)},${s.units_sold},${s.revenue}`
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", "sales.csv");
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const hasFilters = Boolean(search || productFilter || startDate || endDate);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Sales</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {filtered.length} record{filtered.length !== 1 && "s"} ·{" "}
            <span className="font-mono">{totalUnits.toLocaleString()}</span> units ·{" "}
            <span className="font-mono text-chart-2">
              ${totalRev.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportCSV}
            className="hidden"
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing || products.length === 0}
            className="h-8 text-xs gap-1.5"
            title="Import CSV with columns: sku, date, units_sold, revenue"
          >
            {importing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            Import CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={downloadCSV}
            disabled={filtered.length === 0}
            className="h-8 text-xs gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
          <Button
            size="sm"
            variant={showForm ? "ghost" : "default"}
            onClick={() => (showForm ? closeForm() : openAddForm())}
            className="h-8 text-xs gap-1.5"
          >
            {showForm ? (
              <X className="h-3.5 w-3.5" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            {showForm ? "Cancel" : "Add Record"}
          </Button>
        </div>
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={submit}
          className="rounded-lg border border-border bg-card p-5 space-y-4"
        >
          <h2 className="text-sm font-medium">
            {editingSale ? "Edit Sales Record" : "New Sales Record"}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Product</Label>
              <select
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                required
                className="flex h-8 w-full rounded-md border border-input bg-card px-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="" disabled>
                  Select…
                </option>
                {products.map((p) => (
                  <option key={p.id} value={p.id} className="bg-card text-foreground">
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Date</Label>
              <Input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="h-8 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Units Sold</Label>
              <Input
                type="number"
                min="0"
                placeholder="150"
                value={units}
                onChange={(e) => setUnits(e.target.value)}
                required
                className="h-8 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Revenue ($)</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                placeholder="2999.99"
                value={revenue}
                onChange={(e) => setRevenue(e.target.value)}
                required
                className="h-8 text-sm"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={submitting}
              className="h-8 text-xs gap-1.5"
            >
              {submitting && <Loader2 className="h-3 w-3 animate-spin" />}
              {editingSale ? "Save Changes" : "Add Record"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={closeForm}
              className="h-8 text-xs"
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-56">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search product, SKU, date…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 pl-8 text-sm"
          />
        </div>
        <select
          value={productFilter}
          onChange={(e) => setProductFilter(e.target.value)}
          className="flex h-8 w-full sm:w-48 rounded-md border border-input bg-card px-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <option value="">All Products</option>
          {products.map((p) => (
            <option key={p.id} value={p.id} className="bg-card text-foreground">
              {p.name}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="h-8 w-36 text-xs"
            title="Start date"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <Input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="h-8 w-36 text-xs"
            title="End date"
          />
        </div>
        {hasFilters && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setSearch("");
              setProductFilter("");
              setStartDate("");
              setEndDate("");
            }}
            className="h-8 text-xs text-muted-foreground"
          >
            Clear filters
          </Button>
        )}
      </div>

      {/* Table */}
      <div className="rounded-lg border border-border overflow-x-auto">
        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-muted-foreground gap-1.5">
            <BarChart3 className="h-8 w-8 opacity-20" />
            <p className="text-sm">
              {hasFilters ? "No matching records" : "No sales records yet"}
            </p>
            {!hasFilters && products.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={openAddForm}
                className="mt-2 h-8 text-xs gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                Log your first sale
              </Button>
            )}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/30 text-xs text-muted-foreground">
                <th className="text-left px-4 py-2.5 font-medium">Product</th>
                <th className="text-left px-4 py-2.5 font-medium">Date</th>
                <th className="text-right px-4 py-2.5 font-medium">Units</th>
                <th className="text-right px-4 py-2.5 font-medium">Revenue</th>
                <th className="text-right px-4 py-2.5 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr
                  key={s.id}
                  className="border-b border-border/50 hover:bg-muted/20 transition-colors"
                >
                  <td className="px-4 py-2.5 font-medium">
                    <span>{productName(s.product_id)}</span>
                    {productSku(s.product_id) && (
                      <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                        {productSku(s.product_id)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground text-xs">
                    {format(parseISO(s.date), "MMM d, yyyy")}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono">
                    {s.units_sold.toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-chart-2">
                    ${(+s.revenue).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openEditForm(s)}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                        title="Edit record"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteTarget(s)}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                        title="Delete record"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="rounded-full bg-destructive/10 p-2 text-destructive shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold">Delete sales record?</h3>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Are you sure you want to delete the record for{" "}
                  <span className="font-medium text-foreground">
                    {productName(deleteTarget.product_id)}
                  </span>{" "}
                  on{" "}
                  <span className="font-medium text-foreground">
                    {format(parseISO(deleteTarget.date), "MMM d, yyyy")}
                  </span>{" "}
                  ({deleteTarget.units_sold.toLocaleString()} units, $
                  {(+deleteTarget.revenue).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                  })}
                  )? This action cannot be undone.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="h-8 text-xs"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={confirmDelete}
                disabled={deleting}
                className="h-8 text-xs gap-1.5"
              >
                {deleting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                Delete Record
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
