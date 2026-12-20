"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import {
  Package,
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
  category: string;
  created_at: string;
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

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get("/products/?limit=500");
      setProducts(res.data);
    } catch {
      toast.error("Failed to load products.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category))).sort(),
    [products]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCategory = !categoryFilter || p.category === categoryFilter;
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [products, search, categoryFilter]);

  const openAddForm = () => {
    setEditingProduct(null);
    setSku("");
    setName("");
    setCategory("");
    setShowForm(true);
  };

  const openEditForm = (product: Product) => {
    setEditingProduct(product);
    setSku(product.sku);
    setName(product.name);
    setCategory(product.category);
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingProduct(null);
    setSku("");
    setName("");
    setCategory("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (editingProduct) {
        await api.put(`/products/${editingProduct.id}`, {
          sku: sku.trim(),
          name: name.trim(),
          category: category.trim(),
        });
        toast.success(`Product "${name.trim()}" updated.`);
      } else {
        await api.post("/products/", {
          sku: sku.trim(),
          name: name.trim(),
          category: category.trim(),
        });
        toast.success(`Product "${name.trim()}" created.`);
      }
      closeForm();
      load();
    } catch (err: any) {
      toast.error(
        err.response?.data?.detail ||
          `Failed to ${editingProduct ? "update" : "create"} product.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/products/${deleteTarget.id}`);
      toast.success(`Removed "${deleteTarget.name}".`);
      setDeleteTarget(null);
      if (editingProduct?.id === deleteTarget.id) {
        closeForm();
      }
      load();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "Failed to remove product.");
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
      if (lines.length === 0) {
        toast.error("CSV file is empty.");
        return;
      }

      const firstCols = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
      const hasHeader =
        firstCols.includes("sku") ||
        firstCols.includes("name") ||
        firstCols.includes("category");
      const dataLines = hasHeader ? lines.slice(1) : lines;

      const skuIdx = hasHeader ? firstCols.indexOf("sku") : 0;
      const nameIdx = hasHeader ? firstCols.indexOf("name") : 1;
      const catIdx = hasHeader ? firstCols.indexOf("category") : 2;

      if (skuIdx === -1 || nameIdx === -1 || catIdx === -1) {
        toast.error("CSV must include sku, name, and category columns.");
        return;
      }

      const items = dataLines
        .map((line) => {
          const cols = parseCsvLine(line);
          return {
            sku: cols[skuIdx] || "",
            name: cols[nameIdx] || "",
            category: cols[catIdx] || "",
          };
        })
        .filter((item) => item.sku && item.name && item.category);

      if (items.length === 0) {
        toast.error("No valid product rows found in CSV.");
        return;
      }

      const res = await api.post("/products/bulk", items);
      const { created, skipped } = res.data;
      toast.success(
        `Imported ${created} product${created !== 1 ? "s" : ""}${
          skipped > 0 ? ` (${skipped} skipped)` : ""
        }.`
      );
      load();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "Failed to import CSV.");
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
    const headers = ["SKU", "Name", "Category", "Created At"];
    const csvContent = [
      headers.join(","),
      ...filtered.map(
        (p) => `${esc(p.sku)},${esc(p.name)},${esc(p.category)},${esc(p.created_at)}`
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", "products.csv");
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Products</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {products.length} product{products.length !== 1 && "s"} in catalogue
            {categories.length > 0 && ` · ${categories.length} categories`}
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
            disabled={importing}
            className="h-8 text-xs gap-1.5"
            title="Import CSV with columns: sku, name, category"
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
            className="h-8 text-xs gap-1.5"
            disabled={filtered.length === 0}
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
            {showForm ? "Cancel" : "Add Product"}
          </Button>
        </div>
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={submit}
          className="rounded-lg border border-border bg-card p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium">
              {editingProduct ? "Edit Product" : "New Product"}
            </h2>
            {editingProduct && (
              <span className="text-xs text-muted-foreground font-mono">
                {editingProduct.sku}
              </span>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor="sku">
                SKU
              </Label>
              <Input
                id="sku"
                placeholder="ELEC-001"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                required
                className="h-8 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor="name">
                Name
              </Label>
              <Input
                id="name"
                placeholder="Wireless Headphones"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="h-8 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor="cat">
                Category
              </Label>
              <Input
                id="cat"
                placeholder="Electronics"
                list="product-categories"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                required
                className="h-8 text-sm"
              />
              <datalist id="product-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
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
              {editingProduct ? "Save Changes" : "Create Product"}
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

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative max-w-xs flex-1">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by name, SKU, or category…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 pl-8 text-sm"
          />
        </div>
        {categories.length > 0 && (
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="flex h-8 w-full sm:w-48 rounded-md border border-input bg-card px-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c} className="bg-card text-foreground">
                {c}
              </option>
            ))}
          </select>
        )}
        {(search || categoryFilter) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setSearch("");
              setCategoryFilter("");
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
            <Package className="h-8 w-8 opacity-20" />
            <p className="text-sm">
              {search || categoryFilter ? "No matching products" : "No products yet"}
            </p>
            {!search && !categoryFilter && (
              <Button
                size="sm"
                variant="outline"
                onClick={openAddForm}
                className="mt-2 h-8 text-xs gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                Add your first product
              </Button>
            )}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/30 text-xs text-muted-foreground">
                <th className="text-left px-4 py-2.5 font-medium">Name</th>
                <th className="text-left px-4 py-2.5 font-medium">SKU</th>
                <th className="text-left px-4 py-2.5 font-medium">Category</th>
                <th className="text-left px-4 py-2.5 font-medium">Created</th>
                <th className="text-right px-4 py-2.5 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr
                  key={p.id}
                  className="border-b border-border/50 hover:bg-muted/20 transition-colors"
                >
                  <td className="px-4 py-2.5 font-medium">{p.name}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                    {p.sku}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="inline-flex items-center rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                      {p.category}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground text-xs">
                    {format(parseISO(p.created_at), "MMM d, yyyy")}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openEditForm(p)}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                        title="Edit product"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteTarget(p)}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                        title="Remove product"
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
                <h3 className="text-sm font-semibold">Remove product?</h3>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Are you sure you want to remove{" "}
                  <span className="font-medium text-foreground">
                    {deleteTarget.name}
                  </span>{" "}
                  (<span className="font-mono">{deleteTarget.sku}</span>)? All
                  associated sales history and forecast records for this product
                  will also be permanently deleted.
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
                Remove Product
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
