import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Pencil,
  Eye,
  EyeOff,
  Leaf,
  UtensilsCrossed,
  Sprout,
  Droplets,
  CupSoda,
  ShieldPlus,
  Package,
} from 'lucide-react';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Select } from '../components/common/Select';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';
import { DataTable, Column } from '../components/common/DataTable';
import { useAdminGovernanceStore } from '../store/useAdminGovernanceStore';
import { useAdminNotificationStore } from '../store/useAdminNotificationStore';
import { CatalogCategory, CategoryStatus } from '../types';

const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  Leaf,
  UtensilsCrossed,
  Sprout,
  Droplets,
  CupSoda,
  ShieldPlus,
  Package,
};

const iconOptions = Object.keys(iconMap).map((name) => ({ value: name, label: name }));

const emptyForm = {
  name: '',
  slug: '',
  description: '',
  icon: 'Leaf',
  parentCategory: '',
  status: 'ACTIVE' as CategoryStatus,
  displayOrder: 1,
};

const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

export const CategoryManagement: React.FC = () => {
  const { categories, addCategory, updateCategory, toggleCategoryStatus } = useAdminGovernanceStore();
  const { addToast } = useAdminNotificationStore();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...emptyForm });

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return categories
      .filter((category) => {
        const matchesStatus = statusFilter === 'ALL' || category.status === statusFilter;
        const matchesQuery =
          !query ||
          category.name.toLowerCase().includes(query) ||
          category.description.toLowerCase().includes(query);
        return matchesStatus && matchesQuery;
      })
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }, [categories, search, statusFilter]);

  const stats = useMemo(
    () => ({
      total: categories.length,
      active: categories.filter((c) => c.status === 'ACTIVE').length,
      hidden: categories.filter((c) => c.status === 'HIDDEN').length,
      products: categories.reduce((sum, c) => sum + c.productCount, 0),
    }),
    [categories]
  );

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...emptyForm, displayOrder: categories.length + 1 });
    setModalOpen(true);
  };

  const openEdit = (category: CatalogCategory) => {
    setEditingId(category.id);
    setForm({
      name: category.name,
      slug: category.slug,
      description: category.description,
      icon: category.icon,
      parentCategory: category.parentCategory || '',
      status: category.status,
      displayOrder: category.displayOrder,
    });
    setModalOpen(true);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.description.trim()) {
      addToast('WARNING', 'Category name and description are required.');
      return;
    }
    const payload = {
      ...form,
      name: form.name.trim(),
      slug: form.slug.trim() || slugify(form.name),
      description: form.description.trim(),
      parentCategory: form.parentCategory || undefined,
      displayOrder: Number(form.displayOrder) || 1,
    };
    if (editingId) {
      updateCategory(editingId, payload);
      addToast('SUCCESS', `Category "${payload.name}" updated.`);
    } else {
      addCategory(payload);
      addToast('SUCCESS', `Category "${payload.name}" created.`);
    }
    setModalOpen(false);
  };

  const handleToggle = (category: CatalogCategory) => {
    const next = toggleCategoryStatus(category.id);
    addToast(next === 'ACTIVE' ? 'SUCCESS' : 'INFO', `"${category.name}" is now ${next.toLowerCase()}.`);
  };

  const columns: Column<CatalogCategory>[] = [
    {
      header: 'Category',
      cell: (c) => {
        const Icon = iconMap[c.icon] || Package;
        return (
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-teal-soft text-forest flex items-center justify-center">
              <Icon className="w-4 h-4" />
            </div>
            <div>
              <p className="font-semibold text-ink">{c.name}</p>
              <p className="text-[11px] text-ink-muted">/{c.slug}</p>
            </div>
          </div>
        );
      },
    },
    {
      header: 'Description',
      cell: (c) => <span className="text-ink-muted line-clamp-2 max-w-xs block">{c.description}</span>,
    },
    {
      header: 'Products',
      cell: (c) => <span className="font-semibold text-ink">{c.productCount}</span>,
    },
    {
      header: 'Order',
      cell: (c) => <span className="text-ink-muted">#{c.displayOrder}</span>,
    },
    {
      header: 'Status',
      cell: (c) => (
        <Badge variant={c.status === 'ACTIVE' ? 'success' : 'neutral'} size="sm">
          {c.status === 'ACTIVE' ? 'Active' : 'Hidden'}
        </Badge>
      ),
    },
    {
      header: 'Actions',
      className: 'text-right',
      cell: (c) => (
        <div className="flex items-center justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => openEdit(c)} aria-label="Edit category">
            <Pencil className="w-4 h-4 text-forest" />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => handleToggle(c)} aria-label="Toggle visibility">
            {c.status === 'ACTIVE' ? (
              <EyeOff className="w-4 h-4 text-state-warning" />
            ) : (
              <Eye className="w-4 h-4 text-state-success" />
            )}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-3 border-b border-surface-border">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest">Category Management</h1>
          <p className="text-xs text-ink-muted mt-1 max-w-2xl">
            Structure the herbal marketplace taxonomy. Control visibility, ordering and description for every product category.
          </p>
        </div>
        <Button variant="primary" size="sm" icon={<Plus className="w-4 h-4" />} onClick={openCreate}>
          Add Category
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Total Categories', value: stats.total },
          { label: 'Active', value: stats.active },
          { label: 'Hidden', value: stats.hidden },
          { label: 'Catalog Products', value: stats.products },
        ].map((stat) => (
          <Card key={stat.label} className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{stat.label}</p>
            <p className="text-2xl font-bold mt-1 text-ink">{stat.value}</p>
          </Card>
        ))}
      </div>

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <Input
              placeholder="Search categories..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              icon={<Search className="w-4 h-4" />}
            />
          </div>
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'ALL', label: 'All statuses' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'HIDDEN', label: 'Hidden' },
            ]}
          />
        </div>
      </Card>

      <DataTable columns={columns} data={filtered} keyExtractor={(c) => c.id} emptyMessage="No categories found." />

      {modalOpen && (
        <Modal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          title={editingId ? 'Edit category' : 'Create category'}
          maxWidth="lg"
        >
          <form onSubmit={submit} className="space-y-4 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Name"
                value={form.name}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    name: e.target.value,
                    slug: editingId ? prev.slug : slugify(e.target.value),
                  }))
                }
                required
              />
              <Input
                label="Slug"
                value={form.slug}
                onChange={(e) => setForm((prev) => ({ ...prev, slug: e.target.value }))}
                placeholder="herbal-supplements"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-ink uppercase tracking-wider">Description</label>
              <textarea
                value={form.description}
                onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                rows={3}
                className="w-full rounded-lg border border-surface-border p-2.5 text-xs text-ink focus:border-teal focus:outline-none"
                required
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select
                label="Icon"
                value={form.icon}
                onChange={(e) => setForm((prev) => ({ ...prev, icon: e.target.value }))}
                options={iconOptions}
              />
              <Input
                label="Display order"
                type="number"
                value={form.displayOrder}
                onChange={(e) => setForm((prev) => ({ ...prev, displayOrder: Number(e.target.value) }))}
              />
              <Select
                label="Status"
                value={form.status}
                onChange={(e) => setForm((prev) => ({ ...prev, status: e.target.value as CategoryStatus }))}
                options={[
                  { value: 'ACTIVE', label: 'Active' },
                  { value: 'HIDDEN', label: 'Hidden' },
                ]}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" size="sm" type="button" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" type="submit">
                {editingId ? 'Save changes' : 'Create category'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
