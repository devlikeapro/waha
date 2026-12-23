import type makeWASocket from '@adiwajshing/baileys';
import type {
  BaileysEventEmitter,
  Chat,
  ChatUpdate,
  GroupParticipant,
  Contact,
  ParticipantAction,
  WAMessage,
} from '@adiwajshing/baileys';
import type { GroupMetadata } from '@adiwajshing/baileys/lib/Types/GroupMetadata';
import type { Label } from '@adiwajshing/baileys/lib/Types/Label';
import type { LabelAssociation } from '@adiwajshing/baileys/lib/Types/LabelAssociation';
import {
  getParticipantId,
  getParticipantIds,
  participantsIncludeMe,
} from '@waha/core/engines/noweb/groups.noweb';
import { IGroupRepository } from '@waha/core/engines/noweb/store/IGroupRepository';
import { ILabelAssociationRepository } from '@waha/core/engines/noweb/store/ILabelAssociationsRepository';
import { ILabelsRepository } from '@waha/core/engines/noweb/store/ILabelsRepository';
import {
  isLidUser,
  isPnUser,
  JidFilter,
  jidsFromKey,
} from '@waha/core/utils/jids';
import {
  ChatAddressing,
  GetChatMessagesFilter,
  OverviewFilter,
} from '@waha/structures/chats.dto';
import { LidToPhoneNumber } from '@waha/structures/lids.dto';
import {
  LimitOffsetParams,
  PaginationParams,
  SortOrder,
} from '@waha/structures/pagination.dto';
import { DefaultMap } from '@waha/utils/DefaultMap';
import { waitUntil } from '@waha/utils/promiseTimeout';
import * as lodash from 'lodash';
import { toNumber } from 'lodash';
import { Logger } from 'pino';

import { IChatRepository } from './IChatRepository';
import { IContactRepository } from './IContactRepository';
import { IMessagesRepository } from './IMessagesRepository';
import {
  GroupMemberTag,
  GroupMemberTagId,
  INowebGroupMemberTagsRepository,
} from './INowebGroupMemberTagsRepository';
import { INowebLidPNRepository, LidToPN } from './INowebLidPNRepository';
import { INowebStorage } from './INowebStorage';
import { INowebStore } from './INowebStore';
import { LabelAssociationType } from '../labels/LabelAssociationType';
import esm from '@waha/vendor/esm';
import { StatusStringToStatus } from '@waha/core/utils/acks';
import { IsGroupMemberTagMessage } from '@waha/core/utils/pwa';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const AsyncLock = require('async-lock');

type ms = number;
const HOUR: ms = 60 * 60 * 1000;

export class NowebPersistentStore implements INowebStore {
  private socket: ReturnType<typeof makeWASocket>;
  private chatRepo: IChatRepository;
  private groupRepo: IGroupRepository;
  private contactRepo: IContactRepository;
  private messagesRepo: IMessagesRepository;
  private labelsRepo: ILabelsRepository;
  private labelAssociationsRepo: ILabelAssociationRepository;
  private lidRepo: INowebLidPNRepository;
  private groupMemberTagsRepo: INowebGroupMemberTagsRepository;
  public presences: any;

  private lock: any = new AsyncLock({
    maxPending: Infinity,
    maxExecutionTime: 60_000,
  });

  private groupsFetchLock: any = new AsyncLock({
    timeout: 5_000,
    maxPending: Infinity,
    maxExecutionTime: 60_000,
  });

  private lastTimeGroupUpdate: Date = new Date(0);
  private lastTimeGroupFetch: Date = new Date(0);
  private GROUP_METADATA_CACHE_TIME = 24 * HOUR;

  constructor(
    private logger: Logger,
    public storage: INowebStorage,
    private jids: JidFilter,
  ) {
    this.socket = null;
    this.chatRepo = storage.getChatRepository();
    this.groupRepo = storage.getGroupRepository();
    this.contactRepo = storage.getContactsRepository();
    this.messagesRepo = storage.getMessagesRepository();
    this.labelsRepo = storage.getLabelsRepository();
    this.labelAssociationsRepo = storage.getLabelAssociationRepository();
    this.lidRepo = storage.getLidPNRepository();
    this.groupMemberTagsRepo = storage.getGroupMemberTagsRepository();
    this.presences = {};
  }

  init(): Promise<void> {
    return this.storage.init();
  }

