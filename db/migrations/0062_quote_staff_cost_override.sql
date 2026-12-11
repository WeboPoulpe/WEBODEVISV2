-- Coût du personnel saisi pour un devis (panneau Marge du WeboWord) : il remplace, dans la marge seulement,
-- le coût calculé d'après les heures des extras. Vide : le calcul s'applique. La paie n'est pas concernée.
-- Additive, rejouable.
ALTER TABLE "public"."quotes" ADD COLUMN IF NOT EXISTS "staff_cost_override" numeric(10, 2);
