'use strict';
// Editor part 2 of 3: the action list, the inspector, drawing the keys, menus and dragging.
/* Action categories fold like Stream Deck's action list. The folded set is remembered; a search opens everything. */
const foldedCategories=(()=>{try{return new Set(JSON.parse(localStorage.getItem('tessera-folded')||'[]'));}catch{return new Set();}})();
const foldPrefStored=(()=>{try{return localStorage.getItem('tessera-folded')!==null;}catch{return false;}})();
let categoryOrder=0;
function category(name,items,tone,searching) {
  if(!foldPrefStored&&!searching&&categoryOrder++>0)foldedCategories.add(name);
  const box=element('details',{class:'lib-cat tone-'+tone,'data-category':name});box.open=searching||!foldedCategories.has(name);
  box.append(element('summary',{},text('span',name),text('small',String(items.length))),element('div',{class:'lib-items'},...items));
  box.addEventListener('toggle',()=>{if(searching)return;box.open?foldedCategories.delete(name):foldedCategories.add(name);
    try{localStorage.setItem('tessera-folded',JSON.stringify([...foldedCategories]));}catch{}});
  return box;
}
/* The action list is four tabs, so a tab holds a handful of groups instead of eighteen. A search looks in all of them. */
const LIBRARY_TABS=[['basics','Basics'],['widgets','Widgets'],['ready','Ready-made'],['apps','Apps']];
const GENERAL_GROUPS=new Set(['Windows','Browser','Meetings','Media','Other devices','Editing','Productivity','Window management','Ready to use']);
let libraryTab=(()=>{try{const stored=localStorage.getItem('tessera-library-tab');return LIBRARY_TABS.some(tab=>tab[0]===stored)?stored:'basics';}catch{return 'basics';}})();
function renderLibrary() {
  const search=$('#action-search').value.toLocaleLowerCase();const list=$('#actions-library');list.replaceChildren();categoryOrder=0;
  const make=(name,icon,sub,key)=>{if(!(name+' '+sub).toLocaleLowerCase().includes(search))return null;
    const item=button('',()=>addAction(key),'action-preset');item.draggable=false;item.dataset.action=key;item.title=name;item.setAttribute('aria-label','Add '+name);
    item.append(actionSymbol(icon),element('span',{},text('span',name),text('small',sub)));
    item.addEventListener('dragstart',e=>{e.dataTransfer.setData('application/x-deck-action',key);e.dataTransfer.effectAllowed='copy';});return item;};
  const searching=!!search,put=(tab,node)=>{if(searching||tab===libraryTab)list.append(node);};
  $('#library-tabs').replaceChildren(...LIBRARY_TABS.map(([id,name])=>{
    const on=!searching&&libraryTab===id,tab=button(name,()=>{libraryTab=id;try{localStorage.setItem('tessera-library-tab',id);}catch{}$('#action-search').value='';renderLibrary();},'library-tab'+(on?' on':''));
    tab.setAttribute('role','tab');tab.setAttribute('aria-selected',String(on));return tab;}));
  rovingTabs('#library-tabs');
  if(('installed programs app launcher'.includes(search)||!search))put('apps',button('Installed programs …',openProgramPicker,'program-launcher'));
  const ready=WIDGETS.map(w=>{const item=make(w.name,'widget',w.sub,'widget:'+w.kind);if(item)item.querySelector('.action-symbol').innerHTML=`<svg viewBox="0 0 24 24">${w.path}</svg>`;return item;}).filter(Boolean);
  if(ready.length){if(searching)list.append(category('Widgets',ready,0,true));else if(libraryTab==='widgets')list.append(text('p','A widget is a wide key that shows something live. Drag one to a key with a free slot to its right.','hint library-note'),element('div',{class:'lib-items lib-flat'},...ready));}
  const groups=new Map();for(const [key,k] of Object.entries(kinds)){if(k.library===false)continue;  /* a kind only the ready-made keys and the step list offer */const sub=key==='folder'?'A subpage with a Back key':key==='page'?'Switch to another page':key==='hotkey'?'Record a key combination':key==='open'?'Choose directly from the computer':key==='delay'?'Between steps in a multi-action':key==='plugin'?'OBS, Home Assistant and other plugins':'Customize as needed';const item=make(k.name,k.icon,sub,key);if(item){if(!groups.has(k.group))groups.set(k.group,[]);groups.get(k.group).push(item);}}
  [...groups].forEach(([group,items],index)=>put('basics',category(group,items,index%4,searching)));
  if(actionCatalog.packs.length){const packed=new Map();actionCatalog.packs.forEach((p,i)=>{/* a pack can also be listed in other groups (`also`); a search shows it once */for(const group of [p.group,...(searching?[]:p.also||[])]){const item=make(p.name,p.icon||'ok',p.note||(p.actions.length>1?`${p.actions.length} actions`:'Ready-made action'),'pack:'+i);if(item){if(!packed.has(group))packed.set(group,[]);packed.get(group).push(item);}}});let tone=groups.size;for(const [group,items] of packed)put(GENERAL_GROUPS.has(group)?'ready':'apps',category(group,items,tone++%4,searching));}
  else {const ready=presets.map((p,i)=>make(p.name,p.icon,'Ready-made action','preset:'+i)).filter(Boolean);if(ready.length)put('ready',category('Ready to use',ready,0,searching));}
  if(!list.children.length)list.append(element('div',{class:'library-empty'},text('strong','No matches'),text('span','Try another search term.')));
}
/* A tab list (and the page chips) is one Tab stop: the left and right arrows, Home and End move along it.
   Tabs open as the focus reaches them; a page chip only takes the focus, Enter opens the page. */