  bind(ev: BaileysEventEmitter, socket: any) {
    // All
    ev.on('messaging-history.set', (data) => this.onMessagingHistorySet(data));
    // Messages
    ev.on('messages.upsert', (data) => {
      this.withLock('messages', () => this.onMessagesUpsert(data));
      this.onMessagesUpsertMemberTags(data.messages || []);
      this.withNoLock('lids', async () => {
        const messages: WAMessage[] = data.messages;
        if (!messages) {
          return;
        }
        const contacts: Partial<Contact>[] = messages
          .map((message) => {
            if (!message.key) {
              return null;
            }
            const jids = jidsFromKey(message.key);
            if (!jids) {
              return null;
            }
            let { lid, pn } = jids;
            // 123 => 123@s.whatsapp.net
            if (pn && !pn.includes('@')) {
              pn = `${pn}@s.whatsapp.net`;
            }
            // 123@c.us => 123@s.whatsapp.net
            if (pn && !isPnUser(pn)) {
              pn = esm.b.jidNormalizedUser(pn);
            }
            // 999@lid
            return {
              id: message.key.remoteJid,
              lid: lid,
              phoneNumber: pn,
            };
          })
          .filter(Boolean);
        const lids = await this.handleLidPNUpdates(contacts);
        this.logger.debug(
          `messages.upsert - '${lids.length}' synced lid to pn mapping`,
        );
      });
    });
    ev.on('messages.update', (data) =>
      this.withLock('messages', () => this.onMessageUpdate(data)),
    );
    ev.on('messages.delete', (data) =>
      this.withLock('messages', () => this.onMessageDelete(data)),
    );
    ev.on('messages.reaction', (data) =>
      this.withLock('messages', () => this.onMessageReaction(data)),
    );
    ev.on('message-receipt.update', (data) =>
      this.withLock('messages', () => this.onMessageReceiptUpdate(data)),
    );
    // Chats
    ev.on('chats.upsert', (data) =>
      this.withLock('chats', () => this.onChatUpsert(data)),
    );
    ev.on('chats.update', (data) =>
      this.withLock('chats', () => this.onChatUpdate(data)),
    );
    ev.on('chats.delete', (data) =>
      this.withLock('chats', () => this.onChatDelete(data)),
    );
    // Groups
    ev.on('groups.upsert', (data) =>
      this.withLock('groups', () => this.onGroupUpsert(data)),
    );
    ev.on('groups.update', (data) => {
      this.withLock('groups', () => this.onGroupUpdate(data));
      this.withNoLock('lids', async () => {
        const participants = lodash.flatMap(data, (g) => g?.participants || []);
        const lids = await this.handleLidPNUpdates(participants);
        this.logger.debug(
          `groups.update - '${lids.length}' synced lid to pn mapping`,
        );
      });
    });
    ev.on('group-participants.update', (data) =>
      this.withLock(`group-${data.id}`, () =>
        this.onGroupParticipantsUpdate(data),
      ),
    );

    // Lids
    ev.on('lid-mapping.update', (data) => {
      this.withLock('lids', async () => {
        const contact: Partial<Contact> = { id: data.pn, lid: data.lid };
        const lids = await this.handleLidPNUpdates([contact]);
        this.logger.debug(
          `lid-mapping.update - '${lids.length}' synced lid to pn mapping`,
        );
      });
    });

    // Contacts
    ev.on('contacts.upsert', (data) => {
      this.withLock('contacts', () => this.onContactsUpsert(data));
      this.withNoLock('lids', async () => {
        const lids = await this.handleLidPNUpdates(data);
        this.logger.debug(
          `contacts.upsert - '${lids.length}' synced lid to pn mapping`,
        );
      });
    });
    ev.on('contacts.update', (data) => {
      this.withLock('contacts', () => this.onContactUpdate(data));
      this.withNoLock('lids', async () => {
        const lids = await this.handleLidPNUpdates(data);
        this.logger.debug(
          `contacts.update - '${lids.length}' synced lid to pn mapping`,
        );
      });
    });
    ev.on('labels.edit', (data) => this.onLabelsEdit(data));
    ev.on('labels.association', ({ association, type }) =>
      this.onLabelsAssociation(association, type),
    );
    // Presence
    ev.on('presence.update', (data) => this.onPresenceUpdate(data));
    this.socket = socket;
  }

  async close(): Promise<void> {
    await this.storage?.close().catch((error) => {
      this.logger.warn(`Failed to close storage: ${error}`);
    });
    return;
  }

