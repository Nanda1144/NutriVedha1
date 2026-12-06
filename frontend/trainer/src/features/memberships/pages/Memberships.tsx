import React, { useEffect, useMemo, useState } from 'react';
import { BadgeIndianRupee, CreditCard, Pencil, Plus, RefreshCw, Search, Trash2, Users } from 'lucide-react';
import { Button, EmptyState, Input, Modal, Select, useToastStore } from '@shared';
import { useFitnessStore } from '../../../store/useFitnessStore';
import type { MemberMembership, MembershipPlan, MembershipStatus, PaymentStatus } from '../../../types';
import { formatCurrency, formatDate } from '../../../services/fitnessMockData';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import {
  MembershipStatusBadge,
  PageHeader,
  PaymentStatusBadge,
  StatCard,
} from '../../../components/FitnessUI';

const PAGE_SIZE = 8;

const membershipStatusOptions: { value: MembershipStatus; label: string }[] = [
  { value: 'Active', label: 'Active' },
  { value: 'Expired', label: 'Expired' },
  { value: 'Frozen', label: 'Frozen' },
  { value: 'Cancelled', label: 'Cancelled' },
];

const paymentStatusOptions: { value: PaymentStatus; label: string }[] = [
  { value: 'Paid', label: 'Paid' },
  { value: 'Pending', label: 'Pending' },
  { value: 'Overdue', label: 'Overdue' },
];

interface PlanForm {
  name: string;
  description: string;
  price: string;
  durationMonths: string;
  benefits: string;
  popular: boolean;
}

interface MembershipForm {
  memberId: string;
  planId: string;
  startDate: string;
  endDate: string;
  amountPaid: string;
  paymentStatus: PaymentStatus;
  status: MembershipStatus;
}

const emptyPlan: PlanForm = {
  name: '',
  description: '',
  price: '1500',
  durationMonths: '1',
  benefits: '',
  popular: false,
};

