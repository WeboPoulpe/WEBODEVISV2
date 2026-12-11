// Données de coût d'un devis lues côté navigateur : prix de revient du catalogue et coût du personnel.
// Partagé par la fiche « Marge du devis » et le panneau Marge du WeboWord.

import type { createClient } from './supabase/client';
type SupabaseClient = ReturnType<typeof createClient>;
import { catalogKey, staffCost, type StaffRow } from './costing';

export interface StaffSummary {
  /** Les colonnes existent en base (migration 0023). */
  available: boolean;
  cost: number;
  /** Extras de l'événement (missions non refusées). */
  missions: number;
  /** Missions sans heures ou sans taux : leur coût n'est pas compté. */
  incomplete: number;
  /** Missions pas encore confirmées (comptées quand même). */
  pending: number;
}

export const NO_STAFF: StaffSummary = { available: false, cost: 0, missions: 0, incomplete: 0, pending: 0 };

/** Prix de revient du catalogue et id de chaque prestation, par clé de nom (catalogKey). */
export async function loadCatalogCosts(sb: SupabaseClient): Promise<{ costs: Record<string, number>; ids: Record<string, string> }> {
  const { data } = await sb.from('prestations').select('id, name, cost_price');
  const costs: Record<string, number> = {};
  const ids: Record<string, string> = {};
  (data || []).forEach((p: { id: string; name: string; cost_price: number | string | null }) => {
    const key = catalogKey(p.name);
    if (key) {
      costs[key] = Number(p.cost_price ?? 0) || 0;
      ids[key] = p.id;
    }
  });
  return { costs, ids };
}

/** Coût du personnel de l'événement ; sans les colonnes en base, le poste est absent. */
export async function loadStaffSummary(sb: SupabaseClient, quoteId: string): Promise<StaffSummary> {
  const missions = await sb.from('event_extras')
    .select('status, arrival_time, departure_time, hours_worked, hourly_rate, flat_fee, extra:extras(hourly_rate, flat_fee)')
    .eq('quote_id', quoteId);
  if (missions.error) return NO_STAFF;
  type Row = { status: string | null; arrival_time: string | null; departure_time: string | null; hours_worked: unknown; hourly_rate: unknown; flat_fee: unknown; extra: { hourly_rate: unknown; flat_fee: unknown } | null };
  const rows: StaffRow[] = ((missions.data ?? []) as unknown as Row[]).filter((r) => r.status !== 'refuse').map((r) => ({
    status: r.status, arrival_time: r.arrival_time, departure_time: r.departure_time, hours_worked: r.hours_worked as StaffRow['hours_worked'],
    hourly_rate: r.hourly_rate as StaffRow['hourly_rate'], extra_rate: (r.extra?.hourly_rate ?? null) as StaffRow['extra_rate'],
    flat_fee: r.flat_fee as StaffRow['flat_fee'], extra_flat: (r.extra?.flat_fee ?? null) as StaffRow['extra_flat'],
  }));
  return {
    available: true,
    cost: staffCost(rows),
    missions: rows.length,
    incomplete: rows.filter((r) => staffCost([r]) === 0).length,
    pending: rows.filter((r) => r.status !== 'confirme' && r.status !== 'present').length,
  };
}