  private async onMessagingHistorySet(history) {
    const { contacts, chats, messages } = history;

    await Promise.all([
      this.withLock('contacts', async () => {
        await this.onContactsUpsert(contacts);
        this.logger.info(`history sync - '${contacts.length}' synced contacts`);
      }),
      this.withNoLock('lids', async () => {
        const lids = await this.handleLidPNUpdates(contacts);
        this.logger.info(
          `history sync - '${lids.length}' synced lid to pn mapping`,
        );
      }),
      this.withLock('chats', () => this.onChatUpsert(chats)),
      this.withLock('messages', () => this.syncMessagesHistory(messages)),
      this.onHistoryMemberTags(chats, messages),
    ]);
  }

  private async onMessagesUpsertMemberTags(messages: WAMessage[]) {
    const tags = this.memberTagsFromMessages(messages);
    if (tags.length === 0) {
      return;
    }
    await this.saveGroupMemberTags(tags);
  }

  // Member tags travel as protocol messages in the group, the sender is the tagged member
  private memberTagsFromMessages(messages: WAMessage[]): GroupMemberTag[] {
    const tags: GroupMemberTag[] = [];
    for (const message of messages || []) {
      const groupId = message.key?.remoteJid;
      if (!groupId || !esm.b.isJidGroup(groupId)) {
        continue;
      }
      if (!this.jids.include(groupId)) {
        continue;
      }
      if (!IsGroupMemberTagMessage(message.message)) {
        continue;
      }
      const memberLabel = esm.b.normalizeMessageContent(message.message)
        .protocolMessage.memberLabel;
      const labelTimestamp = longToNumber(memberLabel.labelTimestamp);
      tags.push({
        id: null,
        groupId: groupId,
        memberId: message.key.participant,
        tag: memberLabel.label || '',
        timestamp: labelTimestamp || longToNumber(message.messageTimestamp),
      });
    }
    return tags;
  }

  // Tags set before pairing come from the conversation participants and the tag messages in history
  private async onHistoryMemberTags(chats: Chat[], messages: WAMessage[]) {
    const tags: GroupMemberTag[] = [];
    for (const chat of chats || []) {
      if (!esm.b.isJidGroup(chat.id) || !this.jids.include(chat.id)) {
        continue;
      }
      for (const participant of chat.participant || []) {
        if (!participant.memberLabel) {
          continue;
        }
        tags.push({
          id: null,
          groupId: chat.id,
          memberId: participant.userJid,
          tag: participant.memberLabel.label || '',
          timestamp: longToNumber(participant.memberLabel.labelTimestamp),
        });
      }
    }
    tags.push(...this.memberTagsFromMessages(messages));
    if (tags.length === 0) {
      return;
    }
    await this.saveGroupMemberTags(tags);
    this.logger.info(
      `history sync - '${tags.length}' synced group member tags`,
    );
  }

  private async syncMessagesHistory(messages) {
    const realMessages = messages.filter(esm.b.isRealMessage);
    messages = messages.filter((msg) => this.jids.include(msg.key.remoteJid));
    for (const message of messages) {
      message.status = StatusStringToStatus(message.status);
    }
    await this.messagesRepo.upsert(realMessages);
    this.logger.info(
      `history sync - '${messages.length}' got messages, '${realMessages.length}' real messages`,
    );
  }

  private async onMessagesUpsert(update) {
    const type = update.type;
    if (type !== 'notify' && type !== 'append') {
      this.logger.debug(`unexpected type for messages.upsert: '${type}'`);
      return;
    }
    let messages = update.messages;
    messages = messages.filter((msg) => this.jids.include(msg.key.remoteJid));
    const realMessages = messages.filter(esm.b.isRealMessage);
    await this.messagesRepo.upsert(realMessages);
    this.logger.debug(
      `messages.upsert - ${messages.length} got messages, ${realMessages.length} real messages`,
    );
  }

