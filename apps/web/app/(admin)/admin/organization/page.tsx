'use client';

import { useCallback, useEffect, useState } from 'react';
import { MapPin, Church, UserCheck, Users2, Plus, ChevronRight, Pencil, Check, X, Ban } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import {
  areasApi,
  servicesApi,
  governorsApi,
  bacentasApi,
  Area,
  Governor,
  Bacenta,
  ApiError,
} from '@/lib/api-client';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { StateMessage, LoadingState } from '@/components/ui/StateMessage';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface Service {
  id: string;
  name: string;
  isActive?: boolean;
}

type TabId = 'areas' | 'services' | 'governors' | 'bacentas';

interface Tab {
  id: TabId;
  label: string;
  icon: typeof MapPin;
}

const TABS: Tab[] = [
  { id: 'areas', label: 'Areas', icon: MapPin },
  { id: 'services', label: 'Services', icon: Church },
  { id: 'governors', label: 'Governors', icon: UserCheck },
  { id: 'bacentas', label: 'Bacentas', icon: Users2 },
];

/* ------------------------------------------------------------------ */
/*  Create-form components                                             */
/* ------------------------------------------------------------------ */

function CreateAreaForm({ onCreated }: { onCreated: () => void }) {
  const { accessToken } = useAuth();
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken || !name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await areasApi.create(accessToken, { name: name.trim() });
      setName('');
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create area.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="flex flex-1 flex-col gap-1.5">
        <label htmlFor="area-name" className="text-[13px] font-medium text-text-secondary">
          Area name
        </label>
        <input
          id="area-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Accra West"
          className="min-h-[44px] w-full rounded-sm border border-border px-3 text-sm text-text-primary placeholder:text-text-secondary/60 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
          required
        />
      </div>
      <button
        type="submit"
        disabled={submitting || !name.trim()}
        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-dark disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Plus size={16} />
        {submitting ? 'Creating...' : 'Add Area'}
      </button>
      {error && <p className="text-sm text-danger sm:self-center">{error}</p>}
    </form>
  );
}

function CreateServiceForm({ onCreated }: { onCreated: () => void }) {
  const { accessToken } = useAuth();
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken || !name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await servicesApi.create(accessToken, { name: name.trim() });
      setName('');
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create service.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="flex flex-1 flex-col gap-1.5">
        <label htmlFor="service-name" className="text-[13px] font-medium text-text-secondary">
          Service name
        </label>
        <input
          id="service-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Sunday Worship"
          className="min-h-[44px] w-full rounded-sm border border-border px-3 text-sm text-text-primary placeholder:text-text-secondary/60 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
          required
        />
      </div>
      <button
        type="submit"
        disabled={submitting || !name.trim()}
        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-dark disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Plus size={16} />
        {submitting ? 'Creating...' : 'Add Service'}
      </button>
      {error && <p className="text-sm text-danger sm:self-center">{error}</p>}
    </form>
  );
}

