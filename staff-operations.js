import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, ChannelType } from 'discord.js';

const ROLE_ID='1587776567449362512';
const MAX_RECORDS=50;
const DISPLAY_RECORDS=8;
const CHANNELS=[
  ['staff-desk','✦ STAFF DESK','Your starting point: team overview and your own work.'],
  ['moderation','✦ MODERATION','Review open cases, submitted reports and case history.'],
  ['support','✦ SUPPORT','Find open tickets, claim status and your assigned tickets.'],
  ['staff-leave','✦ STAFF LEAVE','Review requests or check the status of your own leave.'],
  ['applications','✦ APPLICATIONS','Review applicants and check interview schedules.'],
  ['handover','✦ HANDOVER','Catch up on staff notes, activity and outstanding work.']
];

const PANELS={
  'staff-desk':[
    ['Overview','overview',ButtonStyle.Primary],
    ['My tickets','mytickets',ButtonStyle.Secondary],
    ['My leave','myleave',ButtonStyle.Secondary]
  ],
  moderation:[
    ['Open cases','cases',ButtonStyle.Primary],
    ['Reports','reports',ButtonStyle.Secondary],
    ['Case history','recentcases',ButtonStyle.Secondary]
  ],
  support:[
    ['Open tickets','tickets',ButtonStyle.Primary],
    ['Unclaimed','unclaimed',ButtonStyle.Success],
    ['My tickets','claimed',ButtonStyle.Secondary]
  ],
  'staff-leave':[
    ['Pending requests','pendingleave',ButtonStyle.Primary],
    ['My requests','myleave',ButtonStyle.Secondary],
    ['Past decisions','leavehistory',ButtonStyle.Secondary]
  ],
  applications:[
    ['Needs review','pendingapps',ButtonStyle.Primary],
    ['All applications','apphistory',ButtonStyle.Secondary],
    ['Interviews','interviews',ButtonStyle.Secondary]
  ],
  handover:[
    ['Latest notes','notes',ButtonStyle.Primary],
    ['Staff activity','activity',ButtonStyle.Secondary],
    ['Open work','overview',ButtonStyle.Secondary]
  ]
};

const safe=(v,n=140)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
const upper=v=>String(v??'').toUpperCase();
const isStaff=i=>Boolean(i.member?.roles?.cache?.has(ROLE_ID)||i.memberPermissions?.has(PermissionFlagsBits.Administrator));
const card=(title,description)=>new EmbedBuilder().setColor(0x263b57).setTitle(title).setDescription(description).setFooter({text:'SolaceCore • Staff Operations'});

function formatDate(value) {
  if(!value) return 'Date not set';
  const d=new Date(value);
  return Number.isNaN(d.getTime())?'Date not set':d.toLocaleDateString(undefined,{day:'2-digit',month:'short',year:'numeric'});
}
function list(rows,render,total=rows.length) {
  if(!rows.length) return 'Nothing to show right now.';
  const shown=rows.slice(0,DISPLAY_RECORDS).map((r,n)=>'**'+(n+1)+'.** '+render(r));
  const remaining=Math.max(0,total-shown.length);
  return shown.join('\n')+(remaining?'\n\n_'+remaining+' more in the latest '+MAX_RECORDS+' records._':'\n\n_'+shown.length+' shown • latest '+MAX_RECORDS+' records checked._');
}

