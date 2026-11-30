'use client';

// Paramètres : renommer les statuts de devis (« Devis à faire » → « À chiffrer »). On ne peut ni en ajouter ni en
// retirer : les statuts eux-mêmes portent la logique (confirmé, en cours, refusé), seul leur nom change.

import { useEffect, useState } from 'react';
import { Check, Loader2, Tags } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth, useQuoteStatusLabels } from '@/context/AuthContext';
import { btnPrimary, errorCls } from '@/components/ui/kit';
import {
  CONFIRMED_STATUSES, PENDING_STATUSES, QUOTE_STATUS_LABELS, REJECTED_STATUSES, STATUS_LABEL_MAX,
  sanitizeStatusLabels, type QuoteStatus,
} from '@/lib/quoteStatus';

const GROUPS: { title: string; statuses: QuoteStatus[] }[] = [
  { title: 'En cours', statuses: PENDING_STATUSES },
  { title: 'Confirmés', statuses: CONFIRMED_STATUSES },
  { title: 'Refusés', statuses: REJECTED_STATUSES },
];

export default function QuoteStatusNamesSection({ locked }: { locked?: string | null }) {
  const { user, refreshProfile } = useAuth();
  const saved = useQuoteStatusLabels();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Le formulaire repart des noms enregistrés quand le profil est chargé ou rechargé.
  useEffect(() => { setDraft({ ...saved }); }, [saved]);

  const next = sanitizeStatusLabels(draft);
  const dirty = JSON.stringify(next) !== JSON.stringify(saved);

  const save = async () => {
    if (!user || busy) return;
    setBusy(true); setError(null); setDone(false);
    const { error: err } = await createClient().from('profiles')
      .update({ quote_status_labels: Object.keys(next).length ? next : null }).eq('id', user.id);
    if (err) {
      setError('Les noms n’ont pas pu être enregistrés. Vérifiez votre connexion et réessayez.');
    } else {
      await refreshProfile();
      setDone(true);
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="status-names-title" className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
      <div className="flex items-center gap-3 px-6 py-4 border-b border-gray-100">
        <div className="p-2 bg-primary-50 rounded-lg"><Tags className="h-4 w-4 text-primary" /></div>
        <div>
          <h2 id="status-names-title" className="font-semibold text-gray-900 text-sm">Noms des statuts de devis</h2>
          <p className="text-xs text-gray-400">Renommez chaque statut avec vos mots. Laissez vide pour garder le nom d’origine.</p>
        </div>
      </div>

      <div className="p-6 space-y-5">
        {GROUPS.map((g) => (
          <fieldset key={g.title}>
            <legend className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{g.title}</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {g.statuses.map((s) => (
                <label key={s} className="block">
                  <span className="block text-sm text-gray-600 mb-1">{QUOTE_STATUS_LABELS[s]}</span>
                  <input
                    value={draft[s] ?? ''}
                    onChange={(e) => { setDraft((d) => ({ ...d, [s]: e.target.value })); setDone(false); }}
                    placeholder={QUOTE_STATUS_LABELS[s]}
                    maxLength={STATUS_LABEL_MAX}
                    disabled={!!locked}
                    data-status={s}
                    className="w-full h-11 px-3 border border-gray-300 rounded-lg text-[15px] text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary disabled:bg-gray-50"
                  />
                </label>
              ))}
            </div>
          </fieldset>
        ))}

        {locked && <p className="text-sm text-gray-500">{locked}</p>}
        {error && <p role="alert" className={errorCls}>{error}</p>}

        <div className="flex flex-wrap items-center justify-end gap-3">
          {Object.keys(saved).length > 0 && (
            <button type="button" disabled={!!locked || busy} onClick={() => { setDraft({}); setDone(false); }}
              className="min-h-10 text-sm font-medium text-gray-600 hover:text-gray-900 underline underline-offset-2">
              Revenir aux noms d’origine
            </button>
          )}
          <button type="button" onClick={save} disabled={!dirty || busy || !!locked} className={btnPrimary}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : done && !dirty ? <Check className="h-4 w-4" /> : null}
            {busy ? 'Enregistrement…' : done && !dirty ? 'Enregistré' : 'Enregistrer'}
          </button>
        </div>
      </div>
    </section>
  );
}
