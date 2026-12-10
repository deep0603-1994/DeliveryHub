const embeddedMigrations = Object.freeze([
  'delivery-rbac-sql', 'delivery-home-sql', 'delivery-partial-import-sql',
  'delivery-report-supabase-sql', 'delivery-report-provenance-sql',
  'milestone-planner-types-supabase-sql', 'milestone-type-duplicate-detection-sql',
  'milestone-type-protection-supabase-sql', 'milestone-type-unique-index-sql',
  'weekly-monthly-review-supabase-sql'
]);
const migrationFiles = Object.freeze([
  'business-benefit-amount', 'daily-tracker-closure', 'engineer-assignments',
  'fetch-planner-types', 'hierarchy-actions', 'initiative-resequence', 'milestone-batch-update',
  'milestone-dependencies', 'milestone-insertion', 'milestone-parallel-scheduling',
  'milestone-track-move', 'milestones-days', 'program-purpose-initiative-description',
  'report-definitions-template', 'support-ticket-batch-management', 'support-ticket-bulk-import',
  'support-ticket-connectors', 'support-ticket-read-cpu', 'support-ticket-tabular',
  'support-ticket-tracker', 'track-numbering', 'track-reorder', 'user-master-email-unique',
  'user-name-propagation'
].map(name => `supabase-migration-${name}.sql`));
const checklist = Object.freeze([
  'Enter the target Supabase project URL and its publishable/legacy anon key.',
  'Test the connection. Verify project ownership, Auth providers, Site URL and allowed redirects in the Supabase dashboard.',
  'Obtain and review a schema-only baseline from the existing instance before setting up a blank database.',
  'Run the catalog diagnostics in the target project SQL Editor. Review dependencies and apply only the needed migrations in dependency order.',
  'Verify Auth, grants, RLS behavior, storage visibility and To-Do ownership with separate test accounts.',
  'Create the first Auth account and link its active User Master profile as a System Admin through the authorized Supabase owner.',
  'Deploy and verify required Supabase Edge Functions; configure optional connector secrets separately in Supabase.',
  'Smoke-test all modules in a staging deployment with the candidate configuration. Do not copy business data.',
  'Before publishing, have users finish saves/imports, drain offline queues, close editing sessions and sign out.',
  'Deployment owner publishes the public configuration asset, verifies the host, and requires fresh sign-in. Restore the previous known-good asset if rollback is needed.'
]);

export function schemaManifest(backend) {
  return {
    version:1, baseline:'Required: authoritative schema-only export from the current instance', schema:backend.schema,
    timezone:backend.timezone, batches:backend.batches,
    tables:{
      [backend.tables.users]:['id','auth_user_id','email','role','admin_scope'],
      programs:['id'], initiatives:['id','program_id'], milestone_tracks:['id','initiative_id'],
      milestones:['id','initiative_id','dependency_milestone_id','dependency_track_id','dependency_initiative_id'],
      master_values:['id'], project_planner_templates:['id'], project_planner_milestones:['id'],
      planner_type_groups:['id'], planner_type_values:['id'], report_definitions:['id'],
      system_report_config:[], todo_items:['id','user_id','user_email','title','notes','priority','due_date','is_completed','created_at','updated_at','completed_at'],
      support_tickets:['normalized_request_id','source_import_id'],
      support_ticket_imports:['id'], delivery_access_grants:['id','user_id']
    },
    rpcs:[
      backend.rpcs.accessContext,'delivery_rbac_hierarchy','delivery_home_summary','delivery_fetch_planner_types',
      'close_daily_milestone_with_next','delivery_hierarchy_mutate','delivery_import_match_ids','delivery_import_update',
      'delivery_insert_milestone_at_position','delivery_move_milestones_to_track','delivery_resequence_initiatives',
      'delivery_set_milestone_dependency','delivery_update_milestone_batch','delivery_update_user_profile',
      'reorder_milestone_tracks','user_master_email_exists','support_ticket_page','support_ticket_options',
      'support_ticket_export_page','support_ticket_import_schema','begin_support_ticket_import',
      'stage_support_ticket_import','complete_support_ticket_import','abort_support_ticket_import'
    ],
    buckets:[backend.buckets.ticketSources],
    indexes:['delivery_rbac_auth_uid','delivery_rbac_email','delivery_rbac_milestone_initiative','delivery_access_active'],
    hierarchyTables:['programs','initiatives','milestone_tracks','milestones'],
    foreignKeys:[
      ['milestones','dependency_milestone_id','milestones'], ['milestones','dependency_track_id','milestone_tracks'],
      ['milestones','dependency_initiative_id','initiatives'], ['support_tickets','source_import_id','support_ticket_imports'],
      ['delivery_access_grants','user_id',backend.tables.users]
    ],
    auth:{profileTable:backend.tables.users,authIdColumn:'auth_user_id',verifyInDashboard:['Site URL','Redirect allowlist','Auth providers']},
    rbac:{
      roles:['System Admin','Vertical Admin','Level 1','Level 2','Level 3'],
      scope:['Hierarchy permissions','Vertical restrictions','Support Ticket department permissions',
        'Reporting access','Exceptional/shared access','To-Do ownership restricted to the authenticated user']
    },
    integrations:{edgeFunctions:['admin-create-user','admin-reset-user-password','support-connectors','support-connector-worker'],
      optional:['Support Ticket connectors and scheduling (configure secrets only in Supabase)']},
    importExport:{format:'Existing Excel templates and module-specific import/export rules',businessDataIncluded:false},
    features:['Home','Overview','Daily Tracker','To-Do','Support Tickets','Report Builder','Analytics',
      'User Master','Project Planner','Import/Export','Offline/Sync'],
    migrations:[...embeddedMigrations.map(name=>`${name}.sql`),...migrationFiles],
    optionalMigrations:['supabase-migration-support-ticket-connector-scheduler.sql']
  };
}