export function installDevelopmentHub(client,supabase,guildId,logError=()=>{}) {
  async function get(table,columns='*') {
    const {data,error}=await supabase.from(table).select(columns).eq('guild_id',guildId).order('created_at',{ascending:false}).limit(MAX_RECORDS);
    if(error) throw error;
    return data||[];
  }

  async function respond(i,action) {
    await i.deferReply({ephemeral:true});
    let title='Staff Operations',body='';

    if(action==='overview') {
      const [tickets,leave,cases,apps]=await Promise.all([
        get('discord_tickets','id,status,claimed_by'),
        get('discord_staff_leave_requests','id,status'),
        get('discord_moderation_cases','id,status'),
        get('discord_staff_applications','id,status')
      ]);
      const openTickets=tickets.filter(x=>upper(x.status)==='OPEN');
      body=[
        '**Open tickets:** '+openTickets.length,
        '**Unclaimed tickets:** '+openTickets.filter(x=>!x.claimed_by).length,
        '**Pending leave:** '+leave.filter(x=>upper(x.status)==='PENDING').length,
        '**Open moderation cases:** '+cases.filter(x=>!['COMPLETED','REJECTED','CLOSED','APPROVED'].includes(upper(x.status))).length,
        '**Applications to review:** '+apps.filter(x=>['PENDING','SUBMITTED'].includes(upper(x.status))).length,
        '',
        '_Counts are based on the latest '+MAX_RECORDS+' records in each queue._'
      ].join('\n');
      title='Team overview';
    } else if(['tickets','unclaimed','claimed','mytickets'].includes(action)) {
      let rows=await get('discord_tickets','id,channel_id,opener_user_id,category,status,claimed_by,priority,created_at');
      rows=rows.filter(x=>upper(x.status)==='OPEN');
      if(action==='unclaimed') rows=rows.filter(x=>!x.claimed_by);
      if(action==='claimed'||action==='mytickets') rows=rows.filter(x=>x.claimed_by===i.user.id);
      title=action==='unclaimed'?'Unclaimed tickets':action==='claimed'||action==='mytickets'?'My assigned tickets':'Open tickets';
      body=list(rows,x=>(x.channel_id?'<#'+x.channel_id+'>':'Ticket')+' • '+safe(x.category||'General',35)+' • '+safe(x.priority||'Normal',12)+' • '+(x.claimed_by?'Claimed by <@'+x.claimed_by+'>':'**Unclaimed**'));
    } else if(action==='pendingleave'||action==='myleave'||action==='leavehistory') {
      let rows=await get('discord_staff_leave_requests','id,discord_user_id,starts_at,ends_at,status,reason,reviewed_by,created_at');
      if(action==='pendingleave') rows=rows.filter(x=>upper(x.status)==='PENDING');
      if(action==='myleave') rows=rows.filter(x=>x.discord_user_id===i.user.id);
      if(action==='leavehistory') rows=rows.filter(x=>upper(x.status)!=='PENDING');
      title=action==='pendingleave'?'Leave requests to review':action==='myleave'?'My leave requests':'Past leave decisions';
      body=list(rows,x=>'<@'+x.discord_user_id+'> • **'+safe(x.status,18)+'** • '+formatDate(x.starts_at)+' – '+formatDate(x.ends_at)+' • '+safe(x.reason||'No reason supplied',65));
    } else if(['cases','recentcases','reports'].includes(action)) {
      let rows=await get('discord_moderation_cases','id,target_user_id,target_tag,action,reason,status,claimed_by,created_at');
      if(action==='cases') rows=rows.filter(x=>!['COMPLETED','REJECTED','CLOSED','APPROVED'].includes(upper(x.status)));
      if(action==='reports') rows=rows.filter(x=>['PENDING','SUBMITTED','REPORTED','NEEDS_REVIEW'].includes(upper(x.status)));
      if(action==='recentcases') rows=rows.filter(x=>['COMPLETED','REJECTED','CLOSED','APPROVED'].includes(upper(x.status)));
      title=action==='cases'?'Open moderation cases':action==='reports'?'Reports to review':'Case history';
      body=list(rows,x=>'#'+String(x.id).slice(0,8)+' • '+(x.target_user_id?'<@'+x.target_user_id+'>':safe(x.target_tag,30))+' • '+safe(x.action||'Report',22)+' • **'+safe(x.status,18)+'** • '+safe(x.reason,65));
    } else if(['notes','activity'].includes(action)) {
      const rows=await get('discord_staff_records','id,discord_user_id,action,details,actor_id,created_at');
      title=action==='notes'?'Latest staff notes':'Recent staff activity';
      body=list(rows,x=>'<@'+(x.actor_id||x.discord_user_id)+' > • **'+safe(x.action,35)+'** • '+safe(JSON.stringify(x.details||{}),95));
      body=body.replace(/<@([0-9]+) >/g,'<@$1>');
    } else if(action==='pendingapps'||action==='apphistory') {
      let rows=await get('discord_staff_applications','id,discord_user_id,discord_tag,position,status,reviewer_id,created_at');
      if(action==='pendingapps') rows=rows.filter(x=>['PENDING','SUBMITTED'].includes(upper(x.status)));
      title=action==='pendingapps'?'Applications needing review':'All recent applications';
      body=list(rows,x=>'<@'+x.discord_user_id+'> • '+safe(x.position||'General',30)+' • **'+safe(x.status,18)+'** • #'+String(x.id).slice(0,8));
    } else if(action==='interviews') {
      const rows=await get('discord_staff_interviews','id,candidate_discord_user_id,interviewer_discord_user_id,scheduled_at,status,channel_id');
      title='Interview schedule';
      body=list(rows,x=>'<@'+x.candidate_discord_user_id+'> • **'+safe(x.status,18)+'** • '+formatDate(x.scheduled_at)+' • '+(x.channel_id?'<#'+x.channel_id+'>':'No channel linked'));
    }

    return i.editReply({embeds:[card(title,body||'Nothing to show right now.')],allowedMentions:{parse:[]}});
  }

  async function syncPanels() {
    await new Promise(resolve=>setTimeout(resolve,15000));
    const guild=await client.guilds.fetch(guildId);
    await guild.channels.fetch();
    let synced=0;
    for(const [key,title,description] of CHANNELS) {
      const channel=guild.channels.cache.find(c=>c.type===ChannelType.GuildText&&c.parentId==='1588256793656823859'&&c.name===key);
      if(!channel) { console.warn('[SolaceCore StaffOps] Missing channel '+key); continue; }
      const marker='solace-staff-operations-'+key+'-v2';
      const panel=card(title,description+'\n\n**How to use:** Choose one button below. Results are private to you; normal channel chat stays available.').setFooter({text:marker+' • Lists check the latest '+MAX_RECORDS+' records'});
      const actions=PANELS[key]||[];
      const buttons=actions.map(([label,action,style])=>new ButtonBuilder().setCustomId('staffops_'+key+'_'+action).setLabel(label).setStyle(style));
      const rows=[];
      for(let n=0;n<buttons.length;n+=3) rows.push(new ActionRowBuilder().addComponents(buttons.slice(n,n+3)));
      const recent=await channel.messages.fetch({limit:50});
      const old=[...recent.values()].find(m=>m.author.id===client.user.id&&m.embeds.some(e=>(e.footer?.text?.includes(marker)||e.footer?.text?.includes('solace-staff-operations-'+key+'-v1'))));
      if(old) await old.edit({embeds:[panel],components:rows,allowedMentions:{parse:[]}});
      else await channel.send({embeds:[panel],components:rows,allowedMentions:{parse:[]}});
      synced++;
    }
    console.log('[SolaceCore StaffOps] '+synced+'/'+CHANNELS.length+' simplified staff panels synced.');
  }

  client.once('clientReady',()=>syncPanels().catch(e=>logError('staff operations panel sync',e)));
  client.on('interactionCreate',async i=>{
    if(!i.isButton()||!i.customId.startsWith('staffops_')) return;
    try {
      if(!isStaff(i)) return i.reply({content:'This panel is for staff members only.',ephemeral:true});
      await respond(i,i.customId.split('_').slice(2).join('_'));
    } catch(e) {
      logError('staff operations interaction',e);
      const p={content:'Could not load this list. Please try again in a moment or contact management.',ephemeral:true};
      if(i.deferred||i.replied) await i.followUp(p).catch(()=>{});
      else await i.reply(p).catch(()=>{});
    }
  });
}
