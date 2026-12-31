import {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder,
  TextInputBuilder, TextInputStyle, StringSelectMenuBuilder, UserSelectMenuBuilder,
  PermissionFlagsBits
} from 'discord.js';

const ROLE_ID='1587776567449362512';
const CHANNELS=[
  ['dev-task-board','TASK','Development Task Board','Create, claim, assign and track development work.'],
  ['dev-bug-reports','BUG','Bug Reports','Report, triage, assign and verify bugs.'],
  ['dev-feature-requests','FEATURE','Feature Requests','Submit and evaluate proposed improvements.'],
  ['dev-approvals','APPROVAL','Approval Centre','Review changes and record approval decisions.'],
  ['dev-milestones','MILESTONE','Project Milestones','Track project targets and delivery milestones.'],
  ['dev-team-updates','UPDATE','Team Updates','Post handovers, coordination notes and team updates.']
];
const isStaff=i=>Boolean(i.member?.roles?.cache?.has(ROLE_ID)||i.memberPermissions?.has(PermissionFlagsBits.Administrator));
const card=(title,description,color=0x263b57)=>new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setFooter({text:'SolaceCore Development Hub'}).setTimestamp();
const safe=(v,n=1800)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
const kindLabel=k=>({TASK:'Task',BUG:'Bug',FEATURE:'Feature request',APPROVAL:'Approval',MILESTONE:'Milestone',UPDATE:'Team update'}[k]||k);
const statusLabel=s=>({OPEN:'Open',CLAIMED:'Claimed',IN_PROGRESS:'In progress',REVIEW:'Awaiting review',COMPLETED:'Completed',REJECTED:'Rejected',ARCHIVED:'Archived'}[s]||s);