export function catalogSql(manifest) {
  const literal = text => `'${text.replaceAll("'","''")}'`;
  const tuples = values => values.map(row=>`(${row.map(literal).join(', ')})`).join(',\n    ');
  const tables = Object.keys(manifest.tables);
  return `-- Delivery Hub catalog checks, manifest v${manifest.version}. Run in the target Supabase SQL Editor.
-- Configured means this specific check passes, not that the project is ready.
with required_tables(name) as (values
    ${tuples(tables.map(name=>[name]))}
), required_columns(table_name, name) as (values
    ${tuples(Object.entries(manifest.tables).flatMap(([table,columns])=>columns.map(name=>[table,name])))}
), required_rpcs(name) as (values
    ${tuples(manifest.rpcs.map(name=>[name]))}
), required_buckets(name) as (values
    ${tuples(manifest.buckets.map(name=>[name]))}
), required_indexes(name) as (values
    ${tuples(manifest.indexes.map(name=>[name]))}
), hierarchy_tables(name) as (values
    ${tuples(manifest.hierarchyTables.map(name=>[name]))}
), required_foreign_keys(table_name, column_name, target_table) as (values
    ${tuples(manifest.foreignKeys)}
), relations as (
  select c.* from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public'
), checks(category, object_name, status, detail) as (
  select 'Table', t.name, case when c.oid is null then 'Missing' else 'Configured' end, ''
  from required_tables t left join relations c on c.relname=t.name and c.relkind in ('r','p')
  union all
  select 'Column', r.table_name||'.'||r.name,
    case when a.attnum is null then 'Missing' else 'Configured' end, ''
  from required_columns r left join relations c on c.relname=r.table_name and c.relkind in ('r','p')
  left join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attname=r.name and a.attnum>0 and not a.attisdropped
  union all
  select 'Function name', r.name, case when count(p.oid)=0 then 'Missing' else 'Configured' end,
    coalesce(string_agg(pg_catalog.pg_get_function_identity_arguments(p.oid), ' | ' order by p.oid),'')
  from required_rpcs r left join pg_catalog.pg_proc p on p.proname=r.name and
    p.pronamespace=(select oid from pg_catalog.pg_namespace where nspname='public')
  group by r.name
  union all
  select 'RLS', t.name, case when c.oid is null then 'Missing'
    when not c.relrowsecurity then 'Outdated' else 'Configured' end,
    'Review policies and test effective access with separate authenticated accounts'
  from required_tables t left join relations c on c.relname=t.name and c.relkind in ('r','p')
  union all
  select 'Index check', r.name, case when i.oid is null then 'Missing'
    when not x.indisvalid then 'Outdated' else 'Configured' end, ''
  from required_indexes r left join relations i on i.relname=r.name and i.relkind in ('i','I')
  left join pg_catalog.pg_index x on x.indexrelid=i.oid
  union all
  select 'Foreign key check', r.table_name||'.'||r.column_name,
    case when exists(
      select from pg_catalog.pg_constraint x
      join relations c on c.oid=x.conrelid
      join relations target on target.oid=x.confrelid
      join pg_catalog.pg_attribute a on a.attrelid=c.oid and x.conkey=array[a.attnum]
      where x.contype='f' and c.relname=r.table_name and target.relname=r.target_table and a.attname=r.column_name
    ) then 'Configured' else 'Missing' end, r.target_table
  from required_foreign_keys r
  union all
  select 'Trigger check', r.name||'.delivery_rbac_guard',
    case when t.oid is null then 'Missing' when t.tgenabled='D' then 'Outdated' else 'Configured' end, ''
  from hierarchy_tables r left join relations c on c.relname=r.name and c.relkind in ('r','p')
  left join pg_catalog.pg_trigger t on t.tgrelid=c.oid and t.tgname='delivery_rbac_guard'
  union all
  select 'Storage bucket', r.name, case when b.id is null then 'Missing' when b.public then 'Outdated' else 'Configured' end,
    'Expected private'
  from required_buckets r left join storage.buckets b on b.id=r.name
  union all
  select case x.contype when 'p' then 'Primary key' when 'f' then 'Foreign key' else 'Unique constraint' end,
    c.relname||'.'||x.conname, 'Inventory', pg_catalog.pg_get_constraintdef(x.oid)
  from pg_catalog.pg_constraint x join relations c on c.oid=x.conrelid
  join required_tables r on r.name=c.relname where x.contype in ('p','f','u')
  union all
  select 'Index', c.relname||'.'||i.relname, case when x.indisvalid then 'Inventory' else 'Outdated' end,
    pg_catalog.pg_get_indexdef(i.oid)
  from pg_catalog.pg_index x join relations c on c.oid=x.indrelid join relations i on i.oid=x.indexrelid
  join required_tables r on r.name=c.relname
  union all
  select 'Policy', p.tablename||'.'||p.policyname, 'Inventory', p.cmd
  from pg_catalog.pg_policies p join required_tables r on r.name=p.tablename where p.schemaname='public'
  union all
  select 'Trigger', c.relname||'.'||t.tgname, case when t.tgenabled='D' then 'Outdated' else 'Inventory' end, ''
  from pg_catalog.pg_trigger t join relations c on c.oid=t.tgrelid join required_tables r on r.name=c.relname
  where not t.tgisinternal
  union all
  select 'View', c.relname, 'Inventory', '' from relations c where c.relkind in ('v','m')
)
select * from checks order by category, object_name;
-- Compare Inventory rows, RPC signatures/grants and applied migrations with the reviewed baseline.
-- A SQL error is Validation Failed, not proof of a missing object.
`;
}

