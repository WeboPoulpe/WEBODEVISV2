'use client';

import { X, Calculator } from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import { evalAmount } from '@/lib/calcExpression';

// Frais annexes d'un devis (colonne extra_costs) : libellé, calculatrice et montant HT.
// Partagé par la fiche « Marge du devis » et le panneau Marge du WeboWord ; l'enregistrement reste à l'appelant.

export interface ExtraCost { id: string; label: string; amount: number }

interface Props {
  value: ExtraCost[];
  onChange: (update: (prev: ExtraCost[]) => ExtraCost[]) => void;
}

/** Frais annexes lus en base : une liste mal formée devient vide. */
export function parseExtraCosts(raw: unknown): ExtraCost[] {
  return Array.isArray(raw) ? (raw as ExtraCost[]) : [];
}

export default function ExtraCostsEditor({ value, onChange }: Props) {
  const add = () => onChange((prev) => [...prev, { id: crypto.randomUUID(), label: '', amount: 0 }]);
  const remove = (id: string) => onChange((prev) => prev.filter((e) => e.id !== id));
  const update = (id: string, key: 'label' | 'amount', v: string | number) =>
    onChange((prev) => prev.map((e) => (e.id === id ? { ...e, [key]: v } : e)));

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-semibold text-gray-900">Frais annexes</h3>
        <button type="button" onClick={add} className="min-h-10 text-sm text-primary hover:underline font-medium">+ Ajouter</button>
      </div>
      <div className="space-y-2">
        {value.length === 0 ? (
          <p className="text-sm text-gray-500 italic">Aucun frais annexe. Ajoutez transport, location, frais fixes…</p>
        ) : (
          value.map((e) => {
            // Calculatrice : le libellé « CAM 200 + 50 + COM 250 » donne son total, à reporter dans le montant.
            const computed = evalAmount(e.label);
            const differs = computed != null && Math.abs(computed - (Number(e.amount) || 0)) >= 0.005;
            return (
              <div key={e.id} className="flex items-center gap-2">
                <input
                  value={e.label}
                  onChange={(ev) => update(e.id, 'label', ev.target.value)}
                  placeholder="Ex : transport"
                  aria-label="Libellé du frais"
                  className="flex-1 min-w-0 text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                />
                <button
                  type="button"
                  onClick={() => computed != null && update(e.id, 'amount', computed)}
                  disabled={!differs}
                  title={computed == null
                    ? 'Calculatrice : tapez le détail dans le libellé (ex : CAM 200 + COM 250), le total se reporte dans le montant'
                    : differs ? `Reporter le total du libellé : ${formatCurrency(computed)}` : 'Le montant correspond au total du libellé'}
                  aria-label={computed != null && differs ? `Reporter le total du libellé, ${formatCurrency(computed)}` : 'Calculatrice du libellé'}
                  data-testid="extra-calc"
                  className={`flex-shrink-0 inline-flex items-center gap-1 h-10 px-2 rounded-lg text-sm tabular-nums transition-colors ${
                    differs ? 'text-primary bg-primary-50 hover:bg-primary-100 font-medium' : 'text-gray-300 cursor-default'}`}
                >
                  <Calculator className="h-4 w-4" />
                  {differs && <span className="hidden sm:inline">= {formatCurrency(computed!)}</span>}
                </button>
                <input
                  type="number" min={0} step={0.01}
                  value={e.amount || ''}
                  onChange={(ev) => update(e.id, 'amount', parseFloat(ev.target.value) || 0)}
                  placeholder="0.00"
                  aria-label="Montant HT du frais"
                  className="w-28 text-sm text-right border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                />
                <button type="button" onClick={() => remove(e.id)} className="p-2 text-gray-300 hover:text-danger hover:bg-danger/5 rounded" aria-label="Retirer ce frais">
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })
        )}
      </div>
      {value.length > 0 && (
        <p className="text-sm text-gray-500 mt-2">Calculatrice : écrivez le détail dans le libellé (ex : CAM 200 + COM 250, ou 3 x 15), puis touchez la calculatrice pour reporter le total.</p>
      )}
    </div>
  );
}
