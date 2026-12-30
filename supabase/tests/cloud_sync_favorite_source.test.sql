begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
insert into auth.users (id, aud, role, email) values
  ('55555555-5555-4555-8555-555555555555', 'authenticated', 'authenticated', 'source-a@example.test'),
  ('66666666-6666-4666-8666-666666666666', 'authenticated', 'authenticated', 'source-b@example.test');
set local role authenticated;
select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

select is((select status from public.apply_cloud_sync_mutation(
  '30000000-0000-4000-8000-000000000001', 'favorite_launch_site', 'a', 'UPSERT', 0,
  '{"name":"Mon pré","source_name":"Wasquehal","source_id":"geonames:2967438","latitude":50.69,"longitude":3.13}')),
  'APPLIED', 'Création avec provenance');
select is((select source_id from public.favorite_launch_sites where id = 'a'), 'geonames:2967438', 'Identité conservée');
select is((select status from public.apply_cloud_sync_mutation(
  '30000000-0000-4000-8000-000000000001', 'favorite_launch_site', 'a', 'UPSERT', 0,
  '{"source_id":"geonames:999"}')), 'ALREADY_APPLIED', 'Rejeu sans modification');
select is((select status from public.apply_cloud_sync_mutation(
  '30000000-0000-4000-8000-000000000002', 'favorite_launch_site', 'b', 'UPSERT', 0,
  '{"name":"Autre","source_id":"geonames:2967438","latitude":50.68,"longitude":3.13}')),
  'CONFLICT', 'Deuxième appareil, même origine, aucun doublon');
select is((select count(*) from public.favorite_launch_sites), 1::bigint, 'Aucune fusion ni insertion');
select is((select status from public.apply_cloud_sync_mutation(
  '30000000-0000-4000-8000-000000000003', 'favorite_launch_site', 'a', 'UPSERT', 0,
  '{"name":"Pré renommé","latitude":50.69,"longitude":3.13}')), 'APPLIED', 'Renommage ancien client');
select is((select source_id from public.favorite_launch_sites where id = 'a'), 'geonames:2967438', 'Renommage sans source_id');
select is((select status from public.apply_cloud_sync_mutation(
  '30000000-0000-4000-8000-000000000004', 'favorite_launch_site', 'a', 'UPSERT', 1,
  '{"latitude":50.7}')), 'APPLIED', 'Déplacement ancien client');
select is((select source_id from public.favorite_launch_sites where id = 'a'), null::text, 'Ancienne association retirée');
select is((select status from public.apply_cloud_sync_mutation(
  '30000000-0000-4000-8000-000000000005', 'favorite_launch_site', 'a', 'UPSERT', 2,
  '{"source_id":"ourairports:28987","source_name":"Bondues","icao_code":"LFQO","latitude":50.686341}')),
  'APPLIED', 'Nouvelle association explicite');
select is((select source_id from public.favorite_launch_sites where id = 'a'), 'ourairports:28987', 'Réassociation conservée');
select is((select status from public.apply_cloud_sync_mutation(
  '30000000-0000-4000-8000-000000000006', 'favorite_launch_site', 'a', 'UPSERT', 3,
  '{"source_id":null,"icao_code":null}')), 'APPLIED', 'Retrait explicite de la provenance');
select is((select source_id from public.favorite_launch_sites where id = 'a'), null::text, 'Null distinct de la clé absente');
select set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', true);
select is((select count(*) from public.favorite_launch_sites), 0::bigint, 'Isolation des comptes');
select * from finish();
rollback;
