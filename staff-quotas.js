import {
  SlashCommandBuilder, REST, Routes, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle
} from 'discord.js';

const STAFF_ROLE='1587776567449362512';
const STAFF_ROLE_IDS=new Set(['1587776567449362512','1576974653933752453','1576974656840138863','1576974678776352848','1576974687240585347','1576974695645847573','1587750613263847445','1588221823055823080']);
const OWNER_ROLE='1576974641329868941';
const CO_OWNER_ROLE='1576974650695491716';
const ACTIVITY_CHANNEL='1588274574032637982';
const QUOTA_CHANNEL='1588274666823360532';
const REMINDER_CHANNEL='1576974953616646208';
const TRACKED_CHAT_CHANNELS=new Set(['1585716736467140640','1576974959366901770']);
const PARTNER_ANNOUNCEMENT_CHANNEL='1577664856625127434';
const MIN_MESSAGES_PARTNER=20;
const MIN_MESSAGES_ALTERNATE=50;
const safe=(v,n=120)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);

const QUOTA_LAUNCH_DATE='2027-01-04';
function currentWeekStartIST() {
  const local=new Date(Date.now()+330*60*1000);
  const today=local.toISOString().slice(0,10);
  if(today<QUOTA_LAUNCH_DATE) return QUOTA_LAUNCH_DATE;
  const day=local.getUTCDay();
  local.setUTCDate(local.getUTCDate()-((day+6)%7));
  local.setUTCHours(0,0,0,0);
  return local.toISOString().slice(0,10);
}
function isEligible(member) {
  const roles=member?.roles?.cache;
  return Boolean(roles&&[...STAFF_ROLE_IDS].some(id=>roles.has(id))&&!roles.has(OWNER_ROLE)&&!roles.has(CO_OWNER_ROLE));
}
function quotaPassed(messages,partnerships) {
  return (messages>=MIN_MESSAGES_PARTNER&&partnerships>=1)||messages>=MIN_MESSAGES_ALTERNATE;
}
function extractInvite(text) {
  return String(text||'').match(/https?:\/\/(?:www\.)?(?:discord\.gg\/[A-Za-z0-9-]+|discord(?:app)?\.com\/invite\/[A-Za-z0-9-]+)/i)?.[0]||null;
}
function quotaButtonRows() {
  const items=[
    ['my','My Quota','📊',ButtonStyle.Primary],['progress','Staff Progress','👥',ButtonStyle.Primary],['submit','Submit Partnership','🤝',ButtonStyle.Success],['rules','Quota Rules','📜',ButtonStyle.Secondary],['refresh','Refresh Panel','🔄',ButtonStyle.Secondary],
    ['leaderboard','Leaderboard','🏆',ButtonStyle.Primary],['standing','My Standing','📍',ButtonStyle.Secondary],['qualified','Qualified Staff','✅',ButtonStyle.Success],['inprogress','Needs Progress','⏳',ButtonStyle.Secondary],['partners','Partnership Stats','🤝',ButtonStyle.Secondary],
    ['channels','Tracked Channels','💬',ButtonStyle.Secondary],['summary','Weekly Summary','🗓️',ButtonStyle.Secondary],['activity','Activity Snapshot','⚡',ButtonStyle.Secondary],['eligibility','Eligibility Check','🔎',ButtonStyle.Secondary],['howto','How to Qualify','🎯',ButtonStyle.Secondary],
    ['faq','Quota FAQ','❔',ButtonStyle.Secondary],['directory','Staff Directory','📋',ButtonStyle.Secondary],['refreshme','Refresh My View','♻️',ButtonStyle.Secondary]
  ];
  return [0,1,2,3].map(n=>new ActionRowBuilder().addComponents(...items.slice(n*5,n*5+5).map(([id,label,emoji,style])=>new ButtonBuilder().setCustomId('quota:'+id).setLabel(label).setEmoji(emoji).setStyle(style))));
}
function weekEmbed(weekStart,lines) {
  const embed=new EmbedBuilder().setColor(0x67d5ff).setTitle('✦ SOLACECORE • WEEKLY STAFF QUOTA')
    .setDescription('**WEEK OF:** '+weekStart+' · India Standard Time\n**Quota tracking begins:** Monday, 4 January 2027\n\nThis is the permanent live weekly staff quota command centre. This message updates in place; it is not reposted each week.')
    .addFields(
      {name:'🎯 QUALIFICATION',value:'**ROUTE A** · 20 tracked messages **+** 1 verified partnership\n**ROUTE B** · 50 tracked messages · no partnership required',inline:false},
      {name:'💬 TRACKED CHATS',value:'Only messages in <#1585716736467140640> and <#1576974959366901770> count. Other channels do not contribute to quota.',inline:false},
      {name:'👑 QUOTA EXEMPTIONS',value:'Eligible SolaceCore staff team members are tracked. **Owners and Co-Owners are fully exempt from weekly quota tracking**, even if they also hold a shared staff role. They are still included in the separate weekly Staff Activity check-in. No automatic rank changes or demotions are performed.',inline:false}
    );
  const chunks=[];
  for(let i=0;i<lines.length;i+=10) chunks.push(lines.slice(i,i+10).join('\n'));
  if(!chunks.length) chunks.push('No eligible staff members found.');
  chunks.forEach((value,index)=>embed.addFields({name:index===0?'📈 STAFF PROGRESS':'📈 STAFF PROGRESS · CONTINUED '+(index+1),value,inline:false}));
  return embed.setFooter({text:'solace-staff-quota-permanent-v1 • Week '+weekStart+' • Use /quota-status for private progress'}).setTimestamp();
}