function CreateGovernorForm({
  areas,
  services,
  onCreated,
}: {
  areas: Area[];
  services: Service[];
  onCreated: () => void;
}) {
  const { accessToken } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [areaId, setAreaId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken || !displayName.trim() || !areaId || !serviceId) return;
    setSubmitting(true);
    setError(null);
    try {
      await governorsApi.create(accessToken, {
        displayName: displayName.trim(),
        areaId,
        serviceId,
      });
      setDisplayName('');
      setAreaId('');
      setServiceId('');
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create governor.');
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmit = displayName.trim() && areaId && serviceId;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="governor-name" className="text-[13px] font-medium text-text-secondary">
            Display name
          </label>
          <input
            id="governor-name"
            type="text"
            maxLength={100}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="e.g. Elder James"
            className="min-h-[44px] w-full rounded-sm border border-border px-3 text-sm text-text-primary placeholder:text-text-secondary/60 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
            required
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="governor-area" className="text-[13px] font-medium text-text-secondary">
            Area
          </label>
          <select
            id="governor-area"
            value={areaId}
            onChange={(e) => setAreaId(e.target.value)}
            className="min-h-[44px] rounded-sm border border-border bg-white px-3 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
            required
          >
            <option value="">Select area...</option>
            {areas.filter((area) => area.isActive !== false).map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="governor-service" className="text-[13px] font-medium text-text-secondary">
            Service
          </label>
          <select
            id="governor-service"
            value={serviceId}
            onChange={(e) => setServiceId(e.target.value)}
            className="min-h-[44px] rounded-sm border border-border bg-white px-3 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
            required
          >
            <option value="">Select service...</option>
            {services.filter((service) => service.isActive !== false).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={submitting || !canSubmit}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-dark disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Plus size={16} />
          {submitting ? 'Creating...' : 'Add Governor'}
        </button>
        {error && <p className="text-sm text-danger">{error}</p>}
        {areas.length === 0 && (
          <p className="text-sm text-text-secondary">Create an area first before adding governors.</p>
        )}
        {services.length === 0 && (
          <p className="text-sm text-text-secondary">Create a service first before adding governors.</p>
        )}
      </div>
    </form>
  );
}

function CreateBacentaForm({
  governors,
  onCreated,
}: {
  governors: Governor[];
  onCreated: () => void;
}) {
  const { accessToken } = useAuth();
  const [name, setName] = useState('');
  const [governorId, setGovernorId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken || !name.trim() || !governorId) return;
    setSubmitting(true);
    setError(null);
    try {
      await bacentasApi.create(accessToken, {
        name: name.trim(),
        governorId,
      });
      setName('');
      setGovernorId('');
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create bacenta.');
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmit = name.trim() && governorId;
  const activeGovernors = governors.filter((governor) =>
    governor.isActive !== false && governor.area?.isActive !== false && governor.service?.isActive !== false);

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="flex flex-1 flex-col gap-1.5">
        <label htmlFor="bacenta-name" className="text-[13px] font-medium text-text-secondary">
          Bacenta name
        </label>
        <input
          id="bacenta-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Bacenta Alpha"
          className="min-h-[44px] w-full rounded-sm border border-border px-3 text-sm text-text-primary placeholder:text-text-secondary/60 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
          required
        />
      </div>
      <div className="flex flex-col gap-1.5 sm:w-56">
        <label htmlFor="bacenta-governor" className="text-[13px] font-medium text-text-secondary">
          Governor
        </label>
        <select
          id="bacenta-governor"
          value={governorId}
          onChange={(e) => setGovernorId(e.target.value)}
          className="min-h-[44px] rounded-sm border border-border bg-white px-3 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
          required
        >
          <option value="">Select governor...</option>
          {activeGovernors.map((g) => (
            <option key={g.id} value={g.id}>{g.displayName}</option>
          ))}
        </select>
      </div>
      <button
        type="submit"
        disabled={submitting || !canSubmit}
        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-dark disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Plus size={16} />
        {submitting ? 'Creating...' : 'Add Bacenta'}
      </button>
      {error && <p className="text-sm text-danger sm:self-center">{error}</p>}
      {activeGovernors.length === 0 && (
        <p className="text-sm text-text-secondary sm:self-center">Create an active Governor, Area and Service before adding Bacentas.</p>
      )}
    </form>
  );
}

/* ------------------------------------------------------------------ */
/*  List components                                                    */
/* ------------------------------------------------------------------ */

function AreaList({ areas }: { areas: Area[] }) {
  if (areas.length === 0) {
    return <StateMessage title="No areas" description="No areas have been created yet. Use the form above to add one." />;
  }
  return (
    <Card className="!rounded-[14px] !border-[#EBE7E4] !p-0 overflow-hidden !shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]">
      <div className="overflow-x-auto">
        <table className="w-full text-sm" role="table">
          <thead>
            <tr className="border-b border-border bg-bg-subtle text-left">
              <th scope="col" className="px-4 py-3 font-semibold text-text-secondary">Name</th>
              <th scope="col" className="px-4 py-3 font-semibold text-text-secondary text-right">ID</th>
            </tr>
          </thead>
          <tbody>
            {areas.map((area) => (
              <tr key={area.id} className="border-b border-border last:border-b-0 hover:bg-bg-subtle/50 transition-colors">
                <td className="px-4 py-3 font-medium text-text-primary">{area.name}</td>
                <td className="px-4 py-3 text-right text-text-secondary font-mono text-xs">{area.id.slice(0, 8)}...</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function ServiceList({ services }: { services: Service[] }) {
  if (services.length === 0) {
    return <StateMessage title="No services" description="No services have been created yet. Use the form above to add one." />;
  }
  return (
    <Card className="!rounded-[14px] !border-[#EBE7E4] !p-0 overflow-hidden !shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]">
      <div className="overflow-x-auto">
        <table className="w-full text-sm" role="table">
          <thead>
            <tr className="border-b border-border bg-bg-subtle text-left">
              <th scope="col" className="px-4 py-3 font-semibold text-text-secondary">Name</th>
              <th scope="col" className="px-4 py-3 font-semibold text-text-secondary text-right">ID</th>
            </tr>
          </thead>
          <tbody>
            {services.map((svc) => (
              <tr key={svc.id} className="border-b border-border last:border-b-0 hover:bg-bg-subtle/50 transition-colors">
                <td className="px-4 py-3 font-medium text-text-primary">{svc.name}</td>
                <td className="px-4 py-3 text-right text-text-secondary font-mono text-xs">{svc.id.slice(0, 8)}...</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function GovernorList({ governors, areas, services, onUpdated }: {
  governors: Governor[];
  areas: Area[];
  services: Service[];
  onUpdated: () => Promise<void>;
}) {
  const { accessToken } = useAuth();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [areaId, setAreaId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  if (governors.length === 0) {
    return <StateMessage title="No governors" description="No governors have been created yet. Create an area and service first, then add a governor." />;
  }
  return (
    <Card className="!rounded-[14px] !border-[#EBE7E4] !p-0 overflow-hidden !shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]">
      <div className="overflow-x-auto">
        <table className="w-full text-sm" role="table">
          <thead>
            <tr className="border-b border-border bg-bg-subtle text-left">
              <th scope="col" className="px-4 py-3 font-semibold text-text-secondary">Name</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold text-text-secondary sm:table-cell">Area</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold text-text-secondary md:table-cell">Service</th>
              <th scope="col" className="px-4 py-3 font-semibold text-text-secondary">Status and actions</th>
            </tr>
          </thead>
          <tbody>
            {governors.map((gov) => (
              <tr key={gov.id} className="border-b border-border last:border-b-0 hover:bg-bg-subtle/50 transition-colors">
                <td className="px-4 py-3">
                  {editingId === gov.id ? (
                    <div className="grid min-w-[210px] gap-2">
                      <input aria-label="Governor name" maxLength={100} value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="h-10 rounded-sm border border-border px-3 text-sm" />
                      <select aria-label="Governor Area" value={areaId} onChange={(event) => setAreaId(event.target.value)} className="h-10 rounded-sm border border-border bg-white px-3 text-sm">
                        {areas.filter((area) => area.isActive !== false || area.id === gov.areaId).map((area) => <option key={area.id} value={area.id}>{area.name}{area.isActive === false ? ' (inactive)' : ''}</option>)}
                      </select>
                      <select aria-label="Governor Service" value={serviceId} onChange={(event) => setServiceId(event.target.value)} className="h-10 rounded-sm border border-border bg-white px-3 text-sm">
                        {[...services, ...(gov.service && !services.some((service) => service.id === gov.serviceId) ? [gov.service] : [])]
                          .filter((service, index, all) => all.findIndex((candidate) => candidate.id === service.id) === index)
                          .map((service) => <option key={service.id} value={service.id}>{service.name}{service.isActive === false ? ' (inactive)' : ''}</option>)}
                      </select>
                      {(areaId !== gov.areaId || serviceId !== gov.serviceId) && ((gov._count?.bacentas ?? 0) + (gov._count?.users ?? 0) > 0) && <p className="text-xs text-text-secondary">Reassignment changes the current organizational scope for {gov._count?.bacentas ?? 0} active Bacentas and {gov._count?.users ?? 0} active Governor accounts. Existing history remains recorded.</p>}
                    </div>
                  ) : (
                    <>
                      <p className="font-medium text-text-primary">{gov.displayName}</p>
                      <div className="mt-1 flex flex-wrap gap-1 sm:hidden">
                        {gov.area && <Badge variant="neutral">{gov.area.name}</Badge>}
                        {gov.service && <Badge variant="neutral">{gov.service.name}</Badge>}
                      </div>
                    </>
                  )}
                </td>
                <td className="hidden px-4 py-3 sm:table-cell">
                  {gov.area ? (
                    <Badge variant="neutral">{gov.area.name}</Badge>
                  ) : (
                    <span className="text-text-secondary/50">—</span>
                  )}
                </td>
                <td className="hidden px-4 py-3 md:table-cell">
                  {gov.service ? (
                    <Badge variant="neutral">{gov.service.name}</Badge>
                  ) : (
                    <span className="text-text-secondary/50">—</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="flex min-w-[180px] flex-col gap-2">
                    <Badge variant={gov.isActive === false ? 'neutral' : 'success'}>{gov.isActive === false ? 'Inactive' : 'Active'}</Badge>
                    {editingId === gov.id ? (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={!displayName.trim() || saving} onClick={async () => {
                          if (!accessToken) return;
                          setSaving(true); setError(null); setMessage(null);
                          try {
                            await governorsApi.update(accessToken, gov.id, { displayName: displayName.trim(), areaId, serviceId });
                            setEditingId(null); setMessage('Governor updated; organizational history was retained.'); await onUpdated();
                          } catch (failure) { setError(failure instanceof ApiError ? failure.message : 'Could not update this Governor.'); }
                          finally { setSaving(false); }
                        }} className="inline-flex h-9 items-center gap-1 rounded-[8px] bg-primary px-3 text-xs font-semibold text-white disabled:opacity-50"><Check size={14} /> Save changes</button>
                        <button type="button" onClick={() => { setEditingId(null); setError(null); }} className="inline-flex h-9 items-center gap-1 rounded-[8px] border border-border px-3 text-xs font-semibold"><X size={14} /> Cancel</button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => { setEditingId(gov.id); setDisplayName(gov.displayName); setAreaId(gov.areaId); setServiceId(gov.serviceId); setConfirmId(null); setError(null); setMessage(null); }} className="inline-flex h-9 items-center gap-1 rounded-[8px] border border-border px-3 text-xs font-semibold"><Pencil size={14} /> Edit</button>
                        {gov.isActive !== false && <button type="button" disabled={saving || (gov._count?.bacentas ?? 0) + (gov._count?.users ?? 0) > 0} title={(gov._count?.bacentas ?? 0) + (gov._count?.users ?? 0) > 0 ? 'Active Bacentas or Governor accounts must be reassigned, closed or deactivated first.' : undefined} onClick={() => { setConfirmId(confirmId === gov.id ? null : gov.id); setError(null); }} className="inline-flex h-9 items-center gap-1 rounded-[8px] border border-[#F0D8D6] px-3 text-xs font-semibold text-danger disabled:cursor-not-allowed disabled:opacity-50"><Ban size={14} /> Deactivate</button>}
                      </div>
                    )}
                    {gov.isActive !== false && (gov._count?.bacentas ?? 0) + (gov._count?.users ?? 0) > 0 && <p className="max-w-[260px] text-xs text-text-secondary">Deactivate is blocked by {gov._count?.bacentas ?? 0} active Bacenta{(gov._count?.bacentas ?? 0) === 1 ? '' : 's'} and {gov._count?.users ?? 0} active Governor account{(gov._count?.users ?? 0) === 1 ? '' : 's'}. Reassign or close Bacentas and deactivate or reassign accounts first.</p>}
                    {confirmId === gov.id && <div className="rounded-[8px] bg-[#FFF5F4] p-3">
                      <p className="mb-2 text-xs text-text-primary">Deactivate {gov.displayName}? The Governor and inactive historical links remain available.</p>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setConfirmId(null)} className="h-8 rounded-[7px] border border-border bg-white px-2 text-xs">Cancel</button>
                        <button type="button" disabled={saving} onClick={async () => {
                          if (!accessToken) return;
                          setSaving(true); setError(null); setMessage(null);
                          try {
                            await governorsApi.deactivate(accessToken, gov.id);
                            setConfirmId(null); setMessage('Governor deactivated. Historical relationships remain intact.'); await onUpdated();
                          } catch (failure) { setError(failure instanceof ApiError ? failure.message : 'Could not deactivate this Governor.'); }
                          finally { setSaving(false); }
                        }} className="h-8 rounded-[7px] bg-danger px-2 text-xs font-semibold text-white disabled:opacity-50">Confirm deactivate</button>
                      </div>
                    </div>}
                    {error && editingId === gov.id && <p role="alert" className="text-xs text-danger">{error}</p>}
                    {error && confirmId === gov.id && <p role="alert" className="text-xs text-danger">{error}</p>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {message && <p role="status" className="px-4 py-3 text-sm text-success">{message}</p>}
    </Card>
  );
}

function BacentaList({ bacentas }: { bacentas: Bacenta[] }) {
  if (bacentas.length === 0) {
    return <StateMessage title="No bacentas" description="No bacentas have been created yet. Create a governor first, then add a bacenta." />;
  }
  return (
    <Card className="!rounded-[14px] !border-[#EBE7E4] !p-0 overflow-hidden !shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]">
      <div className="overflow-x-auto">
        <table className="w-full text-sm" role="table">
          <thead>
            <tr className="border-b border-border bg-bg-subtle text-left">
              <th scope="col" className="px-4 py-3 font-semibold text-text-secondary">Name</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold text-text-secondary sm:table-cell">Governor</th>
            </tr>
          </thead>
          <tbody>
            {bacentas.map((bac) => (
              <tr key={bac.id} className="border-b border-border last:border-b-0 hover:bg-bg-subtle/50 transition-colors">
                <td className="px-4 py-3">
                  <p className="font-medium text-text-primary">{bac.name}</p>
                  {/* Show governor inline on mobile */}
                  {bac.governor && (
                    <p className="mt-0.5 text-xs text-text-secondary sm:hidden">
                      <ChevronRight size={10} className="inline -mt-px" /> {bac.governor.displayName}
                    </p>
                  )}
                </td>
                <td className="hidden px-4 py-3 text-text-secondary sm:table-cell">
                  {bac.governor?.displayName ?? <span className="text-text-secondary/50">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Summary cards (top-of-page overview)                               */
/* ------------------------------------------------------------------ */

function SummaryCard({
  label,
  count,
  icon: Icon,
  active,
  onClick,
}: {
  label: string;
  count: number;
  icon: typeof MapPin;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-3 rounded-[14px] border px-4 py-3.5 text-left transition-all ${
        active
          ? 'border-primary/30 bg-primary-soft shadow-[0_1px_2px_rgba(227,27,35,0.08)]'
          : 'border-[#EBE7E4] bg-white shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)] hover:border-border hover:shadow-[0_2px_4px_rgba(28,20,16,0.06)]'
      }`}
    >
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${
          active ? 'bg-primary text-white' : 'bg-bg-subtle text-text-secondary'
        }`}
      >
        <Icon size={17} />
      </div>
      <div>
        <p className="text-[22px] font-semibold leading-tight text-text-primary">{count}</p>
        <p className="text-[12px] text-text-secondary">{label}</p>
      </div>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Main page                                                          */
/* ------------------------------------------------------------------ */

export default function OrganizationPage() {
  const { accessToken } = useAuth();
  const [activeTab, setActiveTab] = useState<TabId>('areas');

  /* Data state */
  const [areas, setAreas] = useState<Area[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [governors, setGovernors] = useState<Governor[]>([]);
  const [bacentas, setBacentas] = useState<Bacenta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /* Fetch all org data */
  const fetchAll = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const [areasData, servicesData, governorsData, bacentasData] = await Promise.all([
        areasApi.list(accessToken),
        servicesApi.list(accessToken),
        governorsApi.list(accessToken),
        bacentasApi.list(accessToken),
      ]);
      setAreas(areasData);
      setServices(servicesData);
      setGovernors(governorsData);
      setBacentas(bacentasData);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('An unexpected error occurred while loading organization data.');
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  /* Determine the active tab config */
  const activeTabConfig = TABS.find((t) => t.id === activeTab)!;

  return (
    <div>
      {/* Page header */}
      <div className="mb-6">
        <h1
          className="text-[22px] font-semibold tracking-tight text-text-primary"
          style={{ fontFamily: 'Georgia, serif' }}
        >
          Organization Structure
        </h1>
        <p className="mt-1 text-[13px] text-text-secondary">
          Manage areas, services, governors, and bacentas
        </p>
      </div>

      {loading && <LoadingState label="Loading organization data..." />}

      {!loading && error && (
        <StateMessage
          title="Failed to load organization data"
          description={error}
          tone="error"
          action={
            <button
              onClick={fetchAll}
              className="text-sm font-semibold text-primary hover:text-primary-dark transition-colors"
            >
              Try again
            </button>
          }
        />
      )}

      {!loading && !error && (
        <>
          {/* Summary cards — clickable to switch tabs */}
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <SummaryCard
              label="Areas"
              count={areas.length}
              icon={MapPin}
              active={activeTab === 'areas'}
              onClick={() => setActiveTab('areas')}
            />
            <SummaryCard
              label="Services"
              count={services.length}
              icon={Church}
              active={activeTab === 'services'}
              onClick={() => setActiveTab('services')}
            />
            <SummaryCard
              label="Governors"
              count={governors.length}
              icon={UserCheck}
              active={activeTab === 'governors'}
              onClick={() => setActiveTab('governors')}
            />
            <SummaryCard
              label="Bacentas"
              count={bacentas.length}
              icon={Users2}
              active={activeTab === 'bacentas'}
              onClick={() => setActiveTab('bacentas')}
            />
          </div>

          {/* Tab bar */}
          <div className="mb-4 flex gap-1 overflow-x-auto rounded-[12px] border border-[#EBE7E4] bg-white p-1 shadow-[0_1px_2px_rgba(28,20,16,0.04)]">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = tab.id === activeTab;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 rounded-[9px] px-4 py-2.5 text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-primary-soft text-primary-dark font-semibold'
                      : 'text-text-secondary hover:bg-bg-subtle hover:text-text-primary'
                  }`}
                >
                  <Icon size={15} />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Create form */}
          <Card className="mb-4 !rounded-[14px] !border-[#EBE7E4] !p-4 !shadow-[0_1px_2px_rgba(28,20,16,0.04),0_1px_1px_rgba(28,20,16,0.03)]">
            <p className="mb-3 text-[13px] font-semibold text-text-secondary uppercase tracking-[0.06em]">
              Create {activeTabConfig.label.slice(0, -1)}
            </p>
            {activeTab === 'areas' && <CreateAreaForm onCreated={fetchAll} />}
            {activeTab === 'services' && <CreateServiceForm onCreated={fetchAll} />}
            {activeTab === 'governors' && (
              <CreateGovernorForm areas={areas} services={services} onCreated={fetchAll} />
            )}
            {activeTab === 'bacentas' && (
              <CreateBacentaForm governors={governors} onCreated={fetchAll} />
            )}
          </Card>

          {/* List */}
          <p className="mb-3 text-sm text-text-secondary">
            {activeTab === 'areas' && `${areas.length} ${areas.length === 1 ? 'area' : 'areas'}`}
            {activeTab === 'services' && `${services.length} ${services.length === 1 ? 'service' : 'services'}`}
            {activeTab === 'governors' && `${governors.length} ${governors.length === 1 ? 'governor' : 'governors'}`}
            {activeTab === 'bacentas' && `${bacentas.length} ${bacentas.length === 1 ? 'bacenta' : 'bacentas'}`}
          </p>

          {activeTab === 'areas' && <AreaList areas={areas} />}
          {activeTab === 'services' && <ServiceList services={services} />}
          {activeTab === 'governors' && <GovernorList governors={governors} areas={areas} services={services} onUpdated={fetchAll} />}
          {activeTab === 'bacentas' && <BacentaList bacentas={bacentas} />}
        </>
      )}
    </div>
  );
}
