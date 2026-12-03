import { useState } from 'react';
import type { PayrollSettings } from './model';
import { Field, inputClass, NumberField, panel, payrollApi, primary, secondary } from './ui';

export function Preferences({ settings, saved }: { settings: PayrollSettings; saved: (settings: PayrollSettings) => void }) {
  const [draft, setDraft] = useState(settings);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const edit = <K extends keyof PayrollSettings>(key: K, value: PayrollSettings[K]) => setDraft(previous => ({ ...previous, [key]: value }));
  return <form className={`${panel} max-w-3xl space-y-5 p-5 sm:p-6`} onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    try { saved(await payrollApi<PayrollSettings>('/settings', 'PATCH', draft)); setMessage('Settings saved.'); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to save settings.'); }
    finally { setBusy(false); }
  }}>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Company name"><input className={inputClass} required maxLength={200} value={draft.companyName} onChange={event => edit('companyName', event.target.value)} /></Field>
      <NumberField label="Default overtime multiplier" min={1} max={10} value={draft.multiplier} onChange={value => edit('multiplier', value)} />
    </div>
    <div className="flex flex-wrap items-end gap-3">
      {draft.logo && <img src={draft.logo} alt="Company logo preview" className="size-11 rounded-lg object-contain" />}
      <Field label="Company logo"><input className={inputClass} type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
        const file = event.target.files?.[0];
        if (!file) return;
        if (file.size > 500000 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
          setError('Choose a PNG, JPEG, or WebP image up to 500 KB.');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => { edit('logo', String(reader.result)); setError(''); };
        reader.onerror = () => setError('The logo file could not be read.');
        reader.readAsDataURL(file);
      }} /></Field>
      {draft.logo && <button type="button" className={secondary} onClick={() => edit('logo', '')}>Remove logo</button>}
    </div>
    <p className="text-sm text-slate-600">The overtime multiplier applies to new payroll periods. Payroll uses PKR.</p>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
    <button type="submit" className={primary} disabled={busy}>{busy ? 'Saving...' : 'Save settings'}</button>
  </form>;
}