export function installStaffQuotas(client,supabase,guildId,token,logError=()=>{}) {
  const commands=[
    new SlashCommandBuilder().setName('quota-status').setDescription('View your current weekly staff quota progress'),
    new SlashCommandBuilder().setName('quota-partnership').setDescription('Submit an accepted partnership announcement for quota credit')
      .addUserOption(o=>o.setName('staff_member').setDescription('Staff member who secured this partnership').setRequired(true))
      .addStringOption(o=>o.setName('partner_name').setDescription('Partner community name').setMaxLength(80).setRequired(true))
      .addStringOption(o=>o.setName('announcement_link').setDescription('Link to the accepted announcement message').setMaxLength(300).setRequired(true))
  ].map(x=>x.toJSON());

  client.once('clientReady',async()=>{
    try {
      const rest=new REST({version:'10'}).setToken(token);
      const route=Routes.applicationGuildCommands(client.user.id,guildId);
      const existing=await rest.get(route);
      for(const desired of commands) {
        const current=(existing||[]).find(x=>x.name===desired.name);
        if(current) {
          const sig=x=>JSON.stringify({description:x.description,options:(x.options||[]).map(o=>({name:o.name,description:o.description,type:o.type,required:!!o.required,max_length:o.max_length??null}))});
          if(sig(current)!==sig(desired)) await rest.patch(Routes.applicationGuildCommand(client.user.id,guildId,current.id),{body:desired});
        } else {
          try { await rest.post(route,{body:desired}); }
          catch(e) { logError('staff quota command registration '+desired.name,e); }
        }
      }
      console.log('[SolaceCore StaffQuota] Quota commands reconciled.');
    } catch(e) { logError('staff quota command registration',e); }
    await syncApprovedPartners().catch(e=>logError('approved partner quota sync',e));
    await syncQuotaCentre().catch(e=>logError('staff quota report',e));
    await syncReminders().catch(e=>logError('staff quota reminders',e));
    setInterval(()=>syncApprovedPartners().catch(e=>logError('approved partner quota sync',e)),15*60*1000);
    setInterval(()=>syncQuotaCentre().catch(e=>logError('staff quota report',e)),15*60*1000);
    setInterval(()=>syncReminders().catch(e=>logError('staff quota reminders',e)),60*60*1000);
  });

  async function getProgress(weekStart) {
    const [{data:messages,error:messageError},{data:partners,error:partnerError}] = await Promise.all([
      supabase.from('discord_staff_quota_messages').select('discord_user_id').eq('guild_id',guildId).eq('week_start',weekStart).limit(10000),
      supabase.from('discord_staff_quota_partnerships').select('discord_user_id').eq('guild_id',guildId).eq('week_start',weekStart).limit(5000)
    ]);
    if(messageError) throw messageError;
    if(partnerError) throw partnerError;
    const counts=new Map();
    for(const row of messages||[]) { const x=counts.get(row.discord_user_id)||{messages:0,partnerships:0};x.messages++;counts.set(row.discord_user_id,x); }
    for(const row of partners||[]) { const x=counts.get(row.discord_user_id)||{messages:0,partnerships:0};x.partnerships++;counts.set(row.discord_user_id,x); }
    return counts;
  }

  async function syncApprovedPartners() {
    const weekStart=currentWeekStartIST();
    const start=new Date(weekStart+'T00:00:00+05:30');
    const end=new Date(start.getTime()+7*86400000);
    const {data:approved,error}=await supabase.from('discord_partners')
      .select('id,server_name,applicant_user_id,invite_url,announcement_channel_id,announcement_message_id,status,reviewed_at')
      .eq('guild_id',guildId).eq('status','APPROVED')
      .gte('reviewed_at',start.toISOString()).lt('reviewed_at',end.toISOString()).limit(500);
    if(error) throw error;
    let credited=0;
    for(const partner of approved||[]) {
      if(!partner.applicant_user_id||!partner.invite_url||!partner.announcement_channel_id||!partner.announcement_message_id) continue;
      const member=await client.guilds.cache.get(guildId)?.members.fetch(partner.applicant_user_id).catch(()=>null);
      if(!isEligible(member)) continue;
      const channel=await client.channels.fetch(partner.announcement_channel_id).catch(()=>null);
      if(!channel?.isTextBased()||channel.guildId!==guildId) continue;
      const message=await channel.messages.fetch(partner.announcement_message_id).catch(()=>null);
      if(!message) continue;
      const body=[message.content,...message.embeds.map(e=>[e.title,e.description,...(e.fields||[]).flatMap(x=>[x.name,x.value])].filter(Boolean).join(' '))].join(' ');
      const invite=extractInvite(body);
      if(!invite||!body.toLowerCase().includes(String(partner.server_name||'').toLowerCase())) continue;
      const url='https://discord.com/channels/'+guildId+'/'+partner.announcement_channel_id+'/'+partner.announcement_message_id;
      const {error:insertError}=await supabase.from('discord_staff_quota_partnerships').upsert({
        guild_id:guildId,discord_user_id:partner.applicant_user_id,partner_name:partner.server_name,
        invite_url:invite,announcement_url:url,source_type:'SOLACECORE_APPROVED',
        verified_by:partner.reviewed_by||'SYSTEM',week_start:weekStart,
        verified_at:partner.reviewed_at||new Date().toISOString()
      },{onConflict:'announcement_url',ignoreDuplicates:true});
      if(insertError) throw insertError;
      credited++;
    }
    const partnerChannel=await client.channels.fetch(PARTNER_ANNOUNCEMENT_CHANNEL).catch(()=>null);
    if(partnerChannel?.isTextBased()) {
      const recent=await partnerChannel.messages.fetch({limit:100});
      for(const announcement of recent.values()) {
        if(announcement.createdTimestamp<start.getTime()||announcement.createdTimestamp>=end.getTime()) continue;
        const body=[announcement.content,...announcement.embeds.map(e=>[e.title,e.description,...(e.fields||[]).flatMap(x=>[x.name,x.value])].filter(Boolean).join(' '))].join(' ');
        const invite=extractInvite(body);
        if(!invite) continue;
        const mentioned=[...new Set([...(body.matchAll(/<@!?(\d+)>/g))].map(x=>x[1]))];
        let creditedMember=null;
        if(!announcement.author.bot) {
          const authorMember=await announcement.guild.members.fetch(announcement.author.id).catch(()=>null);
          if(isEligible(authorMember)) creditedMember=authorMember;
        }
        if(!creditedMember&&mentioned.length) {
          const candidates=[];
          for(const id of mentioned) {
            const m=await announcement.guild.members.fetch(id).catch(()=>null);
            if(isEligible(m)) candidates.push(m);
          }
          if(candidates.length===1) creditedMember=candidates[0];
        }
        if(!creditedMember) continue;
        const namedField=announcement.embeds.flatMap(e=>e.fields||[]).find(x=>/partner|server|community/i.test(x.name));
        const partnerName=safe(namedField?.value||announcement.embeds.find(e=>e.title)?.title||announcement.content.split('\n')[0]||'External partner',80);
        const url='https://discord.com/channels/'+guildId+'/'+announcement.channelId+'/'+announcement.id;
        const {error:externalError}=await supabase.from('discord_staff_quota_partnerships').upsert({
          guild_id:guildId,discord_user_id:creditedMember.id,partner_name:partnerName,
          invite_url:invite,announcement_url:url,source_type:announcement.author.bot?'EXTERNAL_BOT':'EXTERNAL_USER',
          verified_by:announcement.author.id,week_start:weekStart,verified_at:announcement.createdAt.toISOString()
        },{onConflict:'announcement_url',ignoreDuplicates:true});
        if(externalError) throw externalError;
        credited++;
      }
    }
    console.log('[SolaceCore StaffQuota] Checked '+(approved||[]).length+' approved partner record(s) and scanned the official partner feed; '+credited+' announcement(s) verified for quota.');
  }

  async function eligibleMembers() {
    const guild=await client.guilds.fetch(guildId);
    const members=guild.members.cache.size>=guild.memberCount?guild.members.cache:await guild.members.fetch();
    return [...members.values()].filter(isEligible);
  }

  async function syncQuotaCentre() {
    const weekStart=currentWeekStartIST(),members=await eligibleMembers(),counts=await getProgress(weekStart);
    const rows=members.map(m=>({member:m,...(counts.get(m.id)||{messages:0,partnerships:0})}))
      .sort((a,b)=>Number(quotaPassed(b.messages,b.partnerships))-Number(quotaPassed(a.messages,a.partnerships))||b.messages-a.messages);
    const lines=rows.map(x=>(quotaPassed(x.messages,x.partnerships)?'✅':'▫️')+' **'+safe(x.member.displayName,45)+'** — '+x.messages+'/50 messages · '+x.partnerships+'/1 partnership'+(quotaPassed(x.messages,x.partnerships)?' · **Qualified**':''));
    const channel=await client.channels.fetch(QUOTA_CHANNEL).catch(()=>null);
    if(!channel?.isTextBased()) throw new Error('Configured #staff-quotas channel is unavailable.');
    const panel=weekEmbed(weekStart,lines);
    const recent=await channel.messages.fetch({limit:50});
    const previous=[...recent.values()].find(m=>m.author.id===client.user.id&&m.embeds.some(e=>e.footer?.text?.includes('solace-staff-quota-permanent-v1')||e.footer?.text?.includes('solace-staff-quota-week-')));
    if(previous) await previous.edit({embeds:[panel],components:quotaButtonRows(),allowedMentions:{parse:[]}});
    else await channel.send({embeds:[panel],components:quotaButtonRows(),allowedMentions:{parse:[]}});
    console.log('[SolaceCore StaffQuota] Weekly quota centre synced for '+weekStart+' ('+members.length+' eligible staff).');
  }

  async function syncReminders() {
    const weekStart=currentWeekStartIST();
    const today=new Date(Date.now()+330*60*1000).toISOString().slice(0,10);
    if(today<weekStart) return;
    const members=await eligibleMembers(),counts=await getProgress(weekStart);
    const channel=await client.channels.fetch(REMINDER_CHANNEL).catch(()=>null);
    if(!channel?.isTextBased()) throw new Error('Configured quota reminder channel is unavailable.');
    const now=Date.now(),eligibleForReminder=[];
    for(const member of members) {
      const progress=counts.get(member.id)||{messages:0,partnerships:0};
      const {data:prior,error}=await supabase.from('discord_staff_quota_reminders').select('last_reminded_at').eq('guild_id',guildId).eq('discord_user_id',member.id).eq('week_start',weekStart).maybeSingle();
      if(error) throw error;
      if(prior?.last_reminded_at&&now-new Date(prior.last_reminded_at).getTime()<7*24*60*60*1000) continue;
      eligibleForReminder.push({member,...progress});
    }
    if(!eligibleForReminder.length) return;
    const chunks=[];let current=''; 
    for(const x of eligibleForReminder) {
      const line='<@'+x.member.id+'> — '+x.messages+'/50 messages, '+x.partnerships+'/1 verified partnership'+(quotaPassed(x.messages,x.partnerships)?' • ✅ Qualified':' • ⏳ In progress')+'.';
      if((current+'\n'+line).length>1700) { chunks.push(current);current=''; }
      current+=(current?'\n':'')+line;
    }
    if(current) chunks.push(current);
    for(let index=0;index<chunks.length;index++) {
      const rolePing=index===0?'<@'+STAFF_ROLE+'> ':'';
      const userIds=[...chunks[index].matchAll(/<@(\\d+)>/g)].map(x=>x[1]);
      await channel.send({content:rolePing+'✦ **Weekly staff quota reminder**\\nEligible non-owner staff are individually mentioned below. Owners and Co-Owners are excluded.\\nChat tracking: <#1585716736467140640> and <#1576974959366901770>.\\nQualify with **20 messages + 1 verified partnership** or **50 messages**.\\n'+chunks[index],allowedMentions:{roles:index===0?[STAFF_ROLE]:[],users:userIds}});
    }
    const timestamp=new Date().toISOString();
    for(const x of eligibleForReminder) {
      const {error}=await supabase.from('discord_staff_quota_reminders').upsert({guild_id:guildId,discord_user_id:x.member.id,week_start:weekStart,last_reminded_at:timestamp,last_status:x.messages+':'+x.partnerships},{onConflict:'guild_id,discord_user_id,week_start'});
      if(error) throw error;
    }
  }

  client.on('messageCreate',async message=>{
    if(!message.guild||message.guild.id!==guildId||!TRACKED_CHAT_CHANNELS.has(message.channelId)||message.author.bot||message.webhookId||!String(message.content||'').trim()) return;
    try {
      const today=new Date(Date.now()+330*60*1000).toISOString().slice(0,10);
      if(today<QUOTA_LAUNCH_DATE) return;
      const member=message.member||await message.guild.members.fetch(message.author.id).catch(()=>null);
      if(!isEligible(member)) return;
      const weekStart=currentWeekStartIST();
      const {error}=await supabase.from('discord_staff_quota_messages').upsert({
        message_id:message.id,guild_id:guildId,discord_user_id:message.author.id,channel_id:message.channelId,week_start:weekStart,created_at:message.createdAt.toISOString()
      },{onConflict:'message_id',ignoreDuplicates:true});
      if(error) throw error;
      const {error:activityError}=await supabase.from('discord_staff_records').insert({
        guild_id:guildId,discord_user_id:message.author.id,actor_id:message.author.id,action:'MESSAGE',
        details:{channel_id:message.channelId,message_id:message.id},created_at:message.createdAt.toISOString()
      });
      if(activityError&&activityError.code!=='23505') logError('staff message activity record',activityError);
    } catch(e) { logError('staff quota message tracking',e); }
  });

  client.on('interactionCreate',async i=>{
    try {
      if(i.isButton()&&i.customId.startsWith('quota:')) {
        const action=i.customId.slice(6),member=await i.guild.members.fetch(i.user.id).catch(()=>null);
        if(action==='submit') {
          if(!isEligible(member)) return i.reply({content:'Only eligible non-owner staff can submit partnership credit.',ephemeral:true});
          const modal=new ModalBuilder().setCustomId('quota:partnership-modal').setTitle('Submit verified partnership');
          const partner=new TextInputBuilder().setCustomId('partner_name').setLabel('Partner community name').setStyle(TextInputStyle.Short).setMaxLength(80).setRequired(true);
          const staff=new TextInputBuilder().setCustomId('staff_member_id').setLabel('Credited staff member ID').setStyle(TextInputStyle.Short).setMaxLength(24).setRequired(true).setValue(i.user.id);
          const link=new TextInputBuilder().setCustomId('announcement_link').setLabel('Accepted announcement message link').setStyle(TextInputStyle.Short).setMaxLength(300).setRequired(true);
          return i.showModal(modal.addComponents(new ActionRowBuilder().addComponents(partner),new ActionRowBuilder().addComponents(staff),new ActionRowBuilder().addComponents(link)));
        }
        const week=currentWeekStartIST(),counts=await getProgress(week),members=await eligibleMembers();
        const rows=members.map(m=>({member:m,...(counts.get(m.id)||{messages:0,partnerships:0})}));
        const mine=rows.find(x=>x.member.id===i.user.id)||{messages:0,partnerships:0};
        const passed=rows.filter(x=>quotaPassed(x.messages,x.partnerships));
        const sorted=[...rows].sort((x,y)=>y.messages-x.messages||y.partnerships-x.partnerships);
        const fmt=x=>'<@'+x.member.id+'> · '+x.messages+'/50 messages · '+x.partnerships+'/1 partnership'+(quotaPassed(x.messages,x.partnerships)?' · ✅ Qualified':'');
        let title='✦ Quota Command Centre',description='';
        switch(action) {
          case 'my': case 'refreshme': title='📊 Your Quota'; description=isEligible(member)?'**Week:** '+week+' (IST)\n**Messages:** '+mine.messages+'/50\n**Partnerships:** '+mine.partnerships+'/1\n**Status:** '+(quotaPassed(mine.messages,mine.partnerships)?'✅ Qualified':'⏳ In progress'):'You are exempt from quota tracking.'; break;
          case 'progress': case 'directory': title=action==='progress'?'👥 Staff Progress':'📋 Eligible Staff Directory'; description=rows.slice(0,20).map(fmt).join('\n')||'No eligible staff found.'; break;
          case 'leaderboard': title='🏆 Weekly Leaderboard'; description=sorted.slice(0,15).map((x,n)=>(n+1)+'. '+fmt(x)).join('\n')||'No progress recorded yet.'; break;
          case 'standing': title='📍 Your Standing'; description=isEligible(member)?'Rank **#'+(sorted.findIndex(x=>x.member.id===i.user.id)+1)+'** of '+rows.length+' eligible staff.\n'+fmt(mine):'You are exempt from quota ranking.'; break;
          case 'qualified': title='✅ Qualified Staff'; description=passed.map(fmt).join('\n')||'No staff have qualified yet.'; break;
          case 'inprogress': title='⏳ Needs Progress'; description=rows.filter(x=>!quotaPassed(x.messages,x.partnerships)).map(fmt).join('\n')||'Everyone is qualified.'; break;
          case 'partners': title='🤝 Partnership Stats'; description='**Verified partnerships:** '+rows.reduce((n,x)=>n+x.partnerships,0)+'\n**Staff with a partnership:** '+rows.filter(x=>x.partnerships>0).length; break;
          case 'channels': title='💬 Tracked Chats'; description='Only <#1585716736467140640> and <#1576974959366901770> count. Other channels do not contribute.'; break;
          case 'summary': title='🗓️ Weekly Summary'; description='**Week:** '+week+' (IST)\n**Eligible:** '+rows.length+'\n**Qualified:** '+passed.length+'\n**Messages:** '+rows.reduce((n,x)=>n+x.messages,0)+'\n**Partnerships:** '+rows.reduce((n,x)=>n+x.partnerships,0); break;
          case 'activity': title='⚡ Activity Snapshot'; description='**Tracked messages:** '+rows.reduce((n,x)=>n+x.messages,0)+'\n**Active staff:** '+rows.filter(x=>x.messages>0).length+'\n**No messages yet:** '+rows.filter(x=>x.messages===0).length; break;
          case 'eligibility': title='🔎 Eligibility'; description=isEligible(member)?'✅ You are eligible for quota tracking.':'You are not eligible: Owners and Co-Owners are exempt; other staff must hold the shared staff role.'; break;
          case 'rules': case 'howto': title='🎯 Quota Rules'; description='**Route A:** 20 messages in tracked chats + 1 verified partnership.\n**Route B:** 50 messages in tracked chats.\nOwners and Co-Owners are exempt. Bot messages do not count. No automatic rank changes or demotions.'; break;
          case 'faq': title='❔ Quota FAQ'; description='**Start:** 4 January 2027.\n**Where?** The two tracked chats.\n**Bots count?** No.\n**Partnership proof?** Use Submit Partnership.\n**Automatic demotions?** No.'; break;
          case 'refresh': await syncQuotaCentre(); title='🔄 Panel Refreshed'; description='The existing quota panel has been updated with the latest progress.'; break;
          default: return i.reply({content:'Unknown quota action.',ephemeral:true});
        }
        return i.reply({embeds:[new EmbedBuilder().setColor(0x67d5ff).setTitle(title).setDescription(description.slice(0,4000)).setFooter({text:'Week '+week+' · SolaceCore'})],ephemeral:true,allowedMentions:{parse:[]}});
      }
      if(i.isModalSubmit()&&i.customId==='quota:partnership-modal') {
        const actor=await i.guild.members.fetch(i.user.id).catch(()=>null);
        if(!isEligible(actor)) return i.reply({content:'Only eligible non-owner staff can submit partnership credit.',ephemeral:true});
        const targetId=i.fields.getTextInputValue('staff_member_id').trim(),partnerName=safe(i.fields.getTextInputValue('partner_name'),80),link=i.fields.getTextInputValue('announcement_link').trim();
        const target=await i.guild.members.fetch(targetId).catch(()=>null);
        if(!isEligible(target)) return i.reply({content:'Credited staff member must be eligible and cannot be an Owner or Co-Owner.',ephemeral:true});
        const match=link.match(/^https?:\/\/discord\.com\/channels\/(\d+)\/(\d+)\/(\d+)$/);
        if(!match||match[1]!==guildId) return i.reply({content:'Use a Discord message link from this server.',ephemeral:true});
        const channel=await client.channels.fetch(match[2]).catch(()=>null);
        if(!channel?.isTextBased()||channel.guildId!==guildId) return i.reply({content:'I could not access that announcement channel.',ephemeral:true});
        const announcement=await channel.messages.fetch(match[3]).catch(()=>null);
        if(!announcement) return i.reply({content:'That announcement could not be found.',ephemeral:true});
        const body=[announcement.content,...announcement.embeds.map(e=>[e.title,e.description,...(e.fields||[]).flatMap(x=>[x.name,x.value])].filter(Boolean).join(' '))].join(' ');
        const invite=extractInvite(body);
        if(!invite||!body.toLowerCase().includes(partnerName.toLowerCase())||!/(accepted|approved|official(?:ly)? partner)/i.test(body)) return i.reply({content:'Announcement must name the partner, include its Discord invite and confirm accepted/approved/official status.',ephemeral:true});
        const {error}=await supabase.from('discord_staff_quota_partnerships').insert({guild_id:guildId,discord_user_id:targetId,partner_name:partnerName,invite_url:invite,announcement_url:link,source_type:announcement.author.bot?'BOT':'USER',verified_by:i.user.id,week_start:currentWeekStartIST()});
        if(error?.code==='23505') return i.reply({content:'That announcement has already been credited.',ephemeral:true});
        if(error) throw error;
        await syncQuotaCentre().catch(e=>logError('quota panel refresh after partnership',e));
        return i.reply({content:'✅ Verified partnership credit saved for <@'+targetId+'>.',ephemeral:true,allowedMentions:{users:[targetId]}});
      }
    } catch(e) {
      logError('staff quota button interaction',e);
      if(!i.replied&&!i.deferred) await i.reply({content:'That quota action failed. Please try again or contact an Owner.',ephemeral:true}).catch(()=>{});
    }
  });

  client.on('interactionCreate',async i=>{
    if(!i.isChatInputCommand()||!['quota-status','quota-partnership'].includes(i.commandName)) return;
    try {
      if(i.commandName==='quota-status') {
        const member=await i.guild.members.fetch(i.user.id).catch(()=>null);
        if(!isEligible(member)) return i.reply({content:'This quota applies to non-owner staff members only.',ephemeral:true});
        const weekStart=currentWeekStartIST(),counts=await getProgress(weekStart),p=counts.get(i.user.id)||{messages:0,partnerships:0};
        const qualified=quotaPassed(p.messages,p.partnerships);
        return i.reply({embeds:[new EmbedBuilder().setColor(qualified?0x2ecc71:0x67d5ff).setTitle('✦ Your weekly staff quota').setDescription('**Week starting:** '+weekStart+' (India time)\n**Messages:** '+p.messages+'/'+(p.partnerships?20:50)+'\n**Verified partnerships:** '+p.partnerships+'/1\n\n'+(qualified?'✅ **Quota completed.**':'**To qualify:** 20 messages + 1 verified partnership, or 50 messages.'))],ephemeral:true});
      }
      if(!i.member?.roles?.cache?.has(STAFF_ROLE)||i.member.roles.cache.has(OWNER_ROLE)||i.member.roles.cache.has(CO_OWNER_ROLE))
        return i.reply({content:'Only non-owner staff can submit partnership quota evidence.',ephemeral:true});
      const target=i.options.getUser('staff_member'),partnerName=safe(i.options.getString('partner_name'),80),link=i.options.getString('announcement_link');
      const match=String(link).match(/^https?:\/\/discord\.com\/channels\/(\d+)\/(\d+)\/(\d+)$/);
      if(!match||match[1]!==guildId) return i.reply({content:'Use a Discord message link from this server.',ephemeral:true});
      const targetMember=await i.guild.members.fetch(target.id).catch(()=>null);
      if(!isEligible(targetMember)) return i.reply({content:'The credited member must have the staff role and cannot be an Owner or Co-Owner.',ephemeral:true});
      const channel=await client.channels.fetch(match[2]).catch(()=>null);
      if(!channel?.isTextBased()||channel.guildId!==guildId) return i.reply({content:'I could not access that announcement channel.',ephemeral:true});
      const announcement=await channel.messages.fetch(match[3]).catch(()=>null);
      if(!announcement) return i.reply({content:'That announcement message could not be found.',ephemeral:true});
      const text=[announcement.content,...announcement.embeds.map(e=>[e.title,e.description,...(e.fields||[]).flatMap(f=>[f.name,f.value])].filter(Boolean).join(' '))].join(' ');
      const invite=extractInvite(text);
      if(!invite||!text.toLowerCase().includes(partnerName.toLowerCase())||!/(accepted|approved|official(?:ly)? partner)/i.test(text))
        return i.reply({content:'The linked announcement must name the partner, include its Discord invite, and clearly indicate an accepted/approved/official partnership.',ephemeral:true});
      const {error}=await supabase.from('discord_staff_quota_partnerships').insert({
        guild_id:guildId,discord_user_id:target.id,partner_name:partnerName,invite_url:invite,announcement_url:link,
        source_type:announcement.author.bot?'BOT':'USER',verified_by:i.user.id,week_start:currentWeekStartIST()
      });
      if(error?.code==='23505') return i.reply({content:'That announcement has already been credited.',ephemeral:true});
      if(error) throw error;
      return i.reply({content:'Verified partnership credit saved for '+target+'. The announcement was checked for the partner name, accepted status and Discord invite.',ephemeral:true,allowedMentions:{users:[target.id]}});
    } catch(e) {
      logError('staff quota command',e);
      if(i.deferred||i.replied) await i.followUp({content:'Could not complete that quota action. Please try again.',ephemeral:true}).catch(()=>{});
      else await i.reply({content:'Could not complete that quota action. Please try again.',ephemeral:true}).catch(()=>{});
    }
  });
}
