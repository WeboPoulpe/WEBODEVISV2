// Affichage de la page Devis retrouvé à la réouverture : volet, statut, tri, vue, dossier et année d'événement.
// Gardé sur le profil (colonne quote_list_prefs), donc le même sur tous les appareils du compte.

export type ListScope = 'encours' | 'confirmes' | 'refuses' | 'prospects';
export type ListSort = 'recent' | 'event' | 'amount' | 'client';
export type ListView = 'list' | 'pipeline';

export interface QuoteListPrefs {
  scope: ListScope;
  status: string;
  sort: ListSort;
  view: ListView;
  /** Dossier ouvert (null : tous les devis). */
  folder: string | null;
  /** Année d'événement retenue ('' : toutes ; 'sans' : devis sans date). */
  year: string;
}

export const DEFAULT_LIST_PREFS: QuoteListPrefs = { scope: 'encours', status: '', sort: 'recent', view: 'list', folder: null, year: '' };

const SCOPES: ListScope[] = ['encours', 'confirmes', 'refuses', 'prospects'];
const SORTS: ListSort[] = ['recent', 'event', 'amount', 'client'];

/** Réglages lus en base, gardés seulement s'ils sont valides ; le reste reprend les valeurs par défaut. */
export function sanitizeListPrefs(raw: unknown): QuoteListPrefs {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, max = 64) => (typeof v === 'string' && v.length <= max ? v : null);
  return {
    scope: SCOPES.includes(r.scope as ListScope) ? (r.scope as ListScope) : DEFAULT_LIST_PREFS.scope,
    status: str(r.status, 40) ?? '',
    sort: SORTS.includes(r.sort as ListSort) ? (r.sort as ListSort) : DEFAULT_LIST_PREFS.sort,
    view: r.view === 'pipeline' ? 'pipeline' : 'list',
    folder: str(r.folder) || null,
    year: typeof r.year === 'string' && /^(\d{4}|sans)$/.test(r.year) ? r.year : '',
  };
}

/** Année d'événement d'un devis, pour le filtre : 'sans' quand il n'a pas de date. */
export const quoteYear = (eventDate: string | null | undefined): string =>
  eventDate && /^\d{4}/.test(eventDate) ? eventDate.slice(0, 4) : 'sans';

// Derniers réglages enregistrés pendant la session : le profil en mémoire n'est pas rechargé à chaque changement,
// cette copie fait foi quand on revient sur la page sans recharger l'application.
let sessionPrefs: { userId: string; prefs: QuoteListPrefs } | null = null;

export function rememberListPrefs(userId: string, prefs: QuoteListPrefs) {
  sessionPrefs = { userId, prefs };
}

export function recallListPrefs(userId: string, fromProfile: unknown): QuoteListPrefs {
  return sessionPrefs?.userId === userId ? sessionPrefs.prefs : sanitizeListPrefs(fromProfile);
}
