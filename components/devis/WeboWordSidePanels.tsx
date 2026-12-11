'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  User, Package, Calendar, Palette, Image as ImageIcon,
  X, Search, Loader2, Check, Plus, Trash2, Wand2, ChevronLeft,
  Save, Printer, Download, GripVertical, LayoutTemplate, Wallet,
} from 'lucide-react';
import MarginPanel from './weboword/MarginPanel';
import { parseExtraCosts, type ExtraCost } from './ExtraCostsEditor';
import { PhotoBuilder } from './weboword/PhotoBuilder';
import { DEFAULT_TRANSFORM } from './weboword/weboword.types';
import type { CoverPageConfig, PhotosPageConfig } from './weboword/weboword.types';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { formulaTotals, quoteVatBreakdown, resolveGuestSplit } from '@/lib/quoteTotals';
import FormulasEditor from './FormulasEditor';
import { effectiveLines, lineFormulaId, newFormulaId, parseFormulas, type QuoteFormula } from '@/lib/quoteFormulas';
import { syncWeboDocument } from '@/lib/weboFinancials';
import { isPerGuestPrestation } from '@/lib/brochure';
import { cardFromDescription, isBlankHtml, translateCarteToEnglish, translateTextFrToEn } from '@/lib/prestationCard';
import { sanitizeHtml } from '@/lib/sanitize';
import { useAuth } from '@/context/AuthContext';
import { accountStylesFor, companyIdOf } from '@/lib/quoteStyles';
import type { QuoteHtmlOptions } from '@/lib/generateQuoteHtml';
import RecipientPicker from '@/components/devis/RecipientPicker';
import CompanySearch from '@/components/clients/CompanySearch';
import type { CompanyResult } from '@/lib/companies';
import { VAT_RATES, vatLabel } from '@/lib/vat';
import VatRateSelect from '@/components/devis/VatRateSelect';
import { useFeedback } from '@/components/ui/Feedback';
import { useWallet } from '@/components/webo/WalletContext';
import { countFiches, fallbackMessage, runSummary, translateFiches, type Fiche, type TranslationMode, type TranslationRun } from '@/lib/weboTranslateClient';

type PanelKey = 'client' | 'services' | 'marge' | 'event' | 'style' | 'images' | 'cover' | 'photos';

interface Props {
  quoteId: string;
  activePanel: PanelKey | null;
  onClose: () => void;
  /** Après enregistrement : l'éditeur recharge le document, en affichant `notice` s'il y a lieu. */
  onApplied: (notice?: string) => void;
  /** La feuille telle qu'elle est à l'écran, avec ce qui a été tapé depuis le dernier enregistrement. */
  getSheetHtml?: () => string | null;
  /** Réglages de l'éditeur (interligne, largeur de la carte…), enregistrés avec la feuille. */
  getEditorSettings?: () => Record<string, unknown>;
  // Editor actions (top bar moved here)
  onSave?: () => void;
  onPrint?: () => void;
  onSavePdf?: () => void;
  // Menu width (gastro card)
  menuWidth?: string;
  onMenuWidthChange?: (w: string) => void;
  coverConfig?: CoverPageConfig;
  onCoverChange?: (c: CoverPageConfig) => void;
  photosConfig?: PhotosPageConfig;
  onPhotosChange?: (c: PhotosPageConfig) => void;
  /** La formule retenue a changé (impression depuis l'éditeur). */
  onFormulaChosen?: (id: string | null) => void;
}

const MENU_WIDTHS = [
  { label: 'Étroit', value: '280px' },
  { label: 'Normal', value: '400px' },
  // Assez en retrait de « Plein » (toute la largeur entre les marges, environ 640 px) pour que l'écart se voie.
  { label: 'Large', value: '500px' },
  { label: 'Plein', value: '100%' },
];

interface Client { id: string; first_name: string | null; last_name: string | null; email: string; phone: string | null; company_name: string | null; customer_type?: 'particulier' | 'entreprise' | null; address?: string | null; siret_number?: string | null; contact_person_name?: string | null; }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
interface Service { name: string; quantity: number; unitPrice: number; isFree?: boolean; isOption?: boolean; removed?: boolean; vatRate?: number | null; description?: string | null; photo_url?: string; [key: string]: any; }

