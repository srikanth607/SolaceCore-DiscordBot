import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, PermissionFlagsBits } from 'discord.js';
import { runLockdownFromPanel, runRestoreFromPanel } from './emergency-lockdown.js';

const OWNER_ROLE_IDS = ['1576974641329868941', '1576974650695491716'];
const CHANNEL_NAME = 'owner-control-panel';
const PANEL_MARKER = 'SOLACECORE_OWNER_LOCKDOWN_PANEL_V1';

function isOwner(interaction) {
  return interaction.guild?.ownerId === interaction.user.id ||
    OWNER_ROLE_IDS.some(id => interaction.member?.roles?.cache?.has(id) || interaction.member?.roles?.includes?.(id));
}

function panelEmbed(active, state = {}) {
  return new EmbedBuilder()
    .setColor(active ? 0xd83c3e : 0x67d5ff)
    .setTitle('🛡️ SolaceCore | Owner Control Panel')
    .setDescription([
      'Manage emergency server lockdown from this private control panel.',
      '',
      '**Current status:** ' + (active ? '🔴 LOCKDOWN ACTIVE' : '🟢 NORMAL OPERATIONS'),
      active ? ('**Activated:** ' + (state.activatedAt ? '<t:' + Math.floor(new Date(state.activatedAt).getTime()/1000) + ':R>' : 'Unknown')) : '',
      active ? ('**Reason:** ' + String(state.reason || 'Emergency lockdown')) : '',
      '',
      '🔒 **Activate Lockdown** — restrict the approved categories and preserve staff access.',
      '🔓 **Restore Access** — restore the saved original channel permissions.',
      '',
      'Every action requires a second confirmation and is checked against the Owner roles.'
    ].filter(Boolean).join('\n'))
    .setFooter({ text: PANEL_MARKER + ' • SolaceCore Emergency Operations' })
    .setTimestamp();
}

function panelRows(active) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('sc_owner_lockdown_activate').setLabel('Activate Lockdown').setEmoji('🔒').setStyle(ButtonStyle.Danger).setDisabled(active),
    new ButtonBuilder().setCustomId('sc_owner_lockdown_restore').setLabel('Restore Access').setEmoji('🔓').setStyle(ButtonStyle.Success).setDisabled(!active),
    new ButtonBuilder().setCustomId('sc_owner_lockdown_refresh').setLabel('Refresh Status').setEmoji('🔄').setStyle(ButtonStyle.Secondary)
  )];
}

async function updatePanel(channel, getSettings, guildId, client) {
  const settings = await getSettings(guildId);
  const state = settings.emergencyLockdown || {};
  const messages = await channel.messages.fetch({ limit: 50 });
  const panel = [...messages.values()].find(m => m.author.id === client.user.id && m.embeds.some(e => e.footer?.text?.includes(PANEL_MARKER)));
  const payload = { embeds: [panelEmbed(!!state.active, state)], components: panelRows(!!state.active), allowedMentions: { parse: [] } };
  if (panel) await panel.edit(payload);
  else await channel.send(payload);
}

export async function ensureLockdownPanel(client, guildId, getSettings, logError = () => {}) {
  const guild = await client.guilds.fetch(guildId);
  await guild.roles.fetch().catch(() => {});
  await guild.channels.fetch().catch(() => {});
  let channel = guild.channels.cache.find(c => c.type === ChannelType.GuildText && c.name === CHANNEL_NAME);
  if (!channel) {
    channel = await guild.channels.create({
      name: CHANNEL_NAME,
      type: ChannelType.GuildText,
      topic: 'Private Owner-only emergency lockdown controls. Do not share this channel.',
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        ...OWNER_ROLE_IDS.filter(id => guild.roles.cache.has(id)).map(id => ({
          id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessages]
        })),
        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages] }
      ],
      reason: 'Create private Owner-only SolaceCore emergency control panel'
    });
  }
  await updatePanel(channel, getSettings, guildId, client);
  console.log('[SolaceCore Discord] Owner-only lockdown panel ready in #' + channel.name + ' (' + channel.id + ').');
  return channel;
}

export function installLockdownPanel(client, guildId, getSettings, saveSettings, logError = () => {}) {
  client.on('interactionCreate', async interaction => {
    if (!interaction.isButton() || !interaction.customId.startsWith('sc_owner_lockdown_')) return;
    console.log('[SolaceCore OwnerPanel] Button received:', interaction.customId, 'by', interaction.user.id);
    try {
      if (!isOwner(interaction)) {
        await interaction.reply({ content: '⛔ This control panel is restricted to the server Owner and designated Owner roles.', ephemeral: true });
        return;
      }
      const action = interaction.customId.replace('sc_owner_lockdown_', '');
      if (action === 'refresh') {
        await interaction.deferUpdate();
        const settings = await getSettings(guildId);
        const state = settings.emergencyLockdown || {};
        await interaction.message.edit({ embeds: [panelEmbed(!!state.active, state)], components: panelRows(!!state.active) });
        console.log('[SolaceCore OwnerPanel] Status refreshed:', state.active ? 'ACTIVE' : 'NORMAL');
        return;
      }
      if (action === 'activate' || action === 'restore') {
        const verb = action === 'activate' ? 'activate the emergency lockdown' : 'restore the original channel permissions';
        await interaction.reply({
          content: '⚠️ Confirm that you want to **' + verb + '**. This changes permissions across the three approved categories.',
          components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('sc_owner_lockdown_confirm_' + action).setLabel('Confirm').setStyle(action === 'activate' ? ButtonStyle.Danger : ButtonStyle.Success),
            new ButtonBuilder().setCustomId('sc_owner_lockdown_cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary)
          )],
          ephemeral: true
        });
        return;
      }
      if (action === 'cancel') {
        await interaction.update({ content: 'Action cancelled. No server permissions were changed.', components: [] });
        return;
      }
      if (action.startsWith('confirm_')) {
        const operation = action.slice('confirm_'.length);
        console.log('[SolaceCore OwnerPanel] Confirming action:', operation);
        if (operation === 'activate') await runLockdownFromPanel(interaction, getSettings, saveSettings, logError);
        else if (operation === 'restore') await runRestoreFromPanel(interaction, getSettings, saveSettings, logError);
        const panelChannel = await interaction.guild.channels.fetch('1588864136882815046').catch(() => null);
        if (!panelChannel) throw new Error('Owner control panel channel could not be fetched after action.');
        await updatePanel(panelChannel, getSettings, guildId, client);
        console.log('[SolaceCore OwnerPanel] Action completed and panel refreshed:', operation);
      }
    } catch (error) {
      logError('owner lockdown panel interaction', error);
      const message = { content: 'The control-panel action failed safely. Check bot logs; no success is assumed.', components: [], ephemeral: true };
      if (interaction.deferred || interaction.replied) await interaction.followUp(message).catch(() => {});
      else await interaction.reply(message).catch(() => {});
    }
  });
}