  private async onMessageUpdate(updates) {
    for (const update of updates) {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const jid = esm.b.jidNormalizedUser(update.key.remoteJid!);
      if (!this.jids.include(jid)) {
        continue;
      }
      if (!update.key.id) {
        continue;
      }
      if (!jid) {
        this.logger.warn(
          `got message update for unknown jid. update: '${JSON.stringify(
            update,
          )}'`,
        );
        continue;
      }
      let message = await this.messagesRepo.getByJidById(jid, update.key.id);
      if (!message) {
        // Fallback to just id
        message = await this.messagesRepo.getById(update.key.id);
      }
      if (!message) {
        this.logger.warn(
          `got update for non-existent message. update: '${JSON.stringify(
            update,
          )}'`,
        );
        continue;
      }
      const fields = { ...update.update };
      // check if fields has only "status" field
      const onlyStatusField =
        Object.keys(fields).length === 1 &&
        'status' in fields &&
        fields.status !== null;
      if (onlyStatusField) {
        // if so, check the message don't have a newer status
        if (message.status >= fields.status) {
          continue;
        }
      }

      // It can overwrite the key, so we need to delete it
      delete fields['key'];
      Object.assign(message, fields);
      // In case of revoked messages - remove it
      // TODO: May be we should save the flag instead of completely removing the message
      const isYetRealMessage = esm.b.isRealMessage(message) || false;
      if (isYetRealMessage) {
        await this.messagesRepo.upsertOne(message);
      } else {
        await this.messagesRepo.deleteByJidByIds(jid, [update.key.id]);
      }
    }
  }

  private async onMessageDelete(item) {
    if ('all' in item) {
      await this.messagesRepo.deleteAllByJid(item.jid);
      return;
    }
    const jid = esm.b.jidNormalizedUser(item.keys[0].remoteJid);
    const ids = item.keys.map((key) => key.id);
    await this.messagesRepo.deleteByJidByIds(jid, ids);
  }

  private async onChatUpsert(chats: Chat[]) {
    // Filter out NON_BLOCKING_DATA history chunks
    // It carries participants-only entries (member tags), not chat updates
    chats = lodash.reject(chats, isParticipantsOnlyChat);

    for (const chat of chats) {
      delete chat['messages'];
      chat.conversationTimestamp = toNumber(chat.conversationTimestamp) || null;
    }
    chats = chats.filter((chat) => this.jids.include(chat.id));
    await this.chatRepo.upsertMany(chats);
    this.logger.info(`store sync - '${chats.length}' synced chats`);
  }

  private async onGroupUpsert(groups: GroupMetadata[]) {
    for (const group of groups) {
      if (!this.jids.include(group.id)) {
        continue;
      }
      await this.groupRepo.save(group);
    }
    this.logger.info(`store sync - '${groups.length}' synced groups`);
  }

  private async onGroupUpdate(groups: Partial<GroupMetadata>[]) {
    for (const update of groups) {
      if (!this.jids.include(update.id)) {
        continue;
      }
      let group = await this.groupRepo.getById(update.id);
      group = Object.assign(group || {}, update) as GroupMetadata;
      await this.groupRepo.save(group);
    }
    this.logger.info(`store sync - '${groups.length}' updated groups`);
    this.lastTimeGroupUpdate = new Date();
  }

  private async onGroupParticipantsUpdate(data) {
    const id: string = data.id;
    if (!this.jids.include(id)) {
      return;
    }
    const participants: Array<string | GroupParticipant> = data.participants;
    const action: ParticipantAction = data.action;

    if (action == 'remove') {
      // Remove the group if the current user is removed
      const me = this.socket?.authState?.creds?.me;
      if (me && participantsIncludeMe(me, participants)) {
        await this.groupRepo.deleteById(id);
        await this.deleteGroupMemberTags(id);
        return;
      }
      // Members who left take their tags with them
      for (const participant of participants) {
        for (const memberId of getParticipantIds(participant)) {
          await this.deleteGroupMemberTag(id, memberId);
        }
      }
    }

    let group = await this.groupRepo.getById(id);
    if (!group) {
      group = { id: id, participants: [] } as GroupMetadata;
    }
    if (!group.participants) {
      group.participants = [];
    }

    const participantsById = new DefaultMap<string, GroupParticipant>((key) => {
      return { id: key, admin: null } as GroupParticipant;
    });
    for (const participant of group.participants) {
      participantsById.set(participant.id, participant);
    }

    for (const participant of participants) {
      this.participantUpdate(participantsById, participant, action);
    }
    group.participants = Array.from(participantsById.values());
    await this.groupRepo.save(group);
  }

