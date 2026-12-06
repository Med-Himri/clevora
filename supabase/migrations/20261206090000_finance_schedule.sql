-- Tableau d'amortissement (photo or PDF from the bank / Wafasalaf…) kept with the
-- credit of a car. File in the private agency-docs bucket under
-- {agency_id}/charges/credit/{vehicle_id}/… : the "charges" folder is admin-only
-- in the storage policies (money), like the receipts.
alter table public.vehicle_finance
  add column schedule_path text
  constraint vehicle_finance_schedule_path check (
    schedule_path is null
    or (split_part(schedule_path, '/', 1) = agency_id::text
        and split_part(schedule_path, '/', 2) = 'charges'
        and split_part(schedule_path, '/', 3) = 'credit'
        and split_part(schedule_path, '/', 4) = vehicle_id::text
        and char_length(schedule_path) <= 300)
  );
