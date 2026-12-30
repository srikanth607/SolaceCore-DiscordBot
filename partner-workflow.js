import {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits,
  ChannelType
} from 'discord.js';

const PANEL_CHANNEL_ID = '1577664856625127434';
const DEFAULT_REVIEW_CHANNEL_ID = '1587775023307817017';
const MARKER = 'solacecore-partner-panel-v2';
const clean = (v,n=1000) => String(v ?? '').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
const makeEmbed = (title, description, color=0x67d5ff) =>
  new EmbedBuilder().setColor(color).setTitle(title).setDescription(description)
    .setFooter({text:'SolaceCore • One Community. One Experience.'}).setTimestamp();

async function getSettings(supabase,guildId) {
  const {data,error}=await supabase.from('discord_guild_settings').select('settings').eq('guild_id',guildId).maybeSingle();
  if(error) throw error;
  return data?.settings || {};
}
async function saveSettings(supabase,guildId,settings,userId) {
  const {error}=await supabase.from('discord_guild_settings').upsert({
    guild_id:guildId,settings,updated_by:userId,updated_at:new Date().toISOString()
  },{onConflict:'guild_id'});
  if(error) throw error;
}
async function ensurePanel(client) {
  const channel=await client.channels.fetch(PANEL_CHANNEL_ID).catch(()=>null);
  if(!channel?.isTextBased?.() || !channel.guild) throw new Error('Partner channel '+PANEL_CHANNEL_ID+' is unavailable.');
  const perms=channel.permissionsFor(client.user);
  if(!perms?.has(PermissionFlagsBits.ViewChannel)||!perms?.has(PermissionFlagsBits.SendMessages)||!perms?.has(PermissionFlagsBits.EmbedLinks)) {
    throw new Error('Bot needs View Channel, Send Messages and Embed Links in partner channel '+PANEL_CHANNEL_ID+'.');
  }
  const panel=makeEmbed('🤝 SolaceCore • Partner Applications',
    '**Grow together. Build stronger communities.**\n\nOwn or represent a Minecraft server or community? Apply to become an official SolaceCore partner.\n\n**What we ask for**\n• Server/community name and invite\n• A short description of your community\n• Activities, events and features\n• What you can contribute and your partnership goals\n\n**Review process**\n1. Submit the private application form.\n2. The partnership team reviews your application.\n3. You will receive an acceptance or decline message.\n4. Accepted partners can be featured in this channel.\n\nPlease provide a working invite and honest information. Applying does not guarantee acceptance.');
  panel.setFooter({text:'SolaceCore • '+MARKER});
  const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sc_partner_apply').setLabel('Apply to Partner').setEmoji('🤝').setStyle(ButtonStyle.Primary));
  const recent=await channel.messages.fetch({limit:100});
  const matches=[...recent.values()].filter(m=>m.author.id===client.user.id&&m.embeds.some(e=>e.footer?.text?.includes(MARKER)));
  const existing=matches.shift();
  if(existing) await existing.edit({embeds:[panel],components:[row],allowedMentions:{parse:[]}});
  else await channel.send({embeds:[panel],components:[row],allowedMentions:{parse:[]}});
  for(const duplicate of matches) await duplicate.delete().catch(()=>{});
}
function applicationEmbed(app) {
  const fields=[
    ['Applicant','<@'+app.discord_user_id+'>'],
    ['Server name',clean(app.server_name,100)],
    ['Invite',clean(app.invite_url,300)],
    ['About',clean(app.about,900)],
    ['Activities & features',clean(app.activities,900)],
    ['Partnership goals',clean(app.goals,900)],
    ['Application ID',app.id],
    ['Status','PENDING REVIEW']
  ];
  const e=makeEmbed('🤝 Partner application • '+clean(app.server_name,100),fields.map(([k,v])=>'**'+k+'**\n'+v).join('\n\n'),0x3498db);
  e.setFooter({text:'SolaceCore • Partner review • partner-app-'+app.id});
  return e;
}
function reviewButtons(id) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('sc_partner_review_'+id+'_ACCEPTED').setLabel('Accept & Feature').setEmoji('🌟').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('sc_partner_review_'+id+'_REJECTED').setLabel('Decline').setEmoji('✖️').setStyle(ButtonStyle.Danger)
  );
}
export function installPartnerWorkflow(client,supabase,guildId,logError) {
  client.once('clientReady',()=>ensurePanel(client).catch(e=>logError('partner panel sync',e)));
  client.on('interactionCreate',async i=>{
    try {
      if(i.isChatInputCommand() && i.commandName==='partner-panel') {
        const allowed=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator);
        if(!allowed) return i.reply({content:'Only server management can refresh the partner panel.',ephemeral:true});
        await ensurePanel(client);
        return i.reply({content:'The partner application panel in <#'+PANEL_CHANNEL_ID+'> has been refreshed.',ephemeral:true});
      }
      if(i.isChatInputCommand() && i.commandName==='partner-review-channel') {
        const channel=i.options.getChannel('channel',true);
        const settings=await getSettings(supabase,i.guildId);
        settings.partnerReviewChannelId=channel.id;
        await saveSettings(supabase,i.guildId,settings,i.user.id);
        return i.reply({content:'Partner applications will now be sent to '+channel+'.',ephemeral:true});
      }
      if(i.isChatInputCommand() && i.commandName==='partner-channel') {
        const channel=i.options.getChannel('channel',true);
        const settings=await getSettings(supabase,i.guildId);
        settings.partnerChannelId=channel.id;
        await saveSettings(supabase,i.guildId,settings,i.user.id);
        return i.reply({content:'Accepted partner features will now be posted in '+channel+'.',ephemeral:true});
      }
      if(i.isButton() && i.customId==='sc_partner_apply') {
        const modal=new ModalBuilder().setCustomId('sc_partner_apply_modal').setTitle('SolaceCore Partner Application');
        const fields=[
          ['server_name','Server / community name',TextInputStyle.Short,100,'Enter the name of your community.'],
          ['invite_url','Permanent Discord invite',TextInputStyle.Short,200,'https://discord.gg/...'],
          ['about','About your community',TextInputStyle.Paragraph,900,'What is your server about?'],
          ['activities','Activities and features',TextInputStyle.Paragraph,900,'Events, gamemodes, community activities, etc.'],
          ['goals','Partnership goals',TextInputStyle.Paragraph,900,'What would you like to achieve together?']
        ];
        for(const [id,label,style,max,placeholder] of fields) modal.addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(true).setPlaceholder(placeholder)
        ));
        return i.showModal(modal);
      }
      if(i.isModalSubmit() && i.customId==='sc_partner_apply_modal') {
        await i.deferReply({ephemeral:true});
        const settings=await getSettings(supabase,i.guildId);
        const reviewId=settings.partnerReviewChannelId||DEFAULT_REVIEW_CHANNEL_ID;
        const review=await client.channels.fetch(reviewId).catch(()=>null);
        if(!review?.isTextBased?.()) return i.editReply('Partner applications are temporarily unavailable because the private review channel is not configured. Please contact management.');
        const invite=clean(i.fields.getTextInputValue('invite_url'),200);
        if(!/^https?:\/\/(discord\.gg\/|discord\.com\/invite\/)[A-Za-z0-9-]+/i.test(invite)) return i.editReply('Please enter a valid Discord invite link (discord.gg/... or discord.com/invite/...).');
        const {data:active,error:activeError}=await supabase.from('discord_partner_applications').select('id,status').eq('guild_id',i.guildId).eq('discord_user_id',i.user.id).in('status',['PENDING','ACCEPTED']).limit(1);
        if(activeError) throw activeError;
        if(active?.length) return i.editReply('You already have an active partner application. Application ID: `'+active[0].id+'` • Status: **'+active[0].status+'**.');
        const payload={
          guild_id:i.guildId,discord_user_id:i.user.id,discord_tag:i.user.tag,
          server_name:clean(i.fields.getTextInputValue('server_name'),100),invite_url:invite,
          about:clean(i.fields.getTextInputValue('about'),900),
          activities:clean(i.fields.getTextInputValue('activities'),900),
          goals:clean(i.fields.getTextInputValue('goals'),900),status:'PENDING'
        };
        const {data:app,error}=await supabase.from('discord_partner_applications').insert(payload).select('*').single();
        if(error) throw error;
        const posted=await review.send({embeds:[applicationEmbed(app)],components:[reviewButtons(app.id)],allowedMentions:{users:[i.user.id]}});
        const {error:updateError}=await supabase.from('discord_partner_applications').update({review_channel_id:review.id,review_message_id:posted.id}).eq('id',app.id);
        if(updateError) throw updateError;
        await i.user.send({embeds:[makeEmbed('Application received • '+payload.server_name,'Your SolaceCore partnership application has been received and sent to the review team.\n\n**Application ID:** `'+app.id+'`\n**Status:** Pending review\n\nWe will DM you when a decision is made.',0x3498db)]}).catch(()=>{});
        return i.editReply('Your partner application has been submitted successfully. The review team has been notified. Check your DMs for updates.');
      }
      if(i.isButton() && i.customId.startsWith('sc_partner_review_')) {
        const [, , , id, decision]=i.customId.split('_');
        if(!['ACCEPTED','REJECTED'].includes(decision)) return i.reply({content:'Invalid partner review action.',ephemeral:true});
        const allowed=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator);
        if(!allowed) return i.reply({content:'Only authorised server management can review partner applications.',ephemeral:true});
        await i.deferUpdate();
        const {data:app,error}=await supabase.from('discord_partner_applications').select('*').eq('id',id).eq('guild_id',i.guildId).maybeSingle();
        if(error) throw error;
        if(!app) return i.followUp({content:'Partner application not found.',ephemeral:true});
        if(app.status!=='PENDING') return i.followUp({content:'This application has already been reviewed: '+app.status+'.',ephemeral:true});
        const {error:updateError}=await supabase.from('discord_partner_applications').update({status:decision,reviewed_by:i.user.id,reviewed_at:new Date().toISOString()}).eq('id',id).eq('status','PENDING');
        if(updateError) throw updateError;
        const label=decision==='ACCEPTED'?'ACCEPTED':'DECLINED';
        const updated=makeEmbed('Partner application • '+label,
          '**Applicant:** <@'+app.discord_user_id+'>\n**Community:** '+clean(app.server_name,100)+'\n**Invite:** '+clean(app.invite_url,300)+'\n**Application ID:** `'+id+'`\n**Decision:** **'+label+'**\n**Reviewed by:** <@'+i.user.id+'>',
          decision==='ACCEPTED'?0x2ecc71:0xe74c3c);
        updated.setFooter({text:'SolaceCore • Partner review • partner-app-'+id});
        await i.message.edit({embeds:[updated],components:[],allowedMentions:{parse:[]}});
        const applicant=await client.users.fetch(app.discord_user_id).catch(()=>null);
        if(decision==='ACCEPTED') {
          const destinationId=(await getSettings(supabase,i.guildId)).partnerChannelId||PANEL_CHANNEL_ID;
          const destination=await client.channels.fetch(destinationId).catch(()=>null);
          if(destination?.isTextBased?.()) {
            const feature=makeEmbed('🌟 New SolaceCore Partner • '+clean(app.server_name,100),
              '**Community:** '+clean(app.server_name,100)+'\n**About:** '+clean(app.about,900)+'\n**Activities:** '+clean(app.activities,900)+'\n**Partnership:** Official SolaceCore Partner\n**Invite:** '+clean(app.invite_url,300),0x2ecc71);
            await destination.send({embeds:[feature],allowedMentions:{parse:[]}});
          }
          if(applicant) await applicant.send({embeds:[makeEmbed('🎉 Partner application accepted!',
            'Your community **'+clean(app.server_name,100)+'** has been accepted as an official SolaceCore partner. Your community will be featured in our partner channel.\n\n**Application ID:** `'+id+'`',0x2ecc71)]}).catch(()=>{});
        } else if(applicant) {
          await applicant.send({embeds:[makeEmbed('Partner application update',
            'Thank you for applying to partner with SolaceCore. After review, we are unable to accept **'+clean(app.server_name,100)+'** at this time.\n\n**Application ID:** `'+id+'`\nYou may contact management if you would like clarification.',0xe74c3c)]}).catch(()=>{});
        }
        return i.followUp({content:'Partner application '+label.toLowerCase()+'. '+(decision==='ACCEPTED'?'Feature announcement posted and applicant notified.':'Applicant notified.'),ephemeral:true});
      }
    } catch(e) {
      logError('partner workflow',e);
      const payload={content:'The partner action could not be completed. Please try again or contact management.',ephemeral:true};
      if(i.deferred||i.replied) await i.followUp(payload).catch(()=>{});
      else await i.reply(payload).catch(()=>{});
    }
  });
}
