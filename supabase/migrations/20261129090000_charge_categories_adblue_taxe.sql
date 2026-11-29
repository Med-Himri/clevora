-- Charges: two more categories — AdBlue (diesel additive) and Taxe (vignette / TSAV, other taxes).
alter table public.charges drop constraint if exists charges_category_check;
alter table public.charges add constraint charges_category_check check (category in
  ('carburant','adblue','lavage','vidange','reparation','assurance','visite','taxe',
   'publicite','salaires','loyer','autre'));