export default function WeboWordSidePanels({ quoteId, activePanel, onClose, onApplied, getSheetHtml, getEditorSettings, menuWidth, onMenuWidthChange, coverConfig, onCoverChange, photosConfig, onPhotosChange, onFormulaChosen }: Props) {
  // Un seul client pour toute la vie du panneau : recréé à chaque rendu, il relançait les chargements en boucle.
  const supabase = useMemo(() => createClient(), []);
  const { notify, confirm } = useFeedback();
  const { wallet, refresh: refreshWallet } = useWallet();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // ── Form state ──
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientAddress, setClientAddress] = useState('');
  // Destinataire (client entreprise) — customer_id/client_type figés au save du devis (wizard),
  // et snapshot du contact choisi (recipient_contact_*) + SIRET client.
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [clientType, setClientType] = useState<'particulier' | 'entreprise'>('particulier');
  const [clientSiret, setClientSiret] = useState('');
  const [recipientContactId, setRecipientContactId] = useState<string | null>(null);
  const [recipientContactName, setRecipientContactName] = useState('');
  const [recipientContactRole, setRecipientContactRole] = useState('');
  const [recipientContactEmail, setRecipientContactEmail] = useState('');
  const [recipientContactPhone, setRecipientContactPhone] = useState('');
  const [eventType, setEventType] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [guestCount, setGuestCount] = useState('');
  const [guestAdults, setGuestAdults] = useState('');
  const [guestChildren, setGuestChildren] = useState('');
  const [remarks, setRemarks] = useState('');
  const [vatRate, setVatRate] = useState(20);
  const [hidePrice, setHidePrice] = useState(false);
  const [template, setTemplate] = useState<'standard' | 'mariage' | 'business' | 'classique' | 'prestige' | 'epicure'>('standard');
  // Styles réservés au compte, proposés après les styles communs.
  const { profile: authProfile } = useAuth();
  const ownStyles = accountStylesFor(companyIdOf(authProfile));
  const [language, setLanguage] = useState<'fr' | 'en'>('fr');
  const [services, setServices] = useState<Service[]>([]);
  // Frais annexes (panneau Marge) : null tant qu'ils ne sont pas lus, pour ne jamais écraser ceux de la base.
  const [extraCosts, setExtraCosts] = useState<ExtraCost[] | null>(null);
  // Coût du personnel saisi pour ce devis (null : d'après les extras) ; undefined tant qu'il n'est pas lu.
  const [staffCostOverride, setStaffCostOverride] = useState<number | null | undefined>(undefined);
  // Formules au choix du client (colonnes de la migration 0031 : sans elles, la section n'est pas proposée).
  const [formulas, setFormulas] = useState<QuoteFormula[]>([]);
  const [formulasSupported, setFormulasSupported] = useState(false);
  const [chosenFormulaId, setChosenFormulaId] = useState<string | null>(null);
  const savedFormulas = useRef<string>('[]');
  // Couverts au chargement : les lignes qui en avaient la quantité suivent un changement de couverts.
  const initialGuestTotal = useRef(0);
  const [syncQuantities, setSyncQuantities] = useState(true);
  // Empreinte des champs qui alimentent le bloc financier, capturée au chargement.
  // Sert à ne rafraîchir le tableau/totaux du document QUE s'ils ont réellement changé.
  const initialFinancials = useRef<string>('');
  // Ids des prestations présentes au chargement → permet de détecter les AJOUTS
  // (pour n'ajouter que leur bloc texte à la fin de la carte gastronomique).
  const initialServiceIds = useRef<Set<string>>(new Set());
  // Lignes au chargement : celles supprimées depuis voient leur plat quitter la carte.
  const initialLines = useRef<{ id: string | null; name: string }[]>([]);
  // Empreinte des champs qui alimentent les cartes Client / Événement du document.
  const initialParties = useRef<string>('');
  // Langue du devis au chargement : un changement refait la carte dans la nouvelle langue.
  const initialLanguage = useRef<'fr' | 'en'>('fr');
  // Style au chargement : en changer refait aussi les cadres Client / Événement, dessinés aux couleurs du style.
  const initialTemplate = useRef<string | null>(null);
  // Traduction en cours des prestations (devis en anglais) : « 2 / 5 ».
  const [translating, setTranslating] = useState<string | null>(null);

  // Client picker
  const [clientSearch, setClientSearch] = useState('');
  const [clientResults, setClientResults] = useState<Client[]>([]);
  const [showPicker, setShowPicker] = useState(false);

  // Prestation catalog picker
  const [prestationSearch, setPrestationSearch] = useState('');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [prestationResults, setPrestationResults] = useState<any[]>([]);
  const [showPrestationPicker, setShowPrestationPicker] = useState(false);

  // ── Saved templates (cover + photos) — localStorage ──
  type SavedTemplate<T> = { id: string; name: string; config: T }
  const [savedCoverTemplates, setSavedCoverTemplates] = useState<SavedTemplate<CoverPageConfig>[]>(() => {
    if (typeof window === 'undefined') return []
    try { return JSON.parse(localStorage.getItem('weboword_cover_templates') ?? '[]') } catch { return [] }
  })
  const [savedPhotosTemplates, setSavedPhotosTemplates] = useState<SavedTemplate<PhotosPageConfig>[]>(() => {
    if (typeof window === 'undefined') return []
    try { return JSON.parse(localStorage.getItem('weboword_photos_templates') ?? '[]') } catch { return [] }
  })
  const [saveCoverName, setSaveCoverName] = useState('')
  const [savePhotosName, setSavePhotosName] = useState('')
  const [showSaveCoverInput, setShowSaveCoverInput] = useState(false)
  const [showSavePhotosInput, setShowSavePhotosInput] = useState(false)

  function saveCoverTemplate() {
    if (!coverConfig || !saveCoverName.trim()) return
    const tpl: SavedTemplate<CoverPageConfig> = { id: crypto.randomUUID(), name: saveCoverName.trim(), config: { ...coverConfig } }
    const next = [...savedCoverTemplates, tpl]
    setSavedCoverTemplates(next)
    localStorage.setItem('weboword_cover_templates', JSON.stringify(next))
    setSaveCoverName('')
    setShowSaveCoverInput(false)
  }

  function deleteCoverTemplate(id: string) {
    const next = savedCoverTemplates.filter(t => t.id !== id)
    setSavedCoverTemplates(next)
    localStorage.setItem('weboword_cover_templates', JSON.stringify(next))
  }

  function savePhotosTemplate() {
    if (!photosConfig || !savePhotosName.trim()) return
    const tpl: SavedTemplate<PhotosPageConfig> = { id: crypto.randomUUID(), name: savePhotosName.trim(), config: { ...photosConfig } }
    const next = [...savedPhotosTemplates, tpl]
    setSavedPhotosTemplates(next)
    localStorage.setItem('weboword_photos_templates', JSON.stringify(next))
    setSavePhotosName('')
    setShowSavePhotosInput(false)
  }

  function deletePhotosTemplate(id: string) {
    const next = savedPhotosTemplates.filter(t => t.id !== id)
    setSavedPhotosTemplates(next)
    localStorage.setItem('weboword_photos_templates', JSON.stringify(next))
  }

  // Drag & drop reorder
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [editingServicePhotoIdx, setEditingServicePhotoIdx] = useState<number | null>(null);
  // Lignes cochées pour être rangées ensemble dans une formule (index ; vidé quand l'ordre ou la liste change).
  const [picked, setPicked] = useState<Set<number>>(new Set());

  const onDragStart = (e: React.DragEvent, idx: number) => {
    setDragIdx(idx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(idx));
  };
  const onDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverIdx(idx);
  };
  const onDragLeave = () => setDragOverIdx(null);
  const onDrop = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    if (dragIdx === null || dragIdx === idx) { setDragIdx(null); setDragOverIdx(null); return; }
    setServices((prev) => {
      const arr = [...prev];
      const [moved] = arr.splice(dragIdx, 1);
      arr.splice(idx, 0, moved);
      return arr;
    });
    setPicked(new Set());
    setDragIdx(null);
    setDragOverIdx(null);
  };
  const onDragEnd = () => { setDragIdx(null); setDragOverIdx(null); };

  // ── Load data when panel opens ──
  useEffect(() => {
    if (!activePanel) return;
    setLoading(true);
    Promise.all([
      supabase.from('quotes')
        .select('client_name, client_email, client_phone, client_address, event_type, event_date, event_location, guest_count, guest_count_adults, guest_count_children, services, remarks, vat_rate, hide_price, template, language, customer_id, client_type, client_siret, contact_person_name, recipient_contact_id, recipient_contact_role, recipient_contact_email, recipient_contact_phone, extra_costs, staff_cost_override')
        .eq('id', quoteId).single(),
      // Lues à part : une erreur ici veut dire que la migration 0031 n'est pas appliquée (pas de formules).
      supabase.from('quotes').select('formulas, chosen_formula_id').eq('id', quoteId).maybeSingle(),
    ])
      .then(([{ data }, f]) => {
        const loadedFormulas = f.error ? [] : parseFormulas(f.data?.formulas);
        setFormulasSupported(!f.error);
        setFormulas(loadedFormulas);
        setChosenFormulaId(f.error ? null : (f.data?.chosen_formula_id as string | null) ?? null);
        savedFormulas.current = JSON.stringify(loadedFormulas);
        if (data) {
          const loadedClientName = data.client_name || '';
          const loadedClientEmail = data.client_email || '';
          const loadedClientPhone = data.client_phone || '';
          const loadedClientAddress = data.client_address || '';
          const loadedCustomerId = data.customer_id || null;
          const loadedClientType = (data.client_type as 'particulier' | 'entreprise') || 'particulier';
          const loadedClientSiret = data.client_siret || '';
          const loadedContactPersonName = data.contact_person_name || '';
          const loadedRecipientContactId = data.recipient_contact_id || null;
          const loadedRecipientContactRole = data.recipient_contact_role || '';
          const loadedRecipientContactEmail = data.recipient_contact_email || '';
          const loadedRecipientContactPhone = data.recipient_contact_phone || '';
          const loadedEventType = data.event_type || '';
          const loadedEventDate = data.event_date || '';
          const loadedEventLocation = data.event_location || '';
          const loadedGuestCount = data.guest_count ? String(data.guest_count) : '';
          const loadedGuestAdults = data.guest_count_adults ? String(data.guest_count_adults)
            : (data.guest_count && !data.guest_count_children ? String(data.guest_count) : '');
          initialGuestTotal.current = data.guest_count || 0;
          const loadedGuestChildren = data.guest_count_children ? String(data.guest_count_children) : '';
          const loadedRemarks = data.remarks || '';
          const loadedVatRate = data.vat_rate ?? 20;
          const loadedHidePrice = data.hide_price ?? false;
          const loadedTemplate = (data.template as 'standard' | 'mariage' | 'business' | 'classique' | 'prestige' | 'epicure') || 'standard';
          const loadedLanguage = (data.language as 'fr' | 'en') || 'fr';
          const loadedServices = Array.isArray(data.services) ? data.services.filter((s: Service) => !s.isPageBreak) : [];

          setClientName(loadedClientName);
          setClientEmail(loadedClientEmail);
          setClientPhone(loadedClientPhone);
          setClientAddress(loadedClientAddress);
          setCustomerId(loadedCustomerId);
          setClientType(loadedClientType);
          setClientSiret(loadedClientSiret);
          setRecipientContactName(loadedContactPersonName);
          setRecipientContactRole(loadedRecipientContactRole);
          setRecipientContactEmail(loadedRecipientContactEmail);
          setRecipientContactPhone(loadedRecipientContactPhone);
          setRecipientContactId(loadedRecipientContactId);
          setEventType(loadedEventType);
          setEventDate(loadedEventDate);
          setEventLocation(loadedEventLocation);
          setGuestCount(loadedGuestCount);
          setGuestAdults(loadedGuestAdults);
          setGuestChildren(loadedGuestChildren);
          setRemarks(loadedRemarks);
          setVatRate(loadedVatRate);
          setHidePrice(loadedHidePrice);
          setTemplate(loadedTemplate);
          setLanguage(loadedLanguage);
          initialLanguage.current = loadedLanguage;
          initialTemplate.current = loadedTemplate;
          setServices(loadedServices);
          setExtraCosts(parseExtraCosts(data.extra_costs));
          setStaffCostOverride(data.staff_cost_override == null || data.staff_cost_override === '' ? null : Number(data.staff_cost_override));

          initialFinancials.current = JSON.stringify({
            services: loadedServices, guestCount: loadedGuestCount, guestAdults: loadedGuestAdults,
            guestChildren: loadedGuestChildren, vatRate: loadedVatRate, hidePrice: loadedHidePrice,
            template: loadedTemplate, language: loadedLanguage, formulas: loadedFormulas,
          });
          initialServiceIds.current = new Set(
            loadedServices.map((s: Service) => s.id as string | undefined).filter(Boolean) as string[],
          );
          initialLines.current = loadedServices
            .filter((s: Service) => s.name?.trim() && !s.isPageBreak)
            .map((s: Service) => ({ id: (s.id as string | undefined) ?? null, name: s.name }));
          initialParties.current = JSON.stringify({
            clientName: loadedClientName, clientEmail: loadedClientEmail, clientPhone: loadedClientPhone,
            clientAddress: loadedClientAddress, clientType: loadedClientType, clientSiret: loadedClientSiret,
            contactName: loadedContactPersonName, contactRole: loadedRecipientContactRole,
            contactEmail: loadedRecipientContactEmail, contactPhone: loadedRecipientContactPhone,
            eventType: loadedEventType, eventDate: loadedEventDate, eventLocation: loadedEventLocation,
            guestCount: loadedGuestCount, guestAdults: loadedGuestAdults, guestChildren: loadedGuestChildren,
            language: loadedLanguage,
          });
        }
        setLoading(false);
      });
  }, [activePanel, quoteId, supabase]);

  // ── Client search ──
  const searchClients = useCallback(async (q: string) => {
    setClientSearch(q);
    if (!q.trim() || q.length < 2) { setClientResults([]); setShowPicker(false); return; }
    const { data } = await supabase.from('customers')
      .select('id, first_name, last_name, email, phone, company_name, customer_type, address, siret_number, contact_person_name')
      .or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%,email.ilike.%${q}%,company_name.ilike.%${q}%`)
      .limit(6);
    setClientResults(data || []);
    setShowPicker(true);
  }, [supabase]);

  const selectClient = (c: Client) => {
    const person = [c.first_name, c.last_name].filter(Boolean).join(' ');
    const isCompany = c.customer_type === 'entreprise' && !!c.company_name;
    // La fiche du client est rattachée au devis : une entreprise apparaît sous son nom, avec son contact.
    setCustomerId(c.id);
    setClientType(isCompany ? 'entreprise' : 'particulier');
    setClientName(isCompany ? (c.company_name as string) : person);
    setClientSiret(isCompany ? (c.siret_number ?? '') : '');
    setRecipientContactName(isCompany ? (c.contact_person_name || person) : '');
    setClientAddress(c.address || '');
    setClientEmail(c.email || '');
    setClientPhone(c.phone || '');
    setShowPicker(false);
    setClientSearch('');
  };

  // Entreprise trouvée dans le registre public : nom, adresse et SIRET remplis, le contact déjà saisi est gardé.
  const pickCompany = (c: CompanyResult) => {
    if (clientType !== 'entreprise') {
      // Le devis passe d'un particulier à une entreprise : la personne devient le contact, la fiche
      // du particulier n'est plus celle du destinataire.
      if (!recipientContactName.trim() && clientName.trim()) setRecipientContactName(clientName.trim());
      setCustomerId(null);
      setRecipientContactId(null);
    }
    setClientType('entreprise');
    setClientName(c.name);
    if (c.address) setClientAddress(c.address);
    setClientSiret(c.siret);
  };

  // SIRET déjà dans le carnet : on reprend cette fiche, comme depuis « Rechercher un client ».
  const adoptExistingCustomer = async (id: string) => {
    const { data } = await supabase.from('customers')
      .select('id, first_name, last_name, email, phone, company_name, customer_type, address, siret_number, contact_person_name')
      .eq('id', id).maybeSingle();
    if (data) selectClient(data as Client);
  };

  // ── Prestation search ──
  const searchPrestations = useCallback(async (q: string) => {
    setPrestationSearch(q);
    if (!q.trim()) { setPrestationResults([]); setShowPrestationPicker(false); return; }
    const { data } = await supabase.from('prestations')
      .select('id, name, unit_price, child_unit_price, category, description, is_option, gastro_card_html, gastro_card_html_en')
      .ilike('name', `%${q}%`)
      .limit(8);
    setPrestationResults(data || []);
    setShowPrestationPicker(true);
  }, [supabase]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const addPrestation = (p: any) => {
    const perGuest = isPerGuestPrestation(p);
    const newSvc: Service = {
      id: crypto.randomUUID(),
      name: p.name,
      description: p.description || '',
      quantity: perGuest ? (parseInt(guestCount) || 1) : 1,
      unitPrice: p.unit_price,
      childUnitPrice: p.child_unit_price ?? null,
      category: p.category,
      gastroCardHtml: p.gastro_card_html,
      gastroCardHtmlEn: p.gastro_card_html_en,
      isOption: !!p.is_option,
    };
    setServices((prev) => [...prev, newSvc]);
    setShowPrestationPicker(false);
    setPrestationSearch('');
  };

  const addCustomLine = () => {
    const newSvc: Service = {
      id: crypto.randomUUID(),
      name: '',
      description: '',
      quantity: 1,
      unitPrice: 0,
      isCustom: true,
    };
    setServices((prev) => [...prev, newSvc]);
  };

  // ── Save (all panels save all fields) ──
  /**
   * Devis en anglais : chaque prestation sans version anglaise est traduite (sa fiche, ou à défaut son nom et sa
   * description mis en carte, puis son nom pour le tableau). La fiche traduite est enregistrée dans la prestation
   * qui n'a pas encore d'anglais, pour les prochains devis. Les lignes sont complétées sur place.
   * Renvoie le nombre de morceaux restés en français (service de traduction indisponible ou quota épuisé).
   */
  /** Fiches anglaises déjà écrites dans le catalogue, par nom de prestation : elles ne sont jamais retraduites. */
  const catalogueEnglish = async (names: string[]): Promise<Map<string, string>> => {
    const unique = [...new Set(names.filter(Boolean))];
    if (unique.length === 0) return new Map();
    const { data } = await createClient().from('prestations').select('name, gastro_card_html_en').in('name', unique);
    return new Map(((data ?? []) as { name: string; gastro_card_html_en: string | null }[])
      .filter((p) => p.gastro_card_html_en && !isBlankHtml(p.gastro_card_html_en))
      .map((p) => [p.name, p.gastro_card_html_en as string]));
  };

  /**
   * Fiches qu'un passage en anglais va traduire (le prix annoncé en Webo) : les lignes sans version anglaise ni
   * fiche du catalogue, puis les plats de la carte encore en français qui ne viennent pas d'une de ces lignes (ceux-là
   * sont refaits depuis la ligne traduite). Un nom seul à traduire ne compte pas : il passe en gratuit.
   */
  const translationEstimate = (sheet: string, known: Map<string, string>): number => {
    const lines = services.filter((s) => s.name?.trim() && !s.removed && !s.isPageBreak && !s.gastroCardHtmlEn && !known.get(s.name));
    const lineNames = new Set(lines.map((s) => s.name));
    const dishes = Array.from(new DOMParser().parseFromString(sheet, 'text/html').querySelectorAll<HTMLElement>('.gastro-menu > div'))
      .filter((d) => d.getAttribute('data-webo-lang') !== 'en' && !isBlankHtml(d.innerHTML))
      .filter((d) => { const n = d.getAttribute('data-webo-dish'); return !(n && (known.get(n) || lineNames.has(n))); });
    return countFiches(lines.map((s) => ({ name: s.name, html: String(s.gastroCardHtml ?? s.description ?? '') })))
      + countFiches(dishes.map((d) => ({ name: d.getAttribute('data-webo-dish') ?? '', html: d.innerHTML })));
  };

  /** Bilan des traductions d'un enregistrement (lignes du devis et plats de la carte), pour le message de fin. */
  const addRun = (total: Pick<TranslationRun, 'webo' | 'free' | 'fallbackWhy'>, run: TranslationRun) => {
    total.webo += run.webo; total.free += run.free; total.fallbackWhy ??= run.fallbackWhy;
  };

  const translateServicesToEnglish = async (
    known: Map<string, string>, how: TranslationMode, total: Pick<TranslationRun, 'webo' | 'free' | 'fallbackWhy'>,
  ): Promise<{ missed: number; translated: string[] }> => {
    // Le nom n'est traduit que si la fiche anglaise n'a pas de titre (h2, h3) où le tableau le lit.
    const titled = (html: unknown) => typeof html === 'string' && /<h[23][^>]*>[\s\S]*?[^\s<][\s\S]*?<\/h[23]>/i.test(html);
    const todo = services.filter((s) => s.name?.trim() && !s.removed && !s.isPageBreak && (!s.gastroCardHtmlEn || (!s.nameEn && !titled(s.gastroCardHtmlEn))));
    if (todo.length === 0) return { missed: 0, translated: [] };
    const sb = createClient();
    // Lignes dont la prestation a déjà sa version anglaise : reprise telle quelle, sans traduction.
    const reused: string[] = [];
    for (const s of todo) {
      const en = !s.gastroCardHtmlEn ? known.get(s.name) : undefined;
      if (en) { s.gastroCardHtmlEn = en; reused.push(s.name); }
    }
    const { data: q } = await sb.from('quotes').select('selected_font').eq('id', quoteId).maybeSingle();
    const font = (q?.selected_font as string | null) ?? undefined;
    let missed = 0;
    const cards = new Map<string, string>();
    // Fiches à traduire (les fiches du catalogue ont déjà été reprises ci-dessus) : toutes d'un coup, Webo ou gratuit.
    const frOf = (s: (typeof todo)[number]) => (s.gastroCardHtml as string | null | undefined)
      || cardFromDescription({ name: s.name, description: s.description ?? '' }, { template: template as QuoteHtmlOptions['template'], font });
    const fiches: Fiche[] = todo.filter((s) => !s.gastroCardHtmlEn).map((s, i) => ({ key: String(i), name: s.name, html: frOf(s), keepName: true }));
    setTranslating(`${fiches.length} fiche${fiches.length > 1 ? 's' : ''}`);
    const run = await translateFiches(fiches, how);
    addRun(total, run);
    missed += run.missed;
    todo.filter((s) => !s.gastroCardHtmlEn).forEach((s, i) => {
      const fr = fiches[i].html;
      const out = run.byKey.get(String(i))?.html;
      // Rien de traduit : on ne garde pas une « version anglaise » qui serait en français.
      if (out && (!fr || out !== fr)) { s.gastroCardHtmlEn = sanitizeHtml(out); cards.set(s.name, s.gastroCardHtmlEn as string); }
    });
    for (const s of todo) {
      if (!s.nameEn && !titled(s.gastroCardHtmlEn)) {
        const nameEn = await translateTextFrToEn(s.name);
        if (nameEn) s.nameEn = nameEn; else missed++;
      }
    }
    setTranslating(null);
    setServices([...services]);
    // Prestations du catalogue encore sans anglais : elles gardent la traduction (une version anglaise existante
    // n'est jamais remplacée).
    await Promise.all([...cards].map(([name, html]) =>
      sb.from('prestations').update({ gastro_card_html_en: html }).eq('name', name).is('gastro_card_html_en', null)));
    return { missed, translated: [...reused, ...cards.keys()] };
  };

  const save = async () => {
    setSaving(true);
    // Devis en anglais : versions anglaises du catalogue (lignes et plats de la carte), reprises sans retraduire.
    const sheetNow = getSheetHtml?.() ?? '';
    const known = language === 'en'
      ? await catalogueEnglish([...services.map((s) => s.name), ...Array.from(new DOMParser().parseFromString(sheetNow, 'text/html').querySelectorAll('[data-webo-dish]'), (d) => d.getAttribute('data-webo-dish') ?? '')])
      : new Map<string, string>();
    // Mode de traduction : celui de l'entreprise ; en Webo, le nombre de pièces est annoncé avant de lancer.
    const runTotal: Pick<TranslationRun, 'webo' | 'free' | 'fallbackWhy'> = { webo: 0, free: 0, fallbackWhy: null };
    let how: TranslationMode = wallet?.mode ?? 'webo';
    if (language === 'en' && how === 'webo') {
      const pending = translationEstimate(sheetNow, known);
      if (pending > 0) {
        how = (await confirm({
          title: `${pending} fiche${pending > 1 ? 's' : ''} à traduire · ${pending} W`,
          message: 'Webo traduit chaque fiche entière, mise en forme et vocabulaire de cuisine compris. Sans assez de WeboCoins, le reste passe en traduction gratuite.',
          confirmLabel: 'Traduire avec Webo',
          cancelLabel: 'En gratuit cette fois',
        })) ? 'webo' : 'free';
      }
    }
    const english = language === 'en' ? await translateServicesToEnglish(known, how, runTotal) : { missed: 0, translated: [] };
    const newGuestTotal = (parseInt(guestAdults) || 0) + (parseInt(guestChildren) || 0) || parseInt(guestCount) || 0;
    const previousGuests = initialGuestTotal.current;
    if (syncQuantities && previousGuests > 0 && newGuestTotal > 0 && newGuestTotal !== previousGuests) {
      const updatedLines = services.map((s) => (s.quantity === previousGuests ? { ...s, quantity: newGuestTotal } : s));
      services.splice(0, services.length, ...updatedLines);
      setServices(updatedLines);
    }
    const clientParts = clientName.trim().split(' ');
    const cFirst = clientParts[0] || '';
    const cLast = clientParts.slice(1).join(' ') || '';

    // Compute total_amount (TTC) from services — HORS options (montant de référence,
    // cohérent avec l'éditeur et generateQuoteHtml ; les options sont facultatives).
    // Tient compte du prix enfant « au couvert » via le helper partagé.
    const { adults, children } = resolveGuestSplit(
      parseInt(guestCount) || null,
      parseInt(guestAdults) || null,
      parseInt(guestChildren) || null,
    );
    // TVA ventilée par taux : chaque ligne a le sien, sinon le taux par défaut du devis.
    // Devis à formules : le total de la formule retenue (à défaut, de la première).
    const formulaIds = new Set(formulas.map((f) => f.id));
    // Formule retenue relue au moment d'appliquer : le client a pu signer pendant que le panneau était ouvert.
    let currentChoice = chosenFormulaId;
    if (formulasSupported) {
      const { data: now } = await createClient().from('quotes').select('chosen_formula_id').eq('id', quoteId).maybeSingle();
      if (now) currentChoice = (now.chosen_formula_id as string | null) ?? null;
    }
    const keptChoice = currentChoice && formulaIds.has(currentChoice) ? currentChoice : null;
    const totalTtc = quoteVatBreakdown(effectiveLines(services, formulas, keptChoice), vatRate, adults, children).ttc;

    // ⚠️ On NE régénère JAMAIS tout le document WeboWord : le texte mis en forme
    // (page de garde, carte gastronomique, prose manuelle) est préservé.
    const updatePayload: Record<string, unknown> = {
      client_name: clientName.trim() || '',
      client_first_name: cFirst || null,
      client_last_name: cLast || null,
      client_email: clientEmail || null,
      client_phone: clientPhone || null,
      client_address: clientAddress || null,
      contact_person_name: recipientContactName || null,
      recipient_contact_id: recipientContactId || null,
      recipient_contact_role: recipientContactRole || null,
      recipient_contact_email: recipientContactEmail || null,
      recipient_contact_phone: recipientContactPhone || null,
      client_siret: clientSiret || null,
      customer_id: customerId,
      client_type: clientType,
      company_name: clientType === 'entreprise' ? (clientName.trim() || null) : null,
      event_type: eventType || '',
      event_date: eventDate || new Date().toISOString().slice(0, 10),
      event_location: eventLocation || '',
      guest_count: parseInt(guestCount) || (parseInt(guestAdults) + parseInt(guestChildren) || 1),
      guest_count_adults: parseInt(guestAdults) || null,
      guest_count_children: parseInt(guestChildren) || 0,
      remarks: remarks || null,
      vat_rate: vatRate,
      hide_price: hidePrice,
      total_amount: totalTtc > 0 ? totalTtc : null,
      template,
      language,
      services,
      // Frais annexes modifiés dans le panneau Marge (lus au chargement : sinon la base garde les siens).
      ...(extraCosts ? { extra_costs: extraCosts } : {}),
      ...(staffCostOverride !== undefined ? { staff_cost_override: staffCostOverride } : {}),
      // Formules : seulement quand la base les connaît (migration 0031). Une formule retenue puis supprimée ne l'est plus.
      ...(formulasSupported ? { formulas: formulas.length ? parseFormulas(formulas) : null, ...(keptChoice !== currentChoice ? { chosen_formula_id: keptChoice } : {}) } : {}),
    };

    // Si les données financières ont changé (ajout/suppr/qté/prix, couverts, TVA…),
    // on met à jour le document existant SANS le régénérer entièrement :
    //  • le tableau + totaux sont rafraîchis ;
    //  • le bloc TEXTE des prestations ajoutées est ajouté en fin de carte gastro.
    // Tout le reste (page de garde, textes existants, prose manuelle) est préservé.
    const currentFin = JSON.stringify({
      services, guestCount, guestAdults, guestChildren, vatRate, hidePrice, template, language, formulas,
    });
    // Idem pour les cartes Client / Événement (même ordre de clés qu'au chargement).
    const currentParties = JSON.stringify({
      clientName, clientEmail, clientPhone, clientAddress, clientType, clientSiret,
      contactName: recipientContactName, contactRole: recipientContactRole,
      contactEmail: recipientContactEmail, contactPhone: recipientContactPhone,
      eventType, eventDate, eventLocation, guestCount, guestAdults, guestChildren, language,
    });
    const finChanged = currentFin !== initialFinancials.current;
    // Valider depuis le panneau Client ou Événement resynchronise toujours les cartes :
    // rattrape aussi les devis dont la base a déjà les bonnes valeurs mais pas le document.
    const partiesChanged = currentParties !== initialParties.current
      || activePanel === 'client' || activePanel === 'event' || template !== initialTemplate.current;
    // Appliquer enregistre aussi ce qui a été tapé dans la feuille : rien n'est perdu au rechargement.
    const sheetHtml = getSheetHtml?.() || null;
    if (sheetHtml) updatePayload.content_html = sheetHtml;
    // Avec la feuille, ses réglages : le rechargement qui suit ne doit pas remettre les anciens (largeur de la carte…).
    const editorSettings = getEditorSettings?.();
    if (editorSettings) updatePayload.editor_settings = editorSettings;
    const kept: ('intro' | 'menuTitle')[] = [];
    if (finChanged || partiesChanged) {
      const { data: cur } = await supabase.from('quotes')
        .select('content_html, selected_font').eq('id', quoteId).maybeSingle();
      const baseHtml = sheetHtml ?? (cur?.content_html as string | null | undefined) ?? null;
      if (cur && baseHtml) {
        const mapSvc = (s: Service) => ({
          id: (s.id as string | undefined) ?? null,
          name: s.name,
          description: s.description ?? null,
          quantity: s.quantity,
          unitPrice: s.unitPrice,
          childUnitPrice: (s.childUnitPrice as number | null | undefined) ?? null,
          isFree: s.isFree,
          isOption: s.isOption,
          removed: s.removed,
          vatRate: s.vatRate ?? null,
          gastroCardHtml: (s.gastroCardHtml as string | null | undefined) ?? null,
          gastroCardHtmlEn: (s.gastroCardHtmlEn as string | null | undefined) ?? null,
          nameEn: (s.nameEn as string | null | undefined) ?? null,
          formula: lineFormulaId(s, formulas),
        });
        // Prestations réellement ajoutées depuis le chargement (nouvel id).
        const addedServices = services
          .filter((s) => (s.id as string | undefined) && !initialServiceIds.current.has(s.id as string))
          .map(mapSvc);

        const updated = syncWeboDocument(
          baseHtml,
          {
            kept,
            all: {
              companyName: '',
              clientName: clientName.trim(),
              clientEmail: clientEmail || null,
              clientPhone: clientPhone || null,
              clientAddress: clientAddress || null,
              clientType,
              clientSiret: clientSiret || null,
              contactName: recipientContactName || null,
              contactRole: recipientContactRole || null,
              contactEmail: recipientContactEmail || null,
              contactPhone: recipientContactPhone || null,
              eventType: eventType || null,
              eventDate: eventDate || null,
              eventLocation: eventLocation || null,
              guestCount: parseInt(guestCount) || null,
              guestCountAdults: parseInt(guestAdults) || null,
              guestCountChildren: parseInt(guestChildren) || null,
              services: services.map(mapSvc),
              // Le document garde toutes les formules : la page du client et l'impression ne montrent que la retenue.
              formulas,
              vatRate,
              hidePrice,
              language,
            },
            added: addedServices,
            // Lignes supprimées dans le panneau (par identifiant ; une ligne sans identifiant, par son nom).
            removedLines: initialLines.current.filter((l) => (l.id
              ? !services.some((s) => s.id === l.id)
              : !services.some((s) => s.name === l.name))),
            financials: finChanged,
            // Répercute client / événement dans le document (cartes + intro/en-tête si non retouchés).
            parties: partiesChanged,
            // Langue changée : plats de la carte, signature et validité refaits dans la nouvelle langue.
            relang: language !== initialLanguage.current,
            // Déjà en anglais : seuls les plats qui viennent d'être traduits sont refaits (les autres gardent leurs retouches).
            refreshDishes: english.translated,
          },
          { template, font: (cur.selected_font as string | null) ?? undefined },
        );
        if (updated) updatePayload.content_html = updated;
      }
    }

    // Devis en anglais : chaque plat de la carte encore en français est traduit sur place, qu'il soit une ligne du
    // devis ou non ; sa fiche anglaise va dans la prestation du même nom qui n'a pas encore d'anglais.
    if (language === 'en' && typeof updatePayload.content_html === 'string') {
      const carte = await translateCarteToEnglish(updatePayload.content_html, (done, total) => setTranslating(`carte ${done} / ${total}`), known,
        async (fiches) => { const run = await translateFiches(fiches, how); addRun(runTotal, run); return run; });
      setTranslating(null);
      english.missed += carte.missed;
      if (carte.html !== updatePayload.content_html) updatePayload.content_html = carte.html;
      const sb = createClient();
      await Promise.all(carte.cards.map(([name, html]) =>
        sb.from('prestations').update({ gastro_card_html_en: sanitizeHtml(html) }).eq('name', name).is('gastro_card_html_en', null)));
    }

    const { error } = await supabase.from('quotes').update(updatePayload).eq('id', quoteId);
    if (runTotal.webo) void refreshWallet();

    setSaving(false);
    if (error) { notify('Les modifications n’ont pas pu être enregistrées. Vérifiez votre connexion et réessayez.', { tone: 'error' }); return; }
    const parts = [kept.includes('intro') && 'l’introduction', kept.includes('menuTitle') && 'le titre du menu'].filter(Boolean);
    const notes = [
      partiesChanged && parts.length
        ? `Client ou événement modifié : ${parts.join(' et ')}, réécrit${parts.length > 1 ? 's' : ''} à la main, n’${parts.length > 1 ? 'ont' : 'a'} pas été mis à jour. Relisez-l${parts.length > 1 ? 'es' : 'e'} dans le document.`
        : null,
      runTotal.webo + runTotal.free > 0
        ? `Traduction : ${runSummary(runTotal)}.${how === 'webo' && runTotal.fallbackWhy ? ` ${fallbackMessage(runTotal.fallbackWhy)}.` : ''}`
        : null,
      english.missed > 0
        ? `Traduction en anglais incomplète : ${english.missed} passage${english.missed > 1 ? 's sont restés' : ' est resté'} en français (service de traduction indisponible ou limite du jour atteinte). Corrigez-les dans le document, ou réappliquez plus tard.`
        : null,
    ].filter(Boolean);
    onApplied(notes.length ? notes.join('\n\n') : undefined);
  };

  if (!activePanel) return null;

  // Couverts saisis, pour le total de chaque formule (tarif adultes / enfants).
  const guestSplit = resolveGuestSplit(parseInt(guestCount) || null, parseInt(guestAdults) || null, parseInt(guestChildren) || null);

  const inputCls = 'w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary';
  const labelCls = 'block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1';

  return (
    <>
      {/* Overlay — full screen but doesn't cover sidebar */}
      <div className="fixed inset-0 z-40 bg-black/20 print:hidden" style={{ left: 'var(--shell-left)' }} onClick={onClose} />

      {/* Panel — positioned right after the app sidebar */}
      <div className={cn('fixed top-0 bottom-0 w-full bg-white shadow-2xl z-50 flex flex-col animate-in slide-in-from-left duration-200 print:hidden',
        activePanel === 'marge' ? 'max-w-[560px] md:w-[540px]' : 'max-w-[380px] md:w-80')} style={{ left: 'var(--shell-left)' }}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            {activePanel === 'client' && <><User className="h-4 w-4 text-primary" /><h2 className="font-semibold text-gray-900 text-sm">Client</h2></>}
            {activePanel === 'services' && <><Package className="h-4 w-4 text-primary" /><h2 className="font-semibold text-gray-900 text-sm">Prestations</h2></>}
            {activePanel === 'marge' && <><Wallet className="h-4 w-4 text-primary" /><h2 className="font-semibold text-gray-900 text-sm">Marge du devis</h2></>}
            {activePanel === 'event' && <><Calendar className="h-4 w-4 text-primary" /><h2 className="font-semibold text-gray-900 text-sm">Événement & Options</h2></>}
            {activePanel === 'style' && <><Palette className="h-4 w-4 text-primary" /><h2 className="font-semibold text-gray-900 text-sm">Style</h2></>}
            {activePanel === 'images' && <><ImageIcon className="h-4 w-4 text-primary" /><h2 className="font-semibold text-gray-900 text-sm">Images</h2></>}
            {activePanel === 'cover' && <><LayoutTemplate className="h-4 w-4 text-primary" /><h2 className="font-semibold text-gray-900 text-sm">Page de garde</h2></>}
            {activePanel === 'photos' && <><ImageIcon className="h-4 w-4 text-primary" /><h2 className="font-semibold text-gray-900 text-sm">Page photos</h2></>}
          </div>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600 rounded-lg">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 text-primary animate-spin" /></div>
          ) : (
            <>
              {/* CLIENT PANEL */}
              {activePanel === 'client' && (
                <>
                  <div className="relative">
                    <label className={labelCls}>Rechercher un client</label>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
                      <input
                        value={clientSearch}
                        onChange={(e) => searchClients(e.target.value)}
                        placeholder="Nom, email, entreprise…"
                        className={`${inputCls} pl-9 border-dashed border-primary/30 bg-primary-50`}
                      />
                    </div>
                    {showPicker && clientResults.length > 0 && (
                      <div className="absolute z-10 top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-48 overflow-y-auto">
                        {clientResults.map((c) => (
                          <button key={c.id} onClick={() => selectClient(c)}
                            className="w-full flex items-center gap-2 px-3 py-2 hover:bg-primary-50 text-left border-b border-gray-50 last:border-0">
                            <div className="w-7 h-7 rounded-full bg-primary-50 flex items-center justify-center">
                              <span className="text-xs font-bold text-primary">{(c.first_name?.[0] || c.email[0]).toUpperCase()}</span>
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium truncate">{[c.first_name, c.last_name].filter(Boolean).join(' ') || c.company_name || c.email}</p>
                              <p className="text-[10px] text-gray-400 truncate">{c.email}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <CompanySearch
                    compact
                    label="Client entreprise : nom ou SIRET"
                    excludeCustomerId={customerId}
                    onPick={pickCompany}
                    onUseExisting={(c) => adoptExistingCustomer(c.id)}
                  />
                  <div className="border-t border-gray-100 pt-3 space-y-3">
                    <div><label htmlFor="ww-client-name" className={labelCls}>{clientType === 'entreprise' ? 'Entreprise' : 'Nom complet'}</label><input id="ww-client-name" value={clientName} onChange={(e) => setClientName(e.target.value)} className={inputCls} placeholder={clientType === 'entreprise' ? 'Nom de l’entreprise' : 'Jean Dupont'} /></div>
                    {clientType === 'entreprise' && (
                      <div><label htmlFor="ww-client-siret" className={labelCls}>SIRET</label><input id="ww-client-siret" inputMode="numeric" value={clientSiret} onChange={(e) => setClientSiret(e.target.value)} className={inputCls} placeholder="123 456 789 00012" /></div>
                    )}
                    {clientType === 'entreprise' && !customerId && (
                      <div><label htmlFor="ww-client-contact" className={labelCls}>Personne de contact</label><input id="ww-client-contact" value={recipientContactName} onChange={(e) => setRecipientContactName(e.target.value)} className={inputCls} placeholder="Claire Martin" /></div>
                    )}
                    <div><label className={labelCls}>Email</label><input type="email" value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} className={inputCls} placeholder="jean@email.com" /></div>
                    <div><label className={labelCls}>Téléphone</label><input type="tel" value={clientPhone} onChange={(e) => setClientPhone(e.target.value)} className={inputCls} placeholder="06 12 34 56 78" /></div>
                    <div><label htmlFor="ww-client-address" className={labelCls}>Adresse</label><input id="ww-client-address" value={clientAddress} onChange={(e) => setClientAddress(e.target.value)} className={inputCls} placeholder="12 rue des Lilas" /></div>
                  </div>

                  {customerId && clientType === 'entreprise' && (
                    <div className="border-t border-gray-100 pt-3">
                      <RecipientPicker
                        customerId={customerId}
                        valueContactId={recipientContactId}
                        onPick={(c) => {
                          setRecipientContactId(c?.id ?? null);
                          setRecipientContactName(c?.name ?? '');
                          setRecipientContactRole(c?.role ?? '');
                          setRecipientContactEmail(c?.email ?? '');
                          setRecipientContactPhone(c?.phone ?? '');
                        }}
                      />
                    </div>
                  )}
                </>
              )}

              {/* SERVICES PANEL */}
              {activePanel === 'services' && (
                <>
                  {/* Add prestation from catalog */}
                  <div className="relative">
                    <label className={labelCls}>Ajouter depuis le catalogue</label>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
                      <input
                        value={prestationSearch}
                        onChange={(e) => searchPrestations(e.target.value)}
                        placeholder="Chercher une prestation…"
                        className={`${inputCls} pl-9 border-dashed border-primary/30 bg-primary-50`}
                      />
                    </div>
                    {showPrestationPicker && prestationResults.length > 0 && (
                      <div className="absolute z-10 top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-56 overflow-y-auto">
                        {prestationResults.map((p) => (
                          <button key={p.id} onClick={() => addPrestation(p)}
                            className="w-full flex items-center gap-2 px-3 py-2 hover:bg-primary-50 text-left border-b border-gray-50 last:border-0">
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium truncate">{p.name}</p>
                              <p className="text-[10px] text-gray-400">{p.category || '—'}</p>
                            </div>
                            <span className="text-xs font-bold text-gray-700">{p.unit_price}€</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button onClick={addCustomLine} className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-gray-600 border border-dashed border-gray-300 rounded-lg hover:bg-gray-50">
                    <Plus className="h-3.5 w-3.5" />
                    Ligne personnalisée
                  </button>

                  {formulasSupported && (
                    <FormulasEditor
                      quoteId={quoteId}
                      formulas={formulas}
                      onFormulasChange={(next) => {
                        setFormulas(next);
                        // Lignes d'une formule supprimée : elles redeviennent communes.
                        const ids = new Set(next.map((f) => f.id));
                        setServices((prev) => prev.map((s) => {
                          if (!s.formula || ids.has(s.formula as string)) return s;
                          const rest: Service = { ...s };
                          delete rest.formula;
                          return rest;
                        }));
                      }}
                      onDuplicate={(f) => {
                        // Nouvelle formule juste après l'originale, avec une copie de chacune de ses lignes.
                        const copy: QuoteFormula = { id: newFormulaId(), name: `${f.name} (copie)`.slice(0, 80), ...(f.description ? { description: f.description } : {}) };
                        setFormulas((prev) => { const i = prev.findIndex((x) => x.id === f.id); const next = [...prev]; next.splice(i + 1, 0, copy); return next; });
                        setServices((prev) => [...prev, ...prev.filter((s) => s.formula === f.id && !s.removed).map((s) => ({ ...s, id: crypto.randomUUID(), formula: copy.id }))]);
                        setPicked(new Set());
                      }}
                      guests={guestSplit.adults + guestSplit.children}
                      totals={formulaTotals(services, formulas, vatRate, guestSplit.adults, guestSplit.children)}
                      hidePrice={hidePrice}
                      chosenFormulaId={chosenFormulaId}
                      dirty={JSON.stringify(formulas) !== savedFormulas.current}
                      onChosen={(id) => { setChosenFormulaId(id); onFormulaChosen?.(id); }}
                    />
                  )}

                  {/* Services list — drag & drop reorder */}
                  <div className="space-y-2 border-t border-gray-100 pt-3">
                    {services.length === 0 ? (
                      <p className="text-xs text-gray-400 italic text-center py-4">Aucune prestation</p>
                    ) : (
                      <>
                        <p className="text-xs text-gray-500">Glissez une prestation pour changer son ordre.{formulas.length > 0 && ' Cochez-en plusieurs pour les ranger ensemble dans une formule.'}</p>
                        {formulas.length > 0 && picked.size > 0 && (
                          <div className="sticky top-0 z-10 flex items-center gap-2 rounded-xl border border-primary/30 bg-primary-50 px-3 py-2">
                            <span className="text-xs font-medium text-gray-700 whitespace-nowrap">{picked.size} ligne{picked.size > 1 ? 's' : ''}</span>
                            <select
                              value="__"
                              aria-label="Ranger les lignes cochées dans"
                              onChange={(e) => {
                                const v = e.target.value;
                                if (v === '__') return;
                                setServices((prev) => prev.map((s, i) => {
                                  if (!picked.has(i)) return s;
                                  const next: Service = { ...s, formula: v };
                                  if (!v) delete next.formula;
                                  return next;
                                }));
                                setPicked(new Set());
                              }}
                              className={`${inputCls} text-xs py-1 flex-1`}
                            >
                              <option value="__" disabled>Ranger dans…</option>
                              <option value="">Commune à toutes les formules</option>
                              {formulas.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                            </select>
                            <button type="button" onClick={() => setPicked(new Set())} className="text-xs text-gray-500 hover:text-gray-700">Annuler</button>
                          </div>
                        )}
                        {services.map((svc, idx) => (
                        <div
                          key={svc.id || idx}
                          draggable
                          onDragStart={(e) => onDragStart(e, idx)}
                          onDragOver={(e) => onDragOver(e, idx)}
                          onDragLeave={onDragLeave}
                          onDrop={(e) => onDrop(e, idx)}
                          onDragEnd={onDragEnd}
                          className={cn(
                            'border rounded-xl p-3 space-y-2 transition-all',
                            svc.removed ? 'bg-red-50/30 opacity-50' : 'bg-white',
                            dragIdx === idx && 'opacity-30 scale-95',
                            dragOverIdx === idx && dragIdx !== idx && 'border-primary border-2 shadow-lg scale-[1.02]',
                          )}
                        >
                          <div className="flex items-start gap-1">
                            <div className="cursor-grab active:cursor-grabbing text-gray-300 hover:text-primary mt-1.5 flex-shrink-0" title="Glisser pour réordonner">
                              <GripVertical className="h-4 w-4" />
                            </div>
                            {formulas.length > 0 && (
                              <input
                                type="checkbox"
                                checked={picked.has(idx)}
                                onChange={() => setPicked((prev) => { const next = new Set(prev); if (next.has(idx)) next.delete(idx); else next.add(idx); return next; })}
                                aria-label={`Cocher « ${svc.name || 'ligne'} » pour la ranger dans une formule`}
                                className="mt-2 h-3.5 w-3.5 flex-shrink-0 accent-primary"
                              />
                            )}
                            <input
                              value={svc.name}
                              onChange={(e) => setServices((prev) => prev.map((s, i) => i === idx ? { ...s, name: e.target.value } : s))}
                              placeholder="Nom de la prestation"
                              className={`${inputCls} text-xs font-medium flex-1`}
                            />
                            <button onClick={() => { setServices((prev) => prev.filter((_, i) => i !== idx)); setPicked(new Set()); }}
                              className="p-1 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="grid grid-cols-3 gap-1">
                            <div>
                              <label className="text-[9px] text-gray-400">Qté</label>
                              <input type="number" min={1} value={svc.quantity}
                                onChange={(e) => setServices((prev) => prev.map((s, i) => i === idx ? { ...s, quantity: parseInt(e.target.value) || 1 } : s))}
                                className={`${inputCls} text-xs py-1 text-center`}
                              />
                            </div>
                            <div>
                              <label className="text-[9px] text-gray-400">PU HT</label>
                              <input type="number" min={0} step={0.01} value={svc.unitPrice}
                                onChange={(e) => setServices((prev) => prev.map((s, i) => i === idx ? { ...s, unitPrice: parseFloat(e.target.value) || 0 } : s))}
                                className={`${inputCls} text-xs py-1 text-right`}
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-gray-500">Statut</label>
                              <select
                                value={svc.removed ? 'removed' : svc.isFree ? 'free' : svc.isOption ? 'option' : 'normal'}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setServices((prev) => prev.map((s, i) => i === idx ? { ...s, removed: v === 'removed', isFree: v === 'free', isOption: v === 'option' } : s));
                                }}
                                className={`${inputCls} text-xs py-1 min-w-[92px]`}
                              >
                                <option value="normal">Normal</option>
                                <option value="free">Inclus</option>
                                <option value="option">Option</option>
                                <option value="removed">Retiré</option>
                              </select>
                            </div>
                          </div>
                          {formulas.length > 0 && (
                            <div>
                              <label className="text-[10px] text-gray-500">Formule</label>
                              <select
                                value={lineFormulaId(svc, formulas) ?? ''}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setServices((prev) => prev.map((s, i) => {
                                    if (i !== idx) return s;
                                    const next: Service = { ...s, formula: v };
                                    if (!v) delete next.formula;
                                    return next;
                                  }));
                                }}
                                className={`${inputCls} text-xs py-1`}
                              >
                                <option value="">Commune à toutes les formules</option>
                                {formulas.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                              </select>
                            </div>
                          )}
                          {/* Photo per prestation + taux de TVA de la ligne */}
                          <div className="mt-2 flex items-center gap-2">
                            <VatRateSelect
                              value={svc.vatRate}
                              defaultRate={vatRate}
                              onChange={(r) => setServices((prev) => prev.map((s, i) => {
                                if (i !== idx) return s;
                                // Taux du devis → la ligne n'a plus de taux propre (clé retirée).
                                const next: Service = { ...s, vatRate: r };
                                if (r == null) delete next.vatRate;
                                return next;
                              }))}
                              className="order-last ml-auto"
                            />
                            {svc.photo_url ? (
                              <div className="relative w-12 h-12 rounded overflow-hidden border">
                                <img src={svc.photo_url} className="w-full h-full object-cover" alt="" />
                                <button
                                  onClick={() => setEditingServicePhotoIdx(idx)}
                                  className="absolute inset-0 bg-black/40 opacity-0 hover:opacity-100 flex items-center justify-center text-white text-xs transition-opacity"
                                >Modifier</button>
                              </div>
                            ) : (
                              <button
                                onClick={() => setEditingServicePhotoIdx(idx)}
                                className="flex items-center gap-1 text-xs text-gray-400 hover:text-primary-600 border border-dashed border-gray-200 rounded px-2 py-1"
                              >
                                + Photo
                              </button>
                            )}
                          </div>
                        </div>
                        ))}
                      </>
                    )}
                  </div>
                  {editingServicePhotoIdx !== null && (
                    <PhotoBuilder
                      initial={services[editingServicePhotoIdx]?.photo_url
                        ? { id: String(editingServicePhotoIdx), url: services[editingServicePhotoIdx].photo_url!, transform: DEFAULT_TRANSFORM }
                        : undefined
                      }
                      frameAspect={1}
                      onApply={(photo) => {
                        setServices(prev => prev.map((s, i) => i === editingServicePhotoIdx ? { ...s, photo_url: photo.url } : s))
                        setEditingServicePhotoIdx(null)
                      }}
                      onClose={() => setEditingServicePhotoIdx(null)}
                    />
                  )}
                </>
              )}

              {/* MARGE : coûts et prix propres à ce devis */}
              {activePanel === 'marge' && (
                <MarginPanel
                  quoteId={quoteId}
                  services={services}
                  onServicesChange={setServices}
                  formulas={formulas}
                  chosenFormulaId={chosenFormulaId}
                  extraCosts={extraCosts ?? []}
                  onExtraCostsChange={(update) => setExtraCosts((prev) => update(prev ?? []))}
                  staffCostOverride={staffCostOverride ?? null}
                  onStaffCostOverrideChange={setStaffCostOverride}
                  adults={guestSplit.adults}
                  children={guestSplit.children}
                />
              )}

              {/* EVENT PANEL */}
              {activePanel === 'event' && (
                <>
                  <div><label className={labelCls}>Type d&apos;événement</label>
                    <select value={eventType} onChange={(e) => setEventType(e.target.value)} className={inputCls}>
                      <option value="">Choisir</option>
                      {['Mariage', 'Cocktail', 'Anniversaire', 'Séminaire', 'Gala', 'Communion', 'Baptême', 'Autre'].map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div><label className={labelCls}>Date</label><input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} className={inputCls} /></div>
                  <div className="grid grid-cols-2 gap-2">
                    <div><label className={labelCls}>Adultes</label><input type="number" min={0} value={guestAdults} onChange={(e) => { setGuestAdults(e.target.value); setGuestCount(String((parseInt(e.target.value) || 0) + (parseInt(guestChildren) || 0))); }} className={inputCls} placeholder="120" /></div>
                    <div><label className={labelCls}>Enfants</label><input type="number" min={0} value={guestChildren} onChange={(e) => { setGuestChildren(e.target.value); setGuestCount(String((parseInt(guestAdults) || 0) + (parseInt(e.target.value) || 0))); }} className={inputCls} placeholder="0" /></div>
                  </div>
                  <p className="text-xs text-gray-500 -mt-2">Total : {(parseInt(guestAdults) || 0) + (parseInt(guestChildren) || 0)} couverts</p>
                  {initialGuestTotal.current > 0 && ((parseInt(guestAdults) || 0) + (parseInt(guestChildren) || 0)) !== initialGuestTotal.current && (
                    <label className="flex items-start gap-2 text-xs text-gray-700">
                      <input type="checkbox" checked={syncQuantities} onChange={(e) => setSyncQuantities(e.target.checked)} className="mt-0.5" />
                      Mettre à jour les prestations comptées pour {initialGuestTotal.current} couverts
                    </label>
                  )}
                  <div><label className={labelCls}>Lieu</label><input value={eventLocation} onChange={(e) => setEventLocation(e.target.value)} className={inputCls} placeholder="Château de Villebougis" /></div>
                  <div className="border-t border-gray-100 pt-3 space-y-3">
                    <div><label className={labelCls}>Taux de TVA par défaut du devis</label>
                      <select value={vatRate} onChange={(e) => setVatRate(parseFloat(e.target.value))} className={inputCls}>
                        {[...VAT_RATES, ...((VAT_RATES as readonly number[]).includes(vatRate) ? [] : [vatRate])].map((r) => <option key={r} value={r}>{vatLabel(r)}</option>)}
                      </select>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={hidePrice} onChange={(e) => setHidePrice(e.target.checked)} className="h-4 w-4 accent-primary" />
                      <span className="text-xs text-gray-600">Masquer les prix sur le devis</span>
                    </label>
                    <div><label className={labelCls}>Remarques</label>
                      <textarea rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} className={inputCls} placeholder="Notes additionnelles…" />
                    </div>
                  </div>
                </>
              )}

              {/* STYLE PANEL */}
              {activePanel === 'style' && (
                <>
                  <div><label className={labelCls}>Modèle</label>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { key: 'classique', label: 'Classique', color: '#1C2621', gradient: '#1C2621' },
                        { key: 'standard', label: 'Violet', color: '#9c27b0', gradient: 'linear-gradient(135deg,#6a1080,#9c27b0,#ab47bc)' },
                        { key: 'mariage', label: 'Mariage', color: '#c8956c', gradient: 'linear-gradient(135deg,#8b5a2b,#c8956c,#e2b99a)' },
                        { key: 'business', label: 'Business', color: '#1e293b', gradient: 'linear-gradient(135deg,#0f172a,#1e293b,#334155)' },
                        { key: 'prestige', label: 'Prestige', color: '#c9a96e', gradient: '#0a0a0a' },
                        ...ownStyles.map((s) => ({ key: s.key, label: s.label, color: s.color, gradient: s.gradient })),
                      ].map((t) => (
                        <button key={t.key} onClick={() => setTemplate(t.key as 'standard' | 'mariage' | 'business' | 'classique' | 'prestige' | 'epicure')}
                          className={cn('py-2 px-2 rounded-lg text-xs font-semibold border transition-all',
                            template === t.key ? 'border-gray-900 shadow-sm' : 'border-gray-200 text-gray-500 hover:border-gray-300')}>
                          <span className="block w-4 h-4 rounded-full mx-auto mb-1" style={{ background: t.color }} />
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Language */}
                  <div className="border-t border-gray-100 pt-3">
                    <label className={labelCls}>Langue du devis</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button onClick={() => setLanguage('fr')}
                        className={cn('py-2 px-2 text-xs font-semibold rounded-lg border-2 transition-all flex items-center justify-center gap-1.5',
                          language === 'fr' ? 'border-primary bg-primary-50 text-primary' : 'border-gray-200 text-gray-500 hover:bg-gray-50')}>
                        Français
                      </button>
                      <button onClick={() => setLanguage('en')}
                        className={cn('py-2 px-2 text-xs font-semibold rounded-lg border-2 transition-all flex items-center justify-center gap-1.5',
                          language === 'en' ? 'border-primary bg-primary-50 text-primary' : 'border-gray-200 text-gray-500 hover:bg-gray-50')}>
                        English
                      </button>
                    </div>
                    <p className="text-[10px] text-gray-400 italic mt-1.5">Cartes gastronomiques affichées dans cette langue (si dispo).</p>
                  </div>

                  {/* Carte gastronomique width */}
                  {onMenuWidthChange && (
                    <div className="border-t border-gray-100 pt-3">
                      <label className={labelCls}>Largeur carte gastronomique</label>
                      <div className="grid grid-cols-4 gap-1.5">
                        {MENU_WIDTHS.map((w) => (
                          <button key={w.value} onClick={() => onMenuWidthChange(w.value)}
                            className={cn('py-1.5 px-2 text-xs font-medium rounded-lg border transition-all',
                              menuWidth === w.value ? 'bg-primary text-white border-primary' : 'border-gray-200 text-gray-500 hover:bg-gray-50')}>
                            {w.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Live preview */}
                  <div className="border-t border-gray-100 pt-3">
                    <label className={labelCls}>Aperçu</label>
                    <div className="bg-gray-50 rounded-xl p-3 border border-gray-200">
                      {(() => {
                        const tpl = { standard: { color: '#9c27b0', bg: '#faf5ff', border: '#e9d5ff', font: 'Georgia,serif', gradient: 'linear-gradient(135deg,#6a1080,#9c27b0,#ab47bc)' },
                                      mariage:  { color: '#c8956c', bg: '#fffdf7', border: '#f5e6d3', font: '"Playfair Display",serif', gradient: 'linear-gradient(135deg,#8b5a2b,#c8956c,#e2b99a)' },
                                      business: { color: '#1e293b', bg: '#f8fafc', border: '#e2e8f0', font: 'Montserrat,sans-serif', gradient: 'linear-gradient(135deg,#0f172a,#1e293b,#334155)' },
                                      classique: { color: '#B4502D', bg: '#F7F3EC', border: '#E6DFD3', font: 'Georgia,serif', gradient: '#1C2621' },
                                      prestige: { color: '#9c7a36', bg: '#faf6ee', border: '#e9dfca', font: '"Playfair Display",serif', gradient: '#0a0a0a' },
                                      epicure: { color: '#9c7a36', bg: '#faf6ee', border: '#e9dfca', font: '"Playfair Display",serif', gradient: '#0a0a0a' } }[template];
                        return (
                          <div style={{ fontFamily: tpl.font, fontSize: 9 }}>
                            {/* Mini header */}
                            <div style={{ background: tpl.gradient, padding: '12px 10px', borderRadius: 4, marginBottom: 8 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ color: 'white', fontWeight: 700, fontSize: 10 }}>VOTRE ENTREPRISE</span>
                                <span style={{ color: 'white', border: '1px solid rgba(255,255,255,0.5)', padding: '2px 8px', fontSize: 8, borderRadius: 2, letterSpacing: 1 }}>DEVIS</span>
                              </div>
                            </div>
                            {/* Mini info blocks */}
                            <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
                              <div style={{ flex: 1, background: tpl.bg, border: `1px solid ${tpl.border}`, padding: 4, borderRadius: 3 }}>
                                <p style={{ fontSize: 6, color: tpl.color, fontWeight: 700, margin: 0, letterSpacing: 1 }}>CLIENT</p>
                                <p style={{ fontSize: 8, fontWeight: 700, margin: 0, color: '#1a1a1a' }}>Nom Client</p>
                              </div>
                              <div style={{ flex: 1, background: tpl.bg, border: `1px solid ${tpl.border}`, padding: 4, borderRadius: 3 }}>
                                <p style={{ fontSize: 6, color: tpl.color, fontWeight: 700, margin: 0, letterSpacing: 1 }}>ÉVÉNEMENT</p>
                                <p style={{ fontSize: 8, fontWeight: 700, margin: 0, color: '#1a1a1a' }}>Mariage</p>
                              </div>
                            </div>
                            {/* Mini table header */}
                            <div style={{ background: tpl.gradient, padding: '4px 6px', color: 'white', fontWeight: 700, fontSize: 8, borderRadius: 3, display: 'flex', justifyContent: 'space-between' }}>
                              <span>Désignation</span><span>Total HT</span>
                            </div>
                            {/* Mini table rows */}
                            <div style={{ padding: '4px 6px', fontSize: 8, borderBottom: `1px solid ${tpl.border}`, display: 'flex', justifyContent: 'space-between', color: '#1a1a1a' }}>
                              <span style={{ fontWeight: 700 }}>Cocktail</span><span>800 €</span>
                            </div>
                            <div style={{ padding: '4px 6px', fontSize: 8, display: 'flex', justifyContent: 'space-between', color: '#1a1a1a' }}>
                              <span style={{ fontWeight: 700 }}>Repas</span><span>1 200 €</span>
                            </div>
                            {/* Mini total */}
                            <div style={{ background: tpl.bg, border: `1px solid ${tpl.border}`, padding: 6, borderRadius: 3, marginTop: 6, textAlign: 'right' }}>
                              <span style={{ fontSize: 10, fontWeight: 700, color: tpl.color }}>Total TTC: 2 400 €</span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  <p className="text-[10px] text-gray-400 italic">Les couleurs, polices, taille de texte et autres styles sont disponibles dans la barre d&apos;outils en haut du WeboWord.</p>
                </>
              )}

              {/* IMAGES PANEL */}
              {activePanel === 'images' && (
                <p className="text-xs text-gray-400 italic text-center py-8">Gestion des images — à venir</p>
              )}

              {/* COVER PANEL */}
              {activePanel === 'cover' && coverConfig && onCoverChange && (
                <div className="flex flex-col gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={coverConfig.enabled}
                      onChange={e => onCoverChange({ ...coverConfig, enabled: e.target.checked })}
                      className="w-4 h-4 accent-primary" />
                    <span className="text-sm text-gray-700">Activer la page de garde</span>
                  </label>

                  {coverConfig.enabled && (
                    <>
                      <div className="flex rounded-lg border overflow-hidden text-sm">
                        <button
                          onClick={() => onCoverChange({ ...coverConfig, mode: 'template' })}
                          className={`flex-1 py-2 font-medium transition-colors ${coverConfig.mode === 'template' ? 'bg-primary text-white' : 'hover:bg-gray-50'}`}>
                          Modèles
                        </button>
                        <button
                          onClick={() => onCoverChange({ ...coverConfig, mode: 'builder' })}
                          className={`flex-1 py-2 font-medium transition-colors ${coverConfig.mode === 'builder' ? 'bg-primary text-white' : 'hover:bg-gray-50'}`}>
                          Mise en page libre
                        </button>
                      </div>

                      {coverConfig.mode === 'builder' && (
                        <p className="text-sm text-gray-400 bg-gray-50 rounded-lg p-3">
                          Utilisez le canevas A4 visible dans le document pour construire votre page de garde librement.
                        </p>
                      )}

                      {coverConfig.mode === 'template' && (
                        <>
                          <div>
                            <p className={labelCls}>Modèle</p>
                            <div className="grid grid-cols-2 gap-2">
                              {(['mariage', 'gastronomique', 'business', 'provence', 'luxe'] as const).map(t => (
                                <button key={t}
                                  onClick={() => onCoverChange({ ...coverConfig, template: t })}
                                  className={`py-2 px-3 rounded-lg border text-sm capitalize transition-colors ${coverConfig.template === t ? 'bg-primary-50 border-primary text-primary font-medium' : 'hover:bg-gray-50'}`}>
                                  {t}
                                </button>
                              ))}
                            </div>
                          </div>

                          {[
                            { key: 'clientName', label: 'Nom du client', placeholder: 'M. et Mme Dupont', type: 'text' },
                            { key: 'address', label: 'Lieu / adresse', placeholder: 'Château de Versailles', type: 'text' },
                            { key: 'eventDate', label: 'Date', placeholder: '', type: 'date' },
                            { key: 'title', label: 'Titre', placeholder: 'Proposition gastronomique', type: 'text' },
                            { key: 'subtitle', label: 'Sous-titre', placeholder: 'Mariage — 120 couverts', type: 'text' },
                          ].map(({ key, label, placeholder, type }) => (
                            <div key={key}>
                              <label className={labelCls}>{label}</label>
                              <input
                                type={type}
                                value={(coverConfig as unknown as Record<string, string>)[key] ?? ''}
                                placeholder={placeholder}
                                onChange={e => onCoverChange({ ...coverConfig, [key]: e.target.value })}
                                className={inputCls}
                              />
                            </div>
                          ))}
                        </>
                      )}

                      {/* Saved templates */}
                      <div className="border-t pt-4 mt-2">
                        <p className={labelCls}>Modèles enregistrés</p>
                        {savedCoverTemplates.length === 0 && (
                          <p className="text-xs text-gray-400 italic mb-2">Aucun modèle enregistré</p>
                        )}
                        {savedCoverTemplates.map(tpl => (
                          <div key={tpl.id} className="flex items-center gap-2 mb-1.5">
                            <button
                              onClick={() => onCoverChange({ ...tpl.config, enabled: coverConfig.enabled })}
                              className="flex-1 text-left text-sm py-1.5 px-2.5 rounded-lg border hover:bg-primary-50 hover:border-primary-300 transition-colors truncate"
                            >
                              {tpl.name}
                            </button>
                            <button onClick={() => deleteCoverTemplate(tpl.id)} className="text-red-400 hover:text-red-600 p-1 flex-shrink-0">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                        {showSaveCoverInput ? (
                          <div className="flex gap-2 mt-2">
                            <input
                              autoFocus
                              value={saveCoverName}
                              onChange={e => setSaveCoverName(e.target.value)}
                              onKeyDown={e => { if (e.key === 'Enter') saveCoverTemplate(); if (e.key === 'Escape') setShowSaveCoverInput(false) }}
                              placeholder="Nom du modèle…"
                              className={inputCls + ' flex-1'}
                            />
                            <button onClick={saveCoverTemplate} disabled={!saveCoverName.trim()} className="px-3 py-1.5 bg-primary text-white text-sm rounded-lg disabled:opacity-50">
                              <Check className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <button onClick={() => setShowSaveCoverInput(true)} className="flex items-center gap-1.5 text-sm text-primary hover:text-primary-dark mt-1">
                            <Save className="w-3.5 h-3.5" /> Enregistrer comme modèle
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* PHOTOS PANEL */}
              {activePanel === 'photos' && photosConfig && onPhotosChange && (
                <div className="flex flex-col gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={photosConfig.enabled}
                      onChange={e => onPhotosChange({ ...photosConfig, enabled: e.target.checked })}
                      className="w-4 h-4 accent-primary" />
                    <span className="text-sm text-gray-700">Activer la page photos</span>
                  </label>
                  {photosConfig.enabled && (
                    <>
                      <p className="text-sm text-gray-400 bg-gray-50 rounded-lg p-3">
                        Gérez vos photos directement dans la page photos en bas du document.
                      </p>

                      {/* Saved photos templates */}
                      <div className="border-t pt-4 mt-2">
                        <p className={labelCls}>Modèles enregistrés</p>
                        {savedPhotosTemplates.length === 0 && (
                          <p className="text-xs text-gray-400 italic mb-2">Aucun modèle enregistré</p>
                        )}
                        {savedPhotosTemplates.map(tpl => (
                          <div key={tpl.id} className="flex items-center gap-2 mb-1.5">
                            <button
                              onClick={() => onPhotosChange({ ...tpl.config, enabled: photosConfig.enabled })}
                              className="flex-1 text-left text-sm py-1.5 px-2.5 rounded-lg border hover:bg-primary-50 hover:border-primary-300 transition-colors truncate"
                            >
                              {tpl.name}
                            </button>
                            <button onClick={() => deletePhotosTemplate(tpl.id)} className="text-red-400 hover:text-red-600 p-1 flex-shrink-0">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                        {showSavePhotosInput ? (
                          <div className="flex gap-2 mt-2">
                            <input
                              autoFocus
                              value={savePhotosName}
                              onChange={e => setSavePhotosName(e.target.value)}
                              onKeyDown={e => { if (e.key === 'Enter') savePhotosTemplate(); if (e.key === 'Escape') setShowSavePhotosInput(false) }}
                              placeholder="Nom du modèle…"
                              className={inputCls + ' flex-1'}
                            />
                            <button onClick={savePhotosTemplate} disabled={!savePhotosName.trim()} className="px-3 py-1.5 bg-primary text-white text-sm rounded-lg disabled:opacity-50">
                              <Check className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <button onClick={() => setShowSavePhotosInput(true)} className="flex items-center gap-1.5 text-sm text-primary hover:text-primary-dark mt-1">
                            <Save className="w-3.5 h-3.5" /> Enregistrer comme modèle
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex gap-2 px-5 py-4 border-t border-gray-100">
          <button onClick={onClose} className="flex-1 px-3 py-2 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">
            <ChevronLeft className="h-4 w-4 inline mr-1" />
            Fermer
          </button>
          {activePanel !== 'cover' && activePanel !== 'photos' && (
            <button onClick={save} disabled={saving} className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-primary text-white text-sm font-semibold rounded-lg hover:bg-primary-dark disabled:opacity-60">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {translating ? `Traduction ${translating}…` : 'Appliquer'}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

// Sidebar icon buttons (to be used in WeboWordEditor)
export function SidePanelIcons({ activePanel, onSelect }: { activePanel: PanelKey | null; onSelect: (p: PanelKey) => void }) {
  const items: { key: PanelKey; icon: typeof User; label: string }[] = [
    { key: 'client', icon: User, label: 'Client' },
    { key: 'services', icon: Package, label: 'Prestations' },
    { key: 'marge', icon: Wallet, label: 'Marge' },
    { key: 'event', icon: Calendar, label: 'Événement' },
    { key: 'style', icon: Palette, label: 'Style' },
    { key: 'images', icon: ImageIcon, label: 'Images' },
    { key: 'cover', icon: LayoutTemplate, label: 'Page de garde' },
    { key: 'photos', icon: ImageIcon, label: 'Page photos' },
  ];
  return (
    <div className="flex-shrink-0 w-14 bg-white border-r border-gray-200 flex flex-col items-center pt-4 gap-1 print:hidden">
      {items.map(({ key, icon: Icon, label }) => (
        <button key={key} onClick={() => onSelect(key)} title={label}
          className={cn(
            'w-10 h-10 flex items-center justify-center rounded-xl transition-all group relative',
            activePanel === key ? 'bg-primary text-white shadow-md' : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900',
          )}>
          <Icon className="h-4 w-4" />
          <span className="absolute left-full ml-2 px-2 py-1 bg-gray-900 text-white text-[10px] rounded opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap transition-opacity">
            {label}
          </span>
        </button>
      ))}
    </div>
  );
}
