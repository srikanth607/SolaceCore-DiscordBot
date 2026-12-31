import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } from 'discord.js';

const CHANNEL_ID = '1588274574032637982';
const STAFF_ROLE_ID = '1587776567449362512';
const REMINDER_HOUR_IST = 9;
const STAFF_ROLE_IDS = new Set(['1587776567449362512','1576974653933752453','1576974656840138863','1576974678776352848','1576974687240585347','1576974695645847573','1587750613263847445','1588221823055823080']);
const OWNER_ROLE_IDS = new Set(['1576974641329868941','1576974650695491716']);
const MARKER = 'solace-weekly-staff-checkin-v1';
const safe = (v,n=80) => String(v ?? '').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);

function weekStartIST(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const p = Object.fromEntries(parts.map(x=>[x.type,x.value]));
  const d = new Date(Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day)));
  const weekday = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() - ((weekday + 6) % 7));
  return d.toISOString().slice(0,10);
}
function isEligible(member) {
  return Boolean(member && (member.roles.cache.some(r=>STAFF_ROLE_IDS.has(r.id)) || member.permissions.has(PermissionFlagsBits.Administrator)) &&
    !member.roles.cache.some(r=>OWNER_ROLE_IDS.has(r.id)));
}
export function installStaffActivity(client,supabase,guildId,logError=()=>{}) {
  async function getCheckins() {
    const week = weekStartIST();
    const {data,error} = await supabase.from('discord_staff_records')
      .select('discord_user_id,created_at')
      .eq('guild_id',guildId).eq('action','STAFF_ATTENDANCE_CONFIRM')
      .gte('created_at',new Date(week+'T00:00:00+05:30').toISOString())
      .order('created_at',{ascending:true}).limit(500);
    if(error) throw error;
    return {week,rows:data||[]};
  }
  async function syncPanel(channel) {
    const {week,rows} = await getCheckins();
    const unique = new Map(rows.map(r=>[r.discord_user_id,r]));
    const names = [...unique.keys()];
    const description = [
      '**Weekly staff check-in**',
      'Press **Confirm Active** once each week to confirm that you are currently active on the SolaceCore staff team.',
      '',
      '**Confirmed this week:** '+names.length,
      names.length ? names.map(id=>'• <@'+id+'>').join('\n') : '_No staff have checked in yet._',
      '',
      '**Week beginning:** '+week+' (India Standard Time)',
      '_Owners and Co-Owners are excluded. Your confirmation is recorded with a timestamp._'
    ].join('\n');
    const panel = new EmbedBuilder().setColor(0x263b57).setTitle('✦ Weekly Staff Activity Check-in')
      .setDescription(description).setFooter({text:MARKER+' • SolaceCore Staff Operations'});
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('staffactivity_confirm').setLabel('Confirm Active').setStyle(ButtonStyle.Success).setEmoji('✅'),
      new ButtonBuilder().setCustomId('staffactivity_status').setLabel('My Check-in').setStyle(ButtonStyle.Secondary)
    );
    const recent = await channel.messages.fetch({limit:100});
    const existing = [...recent.values()].find(m=>m.author.id===client.user.id&&m.embeds.some(e=>
      e.footer?.text?.includes(MARKER)||e.footer?.text?.includes('solace-weekly-staff-activity-v1')));
    if(existing) await existing.edit({embeds:[panel],components:[row],allowedMentions:{parse:[]}});
    else await channel.send({embeds:[panel],components:[row],allowedMentions:{parse:[]}});
  }
  async function sendWeeklyReminder() {
    const week = weekStartIST();
    const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
    const p = Object.fromEntries(parts.map(x=>[x.type,x.value]));
    const today = p.year+'-'+p.month+'-'+p.day;
    const weekday = new Date(today+'T00:00:00Z').getUTCDay();
    if(weekday !== 1 || Number(p.hour) < REMINDER_HOUR_IST) return;
    const since = new Date(week+'T00:00:00+05:30').toISOString();
    const {data,error} = await supabase.from('discord_staff_records').select('id')
      .eq('guild_id',guildId).eq('action','STAFF_ATTENDANCE_REMINDER').gte('created_at',since).limit(1);
    if(error) throw error;
    if(data?.length) return;
    const channel = await client.channels.fetch(CHANNEL_ID).catch(()=>null);
    if(!channel?.isTextBased()) throw new Error('Staff activity reminder channel is unavailable.');
    await channel.send({
      content:'<@&'+STAFF_ROLE_ID+'> ✦ **Weekly staff activity check-in is open!** Please use **Confirm Active** on the permanent panel below. Check in once this week. Owners and Co-Owners are exempt.',
      allowedMentions:{roles:[STAFF_ROLE_ID]}
    });
    const {error:insertError} = await supabase.from('discord_staff_records').insert({
      guild_id:guildId,discord_user_id:client.user.id,actor_id:client.user.id,
      action:'STAFF_ATTENDANCE_REMINDER',details:{week_start:week,source:'weekly_staff_checkin_reminder'}
    });
    if(insertError) throw insertError;
  }
  async function refresh() {
    const channel = await client.channels.fetch(CHANNEL_ID).catch(()=>null);
    if(!channel?.isTextBased()) throw new Error('Staff activity channel is unavailable.');
    await syncPanel(channel);
  }
  client.once('clientReady',()=>{
    refresh().catch(e=>logError('staff activity panel sync',e));
    sendWeeklyReminder().catch(e=>logError('weekly staff activity reminder',e));
  });
  client.on('interactionCreate',async i=>{
    if(!i.isButton()||!i.customId.startsWith('staffactivity_')) return;
    try {
      const member = await i.guild.members.fetch(i.user.id);
      if(!isEligible(member)) return i.reply({content:'This check-in is only available to eligible staff. Owners and Co-Owners are excluded.',ephemeral:true});
      const week = weekStartIST();
      if(i.customId==='staffactivity_status') {
        const {data,error}=await supabase.from('discord_staff_records').select('created_at')
          .eq('guild_id',guildId).eq('discord_user_id',i.user.id).eq('action','STAFF_ATTENDANCE_CONFIRM')
          .gte('created_at',new Date(week+'T00:00:00+05:30').toISOString()).order('created_at',{ascending:false}).limit(1);
        if(error) throw error;
        return i.reply({content:data?.length?'✅ You have confirmed active this week at <t:'+Math.floor(new Date(data[0].created_at).getTime()/1000)+':F>.':'You have not checked in this week yet.',ephemeral:true});
      }
      const {data:existing,error:lookupError}=await supabase.from('discord_staff_records').select('id')
        .eq('guild_id',guildId).eq('discord_user_id',i.user.id).eq('action','STAFF_ATTENDANCE_CONFIRM')
        .gte('created_at',new Date(week+'T00:00:00+05:30').toISOString()).limit(1);
      if(lookupError) throw lookupError;
      if(existing?.length) return i.reply({content:'✅ You have already confirmed active for this week. Your check-in is saved.',ephemeral:true});
      const {error}=await supabase.from('discord_staff_records').insert({
        guild_id:guildId,discord_user_id:i.user.id,actor_id:i.user.id,
        action:'STAFF_ATTENDANCE_CONFIRM',details:{week_start:week,source:'weekly_staff_activity_button'}
      });
      if(error) throw error;
      await i.reply({content:'✅ Your weekly active check-in has been recorded. Thank you!',ephemeral:true});
      await refresh();
    } catch(e) {
      logError('weekly staff check-in',e);
      const payload={content:'Could not save your check-in. Please try again or contact management.',ephemeral:true};
      if(i.deferred||i.replied) await i.followUp(payload).catch(()=>{});
      else await i.reply(payload).catch(()=>{});
    }
  });
  setInterval(()=>refresh().catch(e=>logError('weekly staff check-in refresh',e)),15*60*1000);
  setInterval(()=>sendWeeklyReminder().catch(e=>logError('weekly staff activity reminder',e)),60*60*1000);
}
