import {
  SlashCommandBuilder, REST, Routes, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, PermissionFlagsBits, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle
} from 'discord.js';

const safe=(v,n=1000)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
let advancedClient=null, advancedGuildId=null;
const card=(title,description,color=0x67d5ff)=>{const guild=advancedClient?.guilds.cache.get(advancedGuildId);const emojis=guild?[...guild.emojis.cache.values()]:[];const words=String(title||'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(Boolean);const match=emojis.find(e=>words.some(w=>w.length>2&&e.name.toLowerCase().includes(w)));const chosen=match||(emojis.length?emojis[words.join('').length%emojis.length]:null);const mark=chosen?(chosen.animated?'<a:'+chosen.name+':'+chosen.id+'>':'<:'+chosen.name+':'+chosen.id+'>'):'✨';const brand=emojis[emojis.length-1];const foot=brand?(brand.animated?'<a:'+brand.name+':'+brand.id+'>':'<:'+brand.name+':'+brand.id+'>'):'❄️';return new EmbedBuilder().setColor(color).setTitle(mark+' '+title).setDescription(description).setFooter({text:foot+' SolaceCore • One Community. One Experience.'}).setTimestamp();};
async function staff(i,supabase,guildId){
  if(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)||i.memberPermissions?.has(PermissionFlagsBits.Administrator))return true;
  const {data,error}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
  if(error)throw error;
  const roleIds=Object.values(data?.settings?.roles||{}).filter(Boolean);
  return Boolean(i.member?.roles?.cache?.some(role=>roleIds.includes(role.id)));
}

export function installAdvancedFeatures(client,supabase,guildId,token,logError=()=>{}) {
  advancedClient=client; advancedGuildId=guildId;
  const commands=[
    new SlashCommandBuilder().setName('poll-create').setDescription('Create a live button-voting poll').addStringOption(o=>o.setName('question').setDescription('Poll question').setMaxLength(200).setRequired(true)).addStringOption(o=>o.setName('option_one').setDescription('First option').setMaxLength(80).setRequired(true)).addStringOption(o=>o.setName('option_two').setDescription('Second option').setMaxLength(80).setRequired(true)).addIntegerOption(o=>o.setName('hours').setDescription('Auto-close after hours (1–168)').setMinValue(1).setMaxValue(168).setRequired(false)),
    new SlashCommandBuilder().setName('suggestion-create').setDescription('Submit a suggestion for staff review').addStringOption(o=>o.setName('idea').setDescription('Your idea').setMaxLength(1500).setRequired(true)),
    new SlashCommandBuilder().setName('case-note').setDescription('Add a private staff note to a member case').addUserOption(o=>o.setName('member').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('note').setDescription('Private staff note').setMaxLength(1200).setRequired(true)),
    new SlashCommandBuilder().setName('ticket-note').setDescription('Save a private internal note on the current ticket').addStringOption(o=>o.setName('note').setDescription('Staff-only note').setMaxLength(1200).setRequired(true)),
    new SlashCommandBuilder().setName('ticket-handover').setDescription('Hand an open ticket to another staff member').addUserOption(o=>o.setName('member').setDescription('New assigned staff member').setRequired(true)),
    new SlashCommandBuilder().setName('ticket-reopen').setDescription('Reopen a previously closed support ticket').addChannelOption(o=>o.setName('channel').setDescription('Closed ticket channel').addChannelTypes(ChannelType.GuildText).setRequired(true)),
    new SlashCommandBuilder().setName('case-history').setDescription('View private staff notes for a member').addUserOption(o=>o.setName('member').setDescription('Member').setRequired(true)),
    new SlashCommandBuilder().setName('staff-performance').setDescription('View recent ticket workload by assigned staff member'),
    new SlashCommandBuilder().setName('ticket-report').setDescription('View support ticket workload and response overview'),
    new SlashCommandBuilder().setName('giveaway-create').setDescription('Create a community giveaway').addStringOption(o=>o.setName('prize').setDescription('What members can win').setMaxLength(180).setRequired(true)).addIntegerOption(o=>o.setName('hours').setDescription('Duration in hours (1–168)').setMinValue(1).setMaxValue(168).setRequired(true)).addIntegerOption(o=>o.setName('winners').setDescription('Number of winners (1–10)').setMinValue(1).setMaxValue(10).setRequired(false)),
    new SlashCommandBuilder().setName('giveaway-end').setDescription('End a giveaway early').addStringOption(o=>o.setName('giveaway_id').setDescription('Giveaway ID shown in the giveaway post').setRequired(true)),
    new SlashCommandBuilder().setName('giveaway-winner').setDescription('Select a challenge winner from valid entries').addStringOption(o=>o.setName('giveaway_id').setDescription('Giveaway ID').setRequired(true)).addUserOption(o=>o.setName('member').setDescription('Winner (must have entered)').setRequired(true)),
    new SlashCommandBuilder().setName('community-welcome').setDescription('Configure welcome and farewell messages').addChannelOption(o=>o.setName('channel').setDescription('Welcome/farewell channel').addChannelTypes(ChannelType.GuildText).setRequired(true)).addStringOption(o=>o.setName('welcome').setDescription('Welcome message; use {user}, {server}, {count}').setMaxLength(800).setRequired(true)).addStringOption(o=>o.setName('farewell').setDescription('Farewell message; use {user}, {server}, {count}').setMaxLength(800).setRequired(true)),
    new SlashCommandBuilder().setName('partner-apply').setDescription('Apply to become an official SolaceCore partner').addStringOption(o=>o.setName('server_name').setDescription('Your Discord server name').setMaxLength(80).setRequired(true)).addStringOption(o=>o.setName('invite').setDescription('Permanent Discord invite link').setMaxLength(200).setRequired(true)).addStringOption(o=>o.setName('description').setDescription('Tell us about your community').setMaxLength(500).setRequired(true)),
    new SlashCommandBuilder().setName('partner-panel').setDescription('Post the public partner application panel').addChannelOption(o=>o.setName('channel').setDescription('Channel to post the panel in').addChannelTypes(ChannelType.GuildText).setRequired(true)),
    new SlashCommandBuilder().setName('autopartner').setDescription('Set up the complete automatic partner programme').addChannelOption(o=>o.setName('panel_channel').setDescription('Public application channel').addChannelTypes(ChannelType.GuildText).setRequired(false)).addChannelOption(o=>o.setName('review_channel').setDescription('Private staff review queue').addChannelTypes(ChannelType.GuildText).setRequired(false)).addChannelOption(o=>o.setName('feature_channel').setDescription('Accepted partner announcements').addChannelTypes(ChannelType.GuildText).setRequired(false)),
    new SlashCommandBuilder().setName('partner-review').setDescription('Approve or reject a partner application').addStringOption(o=>o.setName('application_id').setDescription('Application ID').setRequired(true)).addBooleanOption(o=>o.setName('approve').setDescription('Approve this application').setRequired(true)).addStringOption(o=>o.setName('note').setDescription('Optional review note').setMaxLength(300).setRequired(false)),
    new SlashCommandBuilder().setName('partner-channel').setDescription('Set the channel for automatic partner announcements').addChannelOption(o=>o.setName('channel').setDescription('Partner announcement channel').addChannelTypes(ChannelType.GuildText).setRequired(true)),
    new SlashCommandBuilder().setName('partner-review-channel').setDescription('Set the private staff channel for partner applications').addChannelOption(o=>o.setName('channel').setDescription('Staff review channel').addChannelTypes(ChannelType.GuildText).setRequired(true)),
    new SlashCommandBuilder().setName('partner-list').setDescription('View approved SolaceCore partners'),
    new SlashCommandBuilder().setName('partner-pause').setDescription('Pause or reactivate an approved partner').addStringOption(o=>o.setName('partner_id').setDescription('Partner ID').setRequired(true)).addBooleanOption(o=>o.setName('paused').setDescription('Pause this partner').setRequired(true)),
    new SlashCommandBuilder().setName('partner-stats').setDescription('View partner programme statistics'),
    new SlashCommandBuilder().setName('partner-add').setDescription('Add an official partner directly').addStringOption(o=>o.setName('server_name').setDescription('Partner server name').setMaxLength(80).setRequired(true)).addStringOption(o=>o.setName('invite').setDescription('Discord invite URL').setMaxLength(200).setRequired(true)).addStringOption(o=>o.setName('description').setDescription('Partner advert description').setMaxLength(900).setRequired(true)),
    new SlashCommandBuilder().setName('partner-edit').setDescription('Edit an approved partner listing').addStringOption(o=>o.setName('partner_id').setDescription('Partner ID').setRequired(true)).addStringOption(o=>o.setName('server_name').setDescription('Updated server name').setMaxLength(80).setRequired(false)).addStringOption(o=>o.setName('invite').setDescription('Updated Discord invite').setMaxLength(200).setRequired(false)).addStringOption(o=>o.setName('description').setDescription('Updated advert description').setMaxLength(900).setRequired(false)),
    new SlashCommandBuilder().setName('partner-remove').setDescription('Remove a partner listing and its adverts').addStringOption(o=>o.setName('partner_id').setDescription('Partner ID').setRequired(true)).addBooleanOption(o=>o.setName('confirm').setDescription('Confirm permanent removal').setRequired(true)),
    new SlashCommandBuilder().setName('partner-report').setDescription('Report a partner invite that may be broken').addStringOption(o=>o.setName('partner_id').setDescription('Partner ID').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('What is wrong with the invite?').setMaxLength(300).setRequired(true)),
    new SlashCommandBuilder().setName('partner-auto-settings').setDescription('Configure automatic partner advert rotation').addBooleanOption(o=>o.setName('enabled').setDescription('Enable automatic advert rotation').setRequired(true)).addIntegerOption(o=>o.setName('interval_hours').setDescription('Hours between adverts (1–168)').setMinValue(1).setMaxValue(168).setRequired(true))
  ].map(x=>x.toJSON());

  client.once('clientReady',()=>{
    const register=async()=>{
      try {
        const rest=new REST({version:'10'}).setToken(token);
        const route=Routes.applicationGuildCommands(client.user.id,guildId);
        const current=await rest.get(route);
        const byName=new Map((current||[]).map(x=>[x.name,x]));
        const signature=x=>JSON.stringify({
          description:x.description,
          default_member_permissions:x.default_member_permissions??null,
          options:(x.options||[]).map(o=>({name:o.name,description:o.description,type:o.type,required:!!o.required,min_value:o.min_value??null,max_value:o.max_value??null,min_length:o.min_length??null,max_length:o.max_length??null,choices:o.choices||[]}))
        });
        let updated=0;
        const missing=[];
        for(const desired of commands) {
          const existing=byName.get(desired.name);
          if(!existing) { missing.push(desired.name); continue; }
          if(signature(existing)!==signature(desired)) {
            await rest.patch(Routes.applicationGuildCommand(client.user.id,guildId,existing.id),{body:desired});
            updated++;
          }
        }
        console.log('[SolaceCore Advanced] Commands reconciled without bulk overwrite; '+updated+' updated, '+missing.length+' new command(s) awaiting Discord command-create quota reset.');
        if(missing.length) {
          const pending=new Set(missing);
          const retryTimer=setInterval(async()=>{
            try {
              const latest=await rest.get(route);
              const registered=new Set((latest||[]).map(x=>x.name));
              const next=commands.find(command=>pending.has(command.name)&&!registered.has(command.name));
              if(!next) { clearInterval(retryTimer); return; }
              await rest.post(route,{body:next});
              pending.delete(next.name);
              console.log('[SolaceCore Advanced] Registered pending slash command /'+next.name+'; '+pending.size+' remaining.');
              if(!pending.size) clearInterval(retryTimer);
            } catch(retryError) {
              logError('advanced command registration retry',retryError);
            }
          },15*60*1000);
          retryTimer.unref?.();
        }
        // Keep one persistent public partner application panel in the configured channel.
        try {
          // Applications live in the dedicated partner panel; accepted features use partnerChannelId.
          const {data:partnerSettings,error:partnerSettingsError}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
          if(partnerSettingsError)throw partnerSettingsError;
          const partnerPanelChannelId=partnerSettings?.settings?.partnerPanelChannelId||'1587778115990458440';
          const channel=await client.channels.fetch(partnerPanelChannelId).catch(()=>null);
          if(!channel||!channel.isTextBased()) throw new Error('Configured public partner panel channel is missing or is not a text channel.');
          const panel=card('🤝  SOLACECORE • PARTNER PROGRAMME',`**ONE COMMUNITY. MORE CONNECTIONS.**

Put your community in front of the SolaceCore audience. Apply to become an official partner and let our team handle the review and featured advert rotation.

**01  ·  APPLY**
Share your server invite and tell us what your community offers.

**02  ·  GET REVIEWED**
Our partnership team checks every application privately.

**03  ·  GET FEATURED**
Approved partners enter the rotating SolaceCore partner spotlight.

**PARTNER STANDARD**
Genuine communities · Active invites · Respectful members · Mutual support

Applications are reviewed by staff. Approval is not automatic. Partner listings are checked every 90 days.`);
          panel.addFields({name:'PRIVATE APPLICATION',value:'Your details go to staff only.',inline:true},{name:'ROTATING SPOTLIGHT',value:'Approved partners take turns being featured.',inline:true},{name:'REVIEW CYCLE',value:'Every 90 days',inline:true});
          panel.setFooter({text:'SolaceCore • solacecore-partner-panel-v2'});
          const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_partner_apply_info').setLabel('Start Partner Application').setEmoji('🤝').setStyle(ButtonStyle.Primary));
          const recent=await channel.messages.fetch({limit:50});
          const matches=[...recent.values()].filter(m=>m.author.id===client.user.id&&m.embeds.some(e=>(e.footer?.text?.includes('solacecore-partner-panel-v2')||e.footer?.text?.includes('solacecore-partner-panel-v1'))));
          const existing=matches.shift();
          if(existing) await existing.edit({embeds:[panel],components:[row],allowedMentions:{parse:[]}});
          else await channel.send({embeds:[panel],components:[row],allowedMentions:{parse:[]}});
          for(const duplicate of matches) await duplicate.delete().catch(()=>{});
          console.log('[SolaceCore Advanced] Partner application panel synced in '+channel.name+' ('+partnerPanelChannelId+'). Accepted partnership features are routed separately via partnerChannelId.');
        } catch(e) { logError('partner application panel sync',e); }
      } catch(e){logError('advanced command registration',e);}
    };
    const timer=setTimeout(register,15000);timer.unref?.();
  });

  async function finishGiveaways(){
    const {data:due,error}=await supabase.from('discord_giveaways').select('*').eq('guild_id',guildId).eq('status','OPEN').lte('ends_at',new Date().toISOString()).limit(10);
    if(error)throw error;
    for(const g of due||[]){
      const {data:entries,error:entryError}=await supabase.from('discord_giveaway_entries').select('discord_user_id').eq('giveaway_id',g.id);
      if(entryError)throw entryError;
      const {error:updateError}=await supabase.from('discord_giveaways').update({status:'ENDED',ended_at:new Date().toISOString()}).eq('id',g.id).eq('status','OPEN');
      if(updateError)throw updateError;
      const channel=await client.channels.fetch(g.channel_id).catch(()=>null);
      if(channel?.isTextBased()&&g.message_id){
        const msg=await channel.messages.fetch(g.message_id).catch(()=>null);
        if(msg)await msg.edit({embeds:[card('🎉 Entries closed: '+safe(g.prize,180),'**Entries:** '+(entries||[]).length+'\\n**Winners to be selected by staff:** '+(g.winner_count||1)+'\\n\\nThis is a community challenge; winners are selected by staff review, not a random draw.')],components:[]});
      }
    }
  }
  async function renderCommunityMessage(template,member){
    const settingsResult=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
    if(settingsResult.error)throw settingsResult.error;
    const settings=settingsResult.data?.settings||{};
    const config=settings.communityWelcome||{};
    if(!config.channelId)return;
    const channel=await client.channels.fetch(config.channelId).catch(()=>null);
    if(!channel?.isTextBased())return;
    const text=safe(template,800).replaceAll('{user}',member.toString()).replaceAll('{server}',safe(member.guild.name,100)).replaceAll('{count}',String(member.guild.memberCount));
    await channel.send({content:text,allowedMentions:{users:[member.id]}});
  }
  async function finishPolls(){
    const {data:due,error}=await supabase.from('discord_polls').select('*').eq('guild_id',guildId).eq('status','OPEN').lte('ends_at',new Date().toISOString()).limit(10);
    if(error)throw error;
    for(const p of due||[]){
      const {data:votes,error:voteError}=await supabase.from('discord_poll_votes').select('option_index').eq('poll_id',p.id);
      if(voteError)throw voteError;
      const counts=(p.options||[]).map((label,index)=>({label,count:(votes||[]).filter(v=>v.option_index===index).length}));
      const total=counts.reduce((sum,x)=>sum+x.count,0);
      const result=counts.map(x=>'**'+safe(x.label,80)+'** — '+x.count+' vote(s)'+(total?' ('+Math.round(x.count/total*100)+'%)':'')).join('\\n')||'No votes.';
      const {error:updateError}=await supabase.from('discord_polls').update({status:'CLOSED'}).eq('id',p.id).eq('status','OPEN');
      if(updateError)throw updateError;
      const channel=await client.channels.fetch(p.channel_id).catch(()=>null);
      if(channel?.isTextBased()&&p.message_id){
        const msg=await channel.messages.fetch(p.message_id).catch(()=>null);
        if(msg)await msg.edit({embeds:[card('📊 Poll closed: '+safe(p.question,180),result+'\\n\\n**Total votes:** '+total)],components:[]});
      }
    }
  }
  async function remindInactiveTickets(){
    const {data:tickets,error}=await supabase.from('discord_tickets').select('id,channel_id,opener_user_id,created_at,last_reminded_at').eq('guild_id',guildId).eq('status','OPEN').limit(100);
    if(error)throw error;
    for(const ticket of tickets||[]){
      const channel=await client.channels.fetch(ticket.channel_id).catch(()=>null);
      if(!channel?.isTextBased()||!channel.messages)continue;
      const recent=await channel.messages.fetch({limit:1}).catch(()=>null);
      const last=recent?.first();
      const lastActivity=last?.createdTimestamp||new Date(ticket.created_at).getTime();
      const now=Date.now();
      if(now-lastActivity<24*60*60*1000)continue;
      if(ticket.last_reminded_at&&now-new Date(ticket.last_reminded_at).getTime()<24*60*60*1000)continue;
      await channel.send({content:'<@'+ticket.opener_user_id+'> just checking in — do you still need help? Reply here when you can. Staff will keep this ticket open until you confirm it is resolved.',allowedMentions:{users:[ticket.opener_user_id]}});
      const {error:updateError}=await supabase.from('discord_tickets').update({last_reminded_at:new Date().toISOString()}).eq('id',ticket.id).eq('status','OPEN');
      if(updateError)throw updateError;
    }
  }
  const pollTimer=setInterval(()=>finishPolls().catch(e=>logError('poll scheduler',e)),30000);pollTimer.unref?.();
  const giveawayTimer=setInterval(()=>finishGiveaways().catch(e=>logError('giveaway scheduler',e)),30000);giveawayTimer.unref?.();
  const ticketReminderTimer=setInterval(()=>remindInactiveTickets().catch(e=>logError('ticket inactivity reminders',e)),15*60*1000);ticketReminderTimer.unref?.();
  async function expirePartners(){
    const now=new Date().toISOString();
    const {data:due,error}=await supabase.from('discord_partners').select('id,server_name,announcement_channel_id,announcement_message_id').eq('guild_id',guildId).eq('status','APPROVED').lte('expires_at',now).limit(50);
    if(error)throw error;
    for(const p of due||[]){
      const {data:updated,error:updateError}=await supabase.from('discord_partners').update({status:'EXPIRED',updated_at:now}).eq('id',p.id).eq('status','APPROVED').select('id').maybeSingle();
      if(updateError)throw updateError;
      if(!updated)continue;
      const channel=p.announcement_channel_id?await client.channels.fetch(p.announcement_channel_id).catch(()=>null):null;
      if(channel?.isTextBased()&&p.announcement_message_id){
        const msg=await channel.messages.fetch(p.announcement_message_id).catch(()=>null);
        if(msg)await msg.edit({embeds:[card('⌛ Partnership review due: '+safe(p.server_name,80),'This listing has reached its 90-day review date and is temporarily removed from the active partner programme.')],components:[]}).catch(()=>{});
      }
    }
  }
  const partnerExpiryTimer=setInterval(()=>expirePartners().catch(e=>logError('partner expiry scheduler',e)),15*60*1000);partnerExpiryTimer.unref?.();
  let partnerRotationRunning=false;
  async function rotatePartnerAds(){
    if(partnerRotationRunning)return;
    partnerRotationRunning=true;
    try{
      const {data:settingsRow,error:settingsError}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
      if(settingsError)throw settingsError;
      const settings=settingsRow?.settings||{},auto=settings.partnerAuto||{enabled:true,intervalHours:12,nextRunAt:null,lastPartnerId:null};
      if(auto.enabled===false)return;
      const now=Date.now();if(auto.nextRunAt&&new Date(auto.nextRunAt).getTime()>now)return;
      const channelId=settings.partnerChannelId||'1577664856625127434';
      const channel=await client.channels.fetch(channelId).catch(()=>null);
      if(!channel?.isTextBased())throw new Error('Partner spotlight channel is unavailable. Configure it with /partner-channel.');
      const {data:partners,error}=await supabase.from('discord_partners').select('id,server_name,invite_url,description,expires_at,ad_post_count,last_advertised_at,ad_next_at,invite_status').eq('guild_id',guildId).eq('status','APPROVED').eq('invite_status','ACTIVE').order('ad_post_count',{ascending:true}).limit(100);
      if(error)throw error;
      const eligible=(partners||[]).filter(p=>(!p.expires_at||new Date(p.expires_at).getTime()>now)&&(!p.ad_next_at||new Date(p.ad_next_at).getTime()<=now));
      if(!eligible.length){
        const future=(partners||[]).map(p=>p.ad_next_at?new Date(p.ad_next_at).getTime():now+60000).filter(t=>t>now).sort((a,b)=>a-b)[0];
        const merged={...settings,partnerAuto:{...auto,nextRunAt:new Date(future||now+60*60000).toISOString()}};
        const {error:saveError}=await supabase.from('discord_guild_settings').upsert({guild_id:guildId,settings:merged,updated_at:new Date().toISOString()},{onConflict:'guild_id'});if(saveError)throw saveError;
        return;
      }
      eligible.sort((a,b)=>(a.ad_post_count||0)-(b.ad_post_count||0)||new Date(a.last_advertised_at||0)-new Date(b.last_advertised_at||0));
      let partner=eligible[0];if(eligible.length>1&&partner.id===auto.lastPartnerId)partner=eligible.find(p=>p.id!==auto.lastPartnerId)||partner;
      const invite=String(partner.invite_url||'').trim();
      const embed=card('🌟  PARTNER SPOTLIGHT • '+safe(partner.server_name,80),safe(partner.description,900)||'Discover this community and say hello!');
      embed.addFields({name:'OFFICIAL PARTNER',value:'SolaceCore Partner Network',inline:true},{name:'JOIN THE COMMUNITY',value:invite,inline:true});
      embed.setFooter({text:'SolaceCore • Partner Spotlight • One Community. One Experience.'});
      const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Visit Partner Server').setEmoji('🔗').setStyle(ButtonStyle.Link).setURL(invite));
      const msg=await channel.send({embeds:[embed],components:[row],allowedMentions:{parse:[]}});
      const postedAt=new Date().toISOString(),interval=Math.max(1,Math.min(168,Number(auto.intervalHours)||12));
      const {error:deliveryError}=await supabase.from('discord_partner_ad_deliveries').insert({guild_id:guildId,partner_id:partner.id,channel_id:channel.id,message_id:msg.id,status:'POSTED'});if(deliveryError)throw deliveryError;
      const {error:updateError}=await supabase.from('discord_partners').update({ad_post_count:(partner.ad_post_count||0)+1,last_advertised_at:postedAt,ad_next_at:new Date(now+interval*3600000).toISOString(),updated_at:postedAt}).eq('id',partner.id).eq('status','APPROVED');if(updateError)throw updateError;
      const merged={...settings,partnerAuto:{...auto,lastPartnerId:partner.id,nextRunAt:new Date(now+interval*3600000).toISOString()}};
      const {error:saveError}=await supabase.from('discord_guild_settings').upsert({guild_id:guildId,settings:merged,updated_at:postedAt},{onConflict:'guild_id'});if(saveError)throw saveError;
      console.log('[SolaceCore AutoPartner] Published spotlight for '+partner.server_name+' in '+channel.id+'.');
    }catch(e){
      logError('partner advert rotation',e);
      const {data:row}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
      if(row?.settings){const merged={...row.settings,partnerAuto:{...(row.settings.partnerAuto||{}),nextRunAt:new Date(Date.now()+15*60000).toISOString()}};await supabase.from('discord_guild_settings').upsert({guild_id:guildId,settings:merged,updated_at:new Date().toISOString()},{onConflict:'guild_id'}).catch(()=>{});}
    }finally{partnerRotationRunning=false;}
  }
  const partnerRotationTimer=setInterval(()=>rotatePartnerAds().catch(e=>logError('partner advert rotation timer',e)),60*1000);partnerRotationTimer.unref?.();
  const partnerRotationStart=setTimeout(()=>rotatePartnerAds().catch(e=>logError('partner advert initial run',e)),20000);partnerRotationStart.unref?.();

  async function handle(i){
    if(!i.inGuild()||i.guildId!==guildId)return false;
    if(i.isButton()&&i.customId.startsWith('sc_partner_review_')) {
      const parts=i.customId.split('_'),id=parts[3],approve=parts[4]==='accept';
      if(!['accept','reject'].includes(parts[4]))return i.reply({content:'Invalid partner review action.',ephemeral:true});
      if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required to review partner applications.',ephemeral:true});
      await i.deferUpdate();
      const {data:p,error}=await supabase.from('discord_partners').select('*').eq('id',id).eq('guild_id',guildId).eq('status','PENDING').maybeSingle();
      if(error)throw error;
      if(!p)return i.followUp({content:'This partner application has already been reviewed or could not be found.',ephemeral:true});
      const {data:cfg,error:cfgError}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
      if(cfgError)throw cfgError;
      const channelId=cfg?.settings?.partnerChannelId||'1577664856625127434';
      const channel=await client.channels.fetch(channelId).catch(()=>null);
      if(approve&&!channel?.isTextBased())return i.followUp({content:'The partner feature channel is unavailable. Set it with /partner-channel.',ephemeral:true});
      const status=approve?'APPROVED':'REJECTED',now=new Date().toISOString();
      const {data:updated,error:updateError}=await supabase.from('discord_partners').update({
        status,reviewed_by:i.user.id,review_note:'Reviewed using application buttons.',reviewed_at:now,
        expires_at:approve?new Date(Date.now()+90*86400000).toISOString():null,
        ad_next_at:approve?new Date(Date.now()+12*3600000).toISOString():null,
        announcement_channel_id:approve?channel.id:null
      }).eq('id',id).eq('status','PENDING').select('*').maybeSingle();
      if(updateError)throw updateError;
      if(!updated)return i.followUp({content:'This application was already reviewed.',ephemeral:true});
      if(approve) {
        const cleanPartnerText=(value,max=900)=>{
          const text=String(value??'').replace(/\\\n/g,' ').replace(/[\\r\n\\t]+/g,' ').replace(/\\s{2,}/g,' ').trim();
          return text.slice(0,max)||'Not provided.';
        };
        const serverName=cleanPartnerText(updated.server_name,80);
        const invite=String(updated.invite_url??'').trim();
        const submittedDetails=String(updated.description??'').replace(/\\\n/g,'\\n');
        const aboutText=submittedDetails.split(/\n\\s*\\*\\*Community activity:\\*\\*/i)[0];
        const activityText=submittedDetails.match(/\\*\\*Community activity:\\*\\*\\s*([\\s\\S]*?)(?=\n\\s*\\*\\*Partnership goals:\\*\\*|$)/i)?.[1];
        const goalText=submittedDetails.match(/\\*\\*Partnership goals:\\*\\*\\s*([\\s\\S]*)$/i)?.[1];
        const nextReview=Math.floor((Date.now()+90*86400000)/1000);
        const feature=new EmbedBuilder()
          .setColor(0x67d5ff)
          .setAuthor({name:'SOLACECORE  •  PARTNER NETWORK'})
          .setTitle('🌟  '+serverName)
          .setDescription('**OFFICIAL SOLACECORE PARTNER**\\n\\n'+
            'A new community has joined the SolaceCore partner network. Check them out and show their community some support.\\n\\n'+
            (invite?'[ **JOIN THE COMMUNITY** ]('+invite+')':'*Community invite unavailable.*'))
          .addFields(
            {name:'ABOUT THE COMMUNITY',value:cleanPartnerText(aboutText,900),inline:false},
            {name:'COMMUNITY PERKS & ACTIVITY',value:cleanPartnerText(activityText,900),inline:false},
            {name:'PARTNERSHIP GOAL',value:cleanPartnerText(goalText,500),inline:false},
            {name:'NEXT PARTNER REVIEW',value:'<t:'+nextReview+':D>  •  <t:'+nextReview+':R>',inline:true}
          )
          .setFooter({text:'SolaceCore Partner Network  •  One Community. One Experience.'})
          .setTimestamp();
        const msg=await channel.send({embeds:[feature],allowedMentions:{parse:[]}});
        await supabase.from('discord_partners').update({announcement_message_id:msg.id}).eq('id',id);
      }
      const applicant=await client.users.fetch(updated.applicant_user_id).catch(()=>null);
      if(applicant)await applicant.send({embeds:[card(approve?'🎉 Partner application accepted!':'Partner application update',
        approve?'Your community **'+safe(updated.server_name,80)+'** has been accepted as an official SolaceCore partner and featured in our partner channel.':'Thank you for applying. After review, we are unable to accept **'+safe(updated.server_name,80)+'** as a partner at this time.',
        approve?0x2ecc71:0xe74c3c)]}).catch(()=>{});
      const resultCard=card('🤝 Partner application • '+status,
        '**Applicant:** <@'+updated.applicant_user_id+'>\n**Community:** '+safe(updated.server_name,80)+'\n**Application ID:** '+id+'\n**Decision by:** <@'+i.user.id+'>',
        approve?0x2ecc71:0xe74c3c);
      await i.message.edit({embeds:[resultCard],components:[],allowedMentions:{parse:[]}});
      return i.followUp({content:approve?'Partner accepted, feature announcement published, and applicant notified.':'Partner application rejected and applicant notified.',ephemeral:true});
    }
    if(i.isChatInputCommand()){
      if(i.commandName==='giveaway-create'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required to create giveaways.',ephemeral:true});
        const prize=safe(i.options.getString('prize'),180),hours=i.options.getInteger('hours'),winnerCount=i.options.getInteger('winners')||1;
        const ends=new Date(Date.now()+hours*3600000).toISOString();
        const {data:g,error}=await supabase.from('discord_giveaways').insert({guild_id:guildId,channel_id:i.channelId,creator_user_id:i.user.id,prize,winner_count:winnerCount,ends_at:ends,status:'OPEN'}).select('id').single();
        if(error)throw error;
        const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_giveaway_'+g.id).setLabel('Enter giveaway').setEmoji('🎉').setStyle(ButtonStyle.Success));
        const msg=await i.channel.send({embeds:[card('🎉 SolaceCore Giveaway', '**Prize:** '+prize+'\\n**Winners:** '+winnerCount+'\\n**Ends:** <t:'+Math.floor(new Date(ends).getTime()/1000)+':R>\\n\\nPress the button below to enter. One entry per member.')],components:[row]});
        await supabase.from('discord_giveaways').update({message_id:msg.id}).eq('id',g.id);
        return i.reply({content:'Giveaway published. ID: `'+g.id+'`',ephemeral:true});
      }
      if(i.commandName==='giveaway-end'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const id=safe(i.options.getString('giveaway_id'),40);
        const {data:g,error}=await supabase.from('discord_giveaways').update({ends_at:new Date().toISOString()}).eq('id',id).eq('guild_id',guildId).eq('status','OPEN').select('id').maybeSingle();
        if(error)throw error;if(!g)return i.reply({content:'No open giveaway found with that ID.',ephemeral:true});
        await finishGiveaways();
        return i.reply({content:'Giveaway ended and winners selected.',ephemeral:true});
      }
      if(i.commandName==='giveaway-winner'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const id=safe(i.options.getString('giveaway_id'),40),member=i.options.getUser('member');
        const {data:g,error}=await supabase.from('discord_giveaways').select('id,channel_id,message_id,prize,winner_count,winners,status').eq('id',id).eq('guild_id',guildId).maybeSingle();
        if(error)throw error;if(!g||g.status!=='ENDED')return i.reply({content:'End the giveaway entries before selecting winners.',ephemeral:true});
        const {data:entry,error:entryError}=await supabase.from('discord_giveaway_entries').select('discord_user_id').eq('giveaway_id',id).eq('discord_user_id',member.id).maybeSingle();
        if(entryError)throw entryError;if(!entry)return i.reply({content:'That member did not enter this challenge.',ephemeral:true});
        const winners=[...new Set([...(g.winners||[]),member.id])];
        if(winners.length>(g.winner_count||1))return i.reply({content:'The winner limit has already been reached.',ephemeral:true});
        const {error:updateError}=await supabase.from('discord_giveaways').update({winners}).eq('id',id);
        if(updateError)throw updateError;
        const channel=await client.channels.fetch(g.channel_id).catch(()=>null);
        if(channel?.isTextBased()&&g.message_id){
          const msg=await channel.messages.fetch(g.message_id).catch(()=>null);
          if(msg)await msg.edit({embeds:[card('🏆 Challenge results: '+safe(g.prize,180),'**Selected winner(s):** '+winners.map(x=>'<@'+x+'>').join(', ')+'\\n**Winner slots:** '+winners.length+'/'+(g.winner_count||1))],components:[]});
        }
        await channel?.send?.({content:'🏆 Congratulations '+member+'! You have been selected for **'+safe(g.prize,180)+'**.',allowedMentions:{users:[member.id]}}).catch(()=>{});
        return i.reply({content:'Winner selected and announced.',ephemeral:true});
      }
      if(i.commandName==='community-welcome'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const channel=i.options.getChannel('channel');
        const welcome=safe(i.options.getString('welcome'),800),farewell=safe(i.options.getString('farewell'),800);
        const {data:row,error}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
        if(error)throw error;
        const settings={...(row?.settings||{}),communityWelcome:{channelId:channel.id,welcome,farewell}};
        const {error:saveError}=await supabase.from('discord_guild_settings').upsert({guild_id:guildId,settings,updated_by:i.user.id,updated_at:new Date().toISOString()},{onConflict:'guild_id'});
        if(saveError)throw saveError;
        return i.reply({content:'Welcome and farewell messages saved for '+channel+'. Use {user}, {server}, and {count} in either message.',ephemeral:true});
      }
      if(i.commandName==='autopartner'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required to configure AutoPartner.',ephemeral:true});
        await i.deferReply({ephemeral:true});
        const panelChannel=i.options.getChannel('panel_channel')||await client.channels.fetch('1587778115990458440').catch(()=>null);
        const reviewChannel=i.options.getChannel('review_channel')||await client.channels.fetch('1587775023307817011').catch(()=>null);
        const featureChannel=i.options.getChannel('feature_channel')||await client.channels.fetch('1577664856625127434').catch(()=>null);
        for(const [label,channel] of [['public application',panelChannel],['private review',reviewChannel],['partner features',featureChannel]]){
          if(!channel?.isTextBased()||channel.guildId!==guildId)return i.editReply('AutoPartner setup stopped: '+label+' must be a text channel in this server.');
          const perms=channel.permissionsFor(client.user);
          if(!perms?.has(PermissionFlagsBits.ViewChannel)||!perms?.has(PermissionFlagsBits.SendMessages)||!perms?.has(PermissionFlagsBits.EmbedLinks))return i.editReply('I need View Channel, Send Messages and Embed Links in '+channel+'.');
        }
        const {data:row,error:readError}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
        if(readError)throw readError;
        const settings={...(row?.settings||{}),partnerPanelChannelId:panelChannel.id,partnerReviewChannelId:reviewChannel.id,partnerChannelId:featureChannel.id,partnerAuto:{enabled:row?.settings?.partnerAuto?.enabled??true,intervalHours:row?.settings?.partnerAuto?.intervalHours??12,nextRunAt:new Date().toISOString(),lastPartnerId:row?.settings?.partnerAuto?.lastPartnerId??null}};
        const {error:saveError}=await supabase.from('discord_guild_settings').upsert({guild_id:guildId,settings,updated_by:i.user.id,updated_at:new Date().toISOString()},{onConflict:'guild_id'});
        if(saveError)throw saveError;
        const marker='solacecore-partner-panel-v1';
        const panel=card('🤝  SOLACECORE • PARTNER PROGRAMME','**ONE COMMUNITY. MORE CONNECTIONS.**\n\nPut your community in front of the SolaceCore audience. Apply to become an official partner. Our team reviews every application privately, and approved communities enter the automatic rotating spotlight.\n\n**01 · APPLY**\nShare your server invite and community details.\n\n**02 · GET REVIEWED**\nOur partnership team checks every application.\n\n**03 · GET FEATURED**\nApproved partners take turns in the SolaceCore spotlight.\n\n**PARTNER STANDARD**\nGenuine communities · Active invites · Respectful members · Mutual support\n\nListings are reviewed every 90 days. Approval is not automatic.');
        panel.addFields({name:'PRIVATE APPLICATION',value:'Your details go to staff only.',inline:true},{name:'ROTATING SPOTLIGHT',value:'Approved partners take turns being featured.',inline:true},{name:'REVIEW CYCLE',value:'Every 90 days',inline:true});
        panel.setFooter({text:'SolaceCore • One Community. One Experience. • '+marker});
        const controls=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_partner_apply_info').setLabel('Start Partner Application').setEmoji('🤝').setStyle(ButtonStyle.Primary));
        const recent=await panelChannel.messages.fetch({limit:100});
        const matches=[...recent.values()].filter(m=>m.author.id===client.user.id&&(m.embeds.some(e=>e.footer?.text?.includes(marker))||m.components.some(r=>r.components.some(b=>b.customId==='sc_partner_apply_info'))));
        const existing=matches.shift();
        if(existing)await existing.edit({embeds:[panel],components:[controls],allowedMentions:{parse:[]}});
        else await panelChannel.send({embeds:[panel],components:[controls],allowedMentions:{parse:[]}});
        for(const duplicate of matches)await duplicate.delete().catch(()=>{});
        return i.editReply({embeds:[card('✨ AutoPartner is configured','**Public applications:** '+panelChannel+'\n**Private staff reviews:** '+reviewChannel+'\n**Automatic partner features:** '+featureChannel+'\n\nThe panel is live. Staff can accept or reject applications in the review queue. Accepted partners are announced automatically and enter the 90-day review cycle.',0x67d5ff)]});
      }
      if(i.commandName==='partner-panel'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const channel=i.options.getChannel('channel');
        const panel=card('🤝  SOLACECORE • PARTNER PROGRAMME',`**ONE COMMUNITY. MORE CONNECTIONS.**

Apply to become an official SolaceCore partner. Share your invite and community details; our team reviews every application privately. Approved partners enter the automatic rotating spotlight.

**HOW IT WORKS**
01 · Apply with your server details.
02 · Staff review your application.
03 · Approved communities are featured automatically.

**OUR STANDARD**
Genuine communities · Active invites · Respectful members · Mutual support

Listings are reviewed every 90 days. Approval is not automatic.`);
        const marker='solacecore-partner-panel-v2';
        panel.setFooter({text:'SolaceCore • '+marker});
        const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_partner_apply_info').setLabel('Start Partner Application').setEmoji('🤝').setStyle(ButtonStyle.Primary));
        const recent=await channel.messages.fetch({limit:100});
        const matches=[...recent.values()].filter(m=>m.author.id===client.user.id&&(m.embeds.some(e=>e.footer?.text?.includes(marker))||m.components.some(r=>r.components.some(b=>b.customId==='sc_partner_apply_info'))));
        const existing=matches.shift();
        const payload={embeds:[panel],components:[row],allowedMentions:{parse:[]}};
        let msg;
        if(existing){msg=await existing.edit(payload);}
        else{msg=await channel.send(payload);}
        for(const duplicate of matches) await duplicate.delete().catch(()=>{});
        return i.reply({content:'Partner application panel updated in '+channel+'.',ephemeral:true});
      }
      if(i.commandName==='partner-apply'){
        const name=safe(i.options.getString('server_name'),80),invite=safe(i.options.getString('invite'),200),description=safe(i.options.getString('description'),500);
        let inviteUrl;
        try { inviteUrl = new URL(invite); } catch { return i.reply({content:'Please provide a valid Discord invite URL.',ephemeral:true}); }
        const inviteHost=inviteUrl.hostname.toLowerCase().replace(/^www\./,'');
        const inviteParts=inviteUrl.pathname.split('/').filter(Boolean);
        const validInviteHost=['discord.gg','discord.com','discordapp.com'].includes(inviteHost);
        const validInvitePath=inviteHost==='discord.gg'?inviteParts.length===1:inviteParts.length===2&&inviteParts[0]==='invite';
        const code=validInvitePath?inviteParts[inviteParts.length-1]:'';
        if(!['http:','https:'].includes(inviteUrl.protocol)||!validInviteHost||!code||!/^[A-Za-z0-9-]+$/.test(code))return i.reply({content:'Please provide a valid Discord invite URL.',ephemeral:true});
        const {data:dupe,error:dupeError}=await supabase.from('discord_partners').select('id,status').eq('guild_id',guildId).eq('invite_code',code).in('status',['PENDING','APPROVED','PAUSED']).maybeSingle();
        if(dupeError)throw dupeError;
        if(dupe)return i.reply({content:'This invite is already submitted or listed as a partner. Application: '+dupe.id,ephemeral:true});
        const {data:app,error}=await supabase.from('discord_partners').insert({guild_id:guildId,applicant_user_id:i.user.id,server_name:name,invite_url:invite,invite_code:code,description,status:'PENDING'}).select('id').single();
        if(error)throw error;
        const cfg=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
        if(cfg.error)throw cfg.error;
        const reviewChannelId=cfg.data?.settings?.partnerReviewChannelId;
        const reviewChannel=reviewChannelId?await client.channels.fetch(reviewChannelId).catch(()=>null):null;
        if(!reviewChannel?.isTextBased()) {
          await supabase.from('discord_partners').delete().eq('id',app.id);
          return i.reply({content:'Your application could not be sent because the private partner review channel is unavailable. Please contact management.',ephemeral:true});
        }
        const reviewCard=card('🤝 Partner application: '+name,'A new partner application has been submitted. Review the details below.');
        reviewCard.addFields(
          {name:'Applicant',value:'<@'+i.user.id+'>',inline:true},
          {name:'Server / community',value:name,inline:true},
          {name:'Invite',value:invite,inline:false},
          {name:'About',value:description,inline:false},
          {name:'Application ID',value:app.id,inline:false}
        );
        const controls=new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('sc_partner_review_'+app.id+'_accept').setLabel('Accept & Feature').setEmoji('🌟').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId('sc_partner_review_'+app.id+'_reject').setLabel('Reject').setStyle(ButtonStyle.Danger)
        );
        await reviewChannel.send({embeds:[reviewCard],components:[controls],allowedMentions:{users:[i.user.id]}});
        await i.user.send({embeds:[card('Application received • '+name,'Your SolaceCore partner application has been received and sent to the review team.\n\n**Application ID:** `'+app.id+'`\n**Status:** Pending review.',0x3498db)]}).catch(()=>{});
        return i.reply({content:'Your partner application has been submitted for staff review. The team has been notified. Application ID: '+app.id,ephemeral:true});
      }
      if(i.commandName==='partner-channel'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const channel=i.options.getChannel('channel');
        const {data:row,error}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();if(error)throw error;
        const settings={...(row?.settings||{}),partnerChannelId:channel.id,partnerAuto:{...(row?.settings?.partnerAuto||{}),enabled:row?.settings?.partnerAuto?.enabled??true,nextRunAt:new Date().toISOString()}};
        const {error:saveError}=await supabase.from('discord_guild_settings').upsert({guild_id:guildId,settings,updated_by:i.user.id,updated_at:new Date().toISOString()},{onConflict:'guild_id'});if(saveError)throw saveError;
        return i.reply({content:'Automatic partner announcements will be posted in '+channel+'.',ephemeral:true});
      }
      if(i.commandName==='partner-review-channel'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const channel=i.options.getChannel('channel');
        const {data:row,error}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();if(error)throw error;
        const settings={...(row?.settings||{}),partnerReviewChannelId:channel.id};
        const {error:saveError}=await supabase.from('discord_guild_settings').upsert({guild_id: guildId,settings,updated_by:i.user.id,updated_at:new Date().toISOString()},{onConflict:'guild_id'});if(saveError)throw saveError;
        return i.reply({content:'Partner applications will be sent to '+channel+'.',ephemeral:true});
      }
      if(i.commandName==='partner-review'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const id=safe(i.options.getString('application_id'),40),approve=i.options.getBoolean('approve'),note=safe(i.options.getString('note')||'',300);
        const {data:p,error}=await supabase.from('discord_partners').select('*').eq('id',id).eq('guild_id',guildId).eq('status','PENDING').maybeSingle();if(error)throw error;
        if(!p)return i.reply({content:'No pending partner application found with that ID.',ephemeral:true});
        const {data:cfg,error:cfgError}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();if(cfgError)throw cfgError;
        const channelId=cfg?.settings?.partnerChannelId||'1577664856625127434';
        const channel=channelId?await client.channels.fetch(channelId).catch(()=>null):null;
        if(approve&&!channel?.isTextBased())return i.reply({content:'Set the partner announcement channel first with /partner-channel.',ephemeral:true});
        const status=approve?'APPROVED':'REJECTED',expires=approve?new Date(Date.now()+90*86400000).toISOString():null;
        const {data:updated,error:updateError}=await supabase.from('discord_partners').update({status,reviewed_by:i.user.id,review_note:note,reviewed_at:new Date().toISOString(),expires_at:expires,ad_next_at:approve?new Date(Date.now()+12*3600000).toISOString():null,announcement_channel_id:approve?channel.id:null}).eq('id',id).eq('status','PENDING').select('*').maybeSingle();if(updateError)throw updateError;
        if(!updated)return i.reply({content:'This application was already reviewed.',ephemeral:true});
        if(approve){
          const feature=card('🌟 Official SolaceCore Partner: '+safe(updated.server_name,80),'This community has been accepted as an official SolaceCore partner.');
          feature.addFields(
            {name:'Community',value:safe(updated.server_name,80),inline:true},
            {name:'Partnership status',value:'Official SolaceCore Partner',inline:true},
            {name:'About',value:safe(updated.description,950),inline:false},
            {name:'Join their community',value:safe(updated.invite_url,300),inline:false},
            {name:'Next review',value:'<t:'+Math.floor(Date.now()/1000+90*86400)+':D>',inline:true}
          );
          const msg=await channel.send({embeds:[feature],allowedMentions:{parse:[]}});
          const {error:messageSaveError}=await supabase.from('discord_partners').update({announcement_message_id:msg.id}).eq('id',id);
          if(messageSaveError)throw messageSaveError;
        }
        const applicant=await client.users.fetch(updated.applicant_user_id).catch(()=>null);
        if(applicant)await applicant.send({embeds:[card(approve?'🎉 Partner application accepted!':'Partner application update',
          approve?'Your community **'+safe(updated.server_name,80)+'** has been accepted as an official SolaceCore partner. The feature announcement has been published in our partner channel.':
          'Thank you for applying to SolaceCore. After review, we are unable to accept **'+safe(updated.server_name,80)+'** as a partner at this time.',
          approve?0x2ecc71:0xe74c3c)]}).catch(()=>{});
        if(applicant&&note)await applicant.send('**Staff review note:** '+note).catch(()=>{});
        return i.reply({content:'Partner application '+status.toLowerCase()+(approve?'; announcement published and partnership set to renew/review in 90 days.':'.'),ephemeral:true});
      }
      if(i.commandName==='partner-list'){
        const {data:rows,error}=await supabase.from('discord_partners').select('id,server_name,invite_url,description,expires_at,ad_post_count,last_advertised_at,invite_status').eq('guild_id',guildId).eq('status','APPROVED').order('server_name').limit(50);if(error)throw error;
        const body=(rows||[]).map(p=>'**'+safe(p.server_name,80)+'** · ID: '+p.id+'\n'+safe(p.description,160)+'\n'+p.invite_url+'\n**Spotlights:** '+(p.ad_post_count||0)+' · **Invite:** '+(p.invite_status||'ACTIVE')+(p.last_advertised_at?' · **Last featured:** <t:'+Math.floor(new Date(p.last_advertised_at).getTime()/1000)+':R>':' · Not featured yet')+(p.expires_at?'\n**Review:** <t:'+Math.floor(new Date(p.expires_at).getTime()/1000)+':R>':'')).join('\n\n')||'No approved partners yet.';
        return i.reply({embeds:[card('🤝 SolaceCore Partner Directory',body)],ephemeral:true});
      }
      if(i.commandName==='partner-pause'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const id=safe(i.options.getString('partner_id'),40),paused=i.options.getBoolean('paused');
        const {data:p,error}=await supabase.from('discord_partners').update({status:paused?'PAUSED':'APPROVED',ad_next_at:paused?undefined:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',id).eq('guild_id',guildId).in('status',['APPROVED','PAUSED']).select('server_name,announcement_channel_id,announcement_message_id').maybeSingle();if(error)throw error;
        if(!p)return i.reply({content:'Approved or paused partner not found.',ephemeral:true});
        const channel=p.announcement_channel_id?await client.channels.fetch(p.announcement_channel_id).catch(()=>null):null;
        if(channel?.isTextBased()&&p.announcement_message_id){const msg=await channel.messages.fetch(p.announcement_message_id).catch(()=>null);if(msg&&paused)await msg.edit({embeds:[card('⏸️ Partner paused: '+safe(p.server_name,80),'This partnership announcement is currently paused.')],components:[]});}
        return i.reply({content:'Partner '+(paused?'paused.':'reactivated. Note: reactivation does not republish the announcement.') ,ephemeral:true});
      }
      if(i.commandName==='partner-add'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const name=safe(i.options.getString('server_name'),80),rawInvite=safe(i.options.getString('invite'),200),description=safe(i.options.getString('description'),900);
        let u;try{u=new URL(rawInvite);}catch{return i.reply({content:'That invite URL is invalid.',ephemeral:true});}
        const host=u.hostname.toLowerCase().replace(/^www\\./,''),parts=u.pathname.split('/').filter(Boolean);
        const code=host==='discord.gg'&&parts.length===1?parts[0]:(['discord.com','discordapp.com'].includes(host)&&parts.length===2&&parts[0]==='invite'?parts[1]:'');
        if(!['https:','http:'].includes(u.protocol)||!/^[A-Za-z0-9-]{2,64}$/.test(code))return i.reply({content:'Use a valid Discord invite URL.',ephemeral:true});
        const {data:duplicate,error:duplicateError}=await supabase.from('discord_partners').select('id').eq('guild_id',guildId).eq('invite_code',code).in('status',['PENDING','APPROVED','PAUSED']).maybeSingle();
        if(duplicateError)throw duplicateError;if(duplicate)return i.reply({content:'That invite is already submitted or listed.',ephemeral:true});
        const now=new Date().toISOString();
        const {data:p,error}=await supabase.from('discord_partners').insert({guild_id:guildId,applicant_user_id:i.user.id,server_name:name,invite_url:'https://discord.gg/'+code,invite_code:code,description,status:'APPROVED',reviewed_by:i.user.id,review_note:'Added directly by staff.',reviewed_at:now,expires_at:new Date(Date.now()+90*86400000).toISOString(),ad_next_at:now,invite_status:'ACTIVE'}).select('id').single();
        if(error)throw error;
        const {data:row,error:readError}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();if(readError)throw readError;
        const settings={...(row?.settings||{}),partnerAuto:{...(row?.settings?.partnerAuto||{}),enabled:row?.settings?.partnerAuto?.enabled??true,nextRunAt:now}};
        const {error:saveError}=await supabase.from('discord_guild_settings').upsert({guild_id:guildId,settings,updated_by:i.user.id,updated_at:now},{onConflict:'guild_id'});if(saveError)throw saveError;
        return i.reply({content:'Added **'+name+'** as an approved partner. Its first automatic spotlight is queued. Partner ID: '+p.id,ephemeral:true});
      }
      if(i.commandName==='partner-edit'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const id=safe(i.options.getString('partner_id'),40),name=i.options.getString('server_name'),rawInvite=i.options.getString('invite'),description=i.options.getString('description');
        if(!name&&!rawInvite&&!description)return i.reply({content:'Provide at least one field to update.',ephemeral:true});
        const patch={updated_at:new Date().toISOString()};
        if(name)patch.server_name=safe(name,80);
        if(description)patch.description=safe(description,900);
        if(rawInvite){
          let u;try{u=new URL(rawInvite);}catch{return i.reply({content:'That invite URL is invalid.',ephemeral:true});}
          const host=u.hostname.toLowerCase().replace(/^www\\./,''),parts=u.pathname.split('/').filter(Boolean);
          const code=host==='discord.gg'&&parts.length===1?parts[0]:(['discord.com','discordapp.com'].includes(host)&&parts.length===2&&parts[0]==='invite'?parts[1]:'');
          if(!['https:','http:'].includes(u.protocol)||!/^[A-Za-z0-9-]{2,64}$/.test(code))return i.reply({content:'Use a valid Discord invite URL.',ephemeral:true});
          patch.invite_url='https://discord.gg/'+code;patch.invite_code=code;patch.invite_status='ACTIVE';patch.broken_reported_at=null;patch.broken_reported_by=null;
        }
        const {data:p,error}=await supabase.from('discord_partners').update(patch).eq('id',id).eq('guild_id',guildId).eq('status','APPROVED').select('id,server_name').maybeSingle();
        if(error)throw error;if(!p)return i.reply({content:'Approved partner not found. Check the ID and status.',ephemeral:true});
        return i.reply({content:'Updated **'+safe(p.server_name,80)+'**. The next automatic spotlight will use the latest details.',ephemeral:true});
      }
      if(i.commandName==='partner-remove'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        if(!i.options.getBoolean('confirm'))return i.reply({content:'Removal cancelled.',ephemeral:true});
        const id=safe(i.options.getString('partner_id'),40);
        const {data:p,error}=await supabase.from('discord_partners').select('id,server_name,announcement_channel_id,announcement_message_id').eq('id',id).eq('guild_id',guildId).in('status',['PENDING','APPROVED','PAUSED','EXPIRED','REJECTED']).maybeSingle();
        if(error)throw error;if(!p)return i.reply({content:'Partner listing not found.',ephemeral:true});
        const {data:deliveries,error:deliveryError}=await supabase.from('discord_partner_ad_deliveries').select('channel_id,message_id').eq('guild_id',guildId).eq('partner_id',id).eq('status','POSTED').limit(500);
        if(deliveryError)throw deliveryError;
        for(const d of deliveries||[]){if(!d.message_id)continue;const ch=await client.channels.fetch(d.channel_id).catch(()=>null);const msg=ch?.isTextBased()?await ch.messages.fetch(d.message_id).catch(()=>null):null;if(msg)await msg.delete().catch(()=>{});}
        if(p.announcement_channel_id&&p.announcement_message_id){const ch=await client.channels.fetch(p.announcement_channel_id).catch(()=>null);const msg=ch?.isTextBased()?await ch.messages.fetch(p.announcement_message_id).catch(()=>null):null;if(msg)await msg.delete().catch(()=>{});}
        const {error:updateError}=await supabase.from('discord_partners').update({status:'REMOVED',removed_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',id).eq('guild_id',guildId);
        if(updateError)throw updateError;
        await supabase.from('discord_partner_ad_deliveries').update({status:'DELETED'}).eq('guild_id',guildId).eq('partner_id',id).eq('status','POSTED');
        return i.reply({content:'Removed **'+safe(p.server_name,80)+'** and deleted its SolaceCore partner adverts. Audit history remains.',ephemeral:true});
      }
      if(i.commandName==='partner-report'){
        const id=safe(i.options.getString('partner_id'),40),reason=safe(i.options.getString('reason'),300);
        const {data:p,error}=await supabase.from('discord_partners').select('id,server_name,invite_url').eq('id',id).eq('guild_id',guildId).eq('status','APPROVED').maybeSingle();
        if(error)throw error;if(!p)return i.reply({content:'No active approved partner found with that ID.',ephemeral:true});
        const {error:updateError}=await supabase.from('discord_partners').update({invite_status:'REPORTED_BROKEN',broken_reported_at:new Date().toISOString(),broken_reported_by:i.user.id,updated_at:new Date().toISOString()}).eq('id',id);
        if(updateError)throw updateError;
        const {data:cfg}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
        const review=cfg?.settings?.partnerReviewChannelId?await client.channels.fetch(cfg.settings.partnerReviewChannelId).catch(()=>null):null;
        if(review?.isTextBased())await review.send({embeds:[card('⚠️ Partner invite report: '+safe(p.server_name,80),'**Reported by:** <@'+i.user.id+'>\\n**Invite:** '+p.invite_url+'\\n**Reason:** '+reason+'\\n\\nThis partner is temporarily excluded from automatic adverts until staff checks or edits the invite.')],allowedMentions:{parse:[]}});
        return i.reply({content:'Report sent to the partnership team. This partner is temporarily excluded from automatic adverts while the invite is checked.',ephemeral:true});
      }
      if(i.commandName==='partner-auto-settings'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const enabled=i.options.getBoolean('enabled'),interval=i.options.getInteger('interval_hours');
        const {data:row,error}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();if(error)throw error;
        const settings={...(row?.settings||{}),partnerAuto:{...(row?.settings?.partnerAuto||{}),enabled,intervalHours:interval,nextRunAt:new Date().toISOString()}};
        const {error:saveError}=await supabase.from('discord_guild_settings').upsert({guild_id:guildId,settings,updated_by:i.user.id,updated_at:new Date().toISOString()},{onConflict:'guild_id'});if(saveError)throw saveError;
        if(enabled){
          const {error:resetError}=await supabase.from('discord_partners').update({ad_next_at:new Date().toISOString()}).eq('guild_id',guildId).eq('status','APPROVED').eq('invite_status','ACTIVE');
          if(resetError)throw resetError;
        }
        return i.reply({content:'Automatic partner rotation **'+(enabled?'enabled':'paused')+'**. Spotlight interval: **'+interval+' hours**.',ephemeral:true});
      }
      if(i.commandName==='partner-stats'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const [{data:rows,error},{data:deliveries,error:deliveryError},{data:cfg,error:cfgError}]=await Promise.all([
          supabase.from('discord_partners').select('status,invite_status,ad_post_count').eq('guild_id',guildId),
          supabase.from('discord_partner_ad_deliveries').select('status').eq('guild_id',guildId).order('created_at',{ascending:false}).limit(500),
          supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle()
        ]);
        if(error)throw error;if(deliveryError)throw deliveryError;if(cfgError)throw cfgError;
        const count=status=>(rows||[]).filter(x=>x.status===status).length,auto=cfg?.settings?.partnerAuto||{enabled:true,intervalHours:12};
        const posted=(deliveries||[]).filter(x=>x.status==='POSTED').length,failed=(deliveries||[]).filter(x=>x.status==='FAILED').length;
        const totalAds=(rows||[]).reduce((n,x)=>n+(x.ad_post_count||0),0);
        const desc='**Pending applications:** '+count('PENDING')+'\n**Approved:** '+count('APPROVED')+'\n**Paused:** '+count('PAUSED')+'\n**Broken-invite reports:** '+(rows||[]).filter(x=>x.invite_status==='REPORTED_BROKEN').length+'\n**Rejected:** '+count('REJECTED')+'\n**Expired:** '+count('EXPIRED')+'\n**Removed:** '+count('REMOVED')+'\n\n**Auto rotation:** '+(auto.enabled?'Enabled':'Paused')+'\n**Spotlight interval:** '+(auto.intervalHours||12)+' hours\n**Total adverts published:** '+totalAds+'\n**Delivery log:** '+posted+' posted · '+failed+' failed';
        return i.reply({ephemeral:true,embeds:[card('🤝 Partner programme • Operations',desc)]});
      }
      if(i.commandName==='poll-create'){
        const question=safe(i.options.getString('question'),200),a=safe(i.options.getString('option_one'),80),b=safe(i.options.getString('option_two'),80),hours=i.options.getInteger('hours')||24;
        const ends=new Date(Date.now()+hours*3600000).toISOString();
        const {data,error}=await supabase.from('discord_polls').insert({guild_id:guildId,channel_id:i.channelId,creator_user_id:i.user.id,question,options:[a,b],ends_at:ends,status:'OPEN'}).select('id').single();
        if(error)throw error;
        const rows=[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_poll_'+data.id+'_0').setLabel(a).setStyle(ButtonStyle.Primary),new ButtonBuilder().setCustomId('sc_poll_'+data.id+'_1').setLabel(b).setStyle(ButtonStyle.Secondary))];
        const msg=await i.channel.send({embeds:[card('📊 '+question,'Choose one option below. You can change your vote until the poll closes.\n\n**Closes:** <t:'+Math.floor(new Date(ends).getTime()/1000)+':R>')],components:rows});
        await supabase.from('discord_polls').update({message_id:msg.id}).eq('id',data.id);
        return i.reply({content:'Poll published.',ephemeral:true});
      }
      if(i.commandName==='suggestion-create'){
        const idea=safe(i.options.getString('idea'),1500);
        const {data,error}=await supabase.from('discord_suggestions').insert({guild_id:guildId,discord_user_id:i.user.id,idea,status:'PENDING'}).select('id').single();
        if(error)throw error;
        const settings=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
        const channelId=settings.data?.settings?.suggestionChannelId;
        const channel=channelId?await client.channels.fetch(channelId).catch(()=>null):i.channel;
        if(channel?.isTextBased()){
          const buttons=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_suggest_approve_'+data.id).setLabel('Approve').setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId('sc_suggest_reject_'+data.id).setLabel('Decline').setStyle(ButtonStyle.Danger));
          const msg=await channel.send({embeds:[card('💡 Community Suggestion',idea+'\n\n**Submitted by:** '+i.user+'\n**Status:** Pending staff review')],components:[buttons]});
          await supabase.from('discord_suggestions').update({channel_id:channel.id,message_id:msg.id}).eq('id',data.id);
        }
        return i.reply({content:'Your suggestion has been sent for staff review.',ephemeral:true});
      }
      if(i.commandName==='case-note'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const member=i.options.getUser('member'),note=safe(i.options.getString('note'),1200);
        const {error}=await supabase.from('discord_member_case_notes').insert({guild_id:guildId,discord_user_id:member.id,author_user_id:i.user.id,note});
        if(error)throw error;
        return i.reply({content:'Private case note saved for '+member.tag+'.',ephemeral:true});
      }
      if(i.commandName==='ticket-note'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const {data:t,error}=await supabase.from('discord_tickets').select('id').eq('guild_id',guildId).eq('channel_id',i.channelId).eq('status','OPEN').maybeSingle();
        if(error)throw error;if(!t)return i.reply({content:'Use this command inside an open SolaceCore ticket.',ephemeral:true});
        const note=safe(i.options.getString('note'),1200);
        const {error:saveError}=await supabase.from('discord_ticket_notes').insert({guild_id:guildId,ticket_id:t.id,channel_id:i.channelId,author_user_id:i.user.id,note});
        if(saveError)throw saveError;
        return i.reply({content:'Private internal note saved. It is not visible to the ticket opener.',ephemeral:true});
      }
      if(i.commandName==='ticket-handover'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const target=i.options.getUser('member');
        const targetMember=await i.guild.members.fetch(target.id).catch(()=>null);
        const {data:gs}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
        const configuredRoles=Object.values(gs?.settings?.roles||{}).filter(Boolean);
        const isStaff=targetMember&&(targetMember.permissions.has(PermissionFlagsBits.ManageChannels)||targetMember.permissions.has(PermissionFlagsBits.ModerateMembers)||targetMember.permissions.has(PermissionFlagsBits.Administrator)||targetMember.roles.cache.some(r=>configuredRoles.includes(r.id)));
        if(!isStaff)return i.reply({content:'Choose a member with a configured SolaceCore staff role or staff permissions.',ephemeral:true});
        const {data:t,error}=await supabase.from('discord_tickets').select('id,opener_user_id,claimed_by').eq('guild_id',guildId).eq('channel_id',i.channelId).eq('status','OPEN').maybeSingle();
        if(error)throw error;if(!t)return i.reply({content:'Use this command inside an open SolaceCore ticket.',ephemeral:true});
        const {error:updateError}=await supabase.from('discord_tickets').update({claimed_by:target.id}).eq('id',t.id);
        if(updateError)throw updateError;
        await i.channel.permissionOverwrites.edit(target.id,{ViewChannel:true,SendMessages:true,ReadMessageHistory:true});
        const topic='SolaceCore Ticket | Status: OPEN | Priority: '+({LOW:'🟢 Low',NORMAL:'🔵 Normal',HIGH:'🟠 High',URGENT:'🔴 Urgent'}[t.priority]||'🔵 Normal')+' | Claimed: Yes';
        await i.channel.setTopic(topic).catch(()=>{});
        await i.channel.send({content:'<@'+target.id+'>',embeds:[card('↪️ Ticket handed over', 'This ticket is now assigned to '+target+'.')],allowedMentions:{users:[target.id]}});
        return i.reply({content:'Ticket handed over to '+target.tag+'.',ephemeral:true});
      }
      if(i.commandName==='ticket-reopen'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const channel=i.options.getChannel('channel');
        const {data:t,error}=await supabase.from('discord_tickets').select('id,opener_user_id,category,priority,claimed_by').eq('guild_id',guildId).eq('channel_id',channel.id).eq('status','CLOSED').maybeSingle();
        if(error)throw error;if(!t)return i.reply({content:'No closed SolaceCore ticket was found for that channel.',ephemeral:true});
        const {error:updateError}=await supabase.from('discord_tickets').update({status:'OPEN',closed_by:null,closed_at:null,close_reason:null}).eq('id',t.id);
        if(updateError)throw updateError;
        await channel.permissionOverwrites.edit(t.opener_user_id,{ViewChannel:true,SendMessages:true,ReadMessageHistory:true});
        if(channel.name.startsWith('closed-'))await channel.setName(channel.name.slice(7)).catch(()=>{});
        await channel.setTopic('SolaceCore Ticket | Status: OPEN | Priority: '+({LOW:'🟢 Low',NORMAL:'🔵 Normal',HIGH:'🟠 High',URGENT:'🔴 Urgent'}[t.priority]||'🔵 Normal')+' | Claimed: '+(t.claimed_by?'Yes':'No')).catch(()=>{});
        await channel.send({content:'<@'+t.opener_user_id+'>',embeds:[card('🔓 Ticket reopened','This support ticket has been reopened by '+i.user+'.')],allowedMentions:{users:[t.opener_user_id]}});
        return i.reply({content:'Ticket reopened: '+channel,ephemeral:true});
      }
      if(i.commandName==='case-history'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const member=i.options.getUser('member');
        const {data:notes,error}=await supabase.from('discord_member_case_notes').select('author_user_id,note,created_at').eq('guild_id',guildId).eq('discord_user_id',member.id).order('created_at',{ascending:false}).limit(10);
        if(error)throw error;
        const body=(notes||[]).map((n,k)=>'**'+(k+1)+'.** '+safe(n.note,500)+'\n<@'+n.author_user_id+'> · <t:'+Math.floor(new Date(n.created_at).getTime()/1000)+':R>').join('\n\n')||'No private staff notes recorded.';
        return i.reply({content:body.slice(0,1900),ephemeral:true});
      }
      if(i.commandName==='staff-performance'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const since=new Date(Date.now()-30*24*60*60*1000).toISOString();
        const {data:rows,error}=await supabase.from('discord_tickets').select('claimed_by,status,created_at,closed_at').eq('guild_id',guildId).not('claimed_by','is',null).gte('created_at',since).limit(1000);
        if(error)throw error;
        const stats=new Map();
        for(const row of rows||[]){
          const current=stats.get(row.claimed_by)||{opened:0,closed:0};
          current.opened++;if(row.status==='CLOSED')current.closed++;stats.set(row.claimed_by,current);
        }
        const body=[...stats.entries()].sort((a,b)=>b[1].closed-a[1].closed).slice(0,10).map(([id,s],n)=>'**'+(n+1)+'.** <@'+id+'> — '+s.closed+' closed / '+s.opened+' claimed').join('\n')||'No assigned tickets in the last 30 days.';
        return i.reply({ephemeral:true,embeds:[card('👥 Staff ticket workload • 30 days',body)]});
      }
      if(i.commandName==='ticket-report'){
        if(!await staff(i,supabase,guildId))return i.reply({content:'Staff permission is required.',ephemeral:true});
        const {data,error}=await supabase.from('discord_tickets').select('status,priority,created_at,closed_at,claimed_by').eq('guild_id',guildId).order('created_at',{ascending:false}).limit(500);
        if(error)throw error;
        const {data:ratings,error:ratingError}=await supabase.from('discord_ticket_feedback').select('rating').eq('guild_id',guildId).limit(500);
        if(ratingError)throw ratingError;
        const rows=data||[],open=rows.filter(x=>x.status==='OPEN'),closed=rows.filter(x=>x.status==='CLOSED'),urgent=open.filter(x=>x.priority==='URGENT').length;
        const avg=closed.filter(x=>x.closed_at).map(x=>(new Date(x.closed_at)-new Date(x.created_at))/60000).filter(Number.isFinite);
        const minutes=avg.length?Math.round(avg.reduce((a,b)=>a+b,0)/avg.length):null;
        const score=(ratings||[]).length?(ratings.reduce((a,b)=>a+b.rating,0)/ratings.length).toFixed(2):'No ratings yet';
        return i.reply({ephemeral:true,embeds:[card('📈 Support workload','**Open:** '+open.length+'\n**Closed (latest 500):** '+closed.length+'\n**Urgent open:** '+urgent+'\n**Claimed open:** '+open.filter(x=>x.claimed_by).length+'\n**Average time to close:** '+(minutes===null?'Not enough data':minutes+' minutes')+'\n**Average satisfaction:** '+score)]});
      }
    }
    if(i.isButton()&&i.customId.startsWith('solace_ticket_rate_')){
      const parts=i.customId.split('_'),rating=Number(parts[parts.length-1]),ticketId=parts.slice(3,-1).join('_');
      if(!Number.isInteger(rating)||rating<1||rating>5)return i.reply({content:'That rating is invalid.',ephemeral:true});
      const {data:t,error}=await supabase.from('discord_tickets').select('id,opener_user_id,status').eq('id',ticketId).eq('guild_id',guildId).maybeSingle();
      if(error)throw error;
      if(!t||t.opener_user_id!==i.user.id||t.status!=='CLOSED')return i.reply({content:'Only the ticket opener can rate a closed ticket.',ephemeral:true});
      const {error:saveError}=await supabase.from('discord_ticket_feedback').upsert({guild_id:guildId,ticket_id:ticketId,discord_user_id:i.user.id,rating},{onConflict:'ticket_id,discord_user_id'});
      if(saveError)throw saveError;
      await i.message.edit({components:[]}).catch(()=>{});
      return i.reply({content:'Thank you. Your support rating has been saved.',ephemeral:true});
    }
    if(i.isButton()&&i.customId==='sc_partner_apply_info'){
      const modal=new ModalBuilder().setCustomId('sc_partner_apply_modal').setTitle('SolaceCore Partner Application');
      const fields=[
        ['partner_server','Server name','Your Discord community name',TextInputStyle.Short,80],
        ['partner_invite','Permanent invite','https://discord.gg/your-invite',TextInputStyle.Short,200],
        ['partner_about','About your server','What is your community about? Who is it for?',TextInputStyle.Paragraph,900],
        ['partner_activity','Community activity','What activities, events or features do you offer?',TextInputStyle.Paragraph,700],
        ['partner_reason','Why partner?','How would partnering with SolaceCore benefit both communities?',TextInputStyle.Paragraph,700]
      ];
      modal.addComponents(...fields.map(([id,label,placeholder,style,max])=>new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setStyle(style).setMaxLength(max).setRequired(true))));
      return i.showModal(modal);
    }
    if(i.isModalSubmit()&&i.customId==='sc_partner_apply_modal'){
      const name=safe(i.fields.getTextInputValue('partner_server'),80);
      const invite=safe(i.fields.getTextInputValue('partner_invite'),200);
      const description=safe(i.fields.getTextInputValue('partner_about'),900);
      const activity=safe(i.fields.getTextInputValue('partner_activity'),700);
      const reason=safe(i.fields.getTextInputValue('partner_reason'),700);
      let inviteUrl;try{inviteUrl=new URL(invite);}catch{return i.reply({content:'Please provide a valid Discord invite URL.',ephemeral:true});}
      const host=inviteUrl.hostname.toLowerCase().replace(/^www\\./,'');
      const parts=inviteUrl.pathname.split('/').filter(Boolean);
      const validHost=['discord.gg','discord.com','discordapp.com'].includes(host);
      const validPath=host==='discord.gg'?parts.length===1:parts.length===2&&parts[0]==='invite';
      const code=validPath?parts[parts.length-1]:'';
      if(!['http:','https:'].includes(inviteUrl.protocol)||!validHost||!code||!/^[A-Za-z0-9-]+$/.test(code))return i.reply({content:'Please provide a valid Discord invite URL.',ephemeral:true});
      const {data:existing,error:lookupError}=await supabase.from('discord_partners').select('id,status').eq('guild_id',guildId).eq('applicant_user_id',i.user.id).in('status',['PENDING','APPROVED','PAUSED']).limit(1);
      if(lookupError)throw lookupError;
      if(existing?.length)return i.reply({content:'You already have an active partner application or listing.',ephemeral:true});
      const {data:dupe,error:dupeError}=await supabase.from('discord_partners').select('id,status').eq('guild_id',guildId).eq('invite_code',code).in('status',['PENDING','APPROVED','PAUSED']).maybeSingle();
      if(dupeError)throw dupeError;
      if(dupe)return i.reply({content:'This invite is already submitted or listed as a partner.',ephemeral:true});
      const fullDescription=description+'\n\n**Community activity:** '+activity+'\n**Partnership goals:** '+reason;
      const {data:app,error}=await supabase.from('discord_partners').insert({guild_id:guildId,applicant_user_id:i.user.id,server_name:name,invite_url:invite,invite_code:code,description:fullDescription,status:'PENDING'}).select('id').single();
      if(error)throw error;
      const cfg=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();if(cfg.error)throw cfg.error;
      const reviewId=cfg.data?.settings?.partnerReviewChannelId;
      const review=reviewId?await client.channels.fetch(reviewId).catch(()=>null):null;
      if(review?.isTextBased()) {
        const reviewCard=card('🤝 Partner application: '+name,'A new partner application has been submitted. Review each section below.');
        reviewCard.addFields(
          {name:'Applicant',value:'<@'+i.user.id+'>',inline:true},
          {name:'Server / community',value:name,inline:true},
          {name:'Invite',value:invite,inline:false},
          {name:'About',value:description,inline:false},
          {name:'Activities & features',value:activity,inline:false},
          {name:'Partnership goals',value:reason,inline:false},
          {name:'Application ID',value:app.id,inline:false}
        );
        const controls=new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('sc_partner_review_'+app.id+'_accept').setLabel('Accept & Feature').setEmoji('🌟').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId('sc_partner_review_'+app.id+'_reject').setLabel('Reject').setStyle(ButtonStyle.Danger)
        );
        await review.send({embeds:[reviewCard],components:[controls],allowedMentions:{users:[i.user.id]}});
      } else {
        await supabase.from('discord_partners').delete().eq('id',app.id);
        return i.reply({content:'Your answers were saved, but the private partner review channel is unavailable. Please contact management; your application was not submitted.',ephemeral:true});
      }
      return i.reply({content:'Your partner application has been submitted privately for staff review. ID: '+app.id,ephemeral:true});
    }
    if(i.isButton()&&i.customId.startsWith('sc_giveaway_')){
      const id=i.customId.slice('sc_giveaway_'.length);
      const {data:g,error}=await supabase.from('discord_giveaways').select('id,status,ends_at').eq('id',id).eq('guild_id',guildId).maybeSingle();
      if(error)throw error;
      if(!g||g.status!=='OPEN'||new Date(g.ends_at)<=new Date())return i.reply({content:'This giveaway has ended.',ephemeral:true});
      const {error:entryError}=await supabase.from('discord_giveaway_entries').upsert({giveaway_id:id,discord_user_id:i.user.id},{onConflict:'giveaway_id,discord_user_id'});
      if(entryError)throw entryError;
      return i.reply({content:'You are entered in the giveaway. Good luck!',ephemeral:true});
    }
    if(i.isButton()&&i.customId.startsWith('sc_poll_')){
      const [, , id,choice]=i.customId.split('_');
      const {data:p,error}=await supabase.from('discord_polls').select('id,status,ends_at,options').eq('id',id).maybeSingle();
      if(error)throw error;
      if(!p||p.status!=='OPEN'||new Date(p.ends_at)<=new Date())return i.reply({content:'This poll is closed.',ephemeral:true});
      const {error:voteError}=await supabase.from('discord_poll_votes').upsert({poll_id:id,discord_user_id:i.user.id,option_index:Number(choice)},{onConflict:'poll_id,discord_user_id'});
      if(voteError)throw voteError;
      return i.reply({content:'Vote saved for **'+safe(p.options[Number(choice)],80)+'**. You can change it while the poll is open.',ephemeral:true});
    }
    if(i.isButton()&&i.customId.startsWith('sc_suggest_')){
      if(!await staff(i,supabase,guildId))return i.reply({content:'Only staff can review suggestions.',ephemeral:true});
      const [, ,decision,id]=i.customId.split('_');
      const status=decision==='approve'?'APPROVED':'DECLINED';
      const {data:s,error}=await supabase.from('discord_suggestions').update({status,reviewed_by:i.user.id,reviewed_at:new Date().toISOString()}).eq('id',id).eq('guild_id',guildId).eq('status','PENDING').select('idea,discord_user_id').maybeSingle();
      if(error)throw error;
      if(!s)return i.reply({content:'This suggestion has already been reviewed.',ephemeral:true});
      await i.message.edit({embeds:[card('💡 Community Suggestion',safe(s.idea,1500)+'\n\n**Status:** '+status+' by '+i.user)],components:[]});
      const author=await client.users.fetch(s.discord_user_id).catch(()=>null);
      if(author)await author.send('Your SolaceCore suggestion was '+status.toLowerCase()+'.').catch(()=>{});
      return i.reply({content:'Suggestion '+status.toLowerCase()+'.',ephemeral:true});
    }
    return false;
  }
  client.on('guildMemberAdd',member=>{
    if(member.guild.id!==guildId)return;
    supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle().then(({data,error})=>{
      if(error)throw error;
      const cfg=data?.settings?.communityWelcome;
      if(cfg?.welcome)return renderCommunityMessage(cfg.welcome,member);
    }).catch(e=>logError('welcome message',e));
  });
  client.on('guildMemberRemove',member=>{
    if(member.guild.id!==guildId)return;
    supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle().then(({data,error})=>{
      if(error)throw error;
      const cfg=data?.settings?.communityWelcome;
      if(cfg?.farewell)return renderCommunityMessage(cfg.farewell,member);
    }).catch(e=>logError('farewell message',e));
  });
  client.on('interactionCreate',i=>{handle(i).catch(e=>{logError('advanced interaction',e);if(i.isRepliable()&&!i.replied&&!i.deferred)i.reply({content:'That feature could not be completed. Please try again later.',ephemeral:true}).catch(()=>{});});});
  return {finishPolls};
}
