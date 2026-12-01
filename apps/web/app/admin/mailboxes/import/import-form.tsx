'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { btn, Card, Notice, Tag } from '@/components/ui';
import { importMailboxesAction, previewMailboxImportAction } from '../actions';

type Preview = Awaited<ReturnType<typeof previewMailboxImportAction>>;
type Result = Awaited<ReturnType<typeof importMailboxesAction>>;

const ACTION_TAG = {
  new: <Tag tone="success">＋ New</Tag>,
  update: <Tag tone="info">↻ Update</Tag>,
  same: <Tag>No change</Tag>,
};

export function MailboxImportForm() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [pending, start] = useTransition();

  const send = (f: File) => {
    const fd = new FormData();
    fd.set('file', f);
    return fd;
  };
  const choose = (f: File | undefined) => {
    setResult(null);
    setPreview(null);
    setFile(f ?? null);
    if (f) start(async () => setPreview(await previewMailboxImportAction(send(f))));
  };

  const p = preview?.ok ? preview : null;
  const changes = p ? p.newCount + p.updateCount : 0;
  const rows = p ? p.rows.filter((r) => !onlyIssues || r.errors.length || r.warnings.length) : [];

  return (
    <div className="space-y-4">
      <Card title="1. Choose the file">
        <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={(e) => choose(e.target.files?.[0])} className="text-sm" />
        <p className="mt-3 text-xs text-slate-500">
          Excel (.xlsx) or CSV. Needed columns: <strong>Site</strong> and <strong>Latitude</strong> + <strong>Longitude</strong> (or a WKT “POINT” column).
          Also read when present: Address (where the box is), City, FSA, boulevard, parking, Notes, Minutes.
        </p>
      </Card>

      {pending && <p className="text-sm text-slate-600" role="status">Working…</p>}
      {preview && !preview.ok && <Notice tone="danger">{preview.error}</Notice>}

      {p && (
        <Card title="2. Check the preview">
          {p.headerErrors.length > 0 ? (
            <Notice tone="danger">{p.headerErrors.join('. ')}</Notice>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                <span><strong>{p.rows.length}</strong> rows</span>
                <span className="text-emerald-800"><strong>{p.newCount}</strong> new</span>
                <span className="text-sky-800"><strong>{p.updateCount}</strong> to update</span>
                <span className="text-slate-600"><strong>{p.sameCount}</strong> unchanged</span>
                {p.rows.length - p.validCount > 0 && <span className="text-rose-700"><strong>{p.rows.length - p.validCount}</strong> with problems (skipped)</span>}
              </div>
              {p.missingFromFile.length > 0 && (
                <div className="mb-3">
                  <Notice tone="warning">
                    {p.missingFromFile.length} active mailbox{p.missingFromFile.length === 1 ? ' is' : 'es are'} not in this file: {p.missingFromFile.slice(0, 8).map((m) => m.site_id).join(', ')}{p.missingFromFile.length > 8 ? '…' : ''}.
                    They stay as they are. Mark them inactive on their page if Canada Post removed them.
                  </Notice>
                </div>
              )}
              <label className="mb-2 flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} /> Show only rows with problems or warnings
              </label>
              <div className="max-h-[28rem] overflow-auto">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-white text-xs uppercase text-slate-500">
                    <tr><th className="py-1 pr-3">Line</th><th className="py-1 pr-3">Site ID</th><th className="py-1 pr-3">Where</th><th className="py-1 pr-3">GPS</th><th className="py-1">Check</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r) => (
                      <tr key={r.line} className={r.errors.length ? 'bg-rose-50' : ''}>
                        <td className="py-1 pr-3 tabular-nums text-slate-500">{r.line}</td>
                        <td className="py-1 pr-3 font-medium tabular-nums">{r.siteId || '—'}</td>
                        <td className="py-1 pr-3">{r.address || '—'}</td>
                        <td className="py-1 pr-3 tabular-nums text-xs text-slate-600">
                          {r.lat != null ? <a href={`https://www.google.com/maps/search/?api=1&query=${r.lat},${r.lng}`} target="_blank" rel="noreferrer" className="hover:underline">{r.lat.toFixed(5)}, {r.lng!.toFixed(5)}</a> : '—'}
                        </td>
                        <td className="py-1">
                          {r.errors.length ? <span className="text-rose-800">✕ {r.errors.join('; ')}</span> : ACTION_TAG[p.actions[r.line] ?? 'same']}
                          {r.warnings.map((w) => <div key={w} className="text-xs text-amber-800">! {w}</div>)}
                        </td>
                      </tr>
                    ))}
                    {rows.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-slate-500">No problems found.</td></tr>}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                disabled={pending || !file || changes === 0 || !!result?.ok}
                className={`${btn()} mt-4`}
                onClick={() => file && start(async () => setResult(await importMailboxesAction(send(file))))}
              >
                {changes === 0 ? 'Nothing to save' : `Save ${p.newCount ? `${p.newCount} new` : ''}${p.newCount && p.updateCount ? ' and ' : ''}${p.updateCount ? `${p.updateCount} updated` : ''} mailbox${changes === 1 ? '' : 'es'}`}
              </button>
            </>
          )}
        </Card>
      )}

      {result && (
        <Card title="3. Result">
          {result.ok ? (
            <Notice tone="success">
              Added {result.created} and updated {result.updated} mailboxes.
              {result.unchanged > 0 && ` ${result.unchanged} were already up to date.`}
              {result.reactivated > 0 && ` ${result.reactivated} inactive mailboxes are active again.`}
              {result.invalid > 0 && ` ${result.invalid} rows with problems were skipped.`}{' '}
              <Link href="/admin/mailboxes" className="underline">Go to mailboxes</Link>
            </Notice>
          ) : (
            <Notice tone="danger">{result.error}</Notice>
          )}
        </Card>
      )}
    </div>
  );
}
