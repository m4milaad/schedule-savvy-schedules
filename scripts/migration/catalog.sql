-- One read-only metadata statement. No application rows, function bodies or secrets.
-- Export the single "inventory" cell as JSON. Keep the result outside Git.
WITH relations AS (
  SELECT c.oid, c.relname AS name, c.relkind AS kind, c.relrowsecurity AS rls,
         c.relforcerowsecurity AS forced, c.relacl, c.relowner
  FROM pg_catalog.pg_class c
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p','v','m','S','f')
), routines AS (
  SELECT p.oid, p.oid::regprocedure::text AS signature, p.prokind, p.prosecdef,
         p.proowner, p.proacl, p.provolatile, pg_get_function_result(p.oid) AS result,
         encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') AS body_digest
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
), objects AS (
  SELECT 'relation' AS kind, name::text AS object_name, relowner AS owner_id,
         coalesce(relacl, acldefault(CASE WHEN kind='S' THEN 's' ELSE 'r' END::"char",relowner)) AS acl FROM relations
  UNION ALL SELECT 'routine', signature, proowner, coalesce(proacl,acldefault('f',proowner)) FROM routines
  UNION ALL SELECT 'schema', nspname, nspowner, coalesce(nspacl,acldefault('n',nspowner))
    FROM pg_namespace WHERE nspname='public'
  UNION ALL SELECT 'column', r.name||'.'||a.attname, r.relowner, a.attacl
    FROM relations r JOIN pg_attribute a ON a.attrelid=r.oid WHERE a.attacl IS NOT NULL
  UNION ALL SELECT 'type', typname, typowner, coalesce(typacl,acldefault('T',typowner))
    FROM pg_type WHERE typnamespace='public'::regnamespace AND typtype IN ('d','e','c','r','m')
  UNION ALL SELECT 'default', defaclobjtype::text, defaclrole, defaclacl FROM pg_default_acl
    WHERE defaclnamespace IN (0,'public'::regnamespace)
)
SELECT jsonb_build_object(
  'version',current_setting('server_version'),
  'relations',(SELECT jsonb_agg(jsonb_build_object('name',name,'kind',kind,'rls',rls,'forced',forced,
      'owner',pg_get_userbyid(relowner)) ORDER BY name) FROM relations),
  'columns',(SELECT jsonb_agg(jsonb_build_object('table',r.name,'name',a.attname,'type',t.typname,
      'format',format_type(a.atttypid,a.atttypmod),'nullable',NOT a.attnotnull,'identity',a.attidentity,
      'generated',a.attgenerated,'default_digest',encode(sha256(convert_to(pg_get_expr(d.adbin,d.adrelid),'UTF8')),'hex'))
      ORDER BY r.name,a.attnum) FROM relations r JOIN pg_attribute a ON a.attrelid=r.oid
      JOIN pg_type t ON t.oid=a.atttypid LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
      WHERE a.attnum>0 AND NOT a.attisdropped AND r.kind IN ('r','p','f')),
  'constraints',(SELECT jsonb_agg(jsonb_build_object('table',r.name,'name',c.conname,'kind',c.contype,
      'definition',pg_get_constraintdef(c.oid),'pretty',pg_get_constraintdef(c.oid,true),
      'valid',c.convalidated,'deferred',c.condeferred,
      'deferrable',c.condeferrable,'columns',ARRAY(SELECT attname FROM unnest(c.conkey) WITH ORDINALITY k(n,i)
        JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.n ORDER BY k.i),
      'target',n.nspname||'.'||f.relname,'target_columns',ARRAY(SELECT attname FROM unnest(c.confkey) WITH ORDINALITY k(n,i)
        JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.n ORDER BY k.i))
      ORDER BY r.name,c.conname) FROM pg_constraint c JOIN relations r ON r.oid=c.conrelid
      LEFT JOIN pg_class f ON f.oid=c.confrelid LEFT JOIN pg_namespace n ON n.oid=f.relnamespace),
  'indexes',(SELECT jsonb_agg(jsonb_build_object('table',r.name,'definition',pg_get_indexdef(i.indexrelid),
      'unique',i.indisunique,'valid',i.indisvalid AND i.indisready,'partial',i.indpred IS NOT NULL,
      'columns',ARRAY(SELECT pg_get_indexdef(i.indexrelid,k,true) FROM generate_series(1,i.indnkeyatts) k))
      ORDER BY r.name,i.indexrelid) FROM pg_index i JOIN relations r ON r.oid=i.indrelid),
  'routines',(SELECT jsonb_agg(to_jsonb(p)-'proacl'-'proowner'-'oid' ||
      jsonb_build_object('owner',pg_get_userbyid(proowner)) ORDER BY signature) FROM routines p),
  'triggers',(SELECT jsonb_agg(jsonb_build_object('table',r.name,'name',t.tgname,'enabled',t.tgenabled,
      'routine',t.tgfoid::regprocedure::text,'events',t.tgtype,
      'digest',encode(sha256(convert_to(pg_get_triggerdef(t.oid),'UTF8')),'hex')) ORDER BY r.name,t.tgname)
      FROM pg_trigger t JOIN relations r ON r.oid=t.tgrelid WHERE NOT t.tgisinternal),
  'policies',(SELECT jsonb_agg(jsonb_build_object('table',tablename,'name',policyname,'roles',roles,
      'command',cmd,'mode',permissive,'using',qual,'check',with_check) ORDER BY tablename,policyname)
      FROM pg_policies WHERE schemaname='public'),
  'grants',(SELECT jsonb_agg(jsonb_build_object('kind',o.kind,'object',object_name,
      'owner',pg_get_userbyid(owner_id),'grantor',pg_get_userbyid(g.grantor),
      'role',CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(g.grantee) END,
      'privilege',g.privilege_type,'grantable',g.is_grantable) ORDER BY o.kind,object_name,g.grantee,g.privilege_type)
      FROM objects o CROSS JOIN LATERAL aclexplode(o.acl) g),
  'types',(SELECT jsonb_agg(jsonb_build_object('name',t.typname,'kind',t.typtype,
      'labels',ARRAY(SELECT enumlabel FROM pg_enum WHERE enumtypid=t.oid ORDER BY enumsortorder))
      ORDER BY t.typname) FROM pg_type t LEFT JOIN pg_class c ON c.oid=t.typrelid
      WHERE t.typnamespace='public'::regnamespace AND (t.typtype IN ('d','e','r','m') OR c.relkind='c')),
  'extensions',(SELECT jsonb_agg(jsonb_build_object('name',extname,'version',extversion,
      'schema',extnamespace::regnamespace::text) ORDER BY extname) FROM pg_extension),
  'publications',(SELECT jsonb_agg(jsonb_build_object('name',pubname,'table',tablename)
      ORDER BY pubname,tablename) FROM pg_publication_tables WHERE schemaname='public')
) AS inventory;
