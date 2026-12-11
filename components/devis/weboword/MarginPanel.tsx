'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { formatCurrency } from '@/lib/utils';
import { catalogKey, hasCostOverride, quoteCost } from '@/lib/costing';
import { loadCatalogCosts, loadStaffSummary, NO_STAFF, type StaffSummary } from '@/lib/quoteCostData';
import { effectiveLines, type QuoteFormula } from '@/lib/quoteFormulas';
import ExtraCostsEditor, { type ExtraCost } from '../ExtraCostsEditor';

// Panneau « Marge » du WeboWord : chiffre d'affaires, coûts et marge du devis, avec le détail par prestation.
// Prix de vente et coût unitaire se modifient ici pour CE devis seulement : le prix va dans la ligne (unitPrice),
// le coût dans costOverride, qui passe avant le prix de revient du catalogue. Rien n'est écrit dans le catalogue.
// L'enregistrement se fait avec « Appliquer », comme les autres panneaux (le tableau du document suit les prix).

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Line = { name: string; quantity: number; unitPrice: number; isFree?: boolean; isOption?: boolean; removed?: boolean; isPageBreak?: boolean; [key: string]: any };

interface Props {
  quoteId: string;
  services: Line[];
  onServicesChange: (update: (prev: Line[]) => Line[]) => void;
  formulas: QuoteFormula[];
  chosenFormulaId: string | null;
  /** Frais annexes du devis, tenus par le panneau parent et enregistrés avec « Appliquer ». */
  extraCosts: ExtraCost[];
  onExtraCostsChange: (update: (prev: ExtraCost[]) => ExtraCost[]) => void;
  /** Coût du personnel saisi pour ce devis (null : celui des heures des extras). */
  staffCostOverride: number | null;
  onStaffCostOverrideChange: (value: number | null) => void;
  adults: number;
  children: number;
}

const pct = (n: number | null) => (n == null ? '–' : `${String(n).replace('.', ',')} %`);
const parseAmount = (v: string): number | null => {
  const t = v.replace(/\s/g, '').replace('€', '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
};
const asInput = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));