  private participantUpdate(
    participantsById: DefaultMap<string, GroupParticipant>,
    participant: string | GroupParticipant,
    action: ParticipantAction,
  ) {
    const participantId = getParticipantId(participant);
    if (!participantId) {
      return;
    }
    switch (action) {
      case 'add':
        if (typeof participant === 'string') {
          // if there's no participant - add it (by id)
          participantsById.get(participantId);
        } else {
          // keep the full object - it carries 'phoneNumber' and 'admin' fields
          participantsById.set(participantId, participant);
        }
        break;
      case 'remove':
        // remove the participant (by id)
        participantsById.delete(participantId);
        break;
      case 'promote':
        // set admin: admin
        participantsById.get(participantId).admin = 'admin';
        break;
      case 'demote':
        participantsById.get(participantId).admin = null;
        break;
    }
  }

  private async onChatUpdate(updates: ChatUpdate[]) {
    for (const update of updates) {
      if (!this.jids.include(update.id)) {
        continue;
      }
      const chat = (await this.chatRepo.getById(update.id)) || ({} as Chat);
      Object.assign(chat, update);
      chat.conversationTimestamp = toNumber(chat.conversationTimestamp) || null;
      delete chat['messages'];
      await this.chatRepo.save(chat);
    }
  }

  private async onChatDelete(ids: string[]) {
    for (const id of ids) {
      await this.chatRepo.deleteById(id);
      await this.messagesRepo.deleteAllByJid(id);
    }
  }

  private withLock(key, fn) {
    return this.lock.acquire(key, fn);
  }

  private withNoLock(key, fn) {
    return fn();
  }

  private async onContactsUpsert(contacts: Contact[]) {
    const upserts = [];
    const ids = contacts.map((c) => c.id);
    const contactById = await this.contactRepo.getEntitiesByIds(ids);
    for (const update of contacts) {
      if (!this.jids.include(update.id)) {
        continue;
      }
      const contact = contactById.get(update.id) || {};
      // remove undefined from data
      Object.keys(update).forEach(
        (key) => update[key] === undefined && delete update[key],
      );
      const result = { ...contact, ...update };
      upserts.push(result);
    }
    await this.contactRepo.upsertMany(upserts);
  }

  private async onContactUpdate(updates: Partial<Contact>[]) {
    for (const update of updates) {
      if (!this.jids.include(update.id)) {
        continue;
      }
      let contact = await this.contactRepo.getById(update.id);

      if (!contact) {
        this.logger.warn(
          `got update for non-existent contact. update: '${JSON.stringify(
            update,
          )}'`,
        );
        contact = {} as Contact;
        // TODO: Find contact by hash if not found
        //  find contact by attrs.hash, when user is not saved as a contact
        //  check the in-memory for that
      }
      Object.assign(contact, update);

      if (update.imgUrl === 'changed') {
        contact.imgUrl = this.socket
          ? await this.socket?.profilePictureUrl(contact.id).catch((error) => {
              this.logger.warn(
                `failed to get profile picture for contact '${contact.id}': ${error}`,
              );
              return undefined;
            })
          : undefined;
      } else if (update.imgUrl === 'removed') {
        delete contact.imgUrl;
      }
      await this.onContactsUpsert([contact]);
    }
  }

  private async onMessageReaction(reactions) {
    for (const { key, reaction } of reactions) {
      if (!this.jids.include(key.remoteJid)) {
        continue;
      }
      const msg = await this.messagesRepo.getByJidById(key.remoteJid, key.id);
      if (!msg) {
        this.logger.warn(
          `got reaction update for non-existent message. key: '${JSON.stringify(
            key,
          )}'`,
        );
        continue;
      }
      esm.b.updateMessageWithReaction(msg, reaction);
      await this.messagesRepo.upsertOne(msg);
    }
  }

  private async onMessageReceiptUpdate(updates) {
    for (const { key, receipt } of updates) {
      if (!this.jids.include(key.remoteJid)) {
        continue;
      }
      const msg = await this.messagesRepo.getByJidById(key.remoteJid, key.id);
      if (!msg) {
        this.logger.warn(
          `got receipt update for non-existent message. key: '${JSON.stringify(
            key,
          )}'`,
        );
        continue;
      }
      esm.b.updateMessageWithReceipt(msg, receipt);
      await this.messagesRepo.upsertOne(msg);
    }
  }

  private async onLabelsEdit(label: Label) {
    if (label.deleted) {
      await this.labelsRepo.deleteById(label.id);
      await this.labelAssociationsRepo.deleteByLabelId(label.id);
    } else {
      await this.labelsRepo.save(label);
    }
  }

