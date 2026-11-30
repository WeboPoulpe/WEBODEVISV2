-- Noms de statuts de devis choisis par chaque compte ({ devis_a_faire: "À chiffrer", … }) et affichage de la page
-- Devis retrouvé à la réouverture (volet, statut, tri, vue, dossier, année). Additive, rejouable.
ALTER TABLE "public"."profiles" ADD COLUMN IF NOT EXISTS "quote_status_labels" jsonb;
--> statement-breakpoint
ALTER TABLE "public"."profiles" ADD COLUMN IF NOT EXISTS "quote_list_prefs" jsonb;