export const Memberships: React.FC = () => {
  const pushToast = useToastStore((state) => state.push);
  const state = useFitnessStore();
  const plans = state.membershipPlans;
  const memberships = state.memberships;
  const members = state.members;
  const addMembershipPlan = state.addMembershipPlan;
  const updateMembershipPlan = state.updateMembershipPlan;
  const toggleMembershipPlanStatus = state.toggleMembershipPlanStatus;
  const addMembership = state.addMembership;
  const updateMembership = state.updateMembership;
  const deleteMembership = state.deleteMembership;
  const deleteMembershipPlan = state.deleteMembershipPlan;
  const addNotification = state.addNotification;

  const [tab, setTab] = useState<'plans' | 'memberships'>('plans');

  const [planOpen, setPlanOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<MembershipPlan | null>(null);
  const [planForm, setPlanForm] = useState<PlanForm>(emptyPlan);
  const [planErrors, setPlanErrors] = useState<Record<string, string>>({});

  const [membershipOpen, setMembershipOpen] = useState(false);
  const [membershipForm, setMembershipForm] = useState<MembershipForm>({
    memberId: members[0]?.id ?? '',
    planId: plans[0]?.id ?? '',
    startDate: '',
    endDate: '',
    amountPaid: '0',
    paymentStatus: 'Paid',
    status: 'Active',
  });
  const [membershipErrors, setMembershipErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [renewTarget, setRenewTarget] = useState<MemberMembership | null>(null);
  const [deleteMembershipTarget, setDeleteMembershipTarget] = useState<MemberMembership | null>(null);
  const [deletePlanTarget, setDeletePlanTarget] = useState<MembershipPlan | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, paymentFilter, tab]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return memberships
      .filter((item: MemberMembership) => {
        const matchesSearch =
          !query || item.memberName.toLowerCase().includes(query) || item.planName.toLowerCase().includes(query);
        return (
          matchesSearch &&
          (statusFilter === 'all' || item.status === statusFilter) &&
          (paymentFilter === 'all' || item.paymentStatus === paymentFilter)
        );
      })
      .sort((a: MemberMembership, b: MemberMembership) => (a.endDate < b.endDate ? -1 : 1));
  }, [memberships, search, statusFilter, paymentFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const activeCount = memberships.filter((item: MemberMembership) => item.status === 'Active').length;
  const revenue = memberships
    .filter((item: MemberMembership) => item.paymentStatus === 'Paid')
    .reduce((sum: number, item: MemberMembership) => sum + item.amountPaid, 0);
  const pendingAmount = memberships
    .filter((item: MemberMembership) => item.paymentStatus !== 'Paid')
    .reduce((sum: number, item: MemberMembership) => sum + item.amountPaid, 0);
  const expiringSoon = memberships.filter((item: MemberMembership) => {
    if (item.status !== 'Active') return false;
    const days = (new Date(item.endDate).getTime() - new Date().getTime()) / 86400000;
    return days >= 0 && days <= 14;
  }).length;

  const setPlanField = (key: keyof PlanForm, value: string | boolean) => {
    setPlanForm((prev) => ({ ...prev, [key]: value } as PlanForm));
    setPlanErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const openPlanCreate = () => {
    setEditingPlan(null);
    setPlanForm(emptyPlan);
    setPlanErrors({});
    setPlanOpen(true);
  };

  const openPlanEdit = (plan: MembershipPlan) => {
    setEditingPlan(plan);
    setPlanForm({
      name: plan.name,
      description: plan.description,
      price: String(plan.price),
      durationMonths: String(plan.durationMonths),
      benefits: plan.benefits.join(', '),
      popular: Boolean(plan.popular),
    });
    setPlanErrors({});
    setPlanOpen(true);
  };

  const submitPlan = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!planForm.name.trim()) next.name = 'Plan name is required.';
    if (!planForm.description.trim()) next.description = 'Add a plan description.';
    if (!planForm.price || Number(planForm.price) <= 0) next.price = 'Enter a valid price.';
    if (!planForm.durationMonths || Number(planForm.durationMonths) < 1) next.durationMonths = 'Enter duration in months.';
    if (planForm.benefits.trim().split(',').filter(Boolean).length === 0) next.benefits = 'Add at least one benefit.';
    if (Object.keys(next).length) {
      setPlanErrors(next);
      pushToast({ variant: 'error', title: 'Plan not saved', message: 'Please review the highlighted fields.' });
      return;
    }
    setSaving(true);
    const payload = {
      name: planForm.name.trim(),
      description: planForm.description.trim(),
      price: Number(planForm.price),
      durationMonths: Number(planForm.durationMonths),
      benefits: planForm.benefits.split(',').map((item) => item.trim()).filter(Boolean),
      popular: planForm.popular,
      status: (editingPlan?.status ?? 'Active') as MembershipPlan['status'],
    };
    window.setTimeout(() => {
      if (editingPlan) {
        updateMembershipPlan(editingPlan.id, payload);
        pushToast({ variant: 'success', title: 'Plan updated', message: `${payload.name} was updated.` });
      } else {
        addMembershipPlan(payload);
        pushToast({ variant: 'success', title: 'Plan created', message: `${payload.name} is now available.` });
      }
      setSaving(false);
      setPlanOpen(false);
    }, 420);
  };

  const openMembershipCreate = () => {
    const plan = plans.find((item) => item.status === 'Active') ?? plans[0];
    setMembershipForm({
      memberId: members[0]?.id ?? '',
      planId: plan?.id ?? '',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: plan
        ? new Date(new Date().setMonth(new Date().getMonth() + plan.durationMonths)).toISOString().slice(0, 10)
        : '',
      amountPaid: String(plan?.price ?? 0),
      paymentStatus: 'Paid',
      status: 'Active',
    });
    setMembershipErrors({});
    setMembershipOpen(true);
  };

  const setMembershipField = (key: keyof MembershipForm, value: string) => {
    setMembershipForm((prev) => ({ ...prev, [key]: value } as MembershipForm));
    setMembershipErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const submitMembership = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    const member = members.find((item) => item.id === membershipForm.memberId);
    const plan = plans.find((item) => item.id === membershipForm.planId);
    if (!member) next.memberId = 'Select a member.';
    if (!plan) next.planId = 'Select a plan.';
    if (!membershipForm.startDate) next.startDate = 'Select a start date.';
    if (!membershipForm.endDate) next.endDate = 'Select an end date.';
    if (membershipForm.startDate && membershipForm.endDate && membershipForm.endDate <= membershipForm.startDate) {
      next.endDate = 'End date must be after the start date.';
    }
    if (!membershipForm.amountPaid || Number(membershipForm.amountPaid) < 0) next.amountPaid = 'Enter amount paid.';
    if (Object.keys(next).length) {
      setMembershipErrors(next);
      pushToast({ variant: 'error', title: 'Membership not saved', message: 'Please review the highlighted fields.' });
      return;
    }
    if (!member || !plan) return;
    setSaving(true);
    window.setTimeout(() => {
      addMembership({
        memberId: member.id,
        memberName: member.name,
        planId: plan.id,
        planName: plan.name,
        startDate: membershipForm.startDate,
        endDate: membershipForm.endDate,
        amountPaid: Number(membershipForm.amountPaid),
        paymentStatus: membershipForm.paymentStatus,
        status: membershipForm.status,
      });
      setSaving(false);
      setMembershipOpen(false);
      setTab('memberships');
      pushToast({ variant: 'success', title: 'Membership added', message: `${member.name} is now on ${plan.name}.` });
    }, 420);
  };

  const confirmRenew = () => {
    if (!renewTarget) return;
    const plan = plans.find((item) => item.id === renewTarget.planId);
    const months = plan?.durationMonths ?? 1;
    const today = new Date();
    const currentEnd = new Date(renewTarget.endDate);
    const base = currentEnd.getTime() > today.getTime() ? currentEnd : today;
    const nextEnd = new Date(base);
    nextEnd.setMonth(nextEnd.getMonth() + months);
    const endDate = nextEnd.toISOString().slice(0, 10);
    updateMembership(renewTarget.id, {
      endDate,
      status: 'Active',
      paymentStatus: 'Pending',
      amountPaid: plan?.price ?? renewTarget.amountPaid,
    });
    addNotification({
      type: 'Membership',
      title: 'Membership renewed',
      message: `${renewTarget.memberName}'s membership was renewed until ${formatDate(endDate)}.`,
    });
    pushToast({
      variant: 'success',
      title: 'Membership renewed',
      message: `${renewTarget.memberName} is active until ${formatDate(endDate)}.`,
    });
    setRenewTarget(null);
  };

  const confirmDeleteMembership = () => {
    if (!deleteMembershipTarget) return;
    deleteMembership(deleteMembershipTarget.id);
    pushToast({
      variant: 'success',
      title: 'Membership removed',
      message: `${deleteMembershipTarget.memberName}'s membership record was deleted.`,
    });
    setDeleteMembershipTarget(null);
  };

  const confirmDeletePlan = () => {
    if (!deletePlanTarget) return;
    deleteMembershipPlan(deletePlanTarget.id);
    pushToast({
      variant: 'success',
      title: 'Plan deleted',
      message: `${deletePlanTarget.name} was removed from available plans.`,
    });
    setDeletePlanTarget(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Gym operations"
        title="Memberships"
        description="Configure membership plans and manage member subscriptions, renewals and payments."
        icon={<CreditCard className="w-5 h-5" />}
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" leftIcon={<Plus className="w-4 h-4" />} onClick={openPlanCreate}>New plan</Button>
            <Button size="sm" leftIcon={<Users className="w-4 h-4" />} onClick={openMembershipCreate}>Add membership</Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Active memberships" value={activeCount} hint="Currently active" icon={<Users className="w-5 h-5" />} tone="forest" />
        <StatCard label="Collected revenue" value={formatCurrency(revenue)} hint="Paid memberships" icon={<BadgeIndianRupee className="w-5 h-5" />} tone="teal" />
        <StatCard label="Outstanding" value={formatCurrency(pendingAmount)} hint="Pending or overdue" icon={<CreditCard className="w-5 h-5" />} tone="warning" />
        <StatCard label="Expiring soon" value={expiringSoon} hint="Within 14 days" icon={<CreditCard className="w-5 h-5" />} tone="danger" />
      </div>

      <div className="flex items-center gap-1.5">
        {([
          ['plans', 'Membership plans'],
          ['memberships', 'Member memberships'],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`px-3 py-2 rounded-md text-xs font-semibold cursor-pointer ${
              tab === value ? 'bg-forest text-white' : 'bg-white border border-surface-border text-ink-muted hover:text-forest'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'plans' ? (
        plans.length === 0 ? (
          <EmptyState icon={<CreditCard className="w-8 h-8" />} title="No membership plans yet" description="Create your first plan to start enrolling members." actionLabel="New plan" onAction={openPlanCreate} />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {plans.map((plan) => (
              <article key={plan.id} className="earth-card p-5 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-semibold text-ink">{plan.name}</p>
                      {plan.popular && (
                        <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-700">
                          Popular
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-ink-muted">{plan.durationMonths} month{plan.durationMonths === 1 ? '' : 's'}</p>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${plan.status === 'Active' ? 'bg-mint-soft text-forest' : 'bg-surface-base text-ink-muted'}`}>
                    {plan.status}
                  </span>
                </div>
                <p className="text-2xl font-display font-semibold text-forest">{formatCurrency(plan.price)}</p>
                <p className="text-[11px] text-ink-muted">{plan.description}</p>
                <ul className="text-[11px] text-ink-muted space-y-1">
                  {plan.benefits.map((benefit) => (
                    <li key={benefit} className="flex items-start gap-1.5">
                      <span className="mt-1 w-1 h-1 rounded-full bg-teal shrink-0" /> {benefit}
                    </li>
                  ))}
                </ul>
                <div className="flex items-center gap-2 pt-2 border-t border-surface-border mt-auto">
                  <Button size="sm" variant="outline" leftIcon={<Pencil className="w-3.5 h-3.5" />} onClick={() => openPlanEdit(plan)}>Edit</Button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleMembershipPlanStatus(plan.id);
                      pushToast({ variant: 'info', title: 'Plan status changed', message: `${plan.name} is now ${plan.status === 'Active' ? 'archived' : 'active'}.` });
                    }}
                    className="ml-auto text-[11px] font-medium text-ink-muted hover:text-forest cursor-pointer"
                  >
                    {plan.status === 'Active' ? 'Archive' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletePlanTarget(plan)}
                    className="p-1.5 rounded-md text-state-error hover:bg-red-50 cursor-pointer"
                    aria-label={`Delete ${plan.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )
      ) : (
        <>
          <div className="earth-card p-4 space-y-3">
            <div className="flex flex-col lg:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search member or plan..."
                  aria-label="Search memberships"
                  className="w-full rounded-md border border-surface-border bg-white pl-9 pr-3 py-2 text-sm text-ink placeholder-ink-muted/70 focus:border-teal focus:outline-none focus:ring-1 focus:ring-teal"
                />
              </div>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter membership status" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
                <option value="all">All statuses</option>
                {membershipStatusOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
              <select value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value)} aria-label="Filter payment status" className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs text-ink focus:border-teal focus:outline-none">
                <option value="all">All payments</option>
                {paymentStatusOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
              <button
                type="button"
                onClick={() => { setSearch(''); setStatusFilter('all'); setPaymentFilter('all'); }}
                className="rounded-md border border-surface-border bg-white px-3 py-2 text-xs font-medium text-ink-muted hover:text-forest cursor-pointer"
              >
                Clear
              </button>
            </div>
            <p className="text-[11px] text-ink-muted">{filtered.length} membership{filtered.length === 1 ? '' : 's'} found</p>
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={<CreditCard className="w-8 h-8" />} title="No memberships match these filters" description="Add a membership or clear filters to view subscriptions." actionLabel="Add membership" onAction={openMembershipCreate} />
          ) : (
            <div className="earth-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-surface-base text-[10px] uppercase tracking-wider text-ink-muted">
                      <th className="px-4 py-3 font-semibold">Member</th>
                      <th className="px-4 py-3 font-semibold">Plan</th>
                      <th className="px-4 py-3 font-semibold">Period</th>
                      <th className="px-4 py-3 font-semibold">Amount</th>
                      <th className="px-4 py-3 font-semibold">Payment</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold text-right">Update</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginated.map((membership: MemberMembership) => (
                      <tr key={membership.id} className="border-t border-surface-border/70">
                        <td className="px-4 py-3 text-xs font-medium text-ink">{membership.memberName}</td>
                        <td className="px-4 py-3 text-xs text-ink-muted">{membership.planName}</td>
                        <td className="px-4 py-3 text-xs text-ink-muted whitespace-nowrap">
                          {formatDate(membership.startDate)} - {formatDate(membership.endDate)}
                        </td>
                        <td className="px-4 py-3 text-xs text-ink-muted">{formatCurrency(membership.amountPaid)}</td>
                        <td className="px-4 py-3"><PaymentStatusBadge status={membership.paymentStatus} /></td>
                        <td className="px-4 py-3"><MembershipStatusBadge status={membership.status} /></td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <select
                              value={membership.paymentStatus}
                              onChange={(event) => {
                                updateMembership(membership.id, { paymentStatus: event.target.value as PaymentStatus });
                                pushToast({ variant: 'info', title: 'Payment updated', message: `${membership.memberName} marked ${event.target.value.toLowerCase()}.` });
                              }}
                              aria-label={`Payment status for ${membership.memberName}`}
                              className="rounded-md border border-surface-border bg-white px-2 py-1.5 text-[11px] text-ink focus:border-teal focus:outline-none"
                            >
                              {paymentStatusOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                            </select>
                            <select
                              value={membership.status}
                              onChange={(event) => {
                                updateMembership(membership.id, { status: event.target.value as MembershipStatus });
                                pushToast({ variant: 'info', title: 'Membership updated', message: `${membership.memberName} is now ${event.target.value.toLowerCase()}.` });
                              }}
                              aria-label={`Membership status for ${membership.memberName}`}
                              className="rounded-md border border-surface-border bg-white px-2 py-1.5 text-[11px] text-ink focus:border-teal focus:outline-none"
                            >
                              {membershipStatusOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                            </select>
                            <button
                              type="button"
                              onClick={() => setRenewTarget(membership)}
                              className="p-1.5 rounded-md border border-surface-border text-teal hover:bg-mint-soft cursor-pointer"
                              aria-label={`Renew membership for ${membership.memberName}`}
                              title="Renew membership"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteMembershipTarget(membership)}
                              className="p-1.5 rounded-md text-state-error hover:bg-red-50 cursor-pointer"
                              aria-label={`Delete membership for ${membership.memberName}`}
                              title="Delete membership"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filtered.length > PAGE_SIZE && (
                <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-surface-border">
                  <p className="text-[11px] text-ink-muted">
                    Showing {(safePage - 1) * PAGE_SIZE + 1}-{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={safePage === 1}>Previous</Button>
                    <span className="text-xs text-ink-muted px-2">{safePage} / {totalPages}</span>
                    <Button size="sm" variant="outline" onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={safePage === totalPages}>Next</Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <Modal isOpen={planOpen} onClose={() => setPlanOpen(false)} title={editingPlan ? 'Edit membership plan' : 'New membership plan'} description="Plans are stored in local demonstration state." maxWidth="lg">
        <form onSubmit={submitPlan} className="space-y-4" noValidate>
          <Input label="Plan name" value={planForm.name} onChange={(event) => setPlanField('name', event.target.value)} error={planErrors.name} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Price (INR)" type="number" min={0} value={planForm.price} onChange={(event) => setPlanField('price', event.target.value)} error={planErrors.price} />
            <Input label="Duration (months)" type="number" min={1} value={planForm.durationMonths} onChange={(event) => setPlanField('durationMonths', event.target.value)} error={planErrors.durationMonths} />
          </div>
          <div>
            <label htmlFor="plan-description" className="block text-xs font-semibold text-ink uppercase tracking-wider">Description</label>
            <textarea
              id="plan-description"
              rows={2}
              value={planForm.description}
              onChange={(event) => setPlanField('description', event.target.value)}
              className={`mt-1.5 w-full rounded-md border bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                planErrors.description ? 'border-state-error' : 'border-surface-border focus:border-teal'
              }`}
            />
            {planErrors.description && <p className="text-xs text-state-error font-medium mt-1">{planErrors.description}</p>}
          </div>
          <div>
            <label htmlFor="plan-benefits" className="block text-xs font-semibold text-ink uppercase tracking-wider">Benefits</label>
            <textarea
              id="plan-benefits"
              rows={2}
              value={planForm.benefits}
              onChange={(event) => setPlanField('benefits', event.target.value)}
              placeholder="Comma separated benefits"
              className={`mt-1.5 w-full rounded-md border bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-1 focus:ring-teal ${
                planErrors.benefits ? 'border-state-error' : 'border-surface-border focus:border-teal'
              }`}
            />
            {planErrors.benefits && <p className="text-xs text-state-error font-medium mt-1">{planErrors.benefits}</p>}
          </div>
          <label className="flex items-center gap-2 text-xs text-ink">
            <input type="checkbox" checked={planForm.popular} onChange={(event) => setPlanField('popular', event.target.checked)} className="rounded border-surface-border text-forest focus:ring-teal" />
            Highlight as a popular plan
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setPlanOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>{editingPlan ? 'Save plan' : 'Create plan'}</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={membershipOpen} onClose={() => setMembershipOpen(false)} title="Add member membership" description="Membership records are stored in local demonstration state." maxWidth="lg">
        <form onSubmit={submitMembership} className="space-y-4" noValidate>
          <Select label="Member" value={membershipForm.memberId} onChange={(event) => setMembershipField('memberId', event.target.value)} options={members.map((item) => ({ value: item.id, label: item.name }))} error={membershipErrors.memberId} />
          <Select label="Plan" value={membershipForm.planId} onChange={(event) => setMembershipField('planId', event.target.value)} options={plans.map((item) => ({ value: item.id, label: `${item.name} - ${formatCurrency(item.price)}` }))} error={membershipErrors.planId} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Start date" type="date" value={membershipForm.startDate} onChange={(event) => setMembershipField('startDate', event.target.value)} error={membershipErrors.startDate} />
            <Input label="End date" type="date" value={membershipForm.endDate} onChange={(event) => setMembershipField('endDate', event.target.value)} error={membershipErrors.endDate} />
            <Input label="Amount paid (INR)" type="number" min={0} value={membershipForm.amountPaid} onChange={(event) => setMembershipField('amountPaid', event.target.value)} error={membershipErrors.amountPaid} />
            <Select label="Payment status" value={membershipForm.paymentStatus} onChange={(event) => setMembershipField('paymentStatus', event.target.value)} options={paymentStatusOptions} />
            <Select label="Membership status" value={membershipForm.status} onChange={(event) => setMembershipField('status', event.target.value)} options={membershipStatusOptions} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setMembershipOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" isLoading={saving}>Add membership</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(renewTarget)}
        onClose={() => setRenewTarget(null)}
        onConfirm={confirmRenew}
        title={renewTarget ? `Renew ${renewTarget.memberName}'s membership?` : 'Renew membership'}
        description={renewTarget ? `The end date will extend by the plan duration and the membership becomes active with a pending payment.` : undefined}
        confirmLabel="Renew membership"
        tone="primary"
      />

      <ConfirmDialog
        isOpen={Boolean(deleteMembershipTarget)}
        onClose={() => setDeleteMembershipTarget(null)}
        onConfirm={confirmDeleteMembership}
        title={deleteMembershipTarget ? `Delete ${deleteMembershipTarget.memberName}'s membership?` : 'Delete membership'}
        description="This removes the membership record from the demonstration data."
        confirmLabel="Delete membership"
      />

      <ConfirmDialog
        isOpen={Boolean(deletePlanTarget)}
        onClose={() => setDeletePlanTarget(null)}
        onConfirm={confirmDeletePlan}
        title={deletePlanTarget ? `Delete ${deletePlanTarget.name}?` : 'Delete plan'}
        description="Existing membership records keep their plan name but the plan will no longer be assignable."
        confirmLabel="Delete plan"
      />
    </div>
  );
};