  private async onLabelsAssociation(
    association: LabelAssociation,
    type: 'add' | 'remove',
  ) {
    if (type === 'remove') {
      await this.labelAssociationsRepo.deleteOne(association);
    } else {
      await this.labelAssociationsRepo.save(association);
    }
  }

  private async onPresenceUpdate({ id, presences: update }) {
    if (!this.jids.include(id)) {
      return;
    }
    this.presences[id] = this.presences[id] || {};
    Object.assign(this.presences[id], update);
  }

  async loadMessage(jid: string, id: string) {
    let data;
    if (!jid) {
      data = await this.messagesRepo.getById(id);
    } else {
      data = await this.messagesRepo.getByJidById(jid, id);
      if (!data) {
        data = await this.messagesRepo.getById(id);
      }
    }
    if (!data) {
      return null;
    }
    return esm.b.proto.WebMessageInfo.create(data);
  }

  getMessagesByJid(
    chatId: string,
    filter: GetChatMessagesFilter,
    pagination: PaginationParams,
    merge: boolean = true,
  ): Promise<any> {
    pagination.sortBy = 'messageTimestamp';
    pagination.sortOrder = pagination.sortOrder || SortOrder.DESC;
    return this.messagesRepo.getAllByJid(chatId, filter, pagination, merge);
  }

  getMessageById(
    chatId: string,
    messageId: string,
    merge: boolean = true,
  ): Promise<any> {
    return this.messagesRepo.getByJidById(chatId, messageId, merge);
  }

  getChats(
    pagination: PaginationParams,
    broadcast: boolean,
    filter?: OverviewFilter,
    merge: boolean = true,
    addressing: ChatAddressing = ChatAddressing.PN,
  ): Promise<Chat[]> {
    pagination.sortBy ||= 'conversationTimestamp';
    pagination.sortOrder ||= SortOrder.DESC;
    return this.chatRepo.getAllWithMessages(
      pagination,
      broadcast,
      filter,
      merge,
      addressing,
    );
  }

  async getChat(jid: string): Promise<Chat | null> {
    return await this.chatRepo.getById(jid);
  }

  private shouldFetchGroup(): boolean {
    const timePassed = new Date().getTime() - this.lastTimeGroupFetch.getTime();
    return timePassed > this.GROUP_METADATA_CACHE_TIME;
  }

  private async fetchGroups() {
    await this.groupsFetchLock.acquire('groups-fetch', async () => {
      if (!this.shouldFetchGroup()) {
        // Update has been done by another request
        return;
      }
      const lastTimeGroupUpdate = this.lastTimeGroupUpdate;
      await this.groupRepo.deleteAll();
      await this.socket?.groupFetchAllParticipating();
      // Wait until the groups update is done
      await waitUntil(
        async () => this.lastTimeGroupUpdate > lastTimeGroupUpdate,
        100,
        5_000,
      );
      this.lastTimeGroupFetch = new Date();
    });
  }

  resetGroupsCache() {
    this.lastTimeGroupFetch = new Date(0);
  }

  async getGroups(pagination: PaginationParams): Promise<GroupMetadata[]> {
    if (this.shouldFetchGroup()) {
      await this.fetchGroups();
    }
    return this.groupRepo.getAll(pagination);
  }

  getContactById(jid) {
    return this.contactRepo.getById(jid);
  }

  getContacts(pagination: PaginationParams) {
    return this.contactRepo.getAll(pagination);
  }

  getLabels(): Promise<Label[]> {
    return this.labelsRepo.getAll();
  }

  getLabelById(labelId: string): Promise<Label | null> {
    return this.labelsRepo.getById(labelId);
  }

  async getChatsByLabelId(labelId: string): Promise<Chat[]> {
    const associations =
      await this.labelAssociationsRepo.getAssociationsByLabelId(
        labelId,
        LabelAssociationType.Chat,
      );
    const ids = associations.map((association) => association.chatId);
    return await this.chatRepo.getAllByIds(ids);
  }

  async getChatLabels(chatId: string): Promise<Label[]> {
    const associations =
      await this.labelAssociationsRepo.getAssociationsByChatId(chatId);
    const ids = associations.map((association) => association.labelId);
    return await this.labelsRepo.getAllByIds(ids);
  }

