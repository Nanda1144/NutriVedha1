import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Package,
  AlertTriangle,
  IndianRupee,
  Sigma,
} from 'lucide-react';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Select } from '../components/common/Select';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';
import { DataTable, Column } from '../components/common/DataTable';
import { Pagination } from '../components/common/Pagination';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { adminMarketplaceService } from '../services/adminMarketplaceService';
import { AdminProduct, ProductCategory, StockStatus } from '../types';
import { useAdminNotificationStore } from '../store/useAdminNotificationStore';

const PAGE_SIZE = 10;

const categoryOptions = [
  { value: 'HERBAL_SUPPLEMENTS', label: 'Herbal Supplements' },
  { value: 'AYURVEDIC_FOODS', label: 'Ayurvedic Foods & Ghee' },
  { value: 'ORGANIC_CROPS', label: 'Direct Farm Organic Crops' },
  { value: 'WELLNESS_OILS', label: 'Medicated Oils & Tailas' },
  { value: 'TEAS_INFUSIONS', label: 'Herbal Teas & Kwaths' },
];

const pretty = (value: string) =>
  value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

export const ProductManagement: React.FC = () => {
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Partial<AdminProduct>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminProduct | null>(null);

  const { addToast } = useAdminNotificationStore();

  const fetchCatalog = async () => {
    setIsLoading(true);
    try {
      const res = await adminMarketplaceService.getProducts({ page: 1, limit: 500 });
      setProducts(res.data);
    } catch {
      addToast('ERROR', 'Failed to load product catalog.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCatalog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stats = useMemo(
    () => ({
      total: products.length,
      inStock: products.filter((p) => p.status === 'IN_STOCK').length,
      lowStock: products.filter((p) => p.status === 'LOW_STOCK').length,
      outOfStock: products.filter((p) => p.status === 'OUT_OF_STOCK').length,
      inventoryValue: products.reduce((sum, p) => sum + (p.discountPrice || p.price) * p.stock, 0),
    }),
    [products]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory = categoryFilter === 'ALL' || product.category === categoryFilter;
      const matchesStatus = statusFilter === 'ALL' || product.status === statusFilter;
      const matchesQuery =
        !query ||
        product.name.toLowerCase().includes(query) ||
        product.sanskritName.toLowerCase().includes(query) ||
        product.sku.toLowerCase().includes(query);
      return matchesCategory && matchesStatus && matchesQuery;
    });
  }, [products, search, categoryFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await adminMarketplaceService.saveProduct(editingProduct);
      addToast('SUCCESS', `Saved product "${editingProduct.name || 'Catalog Item'}".`);
      setProductModalOpen(false);
      setEditingProduct({});
      fetchCatalog();
    } catch (err: any) {
      addToast('ERROR', err.message || 'Failed to save product.');
    } finally {
      setIsSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await adminMarketplaceService.deleteProduct(deleteTarget.id);
      addToast('SUCCESS', `"${deleteTarget.name}" retired from the catalog.`);
      setDeleteTarget(null);
      fetchCatalog();
    } catch {
      addToast('ERROR', 'Failed to delete product.');
    }
  };

  const columns: Column<AdminProduct>[] = [
    {
      header: 'Product',
      cell: (p) => (
        <div className="flex items-center gap-2.5">
          <img src={p.imageUrl} alt={p.name} className="w-10 h-10 rounded-lg object-cover border border-surface-border" />
          <div className="min-w-0">
            <p className="font-semibold text-ink truncate max-w-[220px]">{p.name}</p>
            <p className="text-[11px] text-ink-muted truncate max-w-[220px]">{p.sanskritName} · {p.sku}</p>
          </div>
        </div>
      ),
    },
    {
      header: 'Category',
      cell: (p) => <Badge variant="neutral" size="sm">{pretty(p.category)}</Badge>,
    },
    {
      header: 'Price',
      cell: (p) => (
        <div>
          <span className="font-bold text-forest">₹{p.discountPrice || p.price}</span>
          {p.discountPrice && <span className="text-[11px] text-ink-muted line-through ml-1.5">₹{p.price}</span>}
        </div>
      ),
    },
    {
      header: 'Stock',
      cell: (p) => (
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-ink">{p.stock}</span>
          {p.stock === 0 && <Badge variant="danger" size="sm">Out</Badge>}
          {p.stock > 0 && p.stock < 20 && <Badge variant="warning" size="sm">Low</Badge>}
        </div>
      ),
    },
    {
      header: 'Sales',
      cell: (p) => <span className="text-ink-muted">{p.salesCount.toLocaleString()}</span>,
    },
    {
      header: 'Status',
      cell: (p) => (
        <Badge
          variant={p.status === 'IN_STOCK' ? 'success' : p.status === 'LOW_STOCK' ? 'warning' : p.status === 'DRAFT' ? 'neutral' : 'danger'}
          size="sm"
        >
          {pretty(p.status)}
        </Badge>
      ),
    },
    {
      header: 'Actions',
      className: 'text-right',
      cell: (p) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditingProduct(p);
              setProductModalOpen(true);
            }}
            aria-label="Edit product"
          >
            <Pencil className="w-4 h-4 text-forest" />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(p)} aria-label="Delete product">
            <Trash2 className="w-4 h-4 text-state-error" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-3 border-b border-surface-border">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest">Product Management</h1>
          <p className="text-xs text-ink-muted mt-1 max-w-2xl">
            Curate the herbal apothecary catalog: pricing, stock health, supplier sourcing and publishing status.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          icon={<Plus className="w-4 h-4" />}
          onClick={() => {
            setEditingProduct({
              status: 'IN_STOCK',
              category: 'HERBAL_SUPPLEMENTS',
              doshaTags: ['Tridoshic'],
              stock: 50,
            });
            setProductModalOpen(true);
          }}
        >
          Add Product
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Total Products', value: stats.total, icon: Package, tone: 'text-ink' },
          { label: 'Low Stock', value: stats.lowStock, icon: AlertTriangle, tone: 'text-state-warning' },
          { label: 'Out of Stock', value: stats.outOfStock, icon: Sigma, tone: 'text-state-error' },
          {
            label: 'Inventory Value',
            value: `₹${(stats.inventoryValue / 100000).toFixed(1)}L`,
            icon: IndianRupee,
            tone: 'text-forest',
          },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label} className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{stat.label}</p>
                <Icon className="w-4 h-4 text-ink-muted" />
              </div>
              <p className={`text-2xl font-bold mt-1 ${stat.tone}`}>{stat.value}</p>
            </Card>
          );
        })}
      </div>

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <Input
              placeholder="Search by product, Sanskrit name or SKU..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              icon={<Search className="w-4 h-4" />}
            />
          </div>
          <Select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            options={[{ value: 'ALL', label: 'All categories' }, ...categoryOptions]}
          />
          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'All statuses' },
              { value: 'IN_STOCK', label: 'In stock' },
              { value: 'LOW_STOCK', label: 'Low stock' },
              { value: 'OUT_OF_STOCK', label: 'Out of stock' },
              { value: 'DRAFT', label: 'Draft' },
            ]}
          />
        </div>
      </Card>

      {isLoading ? (
        <div className="py-16">
          <LoadingSpinner size="lg" text="Loading product catalog..." />
        </div>
      ) : (
        <div className="space-y-0">
          <DataTable columns={columns} data={paged} keyExtractor={(p) => p.id} emptyMessage="No products match these filters." />
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setPage}
            totalItems={filtered.length}
            pageSize={PAGE_SIZE}
          />
        </div>
      )}

      {productModalOpen && (
        <Modal
          isOpen={productModalOpen}
          onClose={() => setProductModalOpen(false)}
          title={editingProduct.id ? 'Edit product' : 'Add product'}
          maxWidth="lg"
        >
          <form onSubmit={handleSaveProduct} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Product name"
                value={editingProduct.name || ''}
                onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                required
              />
              <Input
                label="Sanskrit / botanical name"
                value={editingProduct.sanskritName || ''}
                onChange={(e) => setEditingProduct({ ...editingProduct, sanskritName: e.target.value })}
                required
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select
                label="Category"
                value={editingProduct.category || 'HERBAL_SUPPLEMENTS'}
                onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value as ProductCategory })}
                options={categoryOptions}
              />
              <Input
                label="Base price (₹)"
                type="number"
                value={editingProduct.price || 0}
                onChange={(e) => setEditingProduct({ ...editingProduct, price: Number(e.target.value) })}
                required
              />
              <Input
                label="Discounted price (₹)"
                type="number"
                value={editingProduct.discountPrice || ''}
                onChange={(e) => setEditingProduct({ ...editingProduct, discountPrice: Number(e.target.value) || undefined })}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label="Stock quantity"
                type="number"
                value={editingProduct.stock || 0}
                onChange={(e) => setEditingProduct({ ...editingProduct, stock: Number(e.target.value) })}
                required
              />
              <Input
                label="SKU"
                value={editingProduct.sku || ''}
                onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                placeholder="NV-ASH-001"
                required
              />
              <Select
                label="Status"
                value={editingProduct.status || 'IN_STOCK'}
                onChange={(e) => setEditingProduct({ ...editingProduct, status: e.target.value as StockStatus })}
                options={[
                  { value: 'IN_STOCK', label: 'In stock' },
                  { value: 'LOW_STOCK', label: 'Low stock' },
                  { value: 'OUT_OF_STOCK', label: 'Out of stock' },
                  { value: 'DRAFT', label: 'Draft' },
                ]}
              />
            </div>
            <Input
              label="Image URL"
              value={editingProduct.imageUrl || ''}
              onChange={(e) => setEditingProduct({ ...editingProduct, imageUrl: e.target.value })}
              placeholder="https://images.unsplash.com/..."
              required
            />
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider">Description</label>
              <textarea
                value={editingProduct.description || ''}
                onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value })}
                rows={3}
                className="w-full rounded-lg border border-surface-border p-2.5 text-xs text-ink focus:border-teal focus:outline-none"
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" size="sm" type="button" onClick={() => setProductModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" type="submit" isLoading={isSaving}>
                Save product
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {deleteTarget && (
        <Modal isOpen={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Remove product">
          <div className="space-y-4 text-sm">
            <p className="text-ink-muted">
              Retire <strong className="text-ink">{deleteTarget.name}</strong> (SKU {deleteTarget.sku}) from the active catalog? This action is recorded in the audit trail.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)}>Keep product</Button>
              <Button variant="danger" size="sm" onClick={confirmDelete}>Remove product</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