export function installDevelopmentHub(client,supabase,guildId,logError=()=>{}) {
  async function log(item,actor,action,details={}) {
    const {error}=await supabase.from('discord_dev_activity').insert({guild_id:guildId,item_id:item?.id||null,actor_id:actor,action,details});
    if(error) throw error;
  }
  async function getItem(id) {
    const {data,error}=await supabase.from('discord_dev_work_items').select('*').eq('guild_id',guildId).eq('id',id).maybeSingle();
    if(error) throw error;
    return data;
  }
  async function renderItem(channel,item) {
    const lines=[
      '**Type:** '+kindLabel(item.kind),
      '**Status:** '+statusLabel(item.status)+'  •  **Priority:** '+item.priority,
      '**Created by:** <@'+item.created_by+'>',
      '**Assigned to:** '+(item.assigned_to?'<@'+item.assigned_to+'>':'Unassigned'),
      '**Claimed by:** '+(item.claimed_by?'<@'+item.claimed_by+'>':'Unclaimed'),
      '**Deadline:** '+(item.due_at?'<t:'+Math.floor(new Date(item.due_at).getTime()/1000)+':F>':'Not set'),
      '',
      safe(item.description,2500)||'No additional description.'
    ];
    const e=card(item.title,lines.join('\n'),item.priority==='URGENT'?0xd9534f:0x263b57).addFields({name:'Reference',value:'`'+item.id.slice(0,8)+'`',inline:true});
    const rows=[
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('dev_claim_'+item.id).setLabel(item.claimed_by?'Release claim':'Claim').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('dev_status_'+item.id).setLabel('Update status').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('dev_assign_'+item.id).setLabel('Assign').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('dev_priority_'+item.id).setLabel('Priority').setStyle(ButtonStyle.Secondary)
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('dev_edit_'+item.id).setLabel('Edit details').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('dev_due_'+item.id).setLabel('Set deadline').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('dev_note_'+item.id).setLabel('Add update').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('dev_archive_'+item.id).setLabel(item.status==='ARCHIVED'?'Reopen':'Archive').setStyle(ButtonStyle.Danger)
      )
    ];
    if(item.message_id) {
      const old=await channel.messages.fetch(item.message_id).catch(()=>null);
      if(old) return old.edit({embeds:[e],components:rows,allowedMentions:{parse:[]}});
    }
    const msg=await channel.send({embeds:[e],components:rows,allowedMentions:{parse:[]}});
    await supabase.from('discord_dev_work_items').update({message_id:msg.id,updated_at:new Date().toISOString()}).eq('id',item.id);
    return msg;
  }
  async function openCreate(i,kind) {
    const modal=new ModalBuilder().setCustomId('dev_create_'+kind).setTitle('Create '+kindLabel(kind));
    modal.addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('title').setLabel('Title').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('description').setLabel('Description / details').setStyle(TextInputStyle.Paragraph).setMaxLength(1500).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('priority').setLabel('Priority: LOW / NORMAL / HIGH / URGENT').setStyle(TextInputStyle.Short).setMaxLength(10).setRequired(true).setValue('NORMAL')),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('due').setLabel('Deadline (optional ISO date/time)').setStyle(TextInputStyle.Short).setMaxLength(40).setRequired(false))
    );
    await i.showModal(modal);
  }
  async function listItems(i,kind) {
    const {data,error}=await supabase.from('discord_dev_work_items').select('id,title,status,priority,assigned_to,created_at').eq('guild_id',guildId).eq('kind',kind).neq('status','ARCHIVED').order('created_at',{ascending:false}).limit(15);
    if(error) throw error;
    if(!data?.length) return i.reply({content:'There are no active '+kindLabel(kind).toLowerCase()+' records yet.',ephemeral:true});
    const menu=new StringSelectMenuBuilder().setCustomId('dev_open_'+kind).setPlaceholder('Choose a record to open').addOptions(data.map(x=>({label:safe(x.title,90),description:statusLabel(x.status)+' • '+x.priority+' • '+x.id.slice(0,8),value:x.id})));
    return i.reply({content:'Select a record to view its controls.',components:[new ActionRowBuilder().addComponents(menu)],ephemeral:true});
  }
  async function panel(channel,kind,title,description) {
    const marker='solace-dev-panel-'+kind.toLowerCase()+'-v1';
    const e=card(title,description+'\n\nUse the buttons below to create a record or browse existing work. Normal staff chat remains enabled.',0x263b57).setFooter({text:marker+' • SolaceCore Development Hub'});
    const row=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('dev_new_'+kind).setLabel('Create '+kindLabel(kind)).setEmoji('➕').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('dev_list_'+kind).setLabel('Browse records').setEmoji('📋').setStyle(ButtonStyle.Primary)
    );
    const toolDefs=[
      ['search','Search'],['mine','My work'],['unassigned','Unassigned'],['overdue','Overdue'],
      ['urgent','Urgent'],['open','Open'],['claimed','Claimed'],['progress','In progress'],
      ['review','Review'],['completed','Completed'],['rejected','Rejected'],['archived','Archived'],
      ['stats','Statistics'],['workload','Workload'],['deadlines','Deadlines'],['recent','Recent'],
      ['needsreview','Needs review'],['handoff','Handover'],['export','Export'],['help','Help'],
      ['unclaim','Claims'],['all','All records'],['dueclear','Clear deadline']
    ];
    const makeToolButton=([action,label])=>new ButtonBuilder().setCustomId('dev_tool_'+kind+'_'+action).setLabel(label).setStyle(ButtonStyle.Secondary);
    const rows=[
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('dev_new_'+kind).setLabel('Create').setEmoji('➕').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('dev_list_'+kind).setLabel('Browse').setEmoji('📋').setStyle(ButtonStyle.Primary),
        ...toolDefs.slice(0,3).map(makeToolButton)
      ),
      ...[3,8,13,18].map(from=>new ActionRowBuilder().addComponents(...toolDefs.slice(from,from+5).map(makeToolButton)))
    ];
    const recent=await channel.messages.fetch({limit:50});
    const found=[...recent.values()].find(m=>m.author.id===client.user.id&&m.embeds.some(x=>x.footer?.text?.includes(marker)));
    if(found) await found.edit({embeds:[e],components:rows});
    else await channel.send({embeds:[e],components:[row,toolsRow]});
  }
  async function syncPanels() {
    const guild=await client.guilds.fetch(guildId);
    for(const [name,kind,title,description] of CHANNELS) {
      const channel=guild.channels.cache.find(c=>c.name===name&&c.isTextBased());
      if(channel) await panel(channel,kind,title,description);
      else console.warn('[SolaceCore DevHub] Missing channel '+name);
    }
    console.log('[SolaceCore DevHub] Six development panels synced.');
  }
  client.once('clientReady',()=>syncPanels().catch(e=>logError('development hub panel sync',e)));

  client.on('interactionCreate',async i=>{
    try {
      if(i.isButton()&&i.customId.startsWith('dev_')) {
        if(!isStaff(i)) return i.reply({content:'You need the shared staff role to use this development tool.',ephemeral:true});
        const [prefix,action,id]=i.customId.split('_');
        if(action==='new') return openCreate(i,id);
        if(action==='list') return listItems(i,id);
        const item=await getItem(id);
        if(!item) return i.reply({content:'That record no longer exists.',ephemeral:true});
        if(action==='claim') {
          const next=item.claimed_by===i.user.id?null:(item.claimed_by||null);
          if(next&&next!==i.user.id&&!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply({content:'This item is already claimed. A manager can reassign it.',ephemeral:true});
          const claimed=next?null:i.user.id;
          const {data,error}=await supabase.from('discord_dev_work_items').update({claimed_by:claimed,status:claimed&&item.status==='OPEN'?'CLAIMED':item.status,updated_at:new Date().toISOString()}).eq('id',id).select('*').single();
          if(error) throw error;
          await log(data,i.user.id,claimed?'CLAIMED':'RELEASED');
          await renderItem(i.channel,data);
          return i.reply({content:claimed?'You claimed this item.':'Claim released.',ephemeral:true});
        }
        if(action==='status') {
          const menu=new StringSelectMenuBuilder().setCustomId('dev_setstatus_'+id).setPlaceholder('Choose status').addOptions(['OPEN','CLAIMED','IN_PROGRESS','REVIEW','COMPLETED','REJECTED'].map(s=>({label:statusLabel(s),value:s})));
          return i.reply({content:'Choose the new status.',components:[new ActionRowBuilder().addComponents(menu)],ephemeral:true});
        }
        if(action==='assign') return i.reply({content:'Choose the staff member to assign.',components:[new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId('dev_setassign_'+id).setPlaceholder('Select staff member').setMinValues(1).setMaxValues(1))],ephemeral:true});
        if(action==='priority') {
          const menu=new StringSelectMenuBuilder().setCustomId('dev_setpriority_'+id).setPlaceholder('Choose priority').addOptions(['LOW','NORMAL','HIGH','URGENT'].map(s=>({label:s,value:s})));
          return i.reply({content:'Choose a priority.',components:[new ActionRowBuilder().addComponents(menu)],ephemeral:true});
        }
        if(action==='edit'||action==='due'||action==='note') {
          const modal=new ModalBuilder().setCustomId('dev_modal_'+action+'_'+id).setTitle(action==='edit'?'Edit record':action==='due'?'Set deadline':'Add progress update');
          modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('value').setLabel(action==='edit'?'New title':action==='due'?'Deadline ISO date/time':'Update').setStyle(action==='note'?TextInputStyle.Paragraph:TextInputStyle.Short).setMaxLength(1200).setRequired(true).setValue(action==='edit'?item.title:'')));
          if(action==='edit') modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('description').setLabel('Description').setStyle(TextInputStyle.Paragraph).setMaxLength(1500).setRequired(true).setValue(item.description||'')));
          return i.showModal(modal);
        }
        if(action==='archive') {
          const status=item.status==='ARCHIVED'?'OPEN':'ARCHIVED';
          const {data,error}=await supabase.from('discord_dev_work_items').update({status,updated_at:new Date().toISOString()}).eq('id',id).select('*').single();
          if(error) throw error;
          await log(data,i.user.id,status);
          await renderItem(i.channel,data);
          return i.reply({content:'Record '+status.toLowerCase()+'.',ephemeral:true});
        }
      }
      if(i.isModalSubmit()&&i.customId.startsWith('dev_create_')) {
        if(!isStaff(i)) return i.reply({content:'Staff access required.',ephemeral:true});
        const kind=i.customId.slice('dev_create_'.length),title=safe(i.fields.getTextInputValue('title'),100),description=safe(i.fields.getTextInputValue('description'),1500);
        const priority=safe(i.fields.getTextInputValue('priority')||'NORMAL',10).toUpperCase();
        const dueRaw=safe(i.fields.getTextInputValue('due')||'',40),due=dueRaw?new Date(dueRaw):null;
        if(!['LOW','NORMAL','HIGH','URGENT'].includes(priority)) return i.reply({content:'Priority must be LOW, NORMAL, HIGH or URGENT.',ephemeral:true});
        if(dueRaw&&(!due||Number.isNaN(due.getTime()))) return i.reply({content:'Deadline must be a valid ISO date/time.',ephemeral:true});
        const {data,error}=await supabase.from('discord_dev_work_items').insert({guild_id:guildId,channel_id:i.channelId,kind,title,description,priority,created_by:i.user.id,due_at:due?.toISOString()||null}).select('*').single();
        if(error) throw error;
        await log(data,i.user.id,'CREATED',{kind});
        await renderItem(i.channel,data);
        return i.reply({content:kindLabel(kind)+' created: **'+title+'**.',ephemeral:true});
      }
      if(i.isButton()&&i.customId.startsWith('dev_tool_')) {
        if(!isStaff(i)) return i.reply({content:'Staff access required.',ephemeral:true});
        const parts=i.customId.split('_'),kind=parts[2],action=parts.slice(3).join('_');
        if(action==='search') {
          const modal=new ModalBuilder().setCustomId('dev_search_'+kind).setTitle('Search '+kindLabel(kind));
          modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('query').setLabel('Search title or description').setStyle(TextInputStyle.Short).setMaxLength(80).setRequired(true)));
          return i.showModal(modal);
        }
        const {data,error}=await supabase.from('discord_dev_work_items').select('*').eq('guild_id',guildId).eq('kind',kind).order('updated_at',{ascending:false}).limit(100);
        if(error) throw error;
        const now=Date.now(); let rows=data||[];
        const filters={mine:x=>x.assigned_to===i.user.id,unassigned:x=>!x.assigned_to,overdue:x=>x.due_at&&new Date(x.due_at).getTime()<now&&!['COMPLETED','REJECTED','ARCHIVED'].includes(x.status),urgent:x=>x.priority==='URGENT',open:x=>x.status==='OPEN',claimed:x=>x.status==='CLAIMED',progress:x=>x.status==='IN_PROGRESS',review:x=>x.status==='REVIEW',completed:x=>x.status==='COMPLETED',rejected:x=>x.status==='REJECTED',archived:x=>x.status==='ARCHIVED',deadlines:x=>x.due_at&&!['COMPLETED','REJECTED','ARCHIVED'].includes(x.status),recent:()=>true,needsreview:x=>x.status==='REVIEW',unclaim:x=>Boolean(x.claimed_by)};
        if(filters[action]) rows=rows.filter(filters[action]);
        if(action==='all') rows=data||[];
        if(action==='stats') {
          const counts={}; for(const x of data||[]) counts[x.status]=(counts[x.status]||0)+1;
          const priorities={}; for(const x of data||[]) priorities[x.priority]=(priorities[x.priority]||0)+1;
          return i.reply({embeds:[card(kindLabel(kind)+' • Statistics','Total: '+data.length+'\nBy status: '+(Object.entries(counts).map(([k,v])=>statusLabel(k)+': '+v).join(' • ')||'None')+'\nBy priority: '+(Object.entries(priorities).map(([k,v])=>k+': '+v).join(' • ')||'None'))],ephemeral:true});
        }
        if(action==='workload') {
          const counts={}; for(const x of data||[]) if(x.assigned_to) counts[x.assigned_to]=(counts[x.assigned_to]||0)+1;
          return i.reply({content:'Staff workload\n'+(Object.entries(counts).sort((a,b)=>b[1]-a[1]).map(([id,n])=>'<@'+id+'> — '+n+' item(s)').join('\n')||'No assignments yet.'),ephemeral:true,allowedMentions:{parse:[]}});
        }
        if(action==='help') return i.reply({content:'Use the buttons for search, personal work, unassigned/overdue/urgent queues, status filters, statistics, workload, deadlines, recent updates, review queue, handover and export. Open a record to claim, assign, edit, change priority/status, set deadlines, add updates or archive it.',ephemeral:true});
        if(action==='export') {
          const csv=['id,title,status,priority,assigned_to,due_at',...(data||[]).map(x=>[x.id,JSON.stringify(x.title),x.status,x.priority,x.assigned_to||'',x.due_at||''].join(','))].join('\n');
          return i.reply({content:'CSV export\n'+csv.slice(0,1700),ephemeral:true});
        }
        if(action==='handoff') rows=rows.filter(x=>!['COMPLETED','REJECTED','ARCHIVED'].includes(x.status));
        if(action==='deadlines') rows.sort((a,b)=>new Date(a.due_at||'2999-01-01')-new Date(b.due_at||'2999-01-01'));
        const lines=rows.slice(0,15).map(x=>'• '+safe(x.title,70)+' — '+statusLabel(x.status)+' · '+x.priority+' · '+x.id.slice(0,8)+(x.due_at?' · '+new Date(x.due_at).toLocaleString():''));
        return i.reply({content:kindLabel(kind)+' • '+action+' ('+rows.length+')\n'+(lines.join('\n')||'No matching records.'),ephemeral:true,allowedMentions:{parse:[]}});
      }
      if(i.isStringSelectMenu()&&i.customId.startsWith('dev_tools_')) {
        if(!isStaff(i)) return i.reply({content:'Staff access required.',ephemeral:true});
        const kind=i.customId.slice('dev_tools_'.length), action=i.values[0];
        if(action==='search') {
          const modal=new ModalBuilder().setCustomId('dev_search_'+kind).setTitle('Search '+kindLabel(kind));
          modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('query').setLabel('Search title or description').setStyle(TextInputStyle.Short).setMaxLength(80).setRequired(true)));
          return i.showModal(modal);
        }
        const {data,error}=await supabase.from('discord_dev_work_items').select('*').eq('guild_id',guildId).eq('kind',kind).order('updated_at',{ascending:false}).limit(100);
        if(error) throw error;
        const now=Date.now();
        let rows=data||[];
        const filters={mine:x=>x.assigned_to===i.user.id,unassigned:x=>!x.assigned_to,overdue:x=>x.due_at&&new Date(x.due_at).getTime()<now&&!['COMPLETED','REJECTED','ARCHIVED'].includes(x.status),urgent:x=>x.priority==='URGENT',open:x=>x.status==='OPEN',claimed:x=>x.status==='CLAIMED',progress:x=>x.status==='IN_PROGRESS',review:x=>x.status==='REVIEW',completed:x=>x.status==='COMPLETED',rejected:x=>x.status==='REJECTED',archived:x=>x.status==='ARCHIVED',deadlines:x=>x.due_at&&!['COMPLETED','REJECTED','ARCHIVED'].includes(x.status),recent:()=>true,needsreview:x=>x.status==='REVIEW'};
        if(filters[action]) rows=rows.filter(filters[action]);
        if(action==='stats') {
          const counts={}; for(const x of data||[]) counts[x.status]=(counts[x.status]||0)+1;
          const priorities={}; for(const x of data||[]) priorities[x.priority]=(priorities[x.priority]||0)+1;
          return i.reply({embeds:[card(kindLabel(kind)+' • Statistics','Total: '+data.length+'\nBy status: '+(Object.entries(counts).map(([k,v])=>statusLabel(k)+': '+v).join(' • ')||'None')+'\nBy priority: '+(Object.entries(priorities).map(([k,v])=>k+': '+v).join(' • ')||'None'))],ephemeral:true});
        }
        if(action==='workload') {
          const counts={}; for(const x of data||[]) if(x.assigned_to) counts[x.assigned_to]=(counts[x.assigned_to]||0)+1;
          const lines=Object.entries(counts).sort((a,b)=>b[1]-a[1]).map(([id,n])=>'<@'+id+'> — '+n+' record(s)');
          return i.reply({content:'Staff workload\n'+(lines.join('\n')||'No assignments yet.'),ephemeral:true,allowedMentions:{parse:[]}});
        }
        if(action==='export') {
          const csv=['id,title,status,priority,assigned_to,due_at',...(data||[]).map(x=>[x.id,JSON.stringify(x.title),x.status,x.priority,x.assigned_to||'',x.due_at||''].join(','))].join('\n');
          return i.reply({content:'CSV export (first 1,700 characters)\n'+csv.slice(0,1700),ephemeral:true,allowedMentions:{parse:[]}});
        }
        if(action==='help') return i.reply({content:'20 channel tools: search, personal assignments, unassigned/overdue/urgent queues, status filters, statistics, staff workload, upcoming deadlines, recent updates, review queue, handover summary, CSV export and record controls for claiming, assignment, editing, priority, status, deadlines, progress and archiving.',ephemeral:true});
        if(action==='handoff') rows=rows.filter(x=>!['COMPLETED','REJECTED','ARCHIVED'].includes(x.status));
        if(action==='deadlines') rows.sort((a,b)=>new Date(a.due_at||'2999-01-01')-new Date(b.due_at||'2999-01-01'));
        const lines=rows.slice(0,15).map(x=>'• '+safe(x.title,75)+' — '+statusLabel(x.status)+' · '+x.priority+' · '+x.id.slice(0,8)+(x.due_at?' · '+new Date(x.due_at).toLocaleString():''));
        return i.reply({content:kindLabel(kind)+' • '+action+' ('+rows.length+')\n'+(lines.join('\n')||'No matching records.'),ephemeral:true,allowedMentions:{parse:[]}});
      }
      if(i.isModalSubmit()&&i.customId.startsWith('dev_search_')) {
        if(!isStaff(i)) return i.reply({content:'Staff access required.',ephemeral:true});
        const kind=i.customId.slice('dev_search_'.length),q=safe(i.fields.getTextInputValue('query'),80).toLowerCase();
        const {data,error}=await supabase.from('discord_dev_work_items').select('*').eq('guild_id',guildId).eq('kind',kind).order('updated_at',{ascending:false}).limit(100);
        if(error) throw error;
        const found=(data||[]).filter(x=>(x.title+' '+(x.description||'')).toLowerCase().includes(q)).slice(0,15);
        return i.reply({content:'Search results ('+found.length+')\n'+(found.map(x=>'• '+safe(x.title,75)+' — '+statusLabel(x.status)+' · '+x.id.slice(0,8)).join('\n')||'No matches.'),ephemeral:true});
      }
      if(i.isStringSelectMenu()&&i.customId.startsWith('dev_open_')) {
        if(!isStaff(i)) return i.reply({content:'Staff access required.',ephemeral:true});
        const item=await getItem(i.values[0]); if(!item) return i.reply({content:'Record not found.',ephemeral:true});
        const channel=await client.channels.fetch(item.channel_id);
        const msg=item.message_id?await channel.messages.fetch(item.message_id).catch(()=>null):null;
        return i.reply({content:msg?'Open record: '+msg.url:'Record exists but its post is missing.',ephemeral:true});
      }
      if((i.isStringSelectMenu()||i.isUserSelectMenu())&&i.customId.startsWith('dev_set')) {
        if(!isStaff(i)) return i.reply({content:'Staff access required.',ephemeral:true});
        const [_,field,id]=i.customId.split('_'),item=await getItem(id); if(!item) return i.reply({content:'Record not found.',ephemeral:true});
        let patch={},action=field.toUpperCase(),details={};
        if(field==='setstatus') { patch.status=i.values[0]; action='STATUS_CHANGED'; }
        else if(field==='setpriority') { patch.priority=i.values[0]; action='PRIORITY_CHANGED'; }
        else if(field==='setassign') { patch.assigned_to=i.values[0]; action='ASSIGNED'; }
        const {data,error}=await supabase.from('discord_dev_work_items').update({...patch,updated_at:new Date().toISOString()}).eq('id',id).select('*').single();
        if(error) throw error;
        await log(data,i.user.id,action,details);
        const channel=await client.channels.fetch(item.channel_id);
        await renderItem(channel,data);
        return i.reply({content:'Record updated.',ephemeral:true});
      }
      if(i.isModalSubmit()&&i.customId.startsWith('dev_modal_')) {
        if(!isStaff(i)) return i.reply({content:'Staff access required.',ephemeral:true});
        const [, ,action,id]=i.customId.split('_'),item=await getItem(id); if(!item) return i.reply({content:'Record not found.',ephemeral:true});
        const value=safe(i.fields.getTextInputValue('value'),1200); let patch={};
        if(action==='edit') patch={title:safe(value,100),description:safe(i.fields.getTextInputValue('description'),1500)};
        if(action==='due') { const d=new Date(value); if(Number.isNaN(d.getTime())) return i.reply({content:'Enter a valid ISO date/time.',ephemeral:true}); patch.due_at=d.toISOString(); }
        if(action==='note') patch={metadata:{...(item.metadata||{}),updates:[...((item.metadata||{}).updates||[]),{by:i.user.id,text:value,at:new Date().toISOString()}]}};
        const {data,error}=await supabase.from('discord_dev_work_items').update({...patch,updated_at:new Date().toISOString()}).eq('id',id).select('*').single();
        if(error) throw error;
        await log(data,i.user.id,action.toUpperCase(),{value});
        const channel=await client.channels.fetch(item.channel_id);
        await renderItem(channel,data);
        return i.reply({content:action==='note'?'Progress update saved.':'Record updated.',ephemeral:true});
      }
    } catch(e) {
      logError('development hub interaction',e);
      const payload={content:'That development action failed. Please try again or contact staff.',ephemeral:true};
      if(i.deferred||i.replied) await i.followUp(payload).catch(()=>{});
      else await i.reply(payload).catch(()=>{});
    }
  });
}