export async function testConnection(connection, request = fetch) {
  let response;
  try {
    response=await request(`${connection.supabaseUrl}/auth/v1/settings`,{
      headers:{apikey:connection.supabasePublishableKey},credentials:'omit',
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)
    });
  } catch (error) {
    throw new Error('Connection test could not reach the Supabase Auth endpoint. Check the URL and network.',{cause:error});
  }
  if (!response.ok) throw new Error(`Supabase Auth rejected the connection test (HTTP ${response.status}).`);
  const settings=await response.json().catch(()=>null);
  if (!settings?.external || typeof settings.external!=='object' || Array.isArray(settings.external)) {
    throw new Error('Supabase Auth did not return the expected project settings.');
  }
}

export function importConnection(text, validate, manifestVersion) {
  let data;
  try { data=JSON.parse(text); }
  catch (error) { throw new Error('Select a valid JSON connection or Setup package.',{cause:error}); }
  if (data?.format==='delivery-hub-setup') {
    if (data.version!==1||data.manifest?.version!==manifestVersion) throw new Error('This Setup package version is incompatible.');
    return validate(data.connection);
  }
  return validate(data);
}

function download(name, content, type) {
  const url=URL.createObjectURL(new Blob([content],{type}));
  const link=document.createElement('a');
  link.href=url;link.download=name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

async function packagedMigrations() {
  const embedded=embeddedMigrations.map(name=>{
    const sql=document.getElementById(name)?.textContent.trim();
    if (!sql) throw new Error(`Missing deployment asset: ${name}.sql.`);
    return [`${name}.sql`,sql];
  });
  const files=await Promise.all(migrationFiles.map(async name=>{
    const response=await fetch(new URL(name,import.meta.url),{
      mode:'same-origin',redirect:'error',signal:AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error(`Missing deployment asset: ${name} (HTTP ${response.status}).`);
    const sql=await response.text();
    if (!sql.trim()||/^\s*</.test(sql)) throw new Error(`Invalid SQL deployment asset: ${name}.`);
    return [name,sql];
  }));
  return Object.fromEntries([...embedded,...files]);
}

export function openSetup({backend,validate,authorize}) {
  const manifest=schemaManifest(backend);
  const dialog=document.createElement('dialog');
  dialog.id='delivery-setup';
  dialog.className='rbac-dialog w-[min(96vw,56rem)] max-h-[90dvh] overflow-y-auto rounded-2xl p-4 sm:p-6';
  dialog.setAttribute('aria-labelledby','delivery-setup-title');
  const checklistText=checklist.map(step=>`<li>${step}</li>`).join('');
  dialog.innerHTML=`
    <header class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
      <h2 id="delivery-setup-title" class="text-xl font-bold">System Setup &amp; Configuration</h2>
      <form method="dialog"><button>Close</button></form>
    </header>
    <div class="space-y-4 py-4">
      <section><h3 class="font-semibold">Overview</h3>
        <p class="text-sm">Active instance: <strong data-active></strong>. Setup only prepares a candidate and never switches the running portal.</p>
      </section>
      <section><h3 class="font-semibold">Supabase Connection</h3>
        <div class="grid gap-2 sm:grid-cols-2">
          <label class="text-sm">Instance name<input data-name maxlength="80" class="block w-full rounded border border-slate-300 p-2"></label>
          <label class="text-sm">Supabase project URL<input data-url type="url" maxlength="100" class="block w-full rounded border border-slate-300 p-2"></label>
          <label class="text-sm sm:col-span-2">Publishable or legacy anon key<input data-key type="password" maxlength="2048" autocomplete="off" class="block w-full rounded border border-slate-300 p-2"></label>
        </div>
        <p class="py-1 text-sm" data-connection>Connection status: Not tested</p>
        <div class="flex flex-wrap gap-2">
          <button type="button" data-action="validate">Validate configuration</button>
          <button type="button" data-action="test">Test connection</button>
          <button type="button" data-action="save">Save configuration for deployment</button>
        </div>
      </section>
      <section><h3 class="font-semibold">Database Setup</h3>
        <p class="text-sm">Manifest v${manifest.version}. Run the read-only catalog checks in the target SQL Editor to identify missing or outdated objects. A reviewed schema-only baseline is required for a blank instance.</p>
        <button type="button" data-action="diagnostics">Download catalog checks SQL</button>
      </section>
      <div class="grid gap-3 sm:grid-cols-2">
        <section><h3 class="font-semibold">Authentication &amp; Security</h3><p class="text-sm">Verify providers, redirects and the initial Auth/User Master link in Supabase. Do not enter privileged credentials here.</p></section>
        <section><h3 class="font-semibold">RBAC Configuration</h3><p class="text-sm">Role definitions are exported, not user assignments. Existing vertical, department, shared and To-Do ownership boundaries remain in force.</p></section>
        <section><h3 class="font-semibold">Storage &amp; Integrations</h3><p class="text-sm">Validate private buckets and provision Edge Functions separately. Configure optional integration credentials in Supabase, not Setup.</p></section>
        <section><h3 class="font-semibold">Import/Export Configuration</h3><p class="text-sm">Import only compatible JSON configuration. Imported SQL is never loaded or executed.</p>
          <label class="block text-sm">Connection or Setup package<input data-file type="file" accept=".json,application/json" class="block w-full"></label>
          <button type="button" data-action="import">Validate &amp; import</button>
          <button type="button" data-action="package">Export Setup package</button>
        </section>
      </div>
      <details><summary class="cursor-pointer font-semibold">Backup &amp; Migration</summary><ol class="list-decimal space-y-1 pl-5 text-sm">${checklistText}</ol></details>
      <section><h3 class="font-semibold">Configuration History</h3><p class="text-sm">Deployment history is kept by the owner in version control. Review changes there and restore the previous approved public asset to roll back. Timezone for Setup activity: ${manifest.timezone}.</p></section>
      <section><h3 class="font-semibold">System Diagnostics</h3><p class="text-sm">The connection test checks public endpoint access only. Confirm schema, Auth and permissions in the target before publishing.</p></section>
      <p class="rbac-status sticky bottom-0 rounded-lg border bg-white p-2" data-status role="status" aria-live="polite">Ready.</p>
    </div>`;
  const get=key=>dialog.querySelector(`[data-${key}]`);
  const status=get('status');
  const active=backend.connection;
  let tested=null;
  const setDraft=value=>{
    get('name').value=value.projectName;get('url').value=value.supabaseUrl;get('key').value=value.supabasePublishableKey;
    tested=null;get('connection').textContent='Connection status: Not tested';
  };
  const readDraft=()=>{
    const url=get('url').value.trim();
    const activeUrl=url===active.supabaseUrl||url===`${active.supabaseUrl}/`;
    return validate({version:1,projectName:get('name').value,supabaseUrl:url,
      supabasePublishableKey:get('key').value.trim()||(activeUrl?active.supabasePublishableKey:'')});
  };
  get('active').textContent=`${active.projectName} (${backend.projectRef})`;
  setDraft(active);
  get('key').value='';
  get('key').placeholder='Existing public key used for the active project if left blank';
  dialog.addEventListener('input',event=>{
    if (event.target.matches('[data-name],[data-url],[data-key]')) {
      tested=null;get('connection').textContent='Connection status: Not tested';
    }
  });
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.addEventListener('click',async event=>{
    const action=event.target.closest('button[data-action]')?.dataset.action;
    if (!action) return;
    const buttons=dialog.querySelectorAll('button[data-action]');
    buttons.forEach(button=>{button.disabled=true;});
    status.textContent='Working...';
    try {
      await authorize();
      if (!dialog.open) return;
      if (action==='diagnostics') {
        download('delivery-hub-catalog-checks.sql',catalogSql(manifest),'text/plain');
        status.textContent='Run the downloaded read-only checks in the target Supabase SQL Editor.';
        return;
      }
      if (action==='import') {
        const file=get('file').files[0];
        if (!file || file.size>8*1024*1024) throw new Error('Select a JSON Setup file no larger than 8 MB.');
        const connection=importConnection(await file.text(),validate,manifest.version);
        if (!dialog.open) return;
        setDraft(connection);
        status.textContent='Compatible candidate imported. Test it before saving or exporting. The active portal was not changed.';
        return;
      }
      const connection=readDraft();
      const fingerprint=JSON.stringify(connection);
      if (action==='test') {
        tested=null;
        get('connection').textContent='Connection status: Testing';
        try { await testConnection(connection); }
        catch (error) { get('connection').textContent='Connection status: Validation Failed';throw error; }
        const current=readDraft();
        if (JSON.stringify(current)!==fingerprint) throw new Error('The candidate changed during the test. Run it again.');
        tested=fingerprint;
        const timestamp=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:manifest.timezone}).format();
        get('connection').textContent=`Connection status: Auth endpoint reachable (${timestamp} IST)`;
        status.textContent='Verify the target schema and Auth configuration separately.';
      } else if (action==='validate') {
        status.textContent='The candidate URL and public key format are compatible. This is not a connection or schema test.';
      } else {
        if (tested!==fingerprint) throw new Error('Test this exact configuration successfully before saving or exporting.');
        if (action==='save') {
          if (!confirm(`Prepare the public deployment configuration for ${connection.projectName}? The active portal will not change.`)) {
            status.textContent='Export cancelled. The active configuration was not changed.';
            return;
          }
          const deployed={...connection,activationId:crypto.randomUUID()};
          download('delivery-deployment-config.js',`window.DELIVERY_DEPLOYMENT_CONFIG = Object.freeze(${JSON.stringify(deployed,null,2)});\n`,'text/javascript');
          status.textContent='Saved deployment asset. Only the deployment owner can activate it after staging and sign-out.';
        } else if (action==='package') {
          const migrations=await packagedMigrations();
          await authorize();
          if (!dialog.open) return;
          const data={format:'delivery-hub-setup',version:1,connection,manifest,migrations,diagnostics:catalogSql(manifest),checklist};
          download('delivery-hub-setup.json',JSON.stringify(data,null,2),'application/json');
          status.textContent='Setup package exported. Review migration dependencies before applying any SQL.';
        }
      }
    } catch (error) {
      status.textContent=error.message;
    } finally {
      buttons.forEach(button=>{button.disabled=false;});
    }
  });
  document.body.append(dialog);
  dialog.showModal();
}
