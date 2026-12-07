(() => {
  const active = item => !['deleted','archived'].includes(String(item?.recordStatus || item?.record_status || 'active').trim().toLowerCase());
  const pendingEchoes = new Map();
  const auditFields = new Set(['updated_at','modified_at','modified_time','modified_by','modified_by_name','updated_by','updated_by_name']);
  let context=null, busy=false, dialog=null, picker=null, pickerObserver=null;
  const milestoneName = item => item?.actions || item?.title || 'Milestone';
  const trackName = (project,id) => (project.tracks||[]).find(item=>Number(item.id)===Number(id))?.name || 'Unassigned Track';
  const targetId = item => Number(item.dependencyType==='milestone'?item.dependencyMilestoneId:item.dependencyType==='track'?item.dependencyTrackId:item.dependencyInitiativeId);
  function initiativeSnapshots(scope) {
    const ids=new Set(scope.flatMap(project=>(project.milestones||[]).filter(item=>active(item)&&item.dependencyType==='initiative').map(item=>Number(item.dependencyInitiativeId))));
    return scope.filter(project=>ids.has(Number(project.id))).map(project=>({id:Number(project.id),target_end_date:project.targetEndDate||null,revised_end_date:project.revisedEndDate||null,actual_end_date:project.actualEndDate||null}));
  }

  function dependencyLabel(project,item) {
    if(!item.dependencyType)return '';
    const scope=getMilestoneDependencyProjects(project),id=targetId(item);
    if(item.dependencyType==='initiative'){
      const owner=scope.find(row=>Number(row.id)===id);
      return owner?`Depends on Initiative: ${owner.name||owner.id}`:`Dependency Initiative unavailable (ID ${id})`;
    }
    if(item.dependencyType==='track'){
      const owner=scope.find(row=>(row.tracks||[]).some(track=>Number(track.id)===id));
      return owner?`Depends on Track: ${owner.name||owner.id} \u2192 ${trackName(owner,id)}`:`Dependency Track unavailable (ID ${id})`;
    }
    if(item.dependencyType==='milestone'){
      const owner=scope.find(row=>(row.milestones||[]).some(milestone=>Number(milestone.id)===id));
      const source=owner?.milestones.find(row=>Number(row.id)===id);
      return source?`Depends on: ${owner.name||owner.id} \u2192 ${trackName(owner,source.trackId)} \u2192 ${milestoneName(source)}`:`Dependency unavailable (ID ${id})`;
    }
    return '';
  }
  function selectedLabel() {
    const selection=context?.selection;
    return selection?dependencyLabel(context.project,{dependencyType:selection.type,dependencyMilestoneId:selection.target,dependencyTrackId:selection.target,dependencyInitiativeId:selection.target}):'No dependency selected';
  }
  function ensureDialog() {
    if(dialog)return;
    dialog=document.createElement('dialog');
    dialog.className='w-full max-w-lg rounded-lg border border-slate-200 bg-white p-5 text-slate-800 shadow-xl';
    dialog.setAttribute('aria-labelledby','milestone-dependency-title');
    dialog.innerHTML='<div class="flex items-center justify-between gap-3"><h2 id="milestone-dependency-title" class="text-base font-bold">Set Dependency</h2><button type="button" data-close class="p-2 rounded hover:bg-slate-100" aria-label="Close">X</button></div><div class="mt-3 text-sm"><div>Milestone: <strong data-current></strong></div><div>Track: <span data-current-track></span></div><div data-current-dependency class="mt-1 text-slate-500"></div></div><div data-dependency-editor class="mt-4"><p class="text-xs font-semibold">Selected dependency</p><p data-selected class="mt-1 rounded border border-slate-200 bg-slate-50 p-3 text-sm"></p><button type="button" data-pick class="mt-3 rounded border border-indigo-300 px-3 py-2 text-sm font-semibold text-indigo-700">Choose on Project Overview</button><p class="mt-2 text-xs text-slate-500">Choose the exact Milestone, Track or another entire Initiative from the displayed hierarchy. Dates are forecast from its latest finish date.</p></div><div data-error role="alert" class="mt-2 text-xs text-red-700" hidden></div><button type="button" data-refresh hidden class="mt-2 rounded border border-slate-300 px-3 py-2 text-xs font-semibold">Refresh dependency data</button><div class="mt-5 flex flex-wrap justify-end gap-2"><button type="button" data-remove class="rounded border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700">Remove Dependency</button><button type="button" data-cancel class="rounded border border-slate-300 px-3 py-2 text-xs font-semibold">Cancel</button><button type="button" data-save class="rounded bg-indigo-600 px-3 py-2 text-xs font-semibold text-white">Save Dependency</button></div>';
    document.body.append(dialog);
    dialog.querySelector('[data-close]').onclick=close;
    dialog.querySelector('[data-cancel]').onclick=close;
    dialog.querySelector('[data-save]').onclick=()=>save(false);
    dialog.querySelector('[data-remove]').onclick=()=>save(true);
    dialog.querySelector('[data-pick]').onclick=startPicking;
    dialog.querySelector('[data-refresh]').onclick=refresh;
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)close();});
  }
  function stopPicking(restore=true) {
    pickerObserver?.disconnect();pickerObserver=null;
    picker?.remove();picker=null;
    document.querySelectorAll('[data-dependency-pick]').forEach(button=>button.remove());
    document.removeEventListener('keydown',pickerKeydown,true);
    if(context)context.picking=false;
    if(restore&&context&&!dialog.open){dialog.showModal();dialog.querySelector('[data-pick]').focus();}
  }
  function pickerKeydown(event) {
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();stopPicking();}
  }
  function choose(type,target) {
    if(!context||context.readOnly||busy)return;
    const reason=validateMilestoneDependency(context.project,context.milestone.id,type,Number(target));
    if(reason){const error=picker?.querySelector('[data-picker-error]')||dialog.querySelector('[data-error]');error.textContent=reason;error.hidden=false;return;}
    context.selection={type,target:Number(target)};
    dialog.querySelector('[data-selected]').textContent=selectedLabel();
    dialog.querySelector('[data-error]').hidden=true;
    stopPicking();
  }
  function decoratePicking() {
    if(!context?.picking)return;
    const root=document.getElementById('projects-container');if(!root)return;
    const add=(host,type,target)=>{
      if(!host||host.querySelector(':scope > [data-dependency-pick]'))return;
      const button=document.createElement('button');button.type='button';button.dataset.dependencyPick=type;button.dataset.dependencyTarget=String(target);
      button.className='m-1 min-h-[44px] rounded border-2 border-indigo-500 bg-white px-3 py-2 text-xs font-bold text-indigo-700 shadow-sm';
      button.setAttribute('aria-label',`Use ${type} #${target} as dependency`);
      button.textContent=`Use this ${type==='initiative'?'Initiative':type==='track'?'Track':'Milestone'}`;
      const current=context.milestone,record=window.deliveryRbac?.state.records.get(`${type}:${target}`);
      button.disabled=(type==='milestone'&&Number(target)===Number(current.id))||(type==='track'&&Number(target)===Number(current.trackId))||(type==='initiative'&&Number(target)===Number(context.project.id))||Boolean(record?.rbac_context_only);
      if(button.disabled){button.title='Cannot depend on itself, its containing hierarchy, or context-only access';button.classList.add('opacity-50');}
      button.onclick=event=>{event.preventDefault();event.stopPropagation();choose(type,target);};host.append(button);
    };
    root.querySelectorAll('[data-overview-search-level="Initiative"]').forEach(card=>add(card.querySelector('[data-initiative-actions]')?.parentElement,'initiative',card.dataset.overviewSearchId));
    root.querySelectorAll('[data-track-order-id]').forEach(card=>add(card.querySelector('.track-card-header')?.lastElementChild,'track',card.dataset.trackOrderId));
    root.querySelectorAll('tr[data-inline-milestone-id]').forEach(row=>add(row.querySelector('.milestone-action-text')||row.querySelector('td[title="Double Click to Edit"]'),'milestone',row.dataset.inlineMilestoneId));
  }
  function startPicking() {
    if(!context||context.readOnly||busy)return;
    context.picking=true;dialog.close();
    picker=document.createElement('section');picker.setAttribute('role','region');picker.setAttribute('aria-label','Choose dependency');
    picker.className='fixed bottom-4 right-4 z-[110] rounded-lg border-2 border-indigo-500 bg-white p-4 text-slate-800 shadow-xl';
    picker.style.cssText='max-width:min(500px,calc(100vw - 32px));max-height:40vh;overflow:auto';
    picker.innerHTML='<strong>Choose dependency on Project Overview</strong><p data-picker-for class="mt-1 text-xs"></p><p class="mt-1 text-xs">Expand the hierarchy or change filters, then tap Use this Milestone, Track or Initiative. Nothing is saved until you confirm.</p><p data-picker-error role="alert" class="mt-2 text-xs text-red-700" hidden></p><button type="button" class="mt-2 rounded border border-slate-300 px-3 py-2 text-xs font-semibold">Back / Cancel selection</button>';
    picker.querySelector('[data-picker-for]').textContent=`For: ${milestoneName(context.milestone)}`;
    picker.querySelector('button').onclick=()=>stopPicking();
    document.body.append(picker);document.addEventListener('keydown',pickerKeydown,true);
    const root=document.getElementById('projects-container');
    if(root){pickerObserver=new MutationObserver(decoratePicking);pickerObserver.observe(root,{childList:true,subtree:true});}
    decoratePicking();picker.querySelector('button').focus();
  }
  function close() {
    if(busy||!dialog)return;
    stopPicking(false);dialog.close();context?.origin?.focus?.({preventScroll:true});context=null;
  }
  function open(projectId,milestoneId,origin) {
    const project=projects.find(item=>Number(item.id)===Number(projectId)),milestone=project?.milestones?.find(item=>Number(item.id)===Number(milestoneId));
    const hasDependency=Boolean(milestone?.dependencyType),canEdit=project&&milestone&&canEditMilestone(project,milestone);
    if(!project||!milestone||!active(milestone)||(!canEdit&&!hasDependency))return showToast('Milestone unavailable or permission denied.','error');
    if(document.querySelector('tr[data-inline-editing="true"]'))return showToast('Save or cancel the current Milestone edit before setting a dependency.','error');
    ensureDialog();stopPicking(false);
    context={project,milestone,origin,readOnly:!canEdit,selection:hasDependency?{type:milestone.dependencyType,target:targetId(milestone)}:null};
    dialog.querySelector('#milestone-dependency-title').textContent=!canEdit?'View Dependency':hasDependency?'Edit Dependency':'Set Dependency';
    dialog.querySelector('[data-current]').textContent=milestoneName(milestone);
    dialog.querySelector('[data-current-track]').textContent=trackName(project,milestone.trackId);
    dialog.querySelector('[data-current-dependency]').textContent=dependencyLabel(project,milestone)||'No current dependency';
    dialog.querySelector('[data-dependency-editor]').hidden=!canEdit;
    dialog.querySelector('[data-pick]').disabled=!canEdit;
    dialog.querySelector('[data-remove]').hidden=!canEdit||!hasDependency;
    dialog.querySelector('[data-save]').hidden=!canEdit;
    dialog.querySelector('[data-cancel]').textContent=canEdit?'Cancel':'Close';
    dialog.querySelector('[data-error]').hidden=true;dialog.querySelector('[data-refresh]').hidden=true;
    dialog.querySelector('[data-selected]').textContent=selectedLabel();
    if(!dialog.open)dialog.showModal();
  }
  async function snapshots(scope,baselineRows,parentBaseline) {
    const fields=['id','initiative_id','track_id','record_status','sequence_no','schedule_mode','reference_milestone_id','reference_date_type','reference_offset_days','start_date','end_date','deadline','revised_end_date','completion_date','status','days','remarks','dependency_type','dependency_milestone_id','dependency_track_id','dependency_initiative_id'];
    const options={columns:fields.join(','),in:{initiative_id:scope.map(project=>Number(project.id))}};
    const scopeIds=new Set(options.in.initiative_id);
    const storedBaseline=new Map((window.deliveryRbac?.state.snapshot?.milestones||[]).filter(row=>scopeIds.has(Number(row.initiative_id))).map(row=>[Number(row.id),row]));
    // Conflict checks must read current rows, not the cached access hierarchy.
    let result=await fetchSupabasePages('milestones','id',false,options);
    if(result.error&&['42703','PGRST204'].includes(result.error.code)&&String(result.error.message).includes('dependency_initiative_id')){
      if(scope.length>1||scope.some(project=>(project.milestones||[]).some(item=>item.dependencyType==='initiative')))throw new Error('Run the updated dependency migration in Supabase to enable cross-Initiative dependencies.');
      fields.pop();options.columns=fields.join(',');result=await fetchSupabasePages('milestones','id',false,options);
    }
    if(result.error)throw new Error(['42703','PGRST204'].includes(result.error.code)?'Run the dependency migration in Supabase, then refresh the portal.':result.error.message);
    const rows=(result.data||[]).filter(active),byId=new Map(rows.map(row=>[Number(row.id),row]));
    const local=scope.flatMap(project=>(project.milestones||[]).filter(active));
    if(rows.length!==local.length)throw new Error('The Milestone list changed. Refresh and retry.');
    const baseline=new Map(baselineRows.map(row=>[Number(row.id),row]));
    const same=(first,second)=>first==null||second==null?first==null&&second==null:String(first)===String(second);
    for(const item of local){
      const row=byId.get(Number(item.id)),before=baseline.get(Number(item.id));
      if(!row||!Object.hasOwn(row,'dependency_type'))throw new Error('Run the dependency migration in Supabase, then refresh the portal.');
      if(!before)throw new Error('Refresh dependency data before saving.');
      let changed=fields.filter(field=>!same(before[field]??null,row[field]??null));
      const stored=storedBaseline.get(Number(item.id));
      if(changed.length&&stored){
        const schedule=calculateMilestoneSchedule({startDate:stored.start_date||'',endDate:stored.end_date||'',days:stored.days||'',remarks:stored.remarks});
        if(schedule.hasHistory){
          // Loading normalizes deviation dates/history locally; accept only that exact change from the stored baseline.
          const normalized={start_date:schedule.startDate||null,end_date:schedule.endDate||null,deadline:schedule.deadline||null,days:normalizeMilestoneDays(schedule.days),remarks:schedule.remarks};
          changed=changed.filter(field=>!Object.hasOwn(normalized,field)||!same(before[field]??null,normalized[field]??null)||!same(row[field]??null,stored[field]??null));
        }
      }
      if(changed.length)throw new Error(`Milestone #${item.id} changed (${changed.join(', ')}). Refresh dependency data, review your selection and retry.`);
    }
    const expected=rows.map(row=>Object.fromEntries(fields.map(field=>[field,row[field]??null])));
    if(parentBaseline.length){
      const parents=await fetchSupabasePages('initiatives','id',false,{columns:'id,target_end_date,revised_end_date,actual_end_date',in:{id:parentBaseline.map(row=>row.id)}});
      if(parents.error)throw new Error(parents.error.message);
      if(parents.data.length!==parentBaseline.length||parents.data.some(row=>{
        const before=parentBaseline.find(item=>Number(item.id)===Number(row.id));
        return !before||Object.keys(before).some(field=>!same(before[field]??null,row[field]??null));
      }))throw new Error('An Initiative finish date changed. Refresh dependency data, review your selection and retry.');
      expected[0]._initiative_sources=parents.data;
    }
    return expected;
  }
  async function refresh() {
    if(busy||!context)return;
    const previous=context,selection=context.selection;
    busy=true;dialog.querySelectorAll('button').forEach(button=>button.disabled=true);
    try {
      if(!await loadInitiativesFromSupabase({render:false}))throw new Error('Unable to refresh dependency data. Reconnect and retry.');
      busy=false;open(previous.project.id,previous.milestone.id,previous.origin);
      if(!context||context.project===previous.project)throw new Error('The Milestone is no longer available. Close and reopen the dependency editor.');
      if(selection){context.selection=selection;dialog.querySelector('[data-selected]').textContent=selectedLabel();}
      if(currentWorkspaceView==='overview')renderAffected(context.project,null);
    }catch(error){dialog.querySelector('[data-error]').textContent=error.message;dialog.querySelector('[data-error]').hidden=false;}
    finally{busy=false;dialog.querySelectorAll('button').forEach(button=>button.disabled=false);}
  }
  function renderAffected(project,origin) {
    const scope=Array.isArray(project)?project:getMilestoneDependencyProjects(project,true);
    const view=captureDeliveryViewState(origin,{layoutOnly:true});
    for(const owner of scope){
      const old=document.querySelector(`#projects-container [data-overview-search-level="Initiative"][data-overview-search-id="${Number(owner.id)}"]`);
      if(!old)continue;
      const host=document.createElement('div');renderInitiativeCards([owner],host);
      if(host.firstElementChild){const replacement=host.firstElementChild;old.replaceWith(replacement);window.deliveryInitiativeReorder?.decorate(replacement.parentElement);decorateAll(replacement);}
    }
    decorateTrackReorderControls();restoreDeliveryViewState(view,{restoreFocus:false,defer:false});decoratePicking();
  }
  function applyRows(scope,rows) {
    const byId=new Map(scope.flatMap(project=>(project.milestones||[]).map(item=>[Number(item.id),{item,project}])));
    const kpi=new Map(kpiMilestoneRows.map(row=>[Number(row.id),row])),affected=new Set();
    for(const row of rows){
      const record=byId.get(Number(row.id));if(!record)continue;
      Object.assign(record.item,{startDate:row.start_date||'',endDate:row.end_date||'',deadline:row.deadline||'',status:row.status||'',persistedStatus:row.status||'',deviationDays:row.deviation_days??null,days:row.days??'',remarks:row.remarks||'',dependencyType:row.dependency_type||'',dependencyMilestoneId:Number(row.dependency_milestone_id)||null,dependencyTrackId:Number(row.dependency_track_id)||null,dependencyInitiativeId:Number(row.dependency_initiative_id)||null});
      if(kpi.has(Number(row.id)))Object.assign(kpi.get(Number(row.id)),row);
      affected.add(record.project);
    }
    return [...affected];
  }
  function prepareEchoes(changes,milestoneId,type,target) {
    for(const [id,echo]of pendingEchoes)if(echo.until<Date.now())pendingEchoes.delete(id);
    const records=new Map(kpiMilestoneRows.map(row=>[Number(row.id),row]));
    for(const change of changes){
      const id=Number(change.id),baseline=records.get(id);if(!baseline)continue;
      const expected={...change};delete expected.id;
      if(id===Number(milestoneId))Object.assign(expected,{dependency_type:type,dependency_milestone_id:type==='milestone'?Number(target):null,dependency_track_id:type==='track'?Number(target):null,...(Object.hasOwn(baseline,'dependency_initiative_id')||type==='initiative'?{dependency_initiative_id:type==='initiative'?Number(target):null}:{})});
      pendingEchoes.set(id,{baseline:{...baseline},expected,until:Date.now()+15000});
    }
  }
  function acceptRealtime(payload) {
    if(payload?.table!=='milestones'||payload.eventType!=='UPDATE')return false;
    const row=payload.new,id=Number(row?.id),echo=pendingEchoes.get(id);if(!echo)return false;
    if(echo.until<Date.now()){pendingEchoes.delete(id);return false;}
    const equal=(field,left,right)=>field==='days'&&left!=null&&right!=null?String(left)===String(right):JSON.stringify(left)===JSON.stringify(right);
    const matches=Object.keys(row).every(field=>auditFields.has(field)||equal(field,row[field],Object.hasOwn(echo.expected,field)?echo.expected[field]:echo.baseline[field]));
    if(matches){const kpi=kpiMilestoneRows.find(item=>Number(item.id)===id);if(kpi)for(const field of auditFields)if(Object.hasOwn(row,field))kpi[field]=row[field];pendingEchoes.delete(id);}
    return matches;
  }
  function verifyRows(rows,changes,milestoneId,type,target) {
    if(!Array.isArray(rows)||rows.length!==changes.size||new Set(rows.map(row=>Number(row.id))).size!==changes.size)return false;
    const equal=(left,right)=>left==null||right==null?left==null&&right==null:String(left)===String(right);
    for(const row of rows){
      const expected=changes.get(Number(row.id));
      if(!expected||Object.keys(expected).some(field=>field!=='id'&&!equal(row[field],expected[field])))return false;
      if(Number(row.id)===Number(milestoneId)&&(!equal(row.dependency_type,type)||!equal(row.dependency_milestone_id,type==='milestone'?target:null)||!equal(row.dependency_track_id,type==='track'?target:null)||!equal(row.dependency_initiative_id??null,type==='initiative'?target:null)))return false;
    }
    return true;
  }
  async function commit(scope,owner,milestone,type,target,changes,baseline,parentBaseline) {
    const expected=await snapshots(scope,baseline,parentBaseline);
    prepareEchoes([...changes.values()],milestone.id,type,target);
    try {
      const result=await supabaseClient.rpc('delivery_set_milestone_dependency',{p_initiative_id:Number(owner.id),p_milestone_id:Number(milestone.id),p_type:type,p_target_id:target,p_expected:expected,p_changes:[...changes.values()]});
      if(result.error)throw new Error(['PGRST202','42883'].includes(result.error.code)?'Run the dependency migration in Supabase, then refresh the portal.':result.error.message);
      if(!verifyRows(result.data,changes,milestone.id,type,target))throw new Error('Supabase did not confirm every dependency update. Refresh before retrying.');
      return applyRows(scope,result.data);
    }catch(error){changes.forEach((value,id)=>pendingEchoes.delete(id));throw error;}
  }
  async function propagate(project,options={}) {
    if(busy||context)return false;
    const scope=getMilestoneDependencyProjects(project,true),dependencies=scope.flatMap(owner=>(owner.milestones||[]).filter(item=>active(item)&&item.dependencyType));
    if(!dependencies.length)return false;
    busy=true;
    try {
      const baseline=kpiMilestoneRows.map(row=>({...row}));
      const parentBaseline=initiativeSnapshots(scope);
      const plan=await planMilestoneDependencyChanges(project,scope.flatMap(owner=>(owner.milestones||[]).filter(active).map(item=>Number(item.id))));
      if(!plan.changes.length)return false;
      const changes=new Map(plan.changes.map(item=>[Number(item.milestone.id),{id:Number(item.milestone.id),...item.payload}]));
      const milestone=dependencies.find(item=>changes.has(Number(item.id)));
      if(!milestone)throw new Error('Unable to identify the dependency that changed.');
      const owner=scope.find(item=>item.milestones.some(row=>Number(row.id)===Number(milestone.id)));
      const affected=await commit(scope,owner,milestone,milestone.dependencyType,targetId(milestone),changes,baseline,parentBaseline);
      if(options.render!==false&&currentWorkspaceView==='overview')renderAffected(affected,null);
      return true;
    }finally{busy=false;}
  }
  async function save(remove) {
    if(busy||!context)return;
    const {project,milestone,origin,selection}=context;
    if(context.readOnly||!canEditMilestone(project,milestone)||!active(milestone))return showToast('Milestone unavailable or permission denied.','error');
    const type=remove?null:selection?.type,target=remove?null:selection?.target,errorBox=dialog.querySelector('[data-error]');
    try {
      if(projects.find(item=>Number(item.id)===Number(project.id))!==project)throw new Error('Refresh dependency data before saving changes to this Initiative.');
      if(document.querySelector('tr[data-inline-editing="true"]'))throw new Error('Save or cancel the current Milestone edit before setting a dependency.');
      if(!remove){const reason=validateMilestoneDependency(project,milestone.id,type,target);if(reason)throw new Error(reason);}
      busy=true;dialog.querySelectorAll('button').forEach(button=>button.disabled=true);
      const baseline=kpiMilestoneRows.map(row=>({...row}));
      const staged={...project,milestones:project.milestones.map(item=>Number(item.id)===Number(milestone.id)?{...item,dependencyType:type||'',dependencyMilestoneId:type==='milestone'?target:null,dependencyTrackId:type==='track'?target:null,dependencyInitiativeId:type==='initiative'?target:null}:{...item})};
      const scope=getMilestoneDependencyProjects(staged,true);
      const parentBaseline=initiativeSnapshots(scope);
      const sources=remove?[]:scope.flatMap(owner=>{
        const trackIds=new Set((owner.tracks||[]).filter(active).map(track=>Number(track.id)));
        return (owner.milestones||[]).filter(item=>active(item)&&(!item.trackId||trackIds.has(Number(item.trackId)))&&(type==='milestone'?Number(item.id)===target:type==='track'?Number(item.trackId)===target:Number(owner.id)===target));
      });
      if(!remove&&!hasMilestoneCompletion(milestone)&&!sources.some(item=>/^\d{4}-\d{2}-\d{2}$/.test(String(item.revisedEndDate||item.deadline||item.endDate||''))))throw new Error('The selected dependency has no valid end date.');
      const plan=remove?{changes:[]}:await planMilestoneDependencyChanges(staged,sources.map(item=>Number(item.id)));
      const changes=new Map(plan.changes.map(item=>[Number(item.milestone.id),{id:Number(item.milestone.id),...item.payload}]));
      if(!changes.has(Number(milestone.id)))changes.set(Number(milestone.id),{id:Number(milestone.id)});
      const liveScope=scope.map(owner=>projects.find(item=>Number(item.id)===Number(owner.id))||project);
      const affected=await commit(liveScope,project,milestone,type,target,changes,baseline,parentBaseline);
      await synchronizeInitiativeRevisedEndDates(affected);
      busy=false;close();if(currentWorkspaceView==='overview')renderAffected(affected,origin);
      showToast(remove?'Dependency removed.':'Dependency saved.','success');
    }catch(error){
      errorBox.textContent=error?.message||'Unable to save dependency.';errorBox.hidden=false;
      dialog.querySelector('[data-refresh]').hidden=!/refresh|changed/i.test(errorBox.textContent);
    }finally{busy=false;dialog.querySelectorAll('button').forEach(button=>button.disabled=false);}
  }
  function decorate(row,project,milestone) {
    const cell=row.querySelector('.milestone-action-text')||row.querySelector('td[title="Double Click to Edit"]');if(!cell)return;
    cell.querySelector('[data-milestone-dependency-indicator]')?.remove();
    const label=dependencyLabel(project,milestone);if(!label)return;
    const button=document.createElement('button');button.type='button';button.dataset.milestoneDependencyIndicator='';
    button.className='mt-1 block text-left text-xs text-slate-500 underline';button.textContent=label;
    button.title=canEditMilestone(project,milestone)?'Edit or remove dependency':'View dependency';
    button.onclick=event=>{event.stopPropagation();open(project.id,milestone.id,button);};cell.append(button);
  }
  function decorateAll(root=document.getElementById('projects-container')) {
    root?.querySelectorAll('tr[data-inline-milestone-id][data-inline-milestone-project-id]').forEach(row=>{
      const project=projects.find(item=>Number(item.id)===Number(row.dataset.inlineMilestoneProjectId)),milestone=project?.milestones?.find(item=>Number(item.id)===Number(row.dataset.inlineMilestoneId));
      if(project&&milestone)decorate(row,project,milestone);
    });
  }
  window.deliveryMilestoneDependency={open,decorate,decorateAll,propagate,renderAffected,acceptRealtime,get busy(){return busy||Boolean(context);},get saving(){return busy;},get picking(){return Boolean(context?.picking);}};
  decorateAll();
})();
