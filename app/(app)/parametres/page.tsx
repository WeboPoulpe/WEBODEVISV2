'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, Check, Building2, Upload, X, FileText, KeyRound, Eye, EyeOff, Bell, CreditCard, ChevronRight } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fileToWebp } from '@/lib/imageToWebp';
import { useAuth } from '@/context/AuthContext';
import RichTextEditor from '@/components/ui/RichTextEditor';
import DocumentSettings from '@/components/parametres/DocumentSettings';
import MyDataSection from '@/components/parametres/MyDataSection';
import TeamSection from '@/components/parametres/TeamSection';
import RemindersSection from '@/components/parametres/RemindersSection';
import QuoteStatusNamesSection from '@/components/parametres/QuoteStatusNamesSection';
import CalendarFeedSection from '@/components/parametres/CalendarFeedSection';
import AccountingSection from '@/components/parametres/AccountingSection';
import EmployerSection from '@/components/parametres/EmployerSection';
import WeboSection from '@/components/parametres/WeboSection';
import { errorCls } from '@/components/ui/kit';
import { isDemoUser } from '@/lib/demo';
import { changePassword } from '@/server/auth';
import { subscribeMyDevice, unsubscribeMyDevice } from '@/server/extras';
import { currentSubscription, pushSupport, subscribeDevice, unsubscribeDevice, type PushSupport } from '@/lib/pushClient';
import { useFeedback } from '@/components/ui/Feedback';

// ── Types ─────────────────────────────────────────────────────────────────────
interface Profile {
  company_name: string;
  company_address: string;
  company_phone: string;
  siret: string;
  logo_url: string | null;
  cgv: string | null;
}

const DEFAULT_PROFILE: Profile = {
  company_name: '', company_address: '', company_phone: '',
  siret: '', logo_url: null, cgv: null,
};

// ── Field helper ──────────────────────────────────────────────────────────────
function Field({ label, value, onChange, placeholder, type = 'text' }: {
  label: string; value: string; onChange: (v: string) => void;
  placeholder?: string; type?: string;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1.5">{label}</label>
      <input
        type={type} value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors"
      />
    </div>
  );
}

// ── Save button helper ────────────────────────────────────────────────────────
function SaveBtn({ loading, saved, onClick }: { loading: boolean; saved: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      className="flex items-center gap-2 px-4 py-2 bg-primary text-white text-sm font-semibold rounded-lg hover:bg-primary-dark disabled:opacity-60 transition-colors"
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : null}
      {loading ? 'Sauvegarde…' : saved ? 'Enregistré !' : 'Enregistrer'}
    </button>
  );
}