  //
  // Lid methods
  //
  private async handleLidPNUpdates(contacts: Array<Partial<Contact>>) {
    let lids: LidToPN[] = [];
    for (const contact of contacts) {
      // contact.id = pn, contact.lid = lid
      if (isPnUser(contact.id) && isLidUser(contact.lid)) {
        lids.push({
          pn: contact.id,
          id: contact.lid,
        });
      }
      // contact.phoneNumber = pn, contact.lid = lid
      else if (isPnUser(contact.phoneNumber) && isLidUser(contact.lid)) {
        lids.push({
          pn: contact.phoneNumber,
          id: contact.lid,
        });
      }
      // contact.phoneNumber = pn, contact.id = lid
      else if (isPnUser(contact.phoneNumber) && isLidUser(contact.id)) {
        lids.push({
          pn: contact.phoneNumber,
          id: contact.id,
        });
      }
    }
    // make lids unique by id
    lids = lodash.uniqBy(lids, 'id');
    if (lids.length > 0) {
      await this.lidRepo.saveLids(lids);
    }
    return lids;
  }

  async getAllLids(
    pagination?: LimitOffsetParams,
  ): Promise<LidToPhoneNumber[]> {
    const lids = await this.lidRepo.getAllLids(pagination);
    return lids.map((value) => {
      return {
        lid: value.id,
        pn: value.pn,
      };
    });
  }

  getLidsCount(): Promise<number> {
    return this.lidRepo.getLidsCount();
  }

  findPNByLid(lid: string): Promise<string | null> {
    return this.lidRepo.findPNByLid(lid);
  }

  findLidByPN(pn: string): Promise<string | null> {
    return this.lidRepo.findLidByPN(pn);
  }

  saveLids(lids: LidToPhoneNumber[]): Promise<void> {
    return this.withLock('lids', async () => {
      const contacts: Partial<Contact>[] = lids.map((value) => {
        return { id: value.pn, lid: value.lid };
      });
      const saved = await this.handleLidPNUpdates(contacts);
      this.logger.debug(
        `Save lids - '${saved.length}' synced lid to pn mapping`,
      );
    }).catch((error) => {
      this.logger.warn(`Failed to save lid to pn mapping: ${error}`);
    });
  }

  //
  // Group member tags
  //
  async getGroupMemberTags(groupId: string): Promise<GroupMemberTag[]> {
    const tags = await this.groupMemberTagsRepo.getAllByGroup(groupId);
    // Removed tags stay as tombstones for the last-write-wins check
    return tags.filter((tag) => !!tag.tag);
  }

  async getGroupMemberTag(
    groupId: string,
    memberId: string,
  ): Promise<GroupMemberTag | null> {
    const tag = await this.groupMemberTagsRepo.getById(
      GroupMemberTagId(groupId, memberId),
    );
    if (!tag?.tag) {
      return null;
    }
    return tag;
  }

  saveGroupMemberTag(tag: GroupMemberTag): Promise<void> {
    return this.saveGroupMemberTags([tag]);
  }

  // Last write wins - live messages and history sync can arrive in either order
  private saveGroupMemberTags(tags: GroupMemberTag[]): Promise<void> {
    return this.withLock('group-member-tags', async () => {
      const fresh: GroupMemberTag[] = [];
      for (const tag of tags) {
        const memberId = esm.b.jidNormalizedUser(tag.memberId);
        if (!memberId) {
          continue;
        }
        const id = GroupMemberTagId(tag.groupId, memberId);
        const existing = await this.groupMemberTagsRepo.getById(id);
        if (existing && existing.timestamp > tag.timestamp) {
          continue;
        }
        fresh.push({ ...tag, id: id, memberId: memberId });
      }
      if (fresh.length === 0) {
        return;
      }
      await this.groupMemberTagsRepo.upsertMany(fresh);
    }).catch((error) => {
      this.logger.warn(`Failed to save group member tags: ${error}`);
    });
  }

  private deleteGroupMemberTag(
    groupId: string,
    memberId: string,
  ): Promise<void> {
    return this.groupMemberTagsRepo.deleteById(
      GroupMemberTagId(groupId, esm.b.jidNormalizedUser(memberId)),
    );
  }

  private deleteGroupMemberTags(groupId: string): Promise<void> {
    return this.groupMemberTagsRepo.deleteByGroup(groupId);
  }
}

function isParticipantsOnlyChat(chat: Chat): boolean {
  return Object.keys(chat).every(
    (key) => key === 'id' || key === 'participant',
  );
}

function longToNumber(value: any): number {
  if (typeof value?.toNumber === 'function') {
    return value.toNumber();
  }
  return toNumber(value);
}
