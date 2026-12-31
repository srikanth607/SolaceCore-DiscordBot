import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits, ChannelType } from 'discord.js';

const PANEL_CHANNEL_ID='1588274666823360532';
const WRONG_PUBLIC_PANEL_ID='1588295385900781815';
const STAFF_ROLE_ID='1587776567449362512';
const TICKET_CATEGORY_ID='1588217572568858836';
const TYPES={
  emergency:{label:'Emergency Quota Ticket',emoji:'🚨',color:0xc0392b,priority:'URGENT',description:'For urgent quota problems, missing or disputed quota credit, tracking failures, or time-sensitive management review.'},
  help:{label:'General Staff Help',emoji:'🛠️',color:0x3498db,priority:'NORMAL',description:'For staff questions, tools, access or day-to-day assistance.'},
  management:{label:'Management Support',emoji:'👑',color:0x8e72c7,priority:'HIGH',description:'For confidential matters that need management review.'}
};
const safe=(v,n=500)=>String(v??'').replace(/[\\u0000-\\u001f]/g,' ').trim().slice(0,n);
const isStaff=i=>Boolean(i.member?.roles?.cache?.has(STAFF_ROLE_ID)||i.memberPermissions?.has(PermissionFlagsBits.Administrator));
const panelMarker='SolaceCore • staff-ticket-panel-v1';

