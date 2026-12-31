import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } from 'discord.js';

const CHANNEL_ID = '1588274574032637982';
const STAFF_ROLE_ID = '1587776567449362512';
const LAUNCH_DATE = '2027-01-04';
const REMINDER_HOUR_IST = 9;
const STAFF_ROLE_IDS = new Set(['1587776567449362512','1576974653933752453','1576974656840138863','1576974678776352848','1576974687240585347','1576974695645847573','1587750613263847445','1588221823055823080']);
const OWNER_ROLE_IDS = new Set(['1576974641329868941','1576974650695491716']);
const MARKER = 'solace-weekly-staff-checkin-v2';

function istParts(date=new Date()) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));
}
function weekStartIST(now=new Date()) {
  const p=istParts(now), today=p.year+'-'+p.month+'-'+p.day;
  if(today<LAUNCH_DATE) return LAUNCH_DATE;
  const d=new Date(today+'T00:00:00Z'), day=d.getUTCDay();
  d.setUTCDate(d.getUTCDate()-((day+6)%7));
  return d.toISOString().slice(0,10);
}
function isLaunched() { return istParts().year+'-'+istParts().month+'-'+istParts().day >= LAUNCH_DATE; }
function isEligible(member) {
  return Boolean(member && (member.roles.cache.some(r=>STAFF_ROLE_IDS.has(r.id)) || member.permissions.has(PermissionFlagsBits.Administrator)) &&
    !member.roles.cache.some(r=>OWNER_ROLE_IDS.has(r.id)));
}
function button(id,label,emoji,style=ButtonStyle.Secondary) {
  return new ButtonBuilder().setCustomId('staffactivity_'+id).setLabel(label).setEmoji(emoji).setStyle(style);
}
export function installStaffActivity(client,supabase,guildId,logError=()=>{}) {
  async function getCheckins(week=weekStartIST()) {
    const {data,error}=await supabase.from('discord_staff_records').select('discord_user_id,created_at')
      .eq('guild_id',guildId).eq('action','STAFF_ATTENDANCE_CONFIRM')
      .gte('created_at',new Date(week+'T00:00:00+05:30').toISOString())
      .order('created_at',{ascending:true}).limit(2000);
    if(error) throw error;
    return data||[];
  }
  async function eligibleMembers() {
    const guild=await client.guilds.fetch(guildId);
    const members=guild.members.cache.size>=guild.memberCount?guild.members.cache:await guild.members.fetch();
    return [...members.values()].filter(isEligible);
  }
  async function syncPanel(channel) {
    const week=weekStartIST(), launched=isLaunched(), members=await eligibleMembers();
    const checkinRows=launched?await getCheckins(week):[];
    const checked=new Set(checkinRows.map(x=>x.discord_user_id));
    const pending=members.filter(m=>!checked.has(m.id));
    const description=[
      '**WEEKLY STAFF ACTIVITY COMMAND CENTRE**',
      launched?'Confirm your availability once each week using the button below.':'**Launches:** Monday, 4 January 2027 at 12:00 AM IST.',
      '',
      '**This week** · '+week+' (India Standard Time)',
      '**Confirmed** · '+checked.size+' / '+members.length,
      '**Awaiting check-in** · '+pending.length,
      launched?(checked.size?members.filter(m=>checked.has(m.id)).map(m=>'• <@'+m.id+'>').join('\\n'):'_No check-ins recorded yet._'):'_Check-ins are not open yet._',
      '',
      'Use the buttons for your own status, team overview, pending list, history and rules.',
      '_Owners and Co-Owners are exempt. One confirmation per staff member per week._'
    ].join('\\n');
    const embed=new EmbedBuilder().setColor(0x263b57).setTitle('✦ SOLACECORE • STAFF ACTIVITY')
      .setDescription(description).addFields(
        {name:'📌 CHECK-IN',value:'Confirm once per week. Your timestamp is saved privately.',inline:true},
        {name:'📊 TRACKING',value:'Attendance confirmation only. No message-count scoring.',inline:true},
        {name:'🛡️ EXEMPTIONS',value:'Owners and Co-Owners are excluded.',inline:true}
      ).setFooter({text:MARKER+' • SolaceCore Staff Operations'}).setTimestamp();
    const rows=[
      new ActionRowBuilder().addComponents(button('confirm','Confirm Active','✅',ButtonStyle.Success),button('status','My Check-in','👤'),button('overview','Team Overview','📊'),button('checked','Checked In','☑️'),button('pending','Pending Staff','⏳')),
      new ActionRowBuilder().addComponents(button('history','My History','🗓️'),button('rules','Activity Rules','📜'),button('directory','Staff Directory','👥'),button('refresh','Refresh Panel','🔄'),button('help','Help','❔'))
    ];
    if(!launched) rows[0].components[0].setDisabled(true);
    const recent=await channel.messages.fetch({limit:100});
    const existing=[...recent.values()].find(m=>m.author.id===client.user.id&&m.embeds.some(e=>e.footer?.text?.includes(MARKER)||e.footer?.text?.includes('solace-weekly-staff-checkin-v1')||e.footer?.text?.includes('solace-weekly-staff-activity-v1')));
    if(existing) await existing.edit({embeds:[embed],components:rows,allowedMentions:{parse:[]}});
    else await channel.send({embeds:[embed],components:rows,allowedMentions:{parse:[]}});
  }
  async function sendWeeklyReminder() {
    const p=istParts(),today=p.year+'-'+p.month+'-'+p.day;
    if(today<LAUNCH_DATE || new Date(today+'T00:00:00Z').getUTCDay()!==1 || Number(p.hour)<REMINDER_HOUR_IST) return;
    const week=weekStartIST(),since=new Date(week+'T00:00:00+05:30').toISOString();
    const {data,error}=await supabase.from('discord_staff_records').select('id')
      .eq('guild_id',guildId).eq('action','STAFF_ATTENDANCE_REMINDER').gte('created_at',since).limit(1);
    if(error) throw error;
    if(data?.length) return;
    const channel=await client.channels.fetch(CHANNEL_ID).catch(()=>null);
    if(!channel?.isTextBased()) throw new Error('Staff activity reminder channel is unavailable.');
    await channel.send({content:'<@&'+STAFF_ROLE_ID+'> ✦ **Weekly staff activity check-in is open!** Please use **Confirm Active** on the permanent Staff Activity Command Centre. Check in once this week. Owners and Co-Owners are exempt.',allowedMentions:{roles:[STAFF_ROLE_ID]}});
    const {error:insertError}=await supabase.from('discord_staff_records').insert({
      guild_id:guildId,discord_user_id:client.user.id,actor_id:client.user.id,
      action:'STAFF_ATTENDANCE_REMINDER',details:{week_start:week,source:'weekly_staff_checkin_reminder'}
    });
    if(insertError) throw insertError;
  }
  async function refresh() {
    const channel=await client.channels.fetch(CHANNEL_ID).catch(()=>null);
    if(!channel?.isTextBased()) throw new Error('Staff activity channel is unavailable.');
    await syncPanel(channel);
  }
  async function privateReply(i,title,description) {
    return i.reply({embeds:[new EmbedBuilder().setColor(0x263b57).setTitle(title).setDescription(description.slice(0,4000)).setFooter({text:'Staff Activity • Week '+weekStartIST()+' (IST)'})],ephemeral:true,allowedMentions:{parse:[]}});
  }
  client.once('clientReady',()=>{
    refresh().catch(e=>logError('staff activity panel sync',e));
    sendWeeklyReminder().catch(e=>logError('weekly staff activity reminder',e));
  });
  client.on('interactionCreate',async i=>{
    if(!i.isButton()||!i.customId.startsWith('staffactivity_')) return;
    try {
      const member=await i.guild.members.fetch(i.user.id);
      if(!isEligible(member)) return i.reply({content:'This Staff Activity Command Centre is available to eligible staff only. Owners and Co-Owners are exempt.',ephemeral:true});
      const action=i.customId.slice('staffactivity_'.length),week=weekStartIST();
      if(action==='confirm') {
        if(!isLaunched()) return i.reply({content:'Weekly staff check-ins open on Monday, 4 January 2027 at 12:00 AM IST.',ephemeral:true});
        const {data:prior,error:lookupError}=await supabase.from('discord_staff_records').select('id,created_at')
          .eq('guild_id',guildId).eq('discord_user_id',i.user.id).eq('action','STAFF_ATTENDANCE_CONFIRM')
          .gte('created_at',new Date(week+'T00:00:00+05:30').toISOString()).limit(1);
        if(lookupError) throw lookupError;
        if(prior?.length) return i.reply({content:'✅ Your check-in is already saved for this week: <t:'+Math.floor(new Date(prior[0].created_at).getTime()/1000)+':F>. You only need to confirm once per week.',ephemeral:true});
        const {error}=await supabase.from('discord_staff_records').insert({guild_id:guildId,discord_user_id:i.user.id,actor_id:i.user.id,action:'STAFF_ATTENDANCE_CONFIRM',details:{week_start:week,source:'weekly_staff_activity_button'}});
        if(error) throw error;
        await i.reply({content:'✅ Your weekly active check-in has been recorded. Thank you!',ephemeral:true});
        await refresh();
        return;
      }
      if(action==='status') {
        const rows=isLaunched()?await getCheckins(week):[],mine=rows.find(x=>x.discord_user_id===i.user.id);
        return privateReply(i,'👤 My Check-in',!isLaunched()?'Check-ins open on Monday, 4 January 2027.':mine?'✅ **Confirmed for this week.**\\nRecorded: <t:'+Math.floor(new Date(mine.created_at).getTime()/1000)+':F>':'⏳ **Not checked in yet.** Use Confirm Active before the week ends.');
      }
      if(action==='history') {
        const since=new Date(new Date(week+'T00:00:00+05:30').getTime()-28*86400000).toISOString();
        const {data,error}=await supabase.from('discord_staff_records').select('created_at,details')
          .eq('guild_id',guildId).eq('discord_user_id',i.user.id).eq('action','STAFF_ATTENDANCE_CONFIRM')
          .gte('created_at',since).order('created_at',{ascending:false}).limit(20);
        if(error) throw error;
        const history=(data||[]).map(x=>'• <t:'+Math.floor(new Date(x.created_at).getTime()/1000)+':d> — confirmed').join('\\n');
        return privateReply(i,'🗓️ My Recent Check-ins',history||'No check-ins recorded in the last four weeks.');
      }
      if(action==='rules') return privateReply(i,'📜 Activity Rules','• Confirm active once per week.\\n• Check-ins begin Monday, 4 January 2027 (IST).\\n• One confirmation per person per week.\\n• Owners and Co-Owners are exempt.\\n• This is a weekly attendance confirmation, not a message quota.\\n• No automatic role changes or demotions.');
      if(action==='help') return privateReply(i,'❔ Staff Activity Help','Use **Confirm Active** once a week. **My Check-in** shows your current status; **My History** shows your recent confirmations. Team lists and overview are private to the staff member viewing them.');
      if(action==='refresh') {
        await refresh();
        return privateReply(i,'🔄 Panel Refreshed','The permanent Staff Activity Command Centre has been updated.');
      }
      if(!isLaunched()) return privateReply(i,'✦ Staff Activity','The system opens on Monday, 4 January 2027 at 12:00 AM IST.');
      const [rows,members]=await Promise.all([getCheckins(week),eligibleMembers()]);
      const checked=new Set(rows.map(x=>x.discord_user_id)),pending=members.filter(m=>!checked.has(m.id));
      if(action==='overview') return privateReply(i,'📊 Team Overview','**Week:** '+week+' (IST)\\n**Eligible staff:** '+members.length+'\\n**Checked in:** '+checked.size+'\\n**Pending:** '+pending.length+'\\n**Completion:** '+(members.length?Math.round(checked.size/members.length*100):0)+'%');
      if(action==='checked') return privateReply(i,'☑️ Checked In ('+checked.size+')',members.filter(m=>checked.has(m.id)).map(m=>'• '+m.displayName).join('\\n')||'No staff have checked in yet.');
      if(action==='pending') return privateReply(i,'⏳ Pending Staff ('+pending.length+')',pending.map(m=>'• '+m.displayName).join('\\n')||'Everyone has checked in.');
      if(action==='directory') return privateReply(i,'👥 Eligible Staff Directory',members.map(m=>'• '+m.displayName).join('\\n')||'No eligible staff found.');
      return i.reply({content:'Unknown Staff Activity action.',ephemeral:true});
    } catch(e) {
      logError('weekly staff activity interaction',e);
      const payload={content:'That Staff Activity action failed. Please try again or contact management.',ephemeral:true};
      if(i.deferred||i.replied) await i.followUp(payload).catch(()=>{});
      else await i.reply(payload).catch(()=>{});
    }
  });
  setInterval(()=>refresh().catch(e=>logError('weekly staff activity refresh',e)),15*60*1000);
  setInterval(()=>sendWeeklyReminder().catch(e=>logError('weekly staff activity reminder',e)),60*60*1000);
}