function rovingTabs(selector,follow=true) {
  const box=$(selector),items=[...box.querySelectorAll(':scope>button')];
  const on=items.find(n=>n.getAttribute('aria-selected')==='true'||n.getAttribute('aria-current')==='page')||items[0];
  for(const item of items)item.tabIndex=item===on?0:-1;
  box.onkeydown=event=>{
    const at=items.indexOf(event.target),next={ArrowRight:at+1,ArrowLeft:at-1,Home:0,End:items.length-1}[event.key];
    if(at<0||next===undefined)return;event.preventDefault();const index=(next+items.length)%items.length;
    if(!follow){items[at].tabIndex=-1;items[index].tabIndex=0;items[index].focus();return;}
    items[index].click();$(selector)?.querySelectorAll(':scope>button')[index]?.focus();  // the click drew the tabs again
  };
}
function applyProgramDetails(result,index=0) {
  if(!result?.target)return;
  mutate(()=>{
    const base=current(),actions=activeActions();
    if(!base||!actions?.[index])return;
    Object.assign(actions[index],{type:'open',target:result.target,process:result.process||'',reuse:result.reuse!==false});
    const view=appearance(base);view.label=result.name||view.label;view.icon=result.icon||view.icon;
  });
  toast(`“${result.name}” now uses the program icon and focuses an open window.`);
}
async function installProgram(target,id=selected) {
  if(!target)return;
  const result=await api('command/program',{target});
  placeProgram(result,id);
}
function placeProgram(result,id=selected) {
  const replaced=owner(id).some(item=>item.id===id);
  mutate(()=>{
    selected=id;editState=0;
    const list=owner(id),old=list.findIndex(item=>item.id===id);
    if(old>=0)list.splice(old,1);
    list.push({id,label:result.name,icon:result.icon||'folder',color:'#35D07F',
      actions:[{type:'open',target:result.target,process:result.process||'',reuse:result.reuse!==false}]});
  });
  $('#program-dialog').close();
  toast(replaced?`Replaced key ${id} with “${result.name}”.`:`“${result.name}” was placed on key ${id}.`,replaced);
}
function renderProgramResults() {
  const query=$('#program-search').value.trim().toLocaleLowerCase();
  const matches=installedPrograms.map((item,index)=>({...item,index})).filter(item=>!query||item.name.toLocaleLowerCase().includes(query));
  const list=$('#program-results');
  list.replaceChildren(...matches.map(item=>{
    const choice=button('',()=>installProgram(item.target).catch(showError),'program-choice',`Put ${item.name} on the selected key`);
    choice.dataset.program=item.index;choice.dataset.label=item.name;choice.append(text('span',item.name.slice(0,1).toUpperCase(),'program-symbol'),
      element('span',{},text('strong',item.name),text('small','Drag to a key or click for the selected slot')));
    return choice;
  }));
  if(!matches.length)list.append(element('div',{class:'program-empty'},text('strong','No programs found'),text('span','Try a shorter search term, or use “Choose program file”.')));
  $('#program-count').textContent=`${matches.length} of ${installedPrograms.length} programs`;
}
async function openProgramPicker() {
  const dialog=$('#program-dialog');
  dialog.show();$('#program-results').replaceChildren(text('p','Reading the installed programs …','hint program-loading'));
  try {
    if(!installedPrograms.length)installedPrograms=(await api('programs')).programs||[];
    $('#program-search').value='';renderProgramResults();$('#program-search').focus();
  } catch(error) {dialog.close();showError(error);}
}
function field(label,value,handler,{type='text',placeholder='',values=null,multiline=false}={}) {
  const input=values?element('select'):element(multiline?'textarea':'input',{type,placeholder});
  if(values)options(input,values,value);else input.value=value??'';
  input.addEventListener(values?'change':'input',()=>handler(type==='number'?Number(input.value):input.value));
  return element('label',{},text('span',label),input);
}
/* Empty keeps the host's own limit (5 seconds), so no key is stored. */
function timeoutField(index,action) {
  const row=field('Timeout (seconds)',action.timeout===undefined?'':String(action.timeout),v=>mutate(()=>setTimeoutValue(activeActions()[index],v),false,editKey('action',index,'timeout')),{placeholder:'5'});
  const input=row.querySelector('input');input.type='number';input.min='1';input.max='300';return row;
}
function editAction(index,key,value) {mutate(()=>activeActions()[index][key]=value,false,editKey('action',index,key));}
/* Groups a run of inspector rows under a collapsible heading. Wrapped last-first so the earlier indexes stay valid. */
let inspectorTab='look';  // which group of key settings shows: look, actions or more
function wrapSection(panel,from,to,title,open,cls='') {
  const nodes=[...panel.children].slice(from,to);if(!nodes.length)return;
  const section=element('details',{class:'inspector-section '+cls});section.open=open;
  panel.insertBefore(section,nodes[0]);section.append(text('summary',title),element('div',{class:'section-body'},...nodes));
}
function renderInspector() {
  syncEditList();const controls='input,select,textarea,button,summary';
  recording=null;const panel=$('#inspector'),base=current(),b=appearance(),focusAt=[...panel.querySelectorAll(controls)].indexOf(document.activeElement);panel.replaceChildren();
  panel.append(element('div',{class:'inspector-title'},element('div',{},text('div',`KEY ${String(selected).padStart(2,'0')}`,'section-label'),b?null:text('h2','An empty slot'))));
  const firstField=panel.children.length;
  if(!b){panel.append(element('div',{class:'empty-inspector'},text('strong','What do you want here?'),text('p','Drag an action here from the action list. Or pick one of the shortcuts below.')));
    panel.append(button('▦ Choose installed program',openProgramPicker,'add-action'),button('＋ Add hotkey',()=>addAction('hotkey'),'add-action'),button('▱ Open file or program',()=>addAction('open'),'add-action'),button('▶ Play / pause',()=>addAction('preset:3'),'add-action'));if(clipboard)panel.append(button('Paste copied key',pasteButton,'add-action'));return;}
  const previewLabel=text('span',resolveLabel(b.label)||' ','prop-label');
  const meter=text('small','','label-meter');
  const updateMeter=()=>{const full=expandLabel(appearance()?.label),bytes=new TextEncoder().encode(full).length,variable=/[$][(]/.test(appearance()?.label||'');
    meter.classList.toggle('over',bytes>LABEL_BYTES);
    meter.textContent=bytes>LABEL_BYTES?`Too long for the panel: it shows “${panelLabel(full)}”`:`${bytes} / ${LABEL_BYTES} bytes on the panel${variable?' with the current values':''}`;};
  const nameInput=element('input',{type:'text',placeholder:'Name (leave empty for icon only)','aria-label':'Key name'});nameInput.value=b.label??'';
  nameInput.addEventListener('input',()=>{mutate(()=>appearance().label=nameInput.value,false,editKey('label'));updateMeter();previewLabel.textContent=resolveLabel(nameInput.value)||' ';});
  updateMeter();
  const color=element('input',{type:'color',value:b.color||'#35D07F','aria-label':'Other icon color',title:'Other icon color'});
  color.addEventListener('input',()=>{mutate(()=>setColor(color.value),false,editKey('color'));panel.querySelector('.prop-icon')?.replaceWith(iconVisual(current().icon,color.value,'prop-icon'));});
  const selectedIcon=packIcons.get(b.icon);
  const iconButton=button(`${selectedIcon?.name||iconNames[b.icon]||'Default icon'} · Choose …`,openIcons,'prop-field');
  const upload=element('input',{type:'file',accept:'image/png,image/jpeg,image/gif,image/webp',hidden:'hidden'});upload.onchange=()=>chooseImage(upload.files[0]).catch(showError);
  const sizeField=field('Text size',String(base.title?.size||16),v=>mutate(()=>{base.title??={};base.title.size=Number(v);}),{values:['16','20','24','28']});
  const positionField=field('Position',base.title?.position||'bottom',v=>mutate(()=>{base.title??={};base.title.position=v;}),{values:[['bottom','Bottom'],['top','Top'],['middle','Middle'],['hidden','Hide text']]});
  const boldButton=button(base.title?.bold?'Bold ✓':'Bold',()=>mutate(()=>{base.title??={};base.title.bold=!base.title.bold;}),'outline');
  const pinButton=button(config.profiles[profile].pinned?.includes(base)?'◆ Unpin':'◇ Pin',togglePin,'outline');
  const first=activeActions()?.[0],widget=(base.span||1)>1&&base.live;
  const toActions=()=>{inspectorTab='actions';renderInspector();};
  const row=(name,...nodes)=>element('div',{class:'prop-row'},text('span',name,'prop-name'),element('div',{class:'prop-value'},...nodes));
  const titleRow=row('Title',nameInput,meter);titleRow.classList.add('prop-row-title');
  const textRow=row('Text',sizeField,positionField,boldButton,pinButton);textRow.classList.add('prop-row-text');
  const swatches=element('div',{class:'color-swatches',role:'group','aria-label':'Icon color'},...ICON_COLORS.map(([value,name])=>{
    const on=(b.color||'#35D07F').toUpperCase()===value,swatch=button('',()=>mutate(()=>setColor(value)),'color-swatch'+(on?' on':''),name);
    swatch.style.setProperty('--swatch',value);swatch.setAttribute('aria-label',name);swatch.setAttribute('aria-pressed',String(on));return swatch;}),color);
  const head=element('div',{class:'prop-head'},text('b',widget?'Widget':first?kindName(first.type):'No action yet'),
    button('Test',()=>testButton().catch(showError),'outline prop-test','What this key does, and Run now'));
  if(widget)previewLabel.textContent=widgetText(base).label;
  // a widget draws its own text, so its title, icon and text rows would do nothing
  panel.append(element('div',{class:'prop-card'},head,element('div',{class:'prop-preview'},iconVisual(b.icon,b.color,'prop-icon'),previewLabel),
    element('div',{class:'prop-rows'},...(widget?[]:[titleRow,row('Icon',iconButton,button('Image …',()=>upload.click(),'outline'),upload),row('Icon color',swatches)]),
      actionRow(first,toActions,row),...(widget?[]:[textRow]),...(wideRows(base,row)),renderStyle(row))));
  const confirm=element('label',{class:'check-option'},element('input',{type:'checkbox'}),element('span',{},text('strong','Hold to confirm'),text('small','The panel runs the key only after a 0.6 s hold, so a brush does nothing.')));
  const confirmBox=confirm.querySelector('input');confirmBox.checked=base.confirm===true;
  confirmBox.disabled=!base.confirm&&!!(base.hold_actions?.length||base.double_actions?.length);  /* the host refuses the mix */
  if(confirmBox.disabled)confirm.title='Remove the Held and Double-press steps first.';
  confirmBox.onchange=()=>mutate(()=>{if(confirmBox.checked)base.confirm=true;else delete base.confirm;});
  const typeStart=panel.children.length;
  panel.append(field('Key type',base.states?'Toggle key':'Normal key',value=>mutate(()=>{if(value==='Toggle key'){const steps=(base.actions||[]).filter(a=>a.type!==BETA_STEP);  /* never in a toggle state, as in the beta */base.states=[{label:base.label,icon:base.icon,color:base.color,actions:clone(steps)},{label:base.label+' · on',icon:base.icon,color:'#FFA868',actions:clone(steps)}];base.actions=[];}else if(base.states){const first=base.states[0];for(const key of ['label','icon','color'])if(first[key]!==undefined)base[key]=first[key];base.actions=clone(first.actions||[]);delete base.states;delete base.bind;toast('State 2 was removed.',true);}  /* the host refuses a bind without two states */editState=0;}),{values:['Normal key','Toggle key']}));
  if(base.states){panel.append(field('Edit state',String(editState+1),value=>{editState=Number(value)-1;renderGrid();renderInspector();},{values:base.states.map((_,i)=>String(i+1))}),text('p','A press runs this state and then shows the next one. This is local key state, not confirmed app status.','hint'));}
  const bindStart=panel.children.length;
  renderGauge(panel,base);
  renderBind(panel,base);
  renderStatusColor(panel,base);
  const actionsStart=panel.children.length;
  panel.append(renderTriggers(base));
  panel.append(text('div',(activeActions()?.length>1?'MULTI-ACTION · ':'ACTIONS · ')+(activeActions()?.length||0)+(activeActions()?.length===1?' STEP':' STEPS'),'section-label'));
  (activeActions()||[]).forEach((action,index)=>panel.append(renderStep(action,index,activeActions().length)));
  // a step goes on this key (and this trigger) directly: a click in the library makes a new key instead
  const addSelect=element('select',{'aria-label':'Add a step to this key'});addSelect.append(element('option',{value:'',text:'＋ Step …'}));for(const [key,k] of Object.entries(kinds))addSelect.append(element('option',{value:key,text:k.name}));
  addSelect.addEventListener('change',()=>{const item=addSelect.value&&actionTemplate(addSelect.value);let unconfirmed=false;if(item){mutate(()=>{if(editList==='actions')base.actions??=[];else base[editList]??=[];unconfirmed=dropConfirm(base);activeActions().push(...clone(item.actions));});if(unconfirmed)toast(CONFIRM_DROPPED,true);}});
  panel.append(addSelect,confirm);
  wrapSection(panel,actionsStart,panel.children.length,'Actions',false,'handling');
  wrapSection(panel,bindStart,actionsStart,'Live value and binding',false,'extras');
  wrapSection(panel,typeStart,bindStart,'Key type',false,'kind');
  // Tabs: one group of settings at a time instead of a stack of folded sections.
  const steps=activeActions()?.length||0,others=otherTriggerRows(base,row);
  const groups={look:[panel.querySelector('.prop-card')],actions:[...panel.querySelectorAll(':scope>.kind,:scope>.handling')],more:[...panel.querySelectorAll(':scope>.extras')]};
  if(others.length)panel.querySelector('.handling .section-body')?.prepend(element('div',{class:'other-triggers'},...others));
  const tabs=element('div',{class:'inspector-tabs',role:'tablist','aria-label':'Key settings'},...[['look','Look'],['actions',steps?`Actions · ${steps}`:'Actions'],['more','Live']].map(([id,name])=>{
    const tab=button(name,()=>{inspectorTab=id;renderInspector();},'inspector-tab'+(inspectorTab===id?' on':''));tab.setAttribute('role','tab');tab.setAttribute('aria-selected',String(inspectorTab===id));return tab;}));
  panel.insertBefore(tabs,panel.children[firstField]);rovingTabs('#inspector .inspector-tabs');
  for(const [id,nodes] of Object.entries(groups))for(const node of nodes){if(!node)continue;node.hidden=id!==inspectorTab;if(node.classList.contains('inspector-section')){node.open=true;node.classList.add('tabbed');}}
  // what applies to the whole key sits under the tabs, so it shows on every tab
  panel.append(element('div',{class:'inspector-footer'},element('div',{class:'inspector-tools'},button('Test',()=>testButton().catch(showError),'outline'),button('Copy',copyButton,'outline'),button('Paste',pasteButton,'outline'),button('Clear',clearButton,'quiet danger','Clear this key')),
    field('Move to slot',String(selected),value=>moveSlot(selected,Number(value)),{values:Array.from({length:18},(_,i)=>String(i+1))}),
    text('p','Changes are saved automatically. Nothing runs in the editor. Keys run only when you press them on the panel, or with Test and then Run now.','hint')));
  if(focusAt>=0)panel.querySelectorAll(controls)[focusAt]?.focus();
}
const ICON_COLORS=[['#35D07F','Green'],['#4DD0E1','Cyan'],['#64B5F6','Blue'],['#B388FF','Purple'],['#FF80AB','Pink'],['#FF5252','Red'],['#FFB74D','Orange'],['#E8F4EF','White']];
/* The Look tab's Action row: the field a key needs most (Record for a hotkey, Choose program for open), else a summary that opens the steps. */
function actionRow(first,toActions,row) {
  const all=activeActions()||[],k=first&&kinds[first.type];
  if(all.length!==1||!['hotkey','open'].includes(first.type))return row('Action',button(first?stepSummary(all):'No action yet · Add a step',toActions,'prop-field'));
  const main=field(k.label,first[k.field],value=>editAction(0,k.field,value),{placeholder:k.placeholder});
  const input=main.querySelector('input');main.querySelector('span').remove();input.setAttribute('aria-label',k.label);
  const extra=first.type==='hotkey'?button('⌨ Record',()=>startRecording(0,input,extra),'outline record')
    :button('Choose program …',async()=>{try{const result=await api('command/pick',{kind:'program'});if(result.target)applyProgramDetails(result,0);}catch(error){showError(error);}},'outline');
  return row('Action',main,extra,button('Steps …',toActions,'text-button','Show all steps of this key'));
}
/* The same corner marks as the panel: a ring for a long press, two dots for a double press (150 px key, positions in %). */
function gestureMarks(base) {
  const marks=[];let right=150-11;
  const add=(size,ring)=>{marks.push(element('span',{class:'gesture-mark'+(ring?' ring':''),'aria-hidden':'true',style:`width:${size/1.5}%;height:${size/1.5}%;left:${(right-size)/1.5}%;top:${10/1.5}%`}));right-=size+6;};
  if(base?.double_actions?.length){add(7);add(7);}
  if(base?.hold_actions?.length)add(13,true);
  return marks;
}
function renderTriggers(base) {
  const tabs=element('div',{class:'option-buttons',role:'group','aria-label':'When the actions run'});
  for(const [key,name] of TRIGGERS){const count=(key==='actions'?activeActionsOf(base):base[key]||[]).length;
    const tab=button(count?`${name} (${count})`:name,()=>{editList=key;renderInspector();},'outline'+(editList===key?' active':''));tab.setAttribute('aria-pressed',editList===key);tabs.append(tab);}
  const hints={actions:'Runs when you tap the key.',hold_actions:'Runs when you hold the key for about half a second instead of the normal actions.',double_actions:'Runs when you tap twice quickly. A key with a double-press waits a moment before its normal actions run.'};
  return element('div',{class:'triggers'},tabs,text('p',hints[editList],'hint'));
}
/* A timer name typed in a prompt: null when cancelled or not a valid name (the reason is shown). */
async function askTimerName(title,label,value) {
  const name=((await promptDialog(title,label,value))||'').trim();if(!name)return null;
  if(/^[A-Za-z0-9_.-]{1,64}$/.test(name))return name;toast('Use letters, digits, dots, dashes or underscores.');return null;
}
function activeActionsOf(base) {return base.states?base.states[Math.min(editState,base.states.length-1)].actions||[]:base.actions||[];}
function renderBind(panel,base) {
  if(!base.states)return;
  const choices=[['','Off · a press cycles the states'],['mic_muted','Microphone muted'],['speaker_muted','Speakers muted'],['media_playing','Media playing'],['media_shuffle','Shuffle on'],['media_repeat','Repeat on'],['remote_playing','Remote device playing'],['__timer','A timer is running …']];
  if(base.bind?.startsWith('timer-running:'))choices.splice(-1,0,[base.bind,`Timer “${base.bind.slice(14)}” is running`]);
  panel.append(field('Follow PC state',base.bind||'',value=>{
    if(value==='__timer')return askTimerName('Follow a timer','Name of the timer to follow','').then(name=>{if(name&&current()===base)mutate(()=>{base.bind=`timer-running:${name}`;});else renderInspector();});
    mutate(()=>{if(value)base.bind=value;else delete base.bind;});},{values:choices}));
  if(base.bind)panel.append(text('p','State 1 shows while the condition is off, state 2 while it is on.','hint'));
}
function renderGauge(panel,base) {
  const gauge=base.gauge,choices=[['','Off · show the icon'],...Object.entries(gaugeSensors).map(([key,[name]])=>[key,name])];
  if(gauge&&!gaugeSensors[gauge.key])choices.push([gauge.key,gauge.key]);
  panel.append(field('Live gauge',gauge?.key||'',key=>mutate(()=>{if(key)base.gauge={key,...clone(gaugeSensors[key]?.[1]||{max:100})};else delete base.gauge;}),{values:choices}));
  if(!gauge)return;
  const number=(label,name,optional)=>{
    const input=element('input',{type:'number',step:'any',value:gauge[name]??'',placeholder:optional?'Off':'','aria-label':label});
    input.addEventListener('change',()=>{
      const raw=input.value.trim(),value=Number(raw);
      if(raw===''&&optional)return mutate(()=>delete base.gauge[name],false);
      if(raw===''||!Number.isFinite(value)||name==='max'&&value<=0){input.value=gauge[name]??'';return toast(name==='max'?'Full at needs a value above 0.':'Enter a number, or leave it empty to turn it off.');}
      mutate(()=>base.gauge[name]=value,false);
    });
    return element('label',{},text('span',label),input);
  };
  panel.append(element('div',{class:'gauge-controls'},number('Full at','max'),number('Amber from','warn',true),number('Red from','critical',true)));
  if((gauge.fmt||'int')==='int'){
    const unit=field('Unit after the value',gauge.unit||'',value=>mutate(()=>{if(value)base.gauge.unit=value;else delete base.gauge.unit;},false,editKey('gauge-unit')),{placeholder:'%, C or W'});
    unit.querySelector('input').maxLength=3;panel.append(unit);
  }
  panel.append(text('p','The host fills in the value. The panel shows it in the gauge color, amber and red at the thresholds; without a sensor it shows --.','hint'));
}
/* The installed plugins for the Plugin field of a plugin step: asked for once, and refreshed when the Plugins dialog lists them. */
let pluginChoiceList=null;
function setPluginChoices(plugins) {pluginChoiceList=plugins.map(p=>[p.id,p.enabled?p.name:`${p.name} (off)`]);}
function pluginChoices(value) {
  if(!pluginChoiceList){pluginChoiceList=[];api('command/plugins',{}).then(({plugins})=>{setPluginChoices(plugins);if(plugins.length)renderInspector();}).catch(()=>{});}
  if(!pluginChoiceList.length)return null;  // none installed, or not known yet: a text field
  return [['','Choose a plugin'],...pluginChoiceList,...(value&&!pluginChoiceList.some(([id])=>id===value)?[[value,value]]:[])];
}
function renderPluginStep(step,action,index) {
  const args=element('textarea',{placeholder:'{"name": "Gaming"}','aria-label':'Arguments (JSON, optional)'});
  args.value=action.args===undefined?'':JSON.stringify(action.args);
  args.addEventListener('change',()=>{
    let value;try{value=args.value.trim()?JSON.parse(args.value):{};}catch{value=undefined;}
    const problem=value===undefined?'write the arguments as JSON, for example {"name": "Gaming"}':pluginArgsProblem(value);
    args.setAttribute('aria-invalid',String(!!problem));
    if(problem)return toast(problem[0].toUpperCase()+problem.slice(1)+'.');
    mutate(()=>activeActions()[index].args=value,false,editKey('action',index,'args'));
  });
  step.append(field('Command',action.command,v=>editAction(index,'command',v.trim()),{placeholder:'for example record'}),
    element('label',{},text('span','Arguments (JSON, optional)'),args),
    text('p','Turn the plugin on in More → Plugins first. Its commands and their arguments are listed at the top of its main.py file.','hint'));
}
const windowOps=[['minimize','Minimize'],['maximize','Maximize'],['restore','Restore'],['close','Close'],['topmost','Always on top (on/off)'],['next_monitor','Move to the next monitor'],['focus','Bring a program to the front']];
function renderStep(action,index,count) {
  const k=kinds[action.type]||kinds.hotkey;
  const step=element('section',{class:'step','aria-label':`Step ${index+1}: ${kindName(action.type)}`,draggable:'false','data-step':index});
  step.addEventListener('dragstart',event=>{if(['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName))return event.preventDefault();event.dataTransfer.setData('application/x-deck-step',String(index));event.stopPropagation();});
  step.addEventListener('dragover',event=>{if(Array.from(event.dataTransfer.types).includes('application/x-deck-step'))event.preventDefault();});
  step.addEventListener('drop',event=>{const value=event.dataTransfer.getData('application/x-deck-step');if(value==='')return;event.preventDefault();const source=Number(value);mutate(()=>{const actions=activeActions();actions.splice(index,0,actions.splice(source,1)[0]);});});
  const move=delta=>{if(index+delta<0||index+delta>=count)return;mutate(()=>{const a=activeActions();[a[index],a[index+delta]]=[a[index+delta],a[index]];});};
  const up=button('↑',()=>move(-1),'quiet','Move step up'),down=button('↓',()=>move(1),'quiet','Move step down');up.setAttribute('aria-label','Move step up');down.setAttribute('aria-label','Move step down');up.disabled=index===0;down.disabled=index===count-1;
  // The title is the step type: a wrong pick changes in place and keeps the step's position.
  const type=element('select',{class:'step-type','aria-label':`Step ${index+1} action type`});options(type,Object.entries(kinds).map(([key,item])=>[key,item.name]),action.type);
  type.addEventListener('change',()=>{const fresh=actionTemplate(type.value)?.actions[0];if(fresh)mutate(()=>{activeActions()[index]=fresh;});});
  const remove=button('×',()=>mutate(()=>{activeActions().splice(index,1);if(editList!=='actions'&&!current()[editList].length)delete current()[editList];}),'quiet danger','Remove step');remove.setAttribute('aria-label','Remove step');
  step.append(element('div',{class:'step-header'},element('strong',{},`${index+1}. `,action.type===BETA_STEP?kindName(BETA_STEP):type),up,down,remove));
  let values=action.type==='screen'?[['clock','The clock'],['keys','The keys'],['toggle','Switch between them']]:action.type==='mouse'?[['left','Left click'],['right','Right click'],['middle','Middle click'],['double','Double click'],['scroll','Scroll'],['move','Move the pointer by'],['moveto','Move the pointer to']]:action.type==='window'?windowOps:action.type==='media'?[['shuffle','Shuffle on / off'],['repeat','Repeat: off, all, one']]:action.type==='remote_media'?[['playpause','Play / pause'],['play','Play'],['pause','Pause'],['next','Next track'],['previous','Previous track'],['stop','Stop'],['volumeup','Volume up'],['volumedown','Volume down']]:['page','folder'].includes(action.type)?Object.keys(config.profiles[profile].pages):action.type==='profile'?Object.keys(config.profiles):action.type==='plugin'?pluginChoices(action.plugin):null;
  if(action.type===BETA_STEP){step.append(text('p',`From the Wi-Fi beta: ${action.action||''}${action.entity_id?' on '+action.entity_id:''}. It is kept as it is, and this version skips it when the key runs.`,'hint'));return step;}
  if(action.type==='back'){step.append(text('p','Goes back one level in the folder stack.','hint'));return step;}
  if(action.type==='home'){step.append(text('p','Opens the first page of the default profile and keeps it selected until you switch the active program.','hint'));return step;}
  if(action.type==='panel_lock'){step.append(field('Mode',action.mode||'toggle',v=>editAction(index,'mode',v),{values:[['toggle','Lock / unlock'],['on','Lock'],['off','Unlock']]}),text('p','A locked panel ignores taps until you hold the lock badge on the rail for two seconds.','hint'));return step;}
  if(action.type==='profile_lock'){step.append(text('p','Locks the current profile when pressed. Press again to follow the active program. Pin this key to make it available on every page in this profile.','hint'));return step;}
  const parameter=field(k.label,action[k.field],action.type==='profile'?value=>mutate(()=>switchProfileStep(activeActions()[index],value),true,editKey('action',index,'profile')):value=>editAction(index,k.field,value),{type:['delay','press','state'].includes(action.type)?'number':'text',placeholder:k.placeholder,values,multiline:['text','shell','clipboard'].includes(action.type)});
  if(action.type==='open') {
    const input=parameter.querySelector('input');input.setAttribute('data-path',index);parameter.append(button('Choose program …',async()=>{try{const result=await api('command/pick',{kind:'program'});if(result.target){applyProgramDetails(result,index);}}catch(error){showError(error);}},'text-button'));
  }
  if(action.type==='script') {
    const input=parameter.querySelector('input');
    parameter.append(button('Choose file …',async()=>{try{const result=await api('command/pick',{kind:'script'});if(result.path){editAction(index,'path',result.path);input.value=result.path;}}catch(error){showError(error);}},'text-button'),
      button('Edit',async()=>{try{toast((await api('command/edit-script',{path:input.value})).message);}catch(error){showError(error);}},'text-button'));
  }
  step.append(parameter);
  if(action.type==='remote_media'&&['volumeup','volumedown'].includes(action.op))step.append(field('Step (1–50)',String(action.step??5),v=>editAction(index,'step',Math.max(1,Math.min(50,Math.round(Number(v))||5))),{type:'number'}));
  if(action.type==='remote_media')step.append(field('Device',action.device||'first',v=>editAction(index,'device',v),{values:remoteDeviceChoices(action.device)}),
    text('p','Controls the media player of a device paired with KDE Connect, such as a phone. Needs KDE Connect on this PC.','hint'));
  if(action.type==='profile')step.append(field('Page',action.page||'',v=>mutate(()=>{const a=activeActions()[index];if(v)a.page=v;else delete a.page;},true,editKey('action',index,'page')),{values:[['','First page'],...Object.keys(config.profiles[action.profile]?.pages||{}).map(name=>[name,name])]}));
  if(action.type==='shell')step.append(timeoutField(index,action));
  if(action.type==='script')step.append(field('Timeout (seconds)',String(action.timeout??30),v=>editAction(index,'timeout',Math.max(1,Math.min(300,Math.round(Number(v))||30))),{type:'number'}),
    text('p','Runs without a window in the script’s own folder. Python, PowerShell, cmd, AutoHotkey and Node.js must be installed for their file types.','hint'));
  if(action.type==='audio') {
    const op=action.op||'toggle';
    step.append(field('Operation',op,v=>mutate(()=>{const a=activeActions()[index];a.op=v;if(v==='volume'&&a.value===undefined)a.value=50;}),{values:[['toggle','Mute / unmute'],['mute','Mute'],['unmute','Unmute'],['volume','Set volume'],['up','Volume up'],['down','Volume down']]}));
    if(op==='volume')step.append(field('Volume (0–100)',String(action.value??50),v=>editAction(index,'value',Math.max(0,Math.min(100,Math.round(Number(v))||0))),{type:'number'}));
    if(op==='up'||op==='down')step.append(field('Step (1–50)',String(action.step??5),v=>editAction(index,'step',Math.max(1,Math.min(50,Math.round(Number(v))||5))),{type:'number'}));
    step.append(text('p','Device: mic, speaker, or app:NAME.exe to control one program’s own sound (for example app:spotify.exe; it must be playing).','hint'));
  }
  if(action.type==='open') {
    const focus=element('label',{class:'check-option'},element('input',{type:'checkbox'}),element('span',{},text('strong','Focus open window'),text('small','Starts the program only when it is not already running.')));
    const checkbox=focus.querySelector('input');checkbox.checked=!!action.reuse;checkbox.onchange=()=>mutate(()=>activeActions()[index].reuse=checkbox.checked);step.append(focus);
    if(action.reuse)step.append(field('Process name',action.process||'',value=>editAction(index,'process',value),{placeholder:'for example chrome.exe'}));
  }
  if(action.type==='hotkey') {const record=button('⌨ Record hotkey',()=>startRecording(index,parameter.querySelector('input'),record),'outline record');step.append(record);}
  if(['page','folder'].includes(action.type))step.append(button('＋ Create new subpage',()=>newPage(true,index),'text-button'));
  if(action.type==='http'){step.append(field('Method',action.method||'GET',v=>editAction(index,'method',v),{values:['GET','POST','PUT','PATCH','DELETE']}),field('Body (optional)',action.body||'',v=>editAction(index,'body',v),{multiline:true}),
    field('Headers',headersText(action.headers),v=>mutate(()=>setHeaders(activeActions()[index],v),false,editKey('action',index,'headers')),{multiline:true,placeholder:'Authorization: Bearer $(env:TOKEN)'}),timeoutField(index,action),
    text('p','Write one header per line as Name: value. Use $(env:NAME) for a token or a secret address: it is read from this PC’s environment when the key runs.','hint'));}
  if(action.type==='text')step.append(field('Typing speed: milliseconds per character (0 = instant)',String(action.delay_ms??0),v=>editAction(index,'delay_ms',Math.max(0,Math.min(500,Math.round(Number(v))||0))),{type:'number'}));
  if(action.type==='set')step.append(field('Value',action.value||'',v=>editAction(index,'value',v)));
  if(action.type==='state') {
    const shown=action.state===undefined||action.state==='next'?'next':String(action.state+1);
    step.append(field('State to set',shown,v=>editAction(index,'state',v==='next'?'next':Number(v)-1),{values:['next',...Array.from({length:8},(_,i)=>String(i+1))]}),
      text('p','Sets the toggle state of another key. Choose next to cycle, or a state number to match reality.','hint'));
  }
  if(action.type==='mouse') {
    if(action.op==='scroll')step.append(field('Notches (positive = up)',String(action.amount??3),v=>editAction(index,'amount',Math.max(-50,Math.min(50,Math.round(Number(v))||0))),{type:'number'}));
    if(action.op==='move'||action.op==='moveto')step.append(field(action.op==='move'?'Pixels right (negative = left)':'Screen X',String(action.x??0),v=>editAction(index,'x',Math.round(Number(v))||0),{type:'number'}),field(action.op==='move'?'Pixels down (negative = up)':'Screen Y',String(action.y??0),v=>editAction(index,'y',Math.round(Number(v))||0),{type:'number'}));
    step.append(text('p','The pointer acts where it is now, except Move the pointer to, which uses screen pixels.','hint'));
  }
  if(action.type==='clipboard') {
    const paste=element('label',{class:'check-option'},element('input',{type:'checkbox'}),element('span',{},text('strong','Paste it too'),text('small','Presses Ctrl+V after copying.')));
    const checkbox=paste.querySelector('input');checkbox.checked=!!action.paste;checkbox.onchange=()=>mutate(()=>activeActions()[index].paste=checkbox.checked);step.append(paste);
  }
  if(action.type==='window')step.append(field('Process name (empty = the window in front)',action.process||'',v=>editAction(index,'process',v),{placeholder:'for example notepad.exe'}));
  if(action.type==='toggle') {
    const values=action.values||['on','off'],setValue=(i,v)=>mutate(()=>{const a=activeActions()[index];a.values=[...(a.values||['on','off'])];a.values[i]=v;});
    step.append(field('First value',values[0],v=>setValue(0,v)),field('Second value',values[1],v=>setValue(1,v)),
      text('p','Each press switches $(var:NAME) between the two values. For a key whose look and steps alternate, give the key states instead.','hint'));
  }
  if(action.type==='counter')renderCounterStep(step,action,index);
  if(action.type==='timer')renderTimerStep(step,action,index);
  if(action.type==='plugin')renderPluginStep(step,action,index);
  return step;
}
function optionalNumber(label,value,onChange) {
  const input=element('input',{type:'number',step:'1',value:value??'',placeholder:'Off','aria-label':label});
  input.addEventListener('change',()=>onChange(input.value.trim()===''?null:Math.round(Number(input.value))));
  return element('label',{},text('span',label),input);
}
function setOptional(index,key,value) {mutate(()=>{const action=activeActions()[index];if(value===null||Number.isNaN(value))delete action[key];else action[key]=value;},false,editKey('action',index,key));}
function renderCounterStep(step,action,index) {
  const op=action.op||'inc';
  step.append(field('Operation',op,v=>mutate(()=>{activeActions()[index].op=v;}),{values:[['inc','Add'],['dec','Subtract'],['set','Set to a value'],['reset','Reset']]}));
  if(op==='inc'||op==='dec')step.append(field('Step',String(action.step??1),v=>editAction(index,'step',Math.max(1,Math.round(Number(v))||1)),{type:'number'}));
  else step.append(field('Value',String(action.value??0),v=>editAction(index,'value',Math.round(Number(v))||0),{type:'number'}));
  step.append(optionalNumber('Lowest value (optional)',action.min,v=>setOptional(index,'min',v)),optionalNumber('Highest value (optional)',action.max,v=>setOptional(index,'max',v)));
  const wrap=element('label',{class:'check-option'},element('input',{type:'checkbox'}),element('span',{},text('strong','Wrap around'),text('small','Past the highest value it continues at the lowest (needs both limits).')));
  const box=wrap.querySelector('input');box.checked=!!action.wrap;box.onchange=()=>mutate(()=>{activeActions()[index].wrap=box.checked;},false);step.append(wrap);
  step.append(text('p',`Show it in a key name with $(counter:${action.name||'name'}). It is saved, so it survives restarts. To reset on a long press, add a Counter step set to Reset under Held.`,'hint'));
}
function clockToSeconds(value) {
  const parts=String(value).trim().split(':').map(Number);if(!parts.length||parts.length>3||parts.some(n=>!Number.isFinite(n)||n<0))return null;
  return parts.reduce((total,n)=>total*60+n,0)||null;
}
function secondsToClock(seconds) {const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60,two=n=>String(n).padStart(2,'0');return h?`${h}:${two(m)}:${two(s)}`:`${two(m)}:${two(s)}`;}
function renderTimerStep(step,action,index) {
  step.append(field('Operation',action.op||'toggle',v=>mutate(()=>{activeActions()[index].op=v;}),{values:[['toggle','Start, pause and resume'],['start','Start again from the beginning'],['pause','Pause'],['resume','Resume'],['stop','Stop and reset']]}));
  const length=field('Length (mm:ss or h:mm:ss)',secondsToClock(action.seconds||300),v=>{const seconds=clockToSeconds(v);if(seconds&&seconds<=604800)editAction(index,'seconds',seconds);},{placeholder:'05:00'}),lengthBox=length.querySelector('input');
  lengthBox.addEventListener('change',()=>{const seconds=clockToSeconds(lengthBox.value),bad=!seconds||seconds>604800;lengthBox.setAttribute('aria-invalid',String(bad));if(bad)toast('Write the length as mm:ss or h:mm:ss, more than 0 and at most a week.');});  // checked once the field is left, not on every key
  step.append(length);
  step.append(field('Message when finished (optional)',action.notify||'',v=>editAction(index,'notify',v),{placeholder:'for example Tea is ready'}));
  const sound=element('label',{class:'check-option'},element('input',{type:'checkbox'}),element('span',{},text('strong','Play a sound when finished')));
  const box=sound.querySelector('input');box.checked=!!action.sound;box.onchange=()=>mutate(()=>{activeActions()[index].sound=box.checked;},false);step.append(sound);
  const pressed=action.actions?.find(a=>a.type==='press')?.id;
  step.append(optionalNumber('When finished, press key (optional, 1-18)',pressed,v=>mutate(()=>{const target=activeActions()[index];if(v>=1&&v<=18)target.actions=[{type:'press',id:v}];else delete target.actions;},false)));
  step.append(button('◔ Show the countdown ring on this key',()=>mutate(()=>{const base=current();base.gauge={key:`timer:${action.name||'timer'}`,max:action.seconds||300,fmt:'clock'};}),'outline'),
    text('p',`Show the time in a key name with $(timer:${action.name||'name'}) or as a ring on a wide key (Shows). The timer keeps running while Tessera is closed.`,'hint'));
}
function copyButton() {if(!current())return;clipboard=clone(current());toast('The key was copied. Choose a slot and press Ctrl+V.');}
function pasteButton() {if(!clipboard)return toast('Copy a key first.');const old=current(),copy={...clone(clipboard),id:selected};let note='';if((copy.span||1)>1&&(!spanFits(selected,copy.span,[old])||(old&&isPinned(old)&&!freeOnAllPages(selected,copy.span,[old])))){delete copy.span;delete copy.live;note=' The wide key did not fit here and was pasted as a normal key.';}mutate(()=>{const list=owner(),at=list.findIndex(b=>b.id===selected);if(at>=0)list.splice(at,1);list.push(copy);editState=0;});
  if(old)toast(`Replaced key ${selected}.${note}`,true);else if(note)toast(note.trim());}
function dialog(title,fields,onSave,saveLabel='Save') {
  const d=$('#form-dialog');$('#dialog-title').textContent=title;$('#dialog-error').textContent='';$('#dialog-submit').textContent=saveLabel;
  $('#dialog-fields').replaceChildren(...fields.map(f=>{const label=element('label',{class:'form-field'},text('span',f.label));const input=f.options?element('select',{name:f.name}):element(f.multiline?'textarea':'input',{name:f.name,type:f.type||'text',required:f.required?'required':undefined,placeholder:f.placeholder,maxlength:f.maxLength});if(f.options)options(input,f.options,f.value||f.options[0][0]);else if(f.type==='checkbox')input.checked=!!f.value;else input.value=f.value||'';label.append(input);if(f.note)label.append(text('small',f.note,'hint'));return label;}));
  d.querySelector('form').onsubmit=event=>{event.preventDefault();const form=new FormData(event.target);const values={};for(const f of fields)values[f.name]=f.type==='checkbox'?form.has(f.name):form.get(f.name);try{onSave(values);d.close();}catch(error){$('#dialog-error').textContent=error.message;}};
  d.showModal();setTimeout(()=>d.querySelector('input,textarea')?.focus(),30);
}
function openTemplates() {
  if(!actionCatalog.templates.length)return toast('No templates are available.');
  const choices=actionCatalog.templates.map((template,index)=>[String(index),`${template.name} · ${template.description}`]);
  dialog('Profile from a template',[{name:'template',label:'Choose template',options:choices,value:'0',note:'The template is added as a new profile. Your existing profiles are kept.'}],values=>{
    const template=actionCatalog.templates[Number(values.template)];if(!template)throw new Error('Choose a valid template.');
    let name=template.name,suffix=2;while(config.profiles[name])name=`${template.name} ${suffix++}`;
    mutate(()=>{config.profiles[name]=clone(template.profile);profile=name;page=Object.keys(config.profiles[name].pages)[0];selected=1;editState=0;});renderAll();toast(`Profile “${name}” was added.`);
  },'Add profile');
}
/* link: the step at `index` becomes a folder to the new page, which gets a Back key; either way the editor opens the new page. */
function newPage(link=false,index=0,suggested='',onCancel=null) {let made=false;dialog(link?'Create a subpage':'New page',[{name:'name',label:'Page name',required:true,value:suggested,maxLength:100}],values=>{
  const name=values.name.trim();if(!name||config.profiles[profile].pages[name])throw new Error('Choose a new page name.');
  made=true;mutate(()=>{config.profiles[profile].pages[name]=[];if(link){activeActions()[index].page=name;activeActions()[index].type='folder';
    const view=appearance();if(!view.label?.trim()||['Folder','Go to page',kinds.folder.name,kinds.page.name].includes(view.label))view.label=name;  // a default name becomes the page name
    config.profiles[profile].pages[name].push({id:17,label:'Back',icon:'home',color:'#A3B2BC',actions:[{type:'back'}]});}
    showPage(profile,name);},false);renderAll();
  if(link)toast(`Subpage “${name}” created. Back is on slot 17.`);
});if(onCancel)$('#form-dialog').addEventListener('close',()=>{if(!made)onCancel();},{once:true});setTimeout(()=>$('#dialog-fields input')?.select(),40);}
function renameProfile(old,name) {
  if(name===old)return;
  if(!name||config.profiles[name])throw new Error('Choose a new profile name.');
  const entries=Object.entries(config.profiles);config.profiles=Object.fromEntries(entries.map(([key,value])=>[key===old?name:key,value]));
  if(config.default_profile===old)config.default_profile=name;
  for(const item of [...Object.values(config.profiles).map(profileButtons),railSteps()])rewriteActions(item,a=>a.type==='profile'&&a.profile===old?{...a,profile:name}:a);
  for(const t of config.triggers||[])for(const a of t.actions||[])if(a.type==='profile'&&a.profile===old)a.profile=name;
  for(const s of config.panel?.shortcuts||[])if(s.profile===old)s.profile=name;
}
async function profileSettings() {
  let running=[];try{running=(await api('processes')).names||[];}catch(error){}
  const processChoices=[['','— Choose a running program —'],...running.map(name=>[name,name])];
  dialog('Profile settings',[
  {name:'name',label:'Profile name',value:profile,required:true,maxLength:100},
  {name:'program',label:'Add a running program',options:processChoices,value:'',note:'Choose the program that activates the profile. To keep the panel on one profile, give a key a Lock profile step. New setups have it on Home: hold Home to lock, and hold it again to unlock.'},
  {name:'match',label:'Automatic profile switching rules',value:(config.profiles[profile].match||[]).join(', '),note:(config.profiles[profile].match||[]).length?'This profile shows '+(config.profiles[profile].match||[]).map(describeRule).join(', or ')+'. Separate rules with commas; use process:claude.exe for a terminal process or title:codex for a window title.':'No rules yet: this profile is only used when you choose it. Separate rules with commas; use process:claude.exe for a terminal process or title:codex for a window title.'},
  {name:'default',label:'Use as default profile',type:'checkbox',value:profile===config.default_profile}],values=>{
    const name=values.name.trim();if(!name||(name!==profile&&config.profiles[name]))throw new Error('The profile name is already in use.');
    mutate(()=>{renameProfile(profile,name);profile=name;const rules=values.match.split(',').map(s=>s.trim()).filter(Boolean);if(values.program&&!rules.includes(values.program))rules.push(values.program);config.profiles[profile].match=rules;if(values.default)config.default_profile=profile;});renderAll();
  });
}
/* Profile → Delete this profile: no confirm, the toast offers Undo. */
function deleteProfile() {
  if(Object.keys(config.profiles).length===1)return toast('Keep at least one profile.');
  const old=profile,keys=profileButtons(config.profiles[old]).length;
  const lost=keysWith(a=>a.type==='profile'&&a.profile===old,true).filter(place=>!place.startsWith(old+' '));
  mutate(()=>{delete config.profiles[old];profile=Object.keys(config.profiles)[0];page=Object.keys(config.profiles[profile].pages)[0];if(config.default_profile===old)config.default_profile=profile;
    for(const item of [...Object.values(config.profiles).map(profileButtons),railSteps()])rewriteActions(item,a=>a.type==='profile'&&a.profile===old?null:a);
    for(const t of config.triggers||[])t.actions=(t.actions||[]).filter(a=>!(a.type==='profile'&&a.profile===old));
    // Rail steps and triggers are checked against every profile's pages: drop the ones that led only to pages of this profile.
    const kept=new Set(Object.values(config.profiles).flatMap(p=>Object.keys(p.pages)));
    const lostPage=a=>['page','folder'].includes(a.type)&&!kept.has(a.page)?null:a;
    rewriteActions(railSteps(),lostPage);
    for(const t of config.triggers||[])t.actions=(t.actions||[]).flatMap(a=>{const changed=lostPage(a);return changed?[changed]:[];});
    if(config.panel?.shortcuts)config.panel.shortcuts=config.panel.shortcuts.filter(s=>s.profile!==old);dropEmptyShortcuts();});renderAll();toast(`Profile “${old}” was deleted${withKeys(keys)}.${lostSteps(lost,'switched to it')}`,true);
}
const nightLevelChoices=[5,10,20,40];
/* Quiet hours: any two times, a window across midnight included; unticked removes the block. */
function nightFromValues(on,from,to,level) {
  if(!on)return undefined;
  if(!from||!to)throw new Error('Choose a start and an end time for quiet hours.');
  if(from===to)throw new Error('Quiet hours need different start and end times.');
  return {from,to,brightness:Number(level)};
}
const brightnessChoices=[100,80,60,40,20],dimAfterChoices=[0,60,300,600,1800,3600],dimLevelChoices=[0,5,10,20];
function displayChoices(values,current,format) {
  const all=values.includes(current)?values:[...values,current].sort((a,b)=>b-a);
  return all.map(v=>[String(v),v===0&&values===dimAfterChoices?'Never':format(v)]);
}
/* The panel's USB port in Program settings: one fixed port, which the host then opens alone, or none, and the host
   finds the panel. With TESSERA_PORT set the variable decides, and the note under the field says so. */
function portFields(state) {
  const choices=[['','Find the panel by itself'],...state.ports.map(p=>[p.port,p.name.includes(p.port)?p.name:`${p.port} · ${p.name}`])];
  if(state.pinned&&!state.ports.some(p=>p.port===state.pinned))choices.push([state.pinned,state.present?state.pinned:`${state.pinned} · not connected now`]);
  const note='With a port chosen, Tessera opens only that port and no longer looks for the panel on others. If the panel gets another port name later, choose it here again.';
  return [{name:'port',label:"The panel's USB port",options:choices,value:state.pinned||'',note:state.variable?`The environment variable TESSERA_PORT is set to ${state.variable}. Tessera uses that port, whatever is chosen here.`:note},
    {name:'otherPort',label:'Or write the port',placeholder:state.example}];
}
async function appSettings() {
  let ports=null;try{ports=await api('command/usb-ports',{});}catch(error){/* the other settings still open; the port fields are left out */}
  dialog('Program settings',[
  {name:'autostart',label:'Start the panel host automatically when I sign in',type:'checkbox',value:!!dashboard.autostart,note:'The panel is ready without opening the editor window. You can still open Tessera from the desktop to edit.'},
  {name:'notifications',label:hostRules.platform==='linux'?'Show desktop notifications':'Show Windows notifications',type:'checkbox',value:config.notifications!==false,note:'When a panel connects or disconnects, an agent waits for you or a timer ends. The tray menu has the same switch.'},
  {name:'autoProfiles',label:'Switch profile automatically by active program',type:'checkbox',value:config.auto_profiles!==false,note:'Turn off if the panel should stay on the program launcher until you switch profile yourself.'},
  {name:'calendar',label:'Calendar for the Next meeting widget (iCal address, optional)',value:config.calendar?.url||'',placeholder:'https://calendar.google.com/calendar/ical/…/basic.ics',note:'Paste the secret iCal address of your Google, Outlook or iCloud calendar. Tessera reads it every five minutes and leaves it out when you export your keys.'},
  ...(ports?portFields(ports):[])
],values=>{mutate(()=>{config.auto_profiles=values.autoProfiles;config.notifications=values.notifications;const calendar=values.calendar.trim();if(calendar)config.calendar={url:calendar};else delete config.calendar;});if(values.autostart!==!!dashboard.autostart)command('autostart',{enabled:values.autostart}).catch(showError);
  if(ports){const port=values.otherPort.trim()||values.port;if(port!==(ports.pinned||''))savePinnedPort(port,ports).catch(showError);}},'Apply');}
/* Rename (name) or delete (null) the current page and fix every action, rail step, shortcut and trigger that points to it. */
function changePage(name) {
  const pages=config.profiles[profile].pages,old=page,remove=name===null;
  mutate(()=>{
    if(remove){delete pages[old];page=Object.keys(pages)[0];}
    else {config.profiles[profile].pages=Object.fromEntries(Object.entries(pages).map(([key,value])=>[key===old?name:key,value]));page=name;}
    const update=a=>['page','folder'].includes(a.type)&&a.page===old?(remove?null:{...a,page:name}):a;
    rewriteActions(profileButtons(config.profiles[profile]),update);
    // Rail steps and triggers are shared by all profiles (the host checks them against every page): leave them alone while another profile still has a page with this name.
    const shared=!Object.entries(config.profiles).some(([name,p])=>name!==profile&&p.pages?.[old]);
    if(shared)rewriteActions(railSteps(),update);
    if(config.panel?.shortcuts)config.panel.shortcuts=config.panel.shortcuts.flatMap(s=>s.profile!==profile||s.page!==old?[s]:remove?[]:[{...s,page:name}]);
    if(shared)for(const t of config.triggers||[])t.actions=(t.actions||[]).flatMap(a=>{const changed=update(a);return changed?[changed]:[];});
    // A Switch profile step names its page by profile, so it follows in every profile, rail step and automatic action.
    const pageStep=a=>{if(a.type!=='profile'||a.profile!==profile||a.page!==old)return a;const {page:gone,...rest}=a;return remove?rest:{...a,page:name};};
    for(const item of [...Object.values(config.profiles).map(profileButtons),railSteps()])rewriteActions(item,pageStep);
    for(const t of config.triggers||[])t.actions=(t.actions||[]).map(pageStep);
    dropEmptyShortcuts();
  });renderAll();
}
/* Page → Delete this page: no confirm, the toast offers Undo. */
function deletePage() {
  if(Object.keys(config.profiles[profile].pages).length===1)return toast('Keep at least one page.');
  const old=page,keys=buttons().length;
  const lost=keysWith(a=>['page','folder'].includes(a.type)&&a.page===old).filter(place=>!place.startsWith(old+' '));
  changePage(null);toast(`Page “${old}” was deleted${withKeys(keys)}.${lostSteps(lost,'opened it')}`,true);
}
function pageSettings() {dialog('Page settings',[{name:'name',label:'Page name',value:page,required:true,maxLength:100}],values=>{
  const name=values.name.trim();
  if(!name||(name!==page&&config.profiles[profile].pages[name]))throw new Error('Choose a new page name.');
  if(name!==page)changePage(name);
});}
async function exportConfig() {await save();const {left_out:leftOut=[],...bundle}=await api('export');const blob=new Blob([JSON.stringify(bundle,null,2)+'\n'],{type:'application/json'}),url=URL.createObjectURL(blob),a=element('a',{href:url,download:'tessera-profiles.json'});a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);exportSummary(bundle,leftOut);}
/* After an export: what the file holds, and what stayed on this PC. */
function exportSummary(bundle,leftOut) {
  const keys=Object.values(bundle.profiles||{}).reduce((n,p)=>n+profileButtons(p).length,0);
  const kept=`tessera-profiles.json holds ${Object.keys(bundle.profiles||{}).length} profile(s) with ${keys} key(s).`;
  const notes=[...leftOut.map(item=>`Left out: ${item}.`),...(bundle.redacted||[]).map(name=>`A credential in a web request became $(env:${name}); set that environment variable on the PC that imports the file.`)];
  if(!notes.length)return toast(kept+' Nothing was left out.');
  askDialog('Exported',[kept,...notes].join('\n'),{cancel:null});
}
async function importConfig(file) {
  if(!file)return;if(file.size>16*1024*1024)throw new Error('The file is over 16 MB, so it is not a Tessera export. Nothing was changed.');
  let data;try{data=JSON.parse(await file.text());}catch{throw new Error('This file is not a Tessera export (it is not valid JSON). Nothing was changed.');}
  if(!data.profiles||!Object.keys(data.profiles).length)throw new Error('The file contains no profiles.');
  delete data.left_out;
  const {assets:bundledAssets,redacted,...bundle}=data;
  const {findings,config:adapted,adjusted}=await api('command/review',{config:bundle});
  // Script steps and program names of the other system, already adjusted for this PC.
  Object.assign(data,adapted);Object.assign(bundle,adapted);
  const choice=await importPreview(file.name,data,findings,adjusted);if(!choice)return;
  if(findings.length&&!choice.keepRisky){
    // Take every section the host cleaned, the rail shortcuts in panel too, not only profiles and rules.
    const safe=await api('command/sanitize',{config:bundle});Object.assign(data,safe.config);
    // A rail shortcut left without steps is refused on save, so it goes, like its commands did.
    if(data.panel?.shortcuts)data.panel.shortcuts=data.panel.shortcuts.filter(s=>s?.type!=='actions'||s.actions?.length);
    // Plugins run code: the file may not switch them on or set them up, so the ones set up here stay as they are.
    if(config.plugins)data.plugins=clone(config.plugins);else delete data.plugins;
  }
  if(data.assets){const replacements={};for(const [id,image] of Object.entries(data.assets)){const result=await api('image',{data:image});replacements[id]=result.id;}const visit=value=>{if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')for(const [key,item] of Object.entries(value)){if(key==='icon'&&replacements[item])value[key]=replacements[item];else visit(item);}};delete data.assets;visit(data);}
  const added=choice.mode==='add'?addProfiles(data.profiles):null;
  const previous=clone(config),wasDirty=dirty;remember();const mark=history.length-1;config=added?added.config:data;if(added)profile=added.names[0];let importVersion=-1;
  try {ensureSelection();importVersion=++version;dirty=true;await save();renderAll();toast(added?`${added.names.length} profile(s) were added: ${added.names.join(', ')}.`:'The configuration was imported.',true);}
  catch(error){
    // Undo the import only when nothing was edited while the save ran; edits made on top of it stay, with their undo steps.
    if(importVersion<0||version===importVersion){config=previous;history.length=Math.min(mark,history.length);dirty=wasDirty;if(!dirty&&!conflicted)setSaveState('✓ Saved on the PC');}
    renderAll();throw new Error('The file was not imported and nothing was changed. '+error.message);}
}
/* Import as new: the file's profiles join the current ones, renamed where a name is taken; their profile switches follow the rename. */
function addProfiles(profiles) {
  const merged=clone(config),renames={},names=[];
  for(const [name,item] of Object.entries(profiles)){const taken=Object.keys(merged.profiles),next=taken.includes(name)?uniqueName(name,taken):name;renames[name]=next;merged.profiles[next]=clone(item);names.push(next);}
  for(const name of names)rewriteActions(profileButtons(merged.profiles[name]),a=>a.type==='profile'&&renames[a.profile]?{...a,profile:renames[a.profile]}:a);
  return {config:merged,names};
}
/* What a file brings before anything changes: its profiles, pages and keys, what the host flagged, and add or replace. */
function importPreview(fileName,data,findings,adjusted=[]) {
  const d=$('#import-dialog'),count=list=>Array.isArray(list)?list.length:0,plural=(n,word)=>`${n} ${word}${n===1?'':'s'}`;
  $('#import-source').textContent=`From “${fileName}”: ${plural(Object.keys(data.profiles).length,'profile')}, ${plural(count(data.triggers),'automatic rule')}.`;
  $('#import-contents').replaceChildren(...Object.entries(data.profiles).map(([name,item])=>{
    const pages=Object.entries(item?.pages||{}).map(([page,keys])=>`${page} (${plural(count(keys),'key')})`).join(', '),pinned=count(item?.pinned);
    return element('div',{class:'backup-row'},element('div',{},text('strong',name+(config.profiles[name]?' · this name is in use here':'')),text('small',(pages||'No pages')+(pinned?` · ${pinned} pinned`:''))));
  }));
  const keep=element('input',{type:'checkbox'});
  $('#import-findings').replaceChildren(...(findings.length?[
    text('p',`${plural(findings.length,'action')} in the file run programs, run commands or use the network. They are removed unless you keep them.`,'error'),
    element('ul',{class:'import-findings'},...findings.map(f=>text('li',`${f.risk.toUpperCase()}${f.automatic?' (automatic)':''}: ${f.where} ${f.detail}`))),
    element('label',{class:'check-option'},keep,element('span',{},text('strong','Keep these actions'),text('small','Only if you trust where the file came from.')))]
    :[text('p','Nothing in the file runs programs, runs commands or uses the network.','hint')]),
    ...(adjusted.length?[text('p','The file came from another system. Script steps that cannot run here were left out, and program names got .exe where needed, in:','hint'),
      element('ul',{class:'import-findings'},...adjusted.map(item=>text('li',item)))]:[]));
  $('#import-cancel').onclick=()=>d.close('cancel');d.returnValue='';
  return new Promise(resolve=>{
    d.addEventListener('close',()=>resolve(d.returnValue==='ok'?{mode:d.querySelector('[name=import-mode]:checked').value,keepRisky:keep.checked}:null),{once:true});
    d.showModal();$('#import-ok').focus();
  });
}
async function command(name,data={}) {const result=await api('command/'+name,data);if(result.message)toast(result.message);await pollStatus();}
function titleCase(value) { return String(value).replace(/(^|[ _\/-])([a-z])/g, (m, p, c) => p + c.toUpperCase()); }
function renderStatus() {
  const connected=dashboard.device?.connected;
  if(typeof renderEthernet==='function'&&$('#ethernet-dialog').open)renderEthernet();
  $('#led').classList.toggle('connected',!!connected);$('#led').classList.toggle('waiting',dashboard.running&&!connected);
  const context=[dashboard.device?.profile,dashboard.device?.page].filter(Boolean).join(' / ');
  $('#connection').textContent=connected?[dashboard.device.port,context].filter(Boolean).join(' · '):dashboard.running?(dashboard.connection||'Waiting for the panel'):'The host has stopped';
  const layoutBytes=dashboard.device?.layout_bytes||0,offlineLimit=8192;
  $('#connection').title=dashboard.device?.error||(connected&&dashboard.device?.sensor_hint?dashboard.device.sensor_hint:connected&&layoutBytes>offlineLimit?`This page is ${layoutBytes} bytes. One push to the panel carries at most ${offlineLimit}, so the panel keeps the last layout that fit.`:'');
  if(connected&&layoutBytes>offlineLimit)$('#connection').textContent+=' · too big for the panel';
  const memory=$('#memory');
  memory.hidden=!(connected&&layoutBytes);
  if(connected&&layoutBytes){const share=Math.min(100,Math.round(layoutBytes/offlineLimit*100));$('#memory-fill').style.width=share+'%';memory.classList.toggle('full',layoutBytes>offlineLimit);
    $('#memory-text').textContent=layoutBytes>offlineLimit?`This page is ${layoutBytes} of ${offlineLimit} bytes: too big to send to the panel`:`${layoutBytes} of ${offlineLimit} bytes kept for use without the PC`;}
  const firmware=dashboard.device?.firmware,hostVersion=dashboard.host_version;
  if(connected&&firmware)$('#connection').textContent+=` · firmware ${firmware}${versionOlder(firmware,hostVersion)?' (update available)':''}`;
  $('#host-toggle').hidden=!!dashboard.running;if(dashboard.running)hostStartError='';
  if($('#panel-status').open)renderPanelStatus();
  $('#screen-profile').textContent=profile.toUpperCase();$('#screen-page').textContent=titleCase(page);
  $('#screen-usb').textContent=connected?(dashboard.device.transport==='ethernet'?'LAN':'USB'):'NO PC';$('.screen-pill')?.classList.toggle('offline',!connected);
  const last=dashboard.device?.last_action;
  if(last?.at>lastActionAt){if(lastActionAt)toast(`${last.ok?'✓':'✕'} ${last.label}${last.error?' · '+last.error:''}`);lastActionAt=last.at;}
  renderStatusBar();  // a stopped host or a missing panel stays in the bar instead of a toast that goes away
  document.title=connected&&context?`Tessera · ${context}`:'Tessera';
  followDevice();
  const usesStats=visibleButtons().some(b=>[b,...(b.states||[])].some(v=>v.label?.includes('$(stat:')));
  // widget text from the host, and the minute for the editor's own clock stand-in
  const live=JSON.stringify([deviceShowsSelection()?[dashboard.device?.gauges||{},dashboard.device?.widgets||{}]:{},new Date().getMinutes(),dashboard.vars||{},dashboard.agents||{},usesStats?dashboard.stats||{}:{}]);
  // Never rebuild keys under a finger: the press or drag would lose its key. The next poll catches up.
  if(live!==lastLive&&!drag){lastLive=live;renderGrid();}
}
let lastLive='';
let configError='',editorOffline=false,startError='',hostStarting=false,hostStartError='',setupState={};
function versionOlder(a,b) {const parse=v=>String(v||'').split('.').map(Number),x=parse(a),y=parse(b);
  for(let i=0;i<3;i++)if((x[i]||0)!==(y[i]||0))return (x[i]||0)<(y[i]||0);return false;}
async function startHost() {  // called directly so the bar can say it is starting and keep a failure in view
  hostStarting=true;hostStartError='';$('#host-toggle').disabled=true;renderStatusBar();
  try{await command('start');}catch(error){hostStartError=error.message;}finally{hostStarting=false;$('#host-toggle').disabled=false;renderStatusBar();}
}
async function dismissFirmwareHint() {
  try{setupState=await api('command/setup-done',{firmware_hint_dismissed:String(dashboard.host_version||'')});}catch(error){showError(error);}
  renderStatusBar();
}
/* A choice that the variable overrules is saved only after the user has been told that it changes nothing for now. */
async function savePinnedPort(port,state) {
  if(state.variable&&!await askDialog('TESSERA_PORT is set',`The environment variable TESSERA_PORT is set to ${state.variable}, and it wins over the port chosen here. Tessera keeps using ${state.variable} until you remove the variable and start Tessera again. Save ${port||'“Find the panel by itself”'} anyway?`,{ok:'Save anyway'}))return;
  await command('usb-port-pin',{port});
}
/* Why no panel connected, read from the host's own error, so the advice fits the cause. */
function panelProblem(error) {
  const firmware=['Panel firmware …',()=>openFirmware().catch(showError)],log=['Show the host log',()=>openLog().catch(showError)];
  if(/protocol/i.test(error))return ['The panel firmware is too old for this Tessera. Update it.',firmware,error,log];
  // The host lists every port it tried, and it opens only Espressif and CH340 ports (or the one TESSERA_PORT names).
  // Next to a board that opened but did not answer, as a panel without firmware does, a busy or lost one is as likely
  // an ESP32 devkit or an Arduino clone, so the firmware hint wins; the second line still names both. The error does
  // not say which port is the remembered panel, so a busy panel next to a silent board gets the firmware hint too.
  const silent=/did not identify itself|does not take data/i.test(error);
  // The driver lost the device, while opening or after: pulled out mid-handshake, after sleep, a flaky cable. New firmware will not help.
  if(/stopped responding/i.test(error)&&!silent)return ['A USB device stopped responding. Unplug it and plug it in again; the second line names its port.',log,error];
  if(/access is denied|permission|busy|in use/i.test(error)&&!silent)return ["Another program is using the panel's USB port. Close it (for example Arduino IDE, PuTTY or Thonny) and the panel connects by itself.",log,error];
  // A pinned port is not followed when the system gives the panel another name, so that is the first thing to check.
  const pinned=/is set to use only (.+)$/.exec(error),port=['Program settings …',()=>appSettings().catch(showError)];
  // A device that opened but stayed silent may be the panel without firmware, so that stays the first thing offered.
  if(pinned)return [`Tessera is set to use only ${pinned[1]}, and no panel answered there. `+(silent?'A new panel needs its firmware first; if':'If')+' the panel has another port now, choose it in Program settings.',silent?firmware:port,error,silent?port:log];
  if(/Ethernet/i.test(error))return ['Ethernet unavailable. Check the cable and the address in Panel → Ethernet.',log,error];
  if(/different device/i.test(error))return ['The USB device found is not a Tessera panel. Plug in the panel with its USB Serial/JTAG port.',log,error];
  return ["No panel found. Check the USB cable and use the board's USB Serial/JTAG port; a new panel needs its firmware first.",firmware,error,log];
}
/* Blocking states sit in a fixed bar until they clear; toasts stay for passing news. The first state that applies wins.
   Each state: [applies, text, main action or null, raw error for a second line, second action]. */
function statusState() {
  const d=dashboard||{},reload=['Reload',()=>location.reload()],start=['Start host',startHost],log=['Show the host log',()=>openLog().catch(showError)];
  const firmware=d.device?.firmware,hostVersion=d.host_version;
  return [
    [startError,'The editor could not start: '+startError,reload],
    [editorOffline,'The editor lost contact with Tessera. If this does not clear, open Tessera again.',reload],
    [configError,'Your configuration file could not be read: '+configError,['Restore a backup …',()=>openBackups().catch(showError)]],
    [conflicted,'The configuration was changed in another window. Reload it to go on; the changes made here since then are lost.',['Reload',()=>$('#reload').click()]],
    [hostStarting,'Starting the host …',null],
    [hostStartError,'The host could not start: '+hostStartError,start,'',log],
    [d.running===false,'The USB host has stopped, so the panel does not react to presses. Edits are still saved.',start,'',log],
    [d.running&&!d.device?.connected&&performance.now()>15000,...panelProblem(d.device?.error||'')],
    [d.device?.connected&&firmware&&versionOlder(firmware,hostVersion)&&setupState.firmware_hint_dismissed!==String(hostVersion),
      `The panel firmware (${firmware}) is older than Tessera (${hostVersion}). Update it for new features.`,['Update firmware …',()=>openFirmware().catch(showError)],'',['Not now',dismissFirmwareHint]]].find(s=>s[0]);
}
function renderStatusBar() {
  const state=statusState(),bar=$('#status-bar'),action=$('#status-bar-action'),second=$('#status-bar-second'),detail=$('#status-bar-detail');
  bar.hidden=!state;document.body.classList.toggle('has-status-bar',!!state);if(!state)return;
  if($('#status-bar-text').textContent!==state[1])$('#status-bar-text').textContent=state[1];  // unchanged text is not announced again
  if(detail.textContent!==(state[3]||''))detail.textContent=state[3]||'';detail.hidden=!state[3];
  action.hidden=!state[2];if(state[2]){action.textContent=state[2][0];action.onclick=state[2][1];}
  second.hidden=!state[4];if(state[4]){second.textContent=state[4][0];second.onclick=state[4][1];}
}
/* The LED opens this: where the panel is, its firmware, and the next step from the same states as the bar. */
function renderPanelStatus() {
  const d=dashboard||{},device=d.device||{},state=statusState();
  const rows=[['Host',d.running?'Running':d.running===false?'Stopped':'Checking …'],['Panel',device.connected?`Connected on ${device.port}`:'Not connected'],
    ['Firmware',device.firmware?device.firmware+(versionOlder(device.firmware,d.host_version)?' (update available)':''):'Unknown'],['Tessera',d.host_version||'Unknown']];
  $('#panel-status-list').replaceChildren(...rows.flatMap(([name,value])=>[element('dt',{text:name}),element('dd',{text:value})]));
  $('#panel-status-next').textContent=state?state[1]+(state[3]?` (${state[3]})`:''):'Everything works. Press a key on the panel to try it.';
}
$('#panel-status-open').onclick=()=>{renderPanelStatus();$('#panel-status').showModal();};
$('#panel-status-close').onclick=()=>$('#panel-status').close();
$('#panel-status').onclick=event=>{const box=event.currentTarget.getBoundingClientRect();  // a click on the backdrop closes it
  if(event.target===event.currentTarget&&(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom))event.currentTarget.close();};
$('#panel-status-firmware').onclick=()=>{$('#panel-status').close();openFirmware().catch(showError);};
$('#panel-status-log').onclick=()=>{$('#panel-status').close();openLog().catch(showError);};
let polling=false,lastScreenLive='';
async function pollStatus(timer) {if(timer===true&&(document.hidden||polling))return;polling=true;  /* a hidden tab does not poll */
  try{dashboard=await api('status');editorOffline=false;renderStatus();renderWelcome();if(typeof renderRail==='function'){renderRail();const live=JSON.stringify([dashboard,editorView]);
    if(editorView!=='keys'&&live!==lastScreenLive&&!document.activeElement?.closest('#screens-view')){lastScreenLive=live;renderScreen();}}}catch(error){$('#connection').textContent='The editor is disconnected';$('#led').classList.remove('connected');editorOffline=true;renderStatusBar();}finally{polling=false;}}
/* Recording takes every key press, so it ends when the focus leaves the button: a click into a field would otherwise
   leave it armed, and the next letter typed there would replace the hotkey. */
function startRecording(index,input,node) {
  stopRecording();recording={index,input,button:node,label:node.textContent};
  node.textContent='Press the combination · Esc cancels';node.classList.add('recording');node.focus();
  node.addEventListener('blur',stopRecording,{once:true});
}
function stopRecording() {if(!recording)return;recording.button.textContent=recording.label;recording.button.classList.remove('recording');recording=null;}
document.addEventListener('keydown',event=>{
  if(recording){event.preventDefault();event.stopPropagation();if(event.key==='Escape'){stopRecording();return;}
    if(['Control','Shift','Alt','Meta'].includes(event.key))return;
    const aliases={' ':'space',Escape:'esc',ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',Delete:'delete',PageUp:'pageup',PageDown:'pagedown','/':'slash','`':'grave'};
    const codes={186:'semicolon',187:'equals',188:'comma',189:'minus',190:'period',191:'slash',192:'grave',219:'lbracket',220:'backslash',221:'rbracket',222:'quote',
      20:'capslock',44:'printscreen',45:'insert',93:'apps',173:'volumemute',174:'volumedown',175:'volumeup',176:'medianext',177:'mediaprev',178:'mediastop',179:'playpause'};
    const code=event.keyCode,named=codes[code]||(code>=48&&code<=57||code>=65&&code<=90?String.fromCharCode(code).toLowerCase():code>=96&&code<=105?'numpad'+(code-96):code>=112&&code<=135?'f'+(code-111):null);
    const parts=[event.ctrlKey?'ctrl':null,event.altKey?'alt':null,event.shiftKey?'shift':null,event.metaKey?'win':null,named||aliases[event.key]||event.key.toLowerCase()].filter(Boolean);
    const value=parts.join('+'),index=recording.index;recording=null;editAction(index,'keys',value);renderInspector();return;
  }
  const menu=$('#key-menu');
  if(!menu.hidden){const items=[...menu.querySelectorAll('[role="menuitem"]:not([hidden])')],at=items.indexOf(document.activeElement);
    if(event.key==='Escape'){event.preventDefault();hideKeyMenu(true);return;}
    if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?items.length-1:(at+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;items[next].focus();return;}}
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();save().then(()=>toast('All changes are saved.')).catch(showError);return;}
  if(['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)||document.querySelector('dialog:modal'))return;
  if(event.key==='/'&&editorView==='keys'&&!event.ctrlKey&&!event.altKey){event.preventDefault();setLibraryOpen(true);$('#action-search').focus();$('#action-search').select();return;}
  if(event.key==='?'){event.preventDefault();$('#shortcuts-dialog').showModal();return;}
  const onDeck=editorView==='keys'&&(!document.activeElement||document.activeElement===document.body||document.activeElement.closest('#deck-grid'));
  if(event.key==='F2'&&onDeck&&current()){event.preventDefault();renameButton();return;}
  if((event.key==='Delete'||event.key==='Backspace')&&onDeck&&current()){event.preventDefault();clearButton();toast(`Key ${selected} was cleared.`,true);return;}
  if((event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')&&editorView==='keys'&&current()){event.preventDefault();openKeyMenu(selected);return;}
  if(event.ctrlKey||event.metaKey) {const key=event.key.toLowerCase();if(['z','y'].includes(key)||editorView==='keys'&&['c','v','d'].includes(key)&&!String(getSelection()).trim()){  /* selected text copies as text */event.preventDefault();if(key==='z')undo(event.shiftKey);if(key==='y')undo(true);if(key==='c')copyButton();if(key==='v')pasteButton();if(key==='d')duplicateButton();}}
});
function hideKeyMenu(restore=false) {$('#key-menu').hidden=true;if(restore)keyMenuReturnFocus?.focus();keyMenuReturnFocus=null;}
function renameButton(id=selected) {
  if(!visibleButtons().some(button=>button.id===id))return;
  selected=id;editState=0;renderGrid();renderInspector();
  const input=$('#inspector input[aria-label="Key name"]');input?.scrollIntoView({block:'nearest'});input?.focus();input?.select();
}
/* The key menu's Move to slot: any slot; a key that is there changes places with this one. */
function moveToSlot(id=selected) {
  const slots=Array.from({length:18},(_,i)=>{const n=i+1,b=visibleButtons().find(v=>v.id<=n&&n<v.id+(v.span||1));
    return [String(n),!b?`${n} · free`:b.id===n?`${n} · ${resolveLabel(b.label)||'key'}`:`${n} · part of ${resolveLabel(b.label)||'key '+b.id}`];});
  dialog(`Move key ${id}`,[{name:'slot',label:'Move to slot',options:slots,value:String(id),note:'A key already on that slot changes places with this one.'}],values=>moveSlot(id,Number(values.slot)),'Move');
}
/* The key menu's Move to page: the same move as dropping the key on a page tab. */
const otherPages=()=>Object.keys(config.profiles[profile].pages).filter(name=>name!==page);
function moveToPageDialog(id=selected) {
  dialog(`Move key ${id}`,[{name:'page',label:'Move to page',options:otherPages().map(name=>[name,name]),value:otherPages()[0]}],values=>{moveToPage(id,values.page);setTimeout(()=>$('#deck-grid [data-slot]:not([tabindex="-1"])')?.focus(),0);},'Move');
}
function openKeyMenu(id,x,y) {
  let tile=$(`[data-slot="${id}"]`);if(!tile||!visibleButtons().some(b=>b.id===id))return;
  selected=id;editState=0;renderGrid();renderInspector();tile=$(`[data-slot="${id}"]`);keyMenuReturnFocus=tile;
  const menu=$('#key-menu'),pinned=config.profiles[profile].pinned?.some(b=>b.id===id);
  menu.querySelector('[data-menu="pin"]').textContent=pinned?'Unpin from all pages':'Pin to all pages';menu.querySelector('[data-menu="page"]').hidden=otherPages().length===0;menu.hidden=false;
  const rect=tile.getBoundingClientRect(),width=menu.offsetWidth,height=menu.offsetHeight;
  menu.style.left=Math.max(8,Math.min(x??rect.left+rect.width/2,window.innerWidth-width-8))+'px';
  menu.style.top=Math.max(8,Math.min(y??rect.top+rect.height/2,window.innerHeight-height-8))+'px';
  menu.querySelector('[role="menuitem"]').focus();
}
function showKeyMenu(event) {const tile=event.target.closest('[data-slot]');if(!tile)return;event.preventDefault();openKeyMenu(Number(tile.dataset.slot),event.clientX,event.clientY);}
document.addEventListener('contextmenu',showKeyMenu);
document.addEventListener('pointerdown',event=>{if(!event.target.closest('#key-menu'))hideKeyMenu(false);},true);
window.addEventListener('blur',()=>hideKeyMenu(false));window.addEventListener('resize',()=>hideKeyMenu(false));document.addEventListener('scroll',()=>hideKeyMenu(false),true);
// Pointer-based dragging keeps mouse and touch behavior identical, including
// embedded browser windows where native HTML drag/drop can be intercepted.
document.addEventListener('pointerdown',event=>{
  if(event.button!==0||!config)return;
  const source=event.target.closest('[data-slot],[data-action],[data-step],[data-program]');if(!source)return;
  if(source.dataset.step!==undefined&&event.target.closest('input,select,textarea,button,label'))return;
  if(source.dataset.slot&&!visibleButtons().some(b=>b.id===Number(source.dataset.slot)))return;
  drag={source,x:event.clientX,y:event.clientY,id:event.pointerId,active:false,ghost:null};
  source.setPointerCapture(event.pointerId);
});
document.addEventListener('pointermove',event=>{
  if(!drag||drag.id!==event.pointerId)return;
  if(!drag.active&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<7)return;
  if(!drag.active){drag.active=true;drag.label=drag.source.dataset.slot?'Move key '+drag.source.dataset.slot:drag.source.dataset.label||drag.source.innerText.split('\n')[0];drag.ghost=text('div',drag.label,'drag-ghost');document.body.append(drag.ghost);document.body.classList.add('dragging');if(drag.source.dataset.program!==undefined)$('#program-dialog').classList.add('drag-through');}
  drag.ghost.style.left=(event.clientX+15)+'px';drag.ghost.style.top=(event.clientY+15)+'px';
  document.querySelectorAll('.drag-over').forEach(n=>n.classList.remove('drag-over'));
  const targets=drag.source.dataset.step!==undefined?'[data-step]':drag.source.dataset.slot?'[data-slot],[data-page]':'[data-slot]';  // a key can also go to a page tab
  const over=document.elementFromPoint(event.clientX,event.clientY)?.closest(targets);over?.classList.add('drag-over');
  if(drag.source.dataset.step===undefined)drag.ghost.textContent=over?.dataset.page!==undefined?`Move to page ${over.dataset.page}`:over?dropHint(drag.source,Number(over.dataset.slot)):drag.label;
});
/* What a drop on `slot` does, shown in the ghost: a taken key is swapped, gets the action as its next step, or is replaced. */
function dropHint(source,slot) {
  const there=visibleButtons().find(b=>b.id<=slot&&slot<b.id+(b.span||1)),name=there&&`key ${there.id} “${resolveLabel(there.label)}”`;
  if(source.dataset.slot)return there&&there.id!==Number(source.dataset.slot)?`Swap with ${name}`:`Move to slot ${slot}`;
  if(source.dataset.program!==undefined)return there?`Replace ${name}`:`Put on slot ${slot}`;
  if(source.dataset.action?.startsWith('widget:'))return there?`Show the widget on ${name}`:`Add the widget on slot ${slot}`;
  return there?`Add as the next step of ${name}`:`New key on slot ${slot}`;
}
function endDrag(event,cancel=false) {
  if(!drag||drag.id!==event.pointerId)return;
  const value=drag;drag=null;value.ghost?.remove();document.body.classList.remove('dragging');$('#program-dialog').classList.remove('drag-through');document.querySelectorAll('.drag-over').forEach(n=>n.classList.remove('drag-over'));
  if(!value.active||cancel)return;
  suppressClick=true;setTimeout(()=>suppressClick=false,0);
  const target=document.elementFromPoint(event.clientX,event.clientY);
  const slot=Number(target?.closest('[data-slot]')?.dataset.slot),pageTab=target?.closest('[data-page]')?.dataset.page;
  if(value.source.dataset.slot&&pageTab!==undefined)moveToPage(Number(value.source.dataset.slot),pageTab);
  else if(value.source.dataset.program!==undefined&&slot){const program=installedPrograms[Number(value.source.dataset.program)];if(program)installProgram(program.target,slot).catch(showError);}
  else if(value.source.dataset.action&&slot)addAction(value.source.dataset.action,slot);
  else if(value.source.dataset.slot&&slot)moveSlot(Number(value.source.dataset.slot),slot);
  else if(value.source.dataset.step!==undefined){const step=target?.closest('[data-step]');if(step){const from=Number(value.source.dataset.step),to=Number(step.dataset.step);if(from!==to)mutate(()=>{const a=activeActions();a.splice(to,0,a.splice(from,1)[0]);});}}
}
document.addEventListener('pointerup',event=>endDrag(event));
document.addEventListener('pointercancel',event=>endDrag(event,true));
document.addEventListener('click',event=>{if(suppressClick){event.preventDefault();event.stopImmediatePropagation();}},true);
/* Unfinished keys are not on the PC (a save leaves them out), so they count as unsaved work although nothing is dirty. */
const unsavedWork=()=>dirty||Boolean(config&&draftProblems().length);
/* The native window asks this before it closes (it has no beforeunload on Windows): send the edit that waits for its
   timer, then say whether anything is still unsaved. */
async function flushBeforeClose(){clearTimeout(saveTimer);try{await save();}catch{}return unsavedWork();}
window.addEventListener('beforeunload',event=>{if(unsavedWork()){event.preventDefault();event.returnValue='';}});
async function start() {
  const code=location.hash.slice(1);  // a one-time launch code, traded for this page's session key
  if(code){window.history.replaceState(null,'',location.pathname);const response=await fetch('/api/session',{method:'POST',headers:{'Content-Type':'application/json','X-Deck-Launch':code},body:'{}'});if(!response.ok)throw new Error('Open the program with Tessera.cmd.');deckSession=(await response.json()).session;try{sessionStorage.setItem('deck-session',deckSession);}catch{}}
  const state=await api('config');config=state.config;revision=state.revision;savedBase=clone(config);if(state.error)setTimeout(()=>{setSaveState('Not saved · '+state.error,'Your configuration file could not be read; open More → Restore a backup …');configError=state.error;renderStatusBar();},0);profile=config.default_profile||Object.keys(config.profiles)[0];page=Object.keys(config.profiles[profile].pages)[0];
  try{const [,catalog]=await Promise.all([loadIconPack(),api('action-packs')]);actionCatalog=catalog;hostRules=catalog.rules||{};}catch(error){toast('The add-on packs could not be loaded. '+error.message);}
  renderAll();renderLibrary();setSaveState('✓ Configuration ready');await pollStatus();
  $('#profile').onchange=()=>{const next=$('#profile').value;showPage(next,Object.keys(config.profiles[next].pages)[0]);renderAll();syncPanel();};
  $('#action-search').oninput=renderLibrary;
  // Enter adds the first match; the arrow keys walk the list, Escape goes back to the search box.
  $('#action-search').addEventListener('keydown',event=>{const items=[...$('#actions-library').querySelectorAll('.action-preset')];
    if(event.key==='Enter'&&items.length){event.preventDefault();items[0].click();}
    else if(event.key==='ArrowDown'&&items.length){event.preventDefault();items[0].focus();}});
  $('#actions-library').addEventListener('keydown',event=>{const items=[...$('#actions-library').querySelectorAll('.action-preset')],at=items.indexOf(document.activeElement);
    if(at<0)return;
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();const next=at+(event.key==='ArrowDown'?1:-1);if(next<0)$('#action-search').focus();else items[Math.min(next,items.length-1)].focus();}
    else if(event.key==='Escape'){event.preventDefault();$('#action-search').focus();}});
  $('#shortcuts-bar').onclick=()=>$('#shortcuts-dialog').showModal();
  $('#shortcuts-close').onclick=()=>$('#shortcuts-dialog').close();$('#undo').onclick=()=>undo();$('#redo').onclick=()=>undo(true);
  $('#icons-close').onclick=()=>$('#icon-dialog').close();
  $('#programs-close').onclick=()=>$('#program-dialog').close();
  $('#program-browse').onclick=async()=>{try{const result=await api('command/pick',{kind:'program'});if(result.target)placeProgram(result);}catch(error){showError(error);}};
  $('#program-search').oninput=renderProgramResults;
  $('#form-dialog [value=cancel]').onclick=()=>$('#form-dialog').close();
  $('#icon-search').oninput=$('#icon-category').onchange=()=>{iconPage=0;renderIconResults();};
  $('#icons-prev').onclick=()=>{if(iconPage>0){iconPage--;renderIconResults();}};
  $('#icons-next').onclick=()=>{iconPage++;renderIconResults();};
  $('#new-page').onclick=$('#new-page-menu').onclick=()=>newPage();$('#delete-page').onclick=deletePage;$('#delete-profile').onclick=deleteProfile;$('#page-options').onclick=pageSettings;$('#profile-options').onclick=profileSettings;
  $('#duplicate-page').onclick=duplicatePage;$('#duplicate-profile').onclick=duplicateProfile;$('#app-settings').onclick=()=>appSettings().catch(showError);
  $('#key-menu').onclick=event=>{const action=event.target.closest('[data-menu]')?.dataset.menu;if(!action)return;hideKeyMenu();if(action==='rename')renameButton();if(action==='move')moveToSlot();if(action==='page')moveToPageDialog();if(action==='duplicate')duplicateButton();if(action==='copy')copyButton();if(action==='pin')togglePin();if(action==='clear')clearButton();if(action==='test')testButton(selected).catch(showError);};
  $('#profile-templates').onclick=openTemplates;
  $('#new-profile').onclick=()=>dialog('New profile',[{name:'name',label:'Profile name',required:true,maxLength:100}],values=>{const name=values.name.trim();if(!name||config.profiles[name])throw new Error('Choose a new profile name.');mutate(()=>{config.profiles[name]={match:[],pages:{Main:[]}};profile=name;page='Main';});renderAll();});
  $('#export').onclick=()=>exportConfig().catch(showError);$('#import').onclick=()=>$('#import-file').click();$('#import-file').onchange=async()=>{try{await importConfig($('#import-file').files[0]);}catch(error){showError(error);}$('#import-file').value='';};
  $('#host-toggle').onclick=startHost;
  api('command/setup-state',{}).then(state=>{setupState=state;renderStatusBar();}).catch(()=>{});  // without it the firmware hint just shows
  $('#reload').onclick=async()=>{if(dirty&&!await confirmDialog('Reload the configuration?','Your unsaved changes here are discarded and the configuration is read again from the PC.',{ok:'Discard and reload',danger:true}))return;try{const state=await api('config');config=state.config;savedBase=clone(config);revision=state.revision;dirty=false;conflicted=false;configError=state.error||'';history=[];future=[];$('#reload').hidden=true;renderAll();renderStatusBar();setSaveState('✓ Configuration reloaded');}catch(error){showError(error);}};
  setupLibraryDrawer();setupMoreMenu();fitDevice();window.addEventListener('resize',fitDevice);tickClock();setInterval(tickClock,10000);
  $('#sync').onchange=()=>{if($('#sync').checked)syncPanel();};
  pollStatus();setInterval(()=>pollStatus(true),1500);document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollStatus(true);});
}

/* The action list folds into a narrow strip, so the deck and the key's settings get the room while nothing is being added. */
function setLibraryOpen(open) {
  const toggle=$('#library-toggle');$('#deck-view').classList.toggle('library-closed',!open);
  toggle.setAttribute('aria-expanded',String(open));toggle.title=open?'Hide the action list':'Show the action list';
  toggle.replaceChildren(text('span','Actions'),element('span',{'aria-hidden':'true',text:open?'›':'‹'}));
  try{localStorage.setItem('tessera-library-open',open?'1':'0');}catch{}
  fitDevice();  // the deck column changes width
}
function setupLibraryDrawer() {
  const library=$('.library');library.id='library';
  library.prepend(element('button',{id:'library-toggle',class:'library-toggle',type:'button','aria-controls':'library',
    onclick:()=>setLibraryOpen($('#deck-view').classList.contains('library-closed'))}));
  setLibraryOpen((()=>{try{return localStorage.getItem('tessera-library-open')!=='0';}catch{return true;}})());
}

function otherTriggerRows(base, row) {
  return [['hold_actions', 'Held'], ['double_actions', 'Double']].filter(([key]) => (base[key] || []).length)
    .map(([key, name]) => {
      const open = button(stepSummary(base[key]), () => { editList = key; renderInspector(); }, 'prop-field');
      return row(name, open);
    });
}

/* Width and live content: a key can cover 2 or 3 slots and show the music that plays or a timer. */
function setSpan(base, span) {
  const row = Math.floor((base.id - 1) / 6);
  const taken = Array.from({length: span - 1}, (_, i) => base.id + 1 + i).filter(id => visibleButtons().some(b => b.id === id));
  if (Math.floor((base.id - 1 + span - 1) / 6) !== row || taken.length) {
    toast(taken.length ? `Slot ${taken[0]} is in use: move that key first.` : 'A wide key must fit on its row.');
    return renderInspector();
  }
  if (span > 1 && isPinned(base) && !freeOnAllPages(base.id, span, [base])) {  // a pinned key shows on every page
    toast('A pinned key shows on every page, and another page has a key there.');
    return renderInspector();
  }
  mutate(() => {
    if (span === 1) { delete base.span; delete base.live; } else base.span = span;
    // a key that controls a paired device's player shows that device's track when it is made wide (the PC's music is the other choice)
    if (span > 1 && !base.live && [...(base.actions || []), ...(base.states || []).flatMap(state => state.actions || [])].some(a => a.type === 'remote_media')) base.live = 'remote_media';
  });
  renderGrid(); renderInspector();
}
function wideRows(base, row) {
  const width = element('div', {class: 'size-pick', role: 'radiogroup', 'aria-label': 'Key width'}, ...[[1, 'Normal'], [2, 'Wide'], [3, 'Extra wide']].map(([span, name]) => {
    const pick = element('button', {type: 'button', role: 'radio', 'aria-checked': String((base.span || 1) === span), class: 'outline' + ((base.span || 1) === span ? ' on' : ''), title: `${name}: ${span} slot${span > 1 ? 's' : ''}`, onclick: () => setSpan(base, span)});
    const blocks = element('i', {}); for (let n = 0; n < span; n++) blocks.append(element('b', {}));
    pick.append(blocks, text('small', name));
    return pick;
  }));
  const rows = [row('Size', width)];
  if ((base.span || 1) > 1) {
    const kind = String(base.live || '').startsWith('timer:') ? 'timer' : base.live || '';
    const shows = field('Shows', kind, v => {
      if (v === 'timer') {
        return askTimerName('Show a timer', 'Name of the timer to show (the same name as in the timer action)', base.live?.startsWith('timer:') ? base.live.slice(6) : 'timer').then(name => {
          if (name && current() === base) mutate(() => { base.live = 'timer:' + name; });
          renderGrid(); renderInspector();
        });
      } else mutate(() => { if (v === 'media' || v === 'remote_media' || WIDGETS.some(w => w.kind === v)) base.live = v; else delete base.live; });
      renderGrid(); renderInspector();
    }, {values: [['', 'The key’s own title and icon'], ['media', 'The music that plays (title, artist, progress)'], ['remote_media', 'The music of a paired device (title, artist, progress)'], ['timer', 'A timer (time left, ring) …'], ...WIDGETS.map(w => [w.kind, `${w.name}: ${w.sub}`])]});
    shows.querySelector('span').remove(); shows.querySelector('select').setAttribute('aria-label', 'Shows');  // the row already names it
    if (!base.live) rows.push(row('Shows', shows));
    else {  // a widget key names its widget; the full list opens only on Change
      const change = button(`${liveName(base.live)} · Change …`, () => { change.replaceWith(shows); shows.querySelector('select').focus(); }, 'prop-field', 'Choose what this key shows');
      rows.push(row('Widget', change));
    }
  }
  return rows;
}