export function installStaffTicketPanel(client,supabase,guildId,logError=()=>{}) {
  async function sync() {
    await new Promise(resolve=>setTimeout(resolve,18000));
    const channel=await client.channels.fetch(PANEL_CHANNEL_ID).catch(()=>null);
    if(!channel?.isTextBased()||!channel.messages) throw new Error('Staff quota channel unavailable.');
    const embed=new EmbedBuilder().setColor(0x263b57).setTitle('✦ SOLACECORE • STAFF TICKETS')
      .setDescription('Need private staff assistance? Open the appropriate ticket below. These tickets are separate from public member support tickets.\n\n🚨 **Emergency Quota Ticket** — urgent quota problems, missing/disputed credit, tracking failures, or time-sensitive quota review.\n🛠️ **General Staff Help** — routine staff assistance.\n👑 **Management Support** — confidential management matters.')
      .setFooter({text:panelMarker});
    const row=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('sc_staff_ticket_emergency').setLabel('Emergency Ticket').setEmoji('🚨').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('sc_staff_ticket_help').setLabel('General Staff Help').setEmoji('🛠️').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('sc_staff_ticket_management').setLabel('Management Support').setEmoji('👑').setStyle(ButtonStyle.Secondary)
    );
    const recent=await channel.messages.fetch({limit:100});
    const matches=[...recent.values()].filter(m=>m.author.id===client.user.id&&m.embeds.some(e=>e.footer?.text===panelMarker));
    const existing=matches.shift();
    if(existing) await existing.edit({embeds:[embed],components:[row],allowedMentions:{parse:[]}});
    else await channel.send({embeds:[embed],components:[row],allowedMentions:{parse:[]}});
    for(const duplicate of matches) await duplicate.delete().catch(()=>{});

    // Remove only the exact bot-authored public ticket panel that was mistakenly placed here.
    const wrong=await channel.messages.fetch(WRONG_PUBLIC_PANEL_ID).catch(()=>null);
    if(wrong?.author?.id===client.user.id&&wrong.embeds.some(e=>e.footer?.text?.includes('SolaceCore • ticket-panel-v3'))) {
      await wrong.delete().catch(e=>logError('remove misplaced public ticket panel',e));
    }
    console.log('[SolaceCore StaffTickets] Staff ticket panel synced in #staff-quotas.');
  }

  client.once('clientReady',()=>sync().catch(e=>logError('staff ticket panel sync',e)));
  client.on('interactionCreate',async i=>{
    try {
      if(i.isButton()&&i.customId.startsWith('sc_staff_ticket_')) {
        if(!isStaff(i)) return i.reply({content:'This panel is for staff members only.',ephemeral:true});
        const type=i.customId.slice('sc_staff_ticket_'.length);
        if(!TYPES[type]) return;
        const modal=new ModalBuilder().setCustomId('sc_staff_ticket_modal_'+type).setTitle(TYPES[type].label);
        const subject=new TextInputBuilder().setCustomId('subject').setLabel('Short subject').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true);
        const details=new TextInputBuilder().setCustomId('details').setLabel(type==='emergency'?'Explain the quota emergency':'Explain what you need help with').setPlaceholder(type==='emergency'?'Include the quota week, expected progress, what is wrong, and any relevant message links.':'Add the details staff need to help you.').setStyle(TextInputStyle.Paragraph).setMaxLength(1500).setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(subject),new ActionRowBuilder().addComponents(details));
        return i.showModal(modal);
      }
      if(!i.isModalSubmit()||!i.customId.startsWith('sc_staff_ticket_modal_')) return;
      if(!isStaff(i)) return i.reply({content:'This form is for staff members only.',ephemeral:true});
      await i.deferReply({ephemeral:true});
      const type=i.customId.slice('sc_staff_ticket_modal_'.length), config=TYPES[type];
      if(!config) return i.editReply({content:'Unknown staff ticket type.'});
      const subject=safe(i.fields.getTextInputValue('subject'),100);
      const details=safe(i.fields.getTextInputValue('details'),1500);
      const {data:open,error:readError}=await supabase.from('discord_tickets').select('channel_id').eq('guild_id',guildId).eq('opener_user_id',i.user.id).eq('status','OPEN').like('category','STAFF_%').limit(1);
      if(readError) throw readError;
      const active=open?.[0]?.channel_id?await i.guild.channels.fetch(open[0].channel_id).catch(()=>null):null;
      if(active) return i.editReply({content:'You already have an open staff ticket: '+active+'.'});
      const parent=await i.guild.channels.fetch(TICKET_CATEGORY_ID).catch(()=>null);
      if(!parent||parent.type!==ChannelType.GuildCategory) return i.editReply({content:'The configured ticket category is unavailable. Please contact management.'});
      const managementIds=['1576974650695491716','1576974641329868941'];
      const overwrites=[
        {id:i.guild.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
        {id:i.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]},
        ...(type==='management'?[]:[{id:STAFF_ROLE_ID,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]}]),
        ...managementIds.map(id=>({id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]}))
      ];
      const channel=await i.guild.channels.create({name:'staff-'+type+'-'+i.user.username.toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,14),type:ChannelType.GuildText,parent:TICKET_CATEGORY_ID,permissionOverwrites:overwrites});
      const category=type==='emergency'?'STAFF_EMERGENCY_QUOTA':'STAFF_'+type.toUpperCase();
      const {error:insertError}=await supabase.from('discord_tickets').insert({guild_id:guildId,channel_id:channel.id,opener_user_id:i.user.id,opener_tag:i.user.tag,category,priority:config.priority,status:'OPEN'});
      if(insertError) { await channel.delete('Staff ticket record could not be saved').catch(()=>{}); throw insertError; }
      const card=new EmbedBuilder().setColor(config.color).setTitle(config.emoji+' '+config.label).setDescription('**Opened by:** '+i.user+'\n**Subject:** '+subject+'\n**Priority:** '+config.priority+'\n**Status:** OPEN\n\n'+details+'\n\nA staff member will respond here. Do not share passwords, login codes or private account credentials.');
      const close=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('solace_ticket_close').setLabel('Close Ticket').setEmoji('🔒').setStyle(ButtonStyle.Danger));
      const notifyRoles=type==='management'?managementIds:[STAFF_ROLE_ID];
      await channel.send({content:i.user.toString()+' '+notifyRoles.map(id=>'<@&'+id+'>').join(' '),embeds:[card],components:[close],allowedMentions:{users:[i.user.id],roles:notifyRoles}});
      return i.editReply({content:'Your private staff ticket is open: '+channel});
    } catch(e) {
      logError('staff ticket interaction',e);
      const p={content:'The staff ticket could not be created. Please try again or contact management.',ephemeral:true};
      if(i.deferred||i.replied) await i.followUp(p).catch(()=>{}); else await i.reply(p).catch(()=>{});
    }
  });
}
