import Link from 'next/link';
import { AlertCircle, ArrowLeft, Sparkles } from 'lucide-react';

export default function MinistriesPage() {
  return (
    <div className="mx-auto max-w-[760px] py-8">
      <header className="mb-6">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">Gatherings</p>
        <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-text-primary" style={{ fontFamily: 'Georgia, serif' }}>Ministries</h1>
        <p className="mt-1 text-sm text-text-secondary">This capability is not operational in the current STF backend.</p>
      </header>
      <section className="rounded-[16px] border border-[#EBE7E4] bg-white p-6 shadow-[0_2px_8px_rgba(28,20,16,0.04)] sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-[13px] bg-[#F8EDEE] text-primary"><Sparkles size={22} /></div>
        <h2 className="mt-4 text-lg font-semibold text-text-primary">Ministry management is unavailable</h2>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          The database contains a reserved Ministry model, but there is no Ministry API, membership workflow, audit implementation, or seeded Ministry Leader role. This page intentionally provides no create, edit, or delete actions and does not present placeholder data.
        </p>
        <div className="mt-5 rounded-[11px] border border-[#F0D8D6] bg-[#FFF7F6] p-4">
          <div className="flex items-start gap-2.5">
            <AlertCircle size={17} className="mt-0.5 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-semibold text-text-primary">Future backend work required</p>
              <p className="mt-1 text-xs leading-5 text-text-secondary">A supported Ministry capability would need a validated API, membership assignments, permissions and role provisioning, audit events, tests, and an agreed relationship to existing organizational scopes.</p>
            </div>
          </div>
        </div>
        <Link href="/admin/attendance" className="mt-6 inline-flex min-h-10 items-center gap-2 rounded-[9px] border border-[#E6E0DC] px-4 text-sm font-semibold text-text-primary hover:bg-[#F8F6F4]">
          <ArrowLeft size={15} /> Back to Gatherings
        </Link>
      </section>
    </div>
  );
}