export default function MarginPanel({ quoteId, services, onServicesChange, formulas, chosenFormulaId, extraCosts, onExtraCostsChange, staffCostOverride, onStaffCostOverrideChange, adults, children }: Props) {
  const [loading, setLoading] = useState(true);
  const [catalog, setCatalog] = useState<Map<string, number>>(new Map());
  const [staff, setStaff] = useState<StaffSummary>(NO_STAFF);
  // Saisie en cours, par ligne et par champ : la valeur n'est reportée dans la ligne qu'en quittant le champ.
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    const sb = createClient();
    setLoading(true);
    Promise.all([
      loadCatalogCosts(sb),
      loadStaffSummary(sb, quoteId),
    ]).then(([cat, st]) => {
      if (!alive) return;
      setCatalog(new Map(Object.entries(cat.costs)));
      setStaff(st);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [quoteId]);

  // Lignes comptées (formule retenue, sinon la première), avec leur place dans la liste complète pour les modifier.
  const rows = useMemo(() => {
    const kept = new Set(effectiveLines(services, formulas, chosenFormulaId));
    return services
      .map((svc, idx) => ({ svc, idx }))
      .filter(({ svc }) => kept.has(svc) && !svc.removed && !svc.isPageBreak && svc.name?.trim());
  }, [services, formulas, chosenFormulaId]);

  const result = quoteCost({
    services: rows.map((r) => r.svc), catalog, extraCosts, staffCost: staff.cost, staffCostOverride,
    adults, children, includeOptions: true,
  });
  const m = result.margin;
  const positive = m.amount >= 0;

  const setLine = (idx: number, patch: (s: Line) => Line) => onServicesChange((prev) => prev.map((s, i) => (i === idx ? patch(s) : s)));

  const commit = (idx: number, field: 'price' | 'cost') => {
    const key = `${idx}:${field}`;
    const raw = drafts[key];
    setDrafts((d) => { const next = { ...d }; delete next[key]; return next; });
    if (raw === undefined) return;
    const value = parseAmount(raw);
    if (Number.isNaN(value)) return; // saisie illisible : on garde l'ancienne valeur
    if (field === 'price') {
      setLine(idx, (s) => ({ ...s, unitPrice: value ?? 0 }));
    } else {
      setLine(idx, (s) => {
        const next = { ...s };
        if (value == null) delete next.costOverride; // champ vidé : retour au coût du catalogue
        else next.costOverride = value;
        return next;
      });
    }
  };

  const resetCost = (idx: number) => setLine(idx, (s) => { const next = { ...s }; delete next.costOverride; return next; });

  if (loading) {
    return <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 text-primary animate-spin" /></div>;
  }

  const fieldCls = 'w-full text-right text-sm tabular-nums px-2 py-1.5 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary';

  return (
    <div className="space-y-4" data-testid="ww-margin-panel">
      {/* Chiffres clés */}
      <div className="grid grid-cols-3 gap-2">
        <div className="border border-gray-200 rounded-xl p-3">
          <p className="text-xs text-gray-600">CA HT</p>
          <p className="font-display text-lg font-bold tabular-nums text-gray-900">{formatCurrency(result.revenueHT)}</p>
        </div>
        <div className="border border-gray-200 rounded-xl p-3">
          <p className="text-xs text-gray-600">Coûts</p>
          <p className="font-display text-lg font-bold tabular-nums text-gray-900">{formatCurrency(result.totalCost)}</p>
        </div>
        <div className={`border rounded-xl p-3 ${positive ? 'bg-sage-100/50 border-gray-200' : 'bg-danger/5 border-danger/30'}`} data-testid="ww-margin-total">
          <p className="text-xs text-gray-600">Marge brute</p>
          <p className={`font-display text-lg font-bold tabular-nums ${positive ? 'text-gray-900' : 'text-danger'}`}>{formatCurrency(m.amount)}</p>
          <p className="text-xs text-gray-500">{pct(m.rate)}{m.coefficient != null && <>, coef. {String(m.coefficient).replace('.', ',')}</>}</p>
        </div>
      </div>

      {/* Coûts hors prestations */}
      <ul className="text-sm border border-gray-200 rounded-xl divide-y divide-gray-100">
        <li className="flex justify-between px-3 py-2"><span className="text-gray-700">Prestations (matières premières)</span><span className="tabular-nums">{formatCurrency(result.materialCost)}</span></li>
        <li className="flex justify-between px-3 py-2"><span className="text-gray-700">Frais annexes</span><span className="tabular-nums">{formatCurrency(result.extraCost)}</span></li>
        <li className="flex justify-between px-3 py-2"><span className="text-gray-700">Personnel</span><span className="tabular-nums">{formatCurrency(result.staffCost)}</span></li>
      </ul>

      {/* Détail par prestation, modifiable pour ce devis */}
      <div>
        <h3 className="text-sm font-semibold text-gray-900 mb-2">Détail par prestation</h3>
        <div className="border border-gray-200 rounded-xl overflow-x-auto">
          <div className="min-w-[440px]">
            <div className="grid grid-cols-[1fr_84px_84px_72px_44px] gap-2 px-3 py-2 bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
              <span>Prestation</span>
              <span className="text-right">Prix u. HT</span>
              <span className="text-right">Coût u. HT</span>
              <span className="text-right">Marge</span>
              <span className="text-right">%</span>
            </div>
            <div className="divide-y divide-gray-100">
              {rows.map(({ svc, idx }, i) => {
                const line = result.lines[i];
                const hasCost = line.unitCost != null;
                const lm = line.sale - line.cost;
                const lp = line.sale > 0 ? (lm / line.sale) * 100 : 0;
                const own = hasCostOverride(svc);
                const fromCatalog = catalog.get(catalogKey(svc.name));
                const priceKey = `${idx}:price`;
                const costKey = `${idx}:cost`;
                return (
                  <div key={svc.id || idx} className="grid grid-cols-[1fr_84px_84px_72px_44px] gap-2 px-3 py-2 items-center text-sm" data-testid="ww-margin-row">
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900 truncate" title={svc.name}>{svc.name}</p>
                      <p className="text-xs text-gray-500">
                        Qté {line.quantity}{svc.isOption ? ', option' : ''}{svc.isFree ? ', offert' : ''}
                        {svc.childUnitPrice != null && children > 0 ? `, enfant ${formatCurrency(Number(svc.childUnitPrice))}` : ''}
                      </p>
                    </div>
                    <input
                      inputMode="decimal"
                      value={drafts[priceKey] ?? asInput(svc.unitPrice)}
                      onChange={(e) => setDrafts((d) => ({ ...d, [priceKey]: e.target.value }))}
                      onBlur={() => commit(idx, 'price')}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                      aria-label={`Prix unitaire HT de ${svc.name}, pour ce devis`}
                      className={fieldCls}
                    />
                    <div>
                      <input
                        inputMode="decimal"
                        value={drafts[costKey] ?? asInput(line.unitCost)}
                        onChange={(e) => setDrafts((d) => ({ ...d, [costKey]: e.target.value }))}
                        onBlur={() => commit(idx, 'cost')}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                        placeholder="Coût"
                        aria-label={`Coût unitaire HT de ${svc.name}, pour ce devis`}
                        className={`${fieldCls} ${own ? 'border-primary/40 bg-primary-50/40' : ''}`}
                      />
                      <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-gray-500">
                        {own ? (
                          <>
                            <span>ce devis</span>
                            <button
                              type="button"
                              onClick={() => resetCost(idx)}
                              title={fromCatalog ? `Revenir au coût du catalogue (${formatCurrency(fromCatalog)})` : 'Retirer le coût propre à ce devis'}
                              aria-label={`Revenir au coût du catalogue pour ${svc.name}`}
                              className="p-0.5 rounded text-gray-400 hover:text-primary hover:bg-primary-50"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          </>
                        ) : line.source === 'catalogue' ? 'catalogue' : hasCost ? 'ligne' : '—'}
                      </p>
                    </div>
                    <span className={`text-right tabular-nums font-semibold ${hasCost ? (lm >= 0 ? 'text-gray-900' : 'text-danger') : 'text-gray-300'}`}>{hasCost ? formatCurrency(lm) : '–'}</span>
                    <span className={`text-right tabular-nums text-xs ${hasCost ? (lm >= 0 ? 'text-gray-600' : 'text-danger') : 'text-gray-300'}`}>{hasCost ? `${lp.toFixed(0)}%` : '–'}</span>
                  </div>
                );
              })}
              {rows.length === 0 && <p className="px-3 py-6 text-center text-sm text-gray-400 italic">Aucune prestation</p>}
            </div>
          </div>
        </div>
        <p className="text-sm text-gray-500 mt-2">
          Les prix et coûts saisis ici ne valent que pour ce devis : votre catalogue de prestations ne change pas.
          Touchez « Appliquer » pour les enregistrer, avec les frais annexes ; le tableau du devis suit les nouveaux prix.
        </p>
        <p className="text-xs text-gray-500 mt-1">
          Coût = quantité × coût unitaire ; marge = vente − coût.
        </p>
      </div>

      <ExtraCostsEditor value={extraCosts} onChange={onExtraCostsChange} />

      {/* Personnel : calculé d'après les extras, ou saisi pour ce devis */}
      <div>
        <h3 className="text-sm font-semibold text-gray-900 mb-2">Personnel</h3>
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 text-sm">
            {result.staffOverridden ? (
              <p className="text-gray-800">Saisi pour ce devis{staff.available && staff.missions > 0 && <span className="text-gray-500"> (extras : {formatCurrency(staff.cost)})</span>}</p>
            ) : (
              <p className="text-gray-800">
                {staff.available && staff.missions > 0
                  ? `D’après ${staff.missions} extra${staff.missions > 1 ? 's' : ''} de l’événement`
                  : 'Aucun extra sur cet événement'}
              </p>
            )}
            {!result.staffOverridden && staff.available && (staff.pending > 0 || staff.incomplete > 0) && (
              <p className="text-xs text-gray-500">
                {[staff.pending > 0 ? `dont ${staff.pending} pas encore confirmé${staff.pending > 1 ? 's' : ''}` : '',
                  staff.incomplete > 0 ? `${staff.incomplete} sans heures ni taux, non compté${staff.incomplete > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
          <input
            inputMode="decimal"
            value={drafts.staff ?? asInput(result.staffOverridden ? staffCostOverride : (staff.cost || null))}
            onChange={(e) => setDrafts((d) => ({ ...d, staff: e.target.value }))}
            onBlur={() => {
              const raw = drafts.staff;
              setDrafts((d) => { const next = { ...d }; delete next.staff; return next; });
              if (raw === undefined) return;
              const value = parseAmount(raw);
              if (Number.isNaN(value)) return;
              // Vidé, ou ramené au montant des extras : le calcul d'après les extras reprend.
              onStaffCostOverrideChange(value == null || (!result.staffOverridden && value === staff.cost) ? null : value);
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            placeholder="0,00"
            aria-label="Coût du personnel HT, pour ce devis"
            className={`w-28 text-right text-sm tabular-nums px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary ${result.staffOverridden ? 'border-primary/40 bg-primary-50/40' : 'border-gray-200'}`}
          />
          {result.staffOverridden ? (
            <button
              type="button"
              onClick={() => onStaffCostOverrideChange(null)}
              title={`Revenir au coût d’après les extras (${formatCurrency(staff.cost)})`}
              aria-label="Revenir au coût du personnel d’après les extras"
              className="p-2 rounded text-gray-400 hover:text-primary hover:bg-primary-50"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          ) : <span className="w-8" aria-hidden />}
        </div>
        <p className="text-sm text-gray-500 mt-2">
          Le montant saisi ici ne compte que dans la marge de ce devis : les heures des extras et la paie ne changent pas.
          Videz le champ pour revenir au calcul d’après les extras.
        </p>
      </div>
    </div>
  );
}