// ── Mot de passe ──────────────────────────────────────────────────────────────
function PasswordSection({ locked }: { locked: string | null }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null); setDone(false);
    if (!current) { setError('Saisissez votre mot de passe actuel.'); return; }
    if (next.length < 6) { setError('Le nouveau mot de passe doit faire au moins 6 caractères.'); return; }
    if (next !== confirm) { setError('Les deux nouveaux mots de passe ne correspondent pas.'); return; }
    setSaving(true);
    try {
      const { error: err } = await changePassword({ currentPassword: current, newPassword: next, confirmPassword: confirm });
      if (err) { setError(err); return; }
      setCurrent(''); setNext(''); setConfirm('');
      setDone(true);
    } catch {
      setError('Le mot de passe n’a pas pu être changé. Vérifiez votre connexion et réessayez.');
    } finally {
      setSaving(false);
    }
  };

  const inputType = show ? 'text' : 'password';
  const fieldCls = 'w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors';

  return (
    <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
      <div className="flex items-center gap-3 px-6 py-4 border-b border-gray-100">
        <div className="p-2 bg-primary-50 rounded-lg">
          <KeyRound className="h-4 w-4 text-primary" />
        </div>
        <div>
          <h2 className="font-semibold text-gray-900 text-sm">Mot de passe</h2>
          <p className="text-xs text-gray-400">Celui que vous utilisez pour vous connecter</p>
        </div>
      </div>
      {locked ? (
        <p className="p-6 text-sm text-gray-500">{locked}</p>
      ) : (
        <form onSubmit={submit} className="p-6 space-y-4" aria-label="Changer le mot de passe">
          <div>
            <label htmlFor="pwd-current" className="block text-sm font-medium text-gray-700 mb-1.5">Mot de passe actuel</label>
            <div className="relative">
              <input
                id="pwd-current" type={inputType} autoComplete="current-password"
                value={current} onChange={(e) => setCurrent(e.target.value)}
                className={`${fieldCls} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                aria-label={show ? 'Masquer les mots de passe' : 'Afficher les mots de passe'}
                className="absolute right-0 top-0 w-10 h-full flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-900"
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pwd-new" className="block text-sm font-medium text-gray-700 mb-1.5">Nouveau mot de passe</label>
              <input
                id="pwd-new" type={inputType} autoComplete="new-password"
                value={next} onChange={(e) => setNext(e.target.value)}
                className={fieldCls}
              />
              <p className="text-xs text-gray-400 mt-1">6 caractères au moins.</p>
            </div>
            <div>
              <label htmlFor="pwd-confirm" className="block text-sm font-medium text-gray-700 mb-1.5">Confirmer le nouveau mot de passe</label>
              <input
                id="pwd-confirm" type={inputType} autoComplete="new-password"
                value={confirm} onChange={(e) => setConfirm(e.target.value)}
                className={fieldCls}
              />
            </div>
          </div>
          {error && <p role="alert" className={errorCls}>{error}</p>}
          {done && <p role="status" className="text-sm text-forest">Mot de passe changé. Un email de confirmation vous a été envoyé.</p>}
          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 px-4 py-2 min-h-[40px] bg-primary text-white text-sm font-semibold rounded-lg hover:bg-primary-dark disabled:opacity-60 transition-colors"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? 'Changement…' : 'Changer le mot de passe'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

// ── Notifications sur cet appareil ───────────────────────────────────────────
function NotificationsSection() {
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    const s = pushSupport();
    setSupport(s);
    if (s === 'ok') currentSubscription().then((sub) => setActive(!!sub)).catch(() => setActive(false));
  }, []);

  const enable = async () => {
    setBusy(true); setError(null); setDone(null);
    try {
      const { subscription, error: err } = await subscribeDevice();
      if (err || !subscription?.endpoint) { setError(err ?? 'Les notifications n’ont pas pu être activées. Réessayez.'); setSupport(pushSupport()); return; }
      const res = await subscribeMyDevice({ endpoint: subscription.endpoint, keys: subscription.keys });
      if (res.error) { setError(res.error); await unsubscribeDevice().catch(() => null); return; }
      setActive(true);
      setDone('Notifications activées sur cet appareil.');
    } catch {
      setError('Les notifications n’ont pas pu être activées. Réessayez.');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true); setError(null); setDone(null);
    try {
      const endpoint = await unsubscribeDevice();
      if (endpoint) await unsubscribeMyDevice(endpoint);
      setActive(false);
      setDone('Notifications coupées sur cet appareil.');
    } catch {
      setError('Les notifications n’ont pas pu être coupées. Réessayez.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="notif-title" className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
      <div className="flex items-center gap-3 px-6 py-4 border-b border-gray-100">
        <div className="p-2 bg-primary-50 rounded-lg">
          <Bell className="h-4 w-4 text-primary" />
        </div>
        <div>
          <h2 id="notif-title" className="font-semibold text-gray-900 text-sm">Notifications sur cet appareil</h2>
          <p className="text-xs text-gray-400">Recevez une alerte quand un extra accepte ou refuse une mission.</p>
        </div>
      </div>
      <div className="p-6 space-y-3">
        {support === null ? (
          <Loader2 className="h-5 w-5 text-gray-400 animate-spin" />
        ) : support === 'ios-install' ? (
          <div className="text-sm text-gray-700 space-y-1">
            <p>Sur iPhone, les notifications marchent une fois l’application installée :</p>
            <p>touchez Partager, puis « Sur l’écran d’accueil », et ouvrez WeboDevis depuis son icône. Revenez ensuite ici pour activer les notifications.</p>
          </div>
        ) : support === 'denied' ? (
          <p className="text-sm text-gray-700">Les notifications sont bloquées pour ce site. Autorisez-les dans les réglages de votre navigateur (le cadenas à gauche de l’adresse), puis rechargez la page.</p>
        ) : support === 'unsupported' ? (
          <p className="text-sm text-gray-700">Ce navigateur ne permet pas les notifications. Essayez avec Chrome, Edge, Firefox ou Safari à jour.</p>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-700" data-testid="notif-state">
              {active ? 'Activées : cet appareil reçoit les réponses de vos extras.' : 'Coupées sur cet appareil.'}
            </p>
            <button
              onClick={active ? disable : enable}
              disabled={busy}
              className={active
                ? 'flex items-center gap-2 px-4 min-h-[40px] bg-white border border-gray-200 text-gray-900 text-sm font-semibold rounded-lg hover:border-gray-300 disabled:opacity-60 transition-colors'
                : 'flex items-center gap-2 px-4 min-h-[40px] bg-primary text-white text-sm font-semibold rounded-lg hover:bg-primary-dark disabled:opacity-60 transition-colors'}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {active ? 'Couper' : 'Activer'}
            </button>
          </div>
        )}
        {error && <p role="alert" className={errorCls}>{error}</p>}
        {done && <p role="status" className="text-sm text-forest">{done}</p>}
      </div>
    </section>
  );
}

// ── Main ──────────────────────────────────────────────────────────────────────
export default function ParametresPage() {
  const { user, profile: me, actingAsAdmin } = useAuth();
  const { notify } = useFeedback();
  // Collaborateur rattaché à une entreprise : les réglages de l'entreprise sont ceux du titulaire.
  const isMember = !!me?.parent_user_id;
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [loadingProfile, setLoadingProfile] = useState(true);

  // Section save states
  const [savingId, setSavingId] = useState(false);
  const [savedId, setSavedId] = useState(false);
  const [savingCgv, setSavingCgv] = useState(false);
  const [savedCgv, setSavedCgv] = useState(false);

  // Logo upload
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);

  // CGV local state (RichTextEditor is uncontrolled — we track HTML separately)
  const [cgvHtml, setCgvHtml] = useState('');

  useEffect(() => {
    if (!user) return;
    const supabase = createClient();
    supabase.from('profiles').select('company_name, company_address, company_phone, siret, logo_url').eq('id', user.id).maybeSingle().then(async ({ data, error }) => {
      if (error) console.error('Erreur chargement profil:', error.message);
      if (data) {
        setProfile({
          company_name: data.company_name ?? '',
          company_address: data.company_address ?? '',
          company_phone: data.company_phone ?? '',
          siret: data.siret ?? '',
          logo_url: data.logo_url ?? null,
          cgv: null,
        });
        // Try loading cgv separately (column may not exist yet)
        const { data: cgvData } = await supabase.from('profiles').select('cgv').eq('id', user.id).maybeSingle();
        if (cgvData?.cgv) {
          setProfile((p) => ({ ...p, cgv: cgvData.cgv }));
          setCgvHtml(cgvData.cgv);
        }
      }
      setLoadingProfile(false);
    });
  }, [user]);

  // ── Save identity info ──────────────────────────────────────────────────────
  const saveIdentity = async () => {
    if (!user) return;
    setSavingId(true); setSavedId(false);
    const supabase = createClient();
    const { error } = await supabase.from('profiles')
      .update({
        company_name: profile.company_name.trim() || null,
        company_address: profile.company_address.trim() || null,
        company_phone: profile.company_phone.trim() || null,
        siret: profile.siret.trim() || null,
      })
      .eq('id', user.id);
    if (error) {
      console.error('Erreur sauvegarde identité:', error);
      notify('Vos informations n’ont pas pu être enregistrées. Vérifiez votre connexion et réessayez.', { tone: 'error' });
      setSavingId(false);
      return;
    }
    setSavingId(false); setSavedId(true);
    setTimeout(() => setSavedId(false), 2500);
  };

  // ── Logo upload ─────────────────────────────────────────────────────────────
  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setUploadingLogo(true);
    const supabase = createClient();
    // Chemin préfixé par l'uid (1er segment) → requis par les policies storage par propriétaire.
    const path = `${user.id}/logo`;
    const webpFile = await fileToWebp(file);
    const { error } = await supabase.storage.from('storage').upload(path, webpFile, { upsert: true });
    if (!error) {
      const { data: urlData } = supabase.storage.from('storage').getPublicUrl(path);
      const url = `${urlData.publicUrl}?t=${Date.now()}`;
      await supabase.from('profiles').update({ logo_url: url }).eq('id', user.id);
      setProfile((p) => ({ ...p, logo_url: url }));
    } else {
      console.error('Envoi du logo', error);
      notify('Le logo n’a pas pu être envoyé. Essayez avec une image JPG ou PNG de moins de 5 Mo.', { tone: 'error' });
    }
    setUploadingLogo(false);
    e.target.value = '';
  };

  const removeLogo = async () => {
    if (!user) return;
    const supabase = createClient();
    await supabase.storage.from('storage').remove([`${user.id}/logo`]);
    await supabase.from('profiles').update({ logo_url: null }).eq('id', user.id);
    setProfile((p) => ({ ...p, logo_url: null }));
  };

  // ── Save CGV ────────────────────────────────────────────────────────────────
  const saveCgv = async () => {
    if (!user) return;
    setSavingCgv(true); setSavedCgv(false);
    const supabase = createClient();
    // Try update first (row should exist)
    const { error } = await supabase.from('profiles')
      .update({ cgv: cgvHtml.trim() || null })
      .eq('id', user.id);
    if (error) {
      console.error('Erreur sauvegarde CGV:', error.message, error.code);
      notify('Vos conditions générales n’ont pas pu être enregistrées. Vérifiez votre connexion et réessayez.', { tone: 'error' });
      setSavingCgv(false);
      return;
    }
    setSavingCgv(false); setSavedCgv(true);
    setTimeout(() => setSavedCgv(false), 2500);
  };

  if (loadingProfile) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-6 w-6 text-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="px-4 md:px-6 pb-8 space-y-8">
      <div>
        <h1 className="text-[26px] md:text-[32px] font-bold text-gray-900 leading-tight">Paramètres</h1>
        <p className="text-sm text-gray-500 mt-0.5">Informations de votre entreprise et préférences</p>
      </div>

      {isMember ? (
        // Un collaborateur travaille avec les réglages du titulaire : il ne les modifie pas d'ici.
        <section className="bg-white border border-gray-200 rounded-2xl px-6 py-5 text-sm text-gray-600">
          Les réglages de l’entreprise (identité, logo, conditions de vente, mentions légales, numérotation) sont gérés par le titulaire du compte. Vos devis et vos factures les reprennent automatiquement.
        </section>
      ) : (
        <>
        {/* ── Section 1: Identité ─────────────────────────────────────────────── */}
        <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
          <div className="flex items-center gap-3 px-6 py-4 border-b border-gray-100">
            <div className="p-2 bg-primary-50 rounded-lg">
              <Building2 className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h2 className="font-semibold text-gray-900 text-sm">Identité de l&apos;entreprise</h2>
              <p className="text-xs text-gray-400">Affiché sur tous vos devis</p>
            </div>
          </div>
          <div className="p-6 space-y-4">
            <Field
              label="Nom de l'entreprise"
              value={profile.company_name}
              onChange={(v) => setProfile((p) => ({ ...p, company_name: v }))}
              placeholder="Traiteur Dupont"
            />
            <Field
              label="Adresse"
              value={profile.company_address}
              onChange={(v) => setProfile((p) => ({ ...p, company_address: v }))}
              placeholder="12 rue des Saveurs, 75001 Paris"
            />
            <div className="grid grid-cols-2 gap-4">
              <Field
                label="Téléphone"
                value={profile.company_phone}
                onChange={(v) => setProfile((p) => ({ ...p, company_phone: v }))}
                placeholder="+33 1 23 45 67 89"
              />
              <Field
                label="SIRET"
                value={profile.siret}
                onChange={(v) => setProfile((p) => ({ ...p, siret: v }))}
                placeholder="123 456 789 00012"
              />
            </div>
            <div className="flex justify-end pt-1">
              <SaveBtn loading={savingId} saved={savedId} onClick={saveIdentity} />
            </div>
          </div>
        </section>

        {/* ── Mentions légales et numérotation ─────────────────────────────────── */}
        <DocumentSettings />

        {/* ── Section 2: Logo ─────────────────────────────────────────────────── */}
        <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
          <div className="flex items-center gap-3 px-6 py-4 border-b border-gray-100">
            <div className="p-2 bg-primary-50 rounded-lg">
              <Upload className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h2 className="font-semibold text-gray-900 text-sm">Logo</h2>
              <p className="text-xs text-gray-400">Affiché dans l&apos;en-tête du devis (PNG, JPG, WebP — max 2 Mo)</p>
            </div>
          </div>
          <div className="p-6">
            {profile.logo_url ? (
              <div className="flex items-center gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={profile.logo_url}
                  alt="Logo"
                  className="h-16 max-w-[160px] object-contain rounded-lg border border-gray-200 bg-gray-50 p-2"
                />
                <div className="space-y-2">
                  <p className="text-sm text-gray-600">Logo actuel</p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => logoInputRef.current?.click()}
                      className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors text-gray-600"
                    >
                      Remplacer
                    </button>
                    <button
                      onClick={removeLogo}
                      className="text-xs px-3 py-1.5 border border-red-200 rounded-lg hover:bg-red-50 text-red-500 transition-colors flex items-center gap-1"
                    >
                      <X className="h-3 w-3" /> Supprimer
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                onClick={() => logoInputRef.current?.click()}
                disabled={uploadingLogo}
                className="flex flex-col items-center justify-center gap-3 w-full border-2 border-dashed border-gray-200 rounded-xl p-8 hover:border-primary/40 hover:bg-primary-50/20 transition-all"
              >
                {uploadingLogo
                  ? <Loader2 className="h-6 w-6 text-primary animate-spin" />
                  : <Upload className="h-6 w-6 text-gray-300" />}
                <span className="text-sm text-gray-500">
                  {uploadingLogo ? 'Envoi en cours…' : 'Cliquez pour ajouter votre logo'}
                </span>
              </button>
            )}
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleLogoUpload}
            />
          </div>
        </section>

        {/* ── Section 3: CGV ──────────────────────────────────────────────────── */}
        <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
          <div className="flex items-center gap-3 px-6 py-4 border-b border-gray-100">
            <div className="p-2 bg-primary-50 rounded-lg">
              <FileText className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h2 className="font-semibold text-gray-900 text-sm">Conditions Générales de Vente</h2>
              <p className="text-xs text-gray-400">Ajoutées en page 2 de tous vos devis PDF</p>
            </div>
          </div>
          <div className="p-6 space-y-4">
            {!loadingProfile && (
              <RichTextEditor
                initialValue={cgvHtml}
                onChange={setCgvHtml}
                placeholder="Saisir vos CGV ici… (paiement, annulation, responsabilités…)"
                minHeight="200px"
              />
            )}
            <div className="flex items-center justify-between">
              <p className="text-xs text-gray-400">
                {cgvHtml ? 'Les CGV seront ajoutées en page 2 du PDF.' : 'Aucune CGV renseignée — page 2 absente.'}
              </p>
              <SaveBtn loading={savingCgv} saved={savedCgv} onClick={saveCgv} />
            </div>
          </div>
        </section>
        </>
      )}

      {/* ── Abonnement, Webo, relances automatiques et abonnement agenda ───── */}
      {!isDemoUser(user?.id) && (
        <Link href="/parametres/abonnement" className="flex items-center gap-3 bg-white border border-gray-200 rounded-2xl px-6 py-4 hover:border-gray-300 transition-colors">
          <div className="p-2 bg-primary-50 rounded-lg"><CreditCard className="h-4 w-4 text-primary" /></div>
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-gray-900 text-sm">Abonnement</p>
            <p className="text-xs text-gray-400">Formule, échéance, carte et factures</p>
          </div>
          <ChevronRight className="h-4 w-4 text-gray-400" />
        </Link>
      )}
      <WeboSection />
      <QuoteStatusNamesSection />
      <RemindersSection />
      <CalendarFeedSection locked={isDemoUser(user?.id) ? 'L’abonnement agenda n’est pas disponible dans la démonstration.' : null} />
      <AccountingSection />
      <EmployerSection />

      {/* ── Section 4: Notifications ─────────────────────────────────────────── */}
      <NotificationsSection />

      {/* ── Section 5: Mot de passe ─────────────────────────────────────────── */}
      <PasswordSection
        locked={
          isDemoUser(user?.id) ? 'Le mot de passe ne se change pas dans la démonstration.'
            : actingAsAdmin ? 'Vous êtes dans le compte d’un client : seul son titulaire peut changer son mot de passe.'
            : null
        }
      />

      {/* ── Équipe ──────────────────────────────────────────────────────────── */}
      {!isDemoUser(user?.id) && <TeamSection />}

      {/* ── Section 6: Mes données ──────────────────────────────────────────── */}
      <MyDataSection
        locked={
          isDemoUser(user?.id) ? 'La démonstration ne se supprime pas.'
            : actingAsAdmin ? 'Seul le titulaire peut supprimer son compte.'
            : null
        }
      />
    </div>
  );
}
