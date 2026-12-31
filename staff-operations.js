import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, ChannelType } from 'discord.js';
const ROLE_ID='1587776567449362512';
const CHANNELS=[
 ['staff-desk','STAFF DESK','Daily staff overview, useful queues and quick links.'],
 ['moderation','MODERATION','Review moderation cases, reports and member history.'],
 ['support','SUPPORT','Track open tickets, unclaimed requests and staff workload.'],
 ['staff-leave','STAFF LEAVE','Review leave requests and check your own leave status.'],
 ['applications','APPLICATIONS','Track staff applications and interview progress.'],
 ['handover','HANDOVER','Staff notes, recent activity and shift handovers.']
];
const safe=(v,n=180)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
const isStaff=i=>Boolean(i.member?.roles?.cache?.has(ROLE_ID)||i.memberPermissions?.has(PermissionFlagsBits.Administrator));
const card=(title,description)=>new EmbedBuilder().setColor(0x263b57).setTitle(title).setDescription(description).setFooter({text:'SolaceCore • Staff Operations'}).setTimestamp();
export function installDevelopmentHub(client,supabase,guildId,logError=()=>{}) {
 async function get(table,columns='*',limit=25) {
  const {data,error}=await supabase.from(table).select(columns).eq('guild_id',guildId).order('created_at',{ascending:false}).limit(limit);
  if(error) throw error; return data||[];
 }
 const lineList=(rows,fn)=>rows.length?rows.map((r,n)=>'**'+(n+1)+'.** '+fn(r)).join('\n'):'No records found.';
 async function respond(i,action) {
  await i.deferReply({ephemeral:true});
  let title='Staff Operations',body='';
  if(action==='overview') {
   const [t,l,c,a]=await Promise.all([get('discord_tickets','id,status,claimed_by',50),get('discord_staff_leave_requests','id,status',50),get('discord_moderation_cases','id,status',50),get('discord_staff_applications','id,status',50)]);
   title='Staff Desk • Live overview';
   body='**Open tickets:** '+t.filter(x=>x.status==='OPEN').length+'\n**Unclaimed tickets:** '+t.filter(x=>x.status==='OPEN'&&!x.claimed_by).length+'\n**Pending leave:** '+l.filter(x=>x.status==='PENDING').length+'\n**Moderation cases (latest 50):** '+c.length+'\n**Pending applications:** '+a.filter(x=>String(x.status).toUpperCase()==='PENDING').length;
  } else if(['tickets','unclaimed','claimed','mytickets','ticketstats'].includes(action)) {
   let rows=await get('discord_tickets','id,channel_id,opener_user_id,category,status,claimed_by,priority,created_at',50);
   rows=rows.filter(x=>x.status==='OPEN');
   if(action==='unclaimed') rows=rows.filter(x=>!x.claimed_by);
   if(action==='claimed'||action==='mytickets') rows=rows.filter(x=>x.claimed_by===i.user.id);
   title='Support • '+action;
   body=action==='ticketstats'?'**Open:** '+rows.length+'\n**Unclaimed:** '+rows.filter(x=>!x.claimed_by).length+'\n**Claimed:** '+rows.filter(x=>x.claimed_by).length:lineList(rows,x=>'<#'+x.channel_id+'> • '+safe(x.category,40)+' • '+safe(x.priority||'NORMAL',15)+' • '+(x.claimed_by?'<@'+x.claimed_by+'>':'Unclaimed'));
  } else if(['pendingleave','myleave','leavehistory'].includes(action)) {
   let rows=await get('discord_staff_leave_requests','id,discord_user_id,starts_at,ends_at,status,reason,reviewed_by,created_at',40);
   if(action==='pendingleave') rows=rows.filter(x=>x.status==='PENDING');
   if(action==='myleave') rows=rows.filter(x=>x.discord_user_id===i.user.id);
   title='Staff Leave • '+action;
   body=lineList(rows,x=>'<@'+x.discord_user_id+'> • **'+safe(x.status,20)+'** • '+new Date(x.starts_at).toLocaleString()+' • '+safe(x.reason,80));
  } else if(['cases','recentcases'].includes(action)) {
   let rows=await get('discord_moderation_cases','id,target_user_id,target_tag,action,reason,status,claimed_by,created_at',40);
   if(action==='cases') rows=rows.filter(x=>!['COMPLETED','REJECTED','CLOSED'].includes(String(x.status||'').toUpperCase()));
   title='Moderation • '+action;
   body=lineList(rows,x=>'#'+String(x.id).slice(0,8)+' • '+(x.target_user_id?'<@'+x.target_user_id+'>':safe(x.target_tag,35))+' • '+safe(x.action,25)+' • '+safe(x.status,18)+' • '+safe(x.reason,75));
  } else if(action==='reports') {
   const rows=await get('discord_moderation_cases','id,target_user_id,target_tag,action,reason,status,created_at',30);
   title='Moderation Report Queue'; body=lineList(rows,x=>'#'+String(x.id).slice(0,8)+' • '+(x.target_user_id?'<@'+x.target_user_id+'>':safe(x.target_tag,35))+' • '+safe(x.action,25)+' • '+safe(x.status,18)+' • '+safe(x.reason,75));
  } else if(['notes','activity'].includes(action)) {
   const rows=await get('discord_staff_records','id,discord_user_id,action,details,actor_id,created_at',30);
   title=action==='notes'?'Staff Notes':'Recent Staff Activity';
   body=lineList(rows,x=>'<@'+(x.actor_id||x.discord_user_id)+'> • **'+safe(x.action,40)+'** • '+safe(JSON.stringify(x.details||{}),100));
  } else if(['pendingapps','apphistory'].includes(action)) {
   let rows=await get('discord_staff_applications','id,discord_user_id,discord_tag,position,status,reviewer_id,created_at',40);
   if(action==='pendingapps') rows=rows.filter(x=>String(x.status||'').toUpperCase()==='PENDING');
   title='Staff Applications • '+action; body=lineList(rows,x=>'<@'+x.discord_user_id+'> • '+safe(x.position,40)+' • **'+safe(x.status,20)+'** • '+String(x.id).slice(0,8));
  } else if(action==='interviews') {
   const rows=await get('discord_staff_interviews','id,candidate_discord_user_id,interviewer_discord_user_id,scheduled_at,status,channel_id',30);
   title='Staff Interviews'; body=lineList(rows,x=>'<@'+x.candidate_discord_user_id+'> • '+safe(x.status,18)+' • '+(x.scheduled_at?new Date(x.scheduled_at).toLocaleString():'Unscheduled')+' • '+(x.channel_id?'<#'+x.channel_id+'>':'No channel'));
  }
  return i.editReply({embeds:[card(title,body||'No matching records.')],allowedMentions:{parse:[]}});
 }
 async function syncPanels() {
  await new Promise(resolve=>setTimeout(resolve,15000));
  const guild=await client.guilds.fetch(guildId); await guild.channels.fetch();
  let synced=0;
  for(const [key,title,description] of CHANNELS) {
   const channel=guild.channels.cache.find(c=>c.type===ChannelType.GuildText&&c.name===key);
   if(!channel) { console.warn('[SolaceCore StaffOps] Missing channel '+key); continue; }
   const marker='solace-staff-operations-'+key+'-v1';
   const panel=card('✦ '+title,description+'\n\nUse the buttons for live staff queues. Normal staff chat remains enabled.').setFooter({text:marker+' • SolaceCore Staff Operations'});
   const actions={
    'staff-desk':[['Overview','overview'],['My tickets','mytickets'],['My leave','myleave'],['Recent activity','activity']],
    moderation:[['Open cases','cases'],['Recent cases','recentcases'],['Reports','reports'],['Member notes','notes']],
    support:[['Open tickets','tickets'],['Unclaimed','unclaimed'],['My tickets','claimed'],['Ticket stats','ticketstats']],
    'staff-leave':[['Pending requests','pendingleave'],['My requests','myleave'],['Recent decisions','leavehistory']],
    applications:[['Pending applications','pendingapps'],['Recent applications','apphistory'],['Interviews','interviews']],
    handover:[['Staff activity','activity'],['Recent notes','notes'],['Open cases','cases'],['Open tickets','tickets']]
   }[key]||[];
   const rows=[];
   for(let n=0;n<actions.length;n+=4) rows.push(new ActionRowBuilder().addComponents(actions.slice(n,n+4).map(([label,action])=>new ButtonBuilder().setCustomId('staffops_'+key+'_'+action).setLabel(label).setStyle(ButtonStyle.Secondary))));
   const recent=await channel.messages.fetch({limit:50});
   const old=[...recent.values()].find(m=>m.author.id===client.user.id&&m.embeds.some(e=>e.footer?.text?.includes(marker)));
   if(old) await old.edit({embeds:[panel],components:rows,allowedMentions:{parse:[]}});
   else await channel.send({embeds:[panel],components:rows,allowedMentions:{parse:[]}});
   synced++;
  }
  console.log('[SolaceCore StaffOps] '+synced+'/'+CHANNELS.length+' staff operations panels synced.');
 }
 client.once('clientReady',()=>syncPanels().catch(e=>logError('staff operations panel sync',e)));
 client.on('interactionCreate',async i=>{
  if(!i.isButton()||!i.customId.startsWith('staffops_')) return;
  try {
   if(!isStaff(i)) return i.reply({content:'You need the shared staff role to use this panel.',ephemeral:true});
   await respond(i,i.customId.split('_').slice(2).join('_'));
  } catch(e) {
   logError('staff operations interaction',e);
   const p={content:'Could not load that staff view. Please try again or contact management.',ephemeral:true};
   if(i.deferred||i.replied) await i.followUp(p).catch(()=>{}); else await i.reply(p).catch(()=>{});
  }
 });
}
