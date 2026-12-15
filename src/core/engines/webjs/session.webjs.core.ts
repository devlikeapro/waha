import { UnprocessableEntityException } from '@nestjs/common';
import { parseMessageCapping } from '@waha/core/abc/capping';
import {
  getChannelInviteLink,
  getPublicUrlFromDirectPath,
  WhatsappSession,
} from '@waha/core/abc/session.abc';
import {
  getDestination,
  getFromToParticipant,
} from '@waha/core/engines/noweb/session.noweb.core';
import {
  ReceiptEvent,
  TagReceiptNodeToReceiptEvent,
} from '@waha/core/engines/webjs/ack.webjs';
import {
  getParticipants,
  ToGroupMembershipApprovalRequired,
  ToGroupJoinRequest,
  ToGroupJoinRequestResults,
  ToGroupV2JoinEvent,
  ToGroupV2LeaveEvent,
  ToGroupV2ParticipantsJoinRequestEvent,
  ToGroupV2ParticipantsEvent,
  ToGroupV2UpdateEvent,
  ToGroupParticipantTag,
  ToGroupV2ParticipantsTagEvent,
} from '@waha/core/engines/webjs/groups.webjs';
import {
  WebjsChannelMessage,
  WebjsClientCore,
} from '@waha/core/engines/webjs/WebjsClientCore';
import {
  CallErrorEvent,
  PAGE_CALL_ERROR_EVENT,
} from '@waha/core/engines/webjs/WPage';
import { WAMimeType } from '@waha/core/media/WAMimeType';
import { detectMimetype } from '@waha/utils/files';
import { fetchFile } from '@waha/utils/fetch';
import { NotImplementedByEngineError } from '@waha/core/exceptions';
import {
  IMediaEngineProcessor,
  MediaContent,
} from '@waha/core/media/IMediaEngineProcessor';
import { MediaDownloadOptions } from '@waha/core/media/IMediaManager';
import { LottieMediaProcessorWrapper } from '@waha/core/media/LottieMediaProcessorWrapper';
import { QR } from '@waha/core/QR';
import { StatusToAck } from '@waha/core/utils/acks';
import {
  parseMessageIdSerialized,
  SerializeMessageKey,
} from '@waha/core/utils/ids';
import { DistinctAck, DistinctMessages } from '@waha/core/utils/reactive';
import { splitAt } from '@waha/helpers';
import { PairingCodeResponse } from '@waha/structures/auth.dto';
import {
  Channel,
  ChannelListResult,
  ChannelMessage,
  ChannelPublicInfo,
  ChannelRole,
  ChannelSearchByText,
  ChannelSearchByView,
  CreateChannelRequest,
  ListChannelsQuery,
  PreviewChannelMessages,
} from '@waha/structures/channels.dto';
import {
  ChatSortField,
  ChatSummary,
  GetChatMessageQuery,
  GetChatMessagesFilter,
  GetChatMessagesQuery,
  OverviewFilter,
  ReadChatMessagesQuery,
  ReadChatMessagesResponse,
} from '@waha/structures/chats.dto';
import {
  ChatRequest,
  CheckNumberStatusQuery,
  EditMessageRequest,
  MessageButtonReply,
  MessageContactVcardRequest,
  MessageFileRequest,
  MessageForwardRequest,
  MessageImageRequest,
  MessageLocationRequest,
  MessagePollRequest,
  MessagePollVoteRequest,
  MessageReactionRequest,
  MessageReplyRequest,
  MessageStarRequest,
  MessageStickerRequest,
  MessageTextRequest,
  MessageVideoRequest,
  SendSeenRequest,
  SendSeenType,
  WANumberExistResult,
} from '@waha/structures/chatting.dto';
import { toVcardV3 } from '@waha/core/vcard';
import {
  ContactQuery,
  ContactRequest,
  ContactUpdateBody,
} from '@waha/structures/contacts.dto';
import {
  ACK_UNKNOWN,
  SECOND,
  WAHAEngine,
  WAHAEvents,
  WAHAPresenceStatus,
  WAHASessionStatus,
  WAMessageAck,
} from '@waha/structures/enums.dto';
import { BinaryFile, RemoteFile } from '@waha/structures/files.dto';
import {
  CreateGroupRequest,
  GroupJoinRequest,
  GroupJoinRequestResult,
  GroupParticipant,
  GroupSortField,
  ParticipantsRequest,
  SettingsMemberAddMode,
  SettingsMemberShareHistoryMode,
  SettingsMembershipApproval,
  SettingsSecurityChangeInfo,
  GroupParticipantTag,
} from '@waha/structures/groups.dto';
import { Label, LabelDTO, LabelID } from '@waha/structures/labels.dto';
import { LidToPhoneNumber } from '@waha/structures/lids.dto';
import { WAMedia } from '@waha/structures/media.dto';
import { ReplyToMessage } from '@waha/structures/message.dto';
import { PaginationParams, SortOrder } from '@waha/structures/pagination.dto';
import {
  WAHAChatPresences,
  WAHAPresenceData,
} from '@waha/structures/presence.dto';
import {
  MessageSource,
  WALocation,
  WAMessage,
  WAMessageReaction,
} from '@waha/structures/responses.dto';
import { BrowserTraceQuery } from '@waha/structures/server.debug.dto';
import {
  MeInfo,
  MessageCappingData,
  ReachoutTimelockData,
  ReachoutTimelockEnforcementType,
} from '@waha/structures/sessions.dto';
import { EnsureSeconds } from '@waha/utils/timehelper';
import {
  BROADCAST_ID,
  DeleteStatusRequest,
  ImageStatus,
  TextStatus,
  VideoStatus,
  VoiceStatus,
} from '@waha/structures/status.dto';
import {
  EnginePayload,
  PollVote as WAHAPollVote,
  PollVotePayload,
  WAMessageAckBody,
  WAMessageEditedBody,
  WAMessageRevokedBody,
} from '@waha/structures/webhooks.dto';
import { PaginatorInMemory } from '@waha/utils/Paginator';
import { promiseTimeout, sleep, waitUntil } from '@waha/utils/promiseTimeout';
import { SingleDelayedJobRunner } from '@waha/utils/SingleDelayedJobRunner';
import { SinglePeriodicJobRunner } from '@waha/utils/SinglePeriodicJobRunner';
import { TmpDir } from '@waha/utils/tmpdir';
import * as lodash from 'lodash';
import * as path from 'path';
import { Browser, ProtocolError } from 'puppeteer';
import {
  concatMap,
  filter,
  fromEvent,
  merge,
  mergeMap,
  Observable,
  share,
  Subject,
} from 'rxjs';
import { map } from 'rxjs/operators';
import {
  AuthStrategy,
  Call,
  Channel as WEBJSChannel,
  Chat,
  ClientOptions,
  Contact,
  Events,
  GroupChat,
  GroupNotification,
  Label as WEBJSLabel,
  Location,
  Poll,
  PollVote as WebjsPollVote,
  Message,
  MessageMedia,
  MessageTypes,
  Reaction,
  WAState,
} from 'whatsapp-web.js';
import {
  Message as MessageInstance,
  Call as CallInstance,
} from 'whatsapp-web.js/src/structures';
import { SendSeenMessageIds } from '@waha/core/utils/convertors';
import { GetSerialized } from '@waha/core/utils/serialized';

import {
  WAJSPresenceChatStateType,
  WebJSPresence,
  WebJSPresenceUpdate,
  WebJSGroupMemberTag,
} from './types';
import { WebJSAuthFactory } from './WebJSAuthFactory';
import { RemoteAuthOptions } from './RemoteAuth';
import {
  isJidCus,
  isJidGroup,
  isJidStatusBroadcast,
  isLidUser,
  normalizeJid,
  toCusFormat,
} from '@waha/core/utils/jids';
import { CallData } from '@waha/structures/calls.dto';
import { Jid } from '@waha/core/engines/const';
import {
  WAHA_CLIENT_BROWSER_NAME,
  WAHA_CLIENT_DEVICE_NAME,
} from '@waha/core/env';
import { removeSingletonFiles } from '@waha/core/utils/chrome';
import { killProcessesByPatterns } from '@waha/core/utils/processes';
import { IsChrome } from '@waha/version';

import { Activity } from '@waha/core/abc/session.hooks.activity';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const mimeTypes = require('mime-types');

export interface WebJSConfig {
  webVersion?: string;
  cacheType: 'local' | 'none';
  puppeteerArgs: string[];
  remoteAuth: Partial<RemoteAuthOptions>;
}

export class WhatsappSessionWebJSCore extends WhatsappSession {
  private START_ATTEMPT_DELAY_SECONDS = 2;
  // how long to wait on stop for the browser to close gracefully before force-killing it
  private DESTROY_TIMEOUT_MS = 10_000;

  authFactory = new WebJSAuthFactory();

  engine = WAHAEngine.WEBJS;
  protected engineConfig?: WebJSConfig;

  private startDelayedJob: SingleDelayedJobRunner;
  private engineStateCheckDelayedJob: SingleDelayedJobRunner;
  private whatsNewModalJob: SinglePeriodicJobRunner;
  private shouldRestart: boolean;
  private lastQRDate: Date = null;
  private static readonly REACTION_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;

  whatsapp: WebjsClientCore;
  protected qr: QR;
  private callRejected$ = new Subject<CallData>();

  public constructor(config) {
    super(config);
    this.qr = new QR();
    this.shouldRestart = true;

    // Restart job if session failed
    this.startDelayedJob = new SingleDelayedJobRunner(
      'start-engine',
      this.START_ATTEMPT_DELAY_SECONDS * SECOND,
      this.logger,
    );
    this.engineStateCheckDelayedJob = new SingleDelayedJobRunner(
      'engine-state-check',
      2 * SECOND,
      this.logger,
    );
    // Hide the "What's New" modal that blocks app init after QR login
    this.whatsNewModalJob = new SinglePeriodicJobRunner(
      'hide-whats-new-modal',
      SECOND,
      this.logger,
      false,
    );
  }

  /**
   * Folder with the current class
   */
  protected getClassDirName() {
    return __dirname;
  }

  protected getClientOptions(): ClientOptions {
    const path = this.getClassDirName();
    const webVersion =
      this.engineConfig?.webVersion || '2.3000.1018072227-alpha';
    const cacheType = this.engineConfig?.cacheType || 'none';
    this.logger.info(`Using cache type: '${cacheType}'`);
    if (cacheType === 'local') {
      this.logger.info(`Using web version: '${webVersion}'`);
    }
    const args = this.getBrowserArgsForPuppeteer();
    args.push(...this.engineConfig.puppeteerArgs);
    // add at the start
    args.unshift(`--a-waha-timestamp=${new Date()}`);
    args.unshift(`--a-waha-session=${this.name}`);
    const deviceName =
      this.sessionConfig?.client?.deviceName ?? WAHA_CLIENT_DEVICE_NAME;
    const browserName =
      this.sessionConfig?.client?.browserName ?? WAHA_CLIENT_BROWSER_NAME;
    return {
      puppeteer: {
        protocolTimeout: 300_000,
        headless: true,
        executablePath: this.getBrowserExecutablePath(),
        args: args,
        dumpio: this.isDebugEnabled(),
      },
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
      deviceName: deviceName,
      browserName: browserName,
      webVersion: webVersion,
      webVersionCache: {
        type: cacheType,
        path: path,
        strict: true,
      },
    };
  }

  protected getUserDataDir(): string {
    const base = process.env.WAHA_LOCAL_STORE_BASE_DIR || './.sessions';
    return `${base}/webjs/default/session-${this.name}`;
  }

  protected async buildClient() {
    const authStrategy = await this.authFactory.buildAuth(
      this.sessionStore,
      this.name,
      this.loggerBuilder,
      this.engineConfig?.remoteAuth,
    );
    const clientOptions = this.getClientOptions();
    clientOptions.authStrategy = authStrategy;
    this.addProxyConfig(clientOptions);
    return new WebjsClientCore(
      clientOptions,
      this.getWebjsTagsFlag(),
      this.logger,
    );
  }

  protected getWebjsTagsFlag() {
    // Emit 'tag:*' events only when explicitly enabled in session config.
    // This flag is required for message.ack events.
    // Disabled by default for performance and stability reasons.
    return !!this.sessionConfig?.webjs?.tagsEventsOn;
  }

  private restartClient() {
    if (!this.shouldRestart) {
      this.logger.debug(
        'Should not restart the client, ignoring restart request',
      );
      this.end().catch((error) => {
        this.logger.error(error, 'Failed to end() the client');
      });
      return;
    }

    this.startDelayedJob.schedule(async () => {
      if (!this.shouldRestart) {
        this.logger.warn(
          'Should not restart the client, ignoring restart request',
        );
        return;
      }
      await this.end();
      await this.start();
    });
  }

  protected addProxyConfig(clientOptions: ClientOptions) {
    const proxy = this.proxy;
    if (!proxy) {
      return;
    }
    // push the proxy server to the args, no credentials there
    const server = `${proxy.protocol}//${proxy.host}`;
    clientOptions.puppeteer.args.push(`--proxy-server=${server}`);

    // Authenticate
    if (proxy.username && proxy.password) {
      clientOptions.proxyAuthentication = {
        username: decodeURIComponent(proxy.username),
        password: decodeURIComponent(proxy.password),
      };
    }
  }

  protected async init() {
    this.shouldRestart = true;
    this.whatsapp = await this.buildClient();
    this.whatsapp
      .initialize()
      .then(() => {
        // Listen for browser disconnected event
        this.whatsapp.pupBrowser.on('disconnected', () => {
          if (this.shouldRestart) {
            this.logger.error('The browser has been disconnected');
          } else {
            this.logger.info('The browser has been disconnected');
          }
          this.failed();
        });

        // Listen for page close event
        this.whatsapp.pupPage.on('close', () => {
          this.logger.error('The WhatsApp Web page has been closed');
          this.failed();
        });

        // Listen for function call errors
        this.whatsapp.events.on(
          PAGE_CALL_ERROR_EVENT,
          (event: CallErrorEvent) => {
            if (event.error instanceof ProtocolError) {
              if (this.shouldIgnoreProtocolError(event.error)) {
                this.logger.warn(
                  `ProtocolError when calling page method: ${String(
                    event.method,
                  )}, ignoring...`,
                );
                this.logger.warn(event.error);
                return;
              }

              this.logger.error(
                `ProtocolError when calling page method: ${String(
                  event.method,
                )}, restarting client...`,
              );
              this.logger.error(event.error);
              this.failed();
            }
          },
        );

        // Listen for page error event
        if (this.isDebugEnabled()) {
          this.logger.debug("Logging 'console' event for web page");
          this.whatsapp.pupPage.on('console', (msg) =>
            this.logger.debug(`WEBJS page log: ${msg.text()}`),
          );
          this.whatsapp.pupPage.evaluate(() =>
            console.log(`url is ${location.href}`),
          );
        }

        this.startWhatsNewModalJob();
      })
      .catch((error) => {
        this.logger.error(error);
        this.failed();
        return;
      });
    if (this.isDebugEnabled()) {
      this.listenEngineEventsInDebugMode();
    }
    this.listenConnectionEvents();
    this.subscribeEngineEvents2();
  }

  async start() {
    await killProcessesByPatterns(
      [IsChrome ? 'chrome' : 'chromium', `--a-waha-session=${this.name}`],
      'SIGKILL',
      this.logger,
    );
    await removeSingletonFiles(this.getUserDataDir());

    this.status = WAHASessionStatus.STARTING;
    await this.init().catch((err) => {
      this.logger.error('Failed to start the client');
      this.logger.error(err, err.stack);
      this.failed();
    });
    return this;
  }

  async stop() {
    this.shouldRestart = false;
    this.startDelayedJob.cancel();
    await this.end();
    this.status = WAHASessionStatus.STOPPED;
    this.stopEvents();
    this.mediaManager.close();
  }

  protected failed() {
    // We'll restart the client if it's in the process of unpairing
    this.status = WAHASessionStatus.FAILED;
    this.restartClient();
  }

  /**
   * Certain Puppeteer ProtocolErrors (e.g. Network.getResponseBody) are harmless.
   * Ignore them so we do not thrash the session state machine.
   * https://github.com/devlikeapro/waha/issues/1918
   */
  private shouldIgnoreProtocolError(error: ProtocolError): boolean {
    const message = error?.message ?? String(error ?? '');
    return message.includes('Network.getResponseBody');
  }

  async unpair() {
    this.unpairing = true;
    this.shouldRestart = false;
    this.whatsNewModalJob.stop();
    await this.whatsapp.unpair();
  }

  private async end() {
    // A late end() (e.g. on logout) must not touch the client built by a restart meanwhile
    const client = this.whatsapp;
    this.presence = null;
    this.engineStateCheckDelayedJob.cancel();
    this.whatsNewModalJob.stop();
    client?.removeAllListeners();
    client?.pupBrowser?.removeAllListeners();
    client?.pupPage?.removeAllListeners();

    try {
      // It's possible that browser yet starting
      await waitUntil(
        async () => {
          const result = !!client?.pupBrowser;
          this.logger.debug(`Browser is ready to be closed: ${result}`);
          return result;
        },
        1_000,
        10_000,
      );
      this.logger.debug(
        'Successfully waited for browser to be ready for closing',
      );
    } catch (error) {
      this.logger.error(
        error,
        'Failed while waiting for browser to be ready for closing',
      );
    }

    try {
      await promiseTimeout(this.DESTROY_TIMEOUT_MS, client?.destroy());
      this.logger.debug('Successfully destroyed whatsapp client');
    } catch (error) {
      this.logger.error(error, 'Failed to destroy whatsapp client');
      const browser = client?.pupBrowser;
      if (browser) {
        await this.kill(browser);
      }
    }

    try {
      // @ts-ignore
      const strategy: AuthStrategy = client?.authStrategy;
      await strategy?.destroy();
      this.logger.debug('Successfully destroyed auth strategy');
    } catch (error) {
      this.logger.error(error, 'Failed to destroy auth strategy');
    }
  }

  /**
   * Force-kill the Chromium process when the graceful destroy() failed or timed out.
   * Throws if the browser can not be proven dead - the session is not fully stopped then.
   */
  private async kill(browser: Browser) {
    // shadows the Node.js global 'process' on purpose - the global one is not used here
    const process = browser.process();
    if (!process) {
      // remote or attached browser - we have no process handle to kill
      throw new Error(
        'No browser process to kill, can not guarantee the browser is closed',
      );
    }
    if (process.exitCode !== null || process.signalCode !== null) {
      return;
    }
    this.logger.warn('Force killing the browser process');
    const exited = new Promise<void>((resolve) =>
      process.once('exit', () => resolve()),
    );
    process.kill('SIGKILL');
    // the session is stopped only when the browser process is really dead - verify it, do not assume
    await promiseTimeout(5_000, exited).catch(() => {
      throw new Error('The browser process did not exit after SIGKILL');
    });
  }

  getSessionMeInfo(): MeInfo | null {
    const clientInfo = this.whatsapp?.info;
    if (!clientInfo) {
      return null;
    }
    const wid = clientInfo.wid;
    return {
      id: GetSerialized(wid),
      lid: GetSerialized(clientInfo.lid),
      pushName: clientInfo?.pushname,
      reachoutTimelock: this.reachoutTimelock.value,
      messageCapping: this.messageCapping.value,
    };
  }

  protected listenEngineEventsInDebugMode() {
    // Iterate over Events enum and log with debug level all incoming events
    // This is useful for debugging
    for (const key in Events) {
      const event = Events[key];
      this.whatsapp.on(event, (...data: any[]) => {
        const log = { event: event, data: data };
        this.logger.debug({ event: log }, `WEBJS event`);
      });
    }
  }

  private startWhatsNewModalJob() {
    // The "What's New" modal can block app init right after QR login, so the session never leaves STARTING
    // https://github.com/devlikeapro/waha/issues/2217
    this.whatsNewModalJob.start(async () => {
      let hidden = false;
      try {
        hidden = await this.whatsapp.hideWhatsNewModal();
      } catch (err) {
        // The page navigates during login, evaluate() can fail - retry on the next tick
        this.logger.debug(`Failed to hide "What's New" modal: ${err}`);
        return;
      }
      if (hidden) {
        this.logger.info(`"What's New" modal has been dismissed`);
        return;
      }
      // The cool-off is stored user-scoped, so keep re-checking until it holds after login
      if (this.status === WAHASessionStatus.WORKING) {
        this.whatsNewModalJob.stop();
      }
    });
  }

  protected listenConnectionEvents() {
    this.whatsapp.on(Events.REACHOUT_TIMELOCK_UPDATE, (record: any) => {
      this.updateReachoutTimelockFromRecord(record);
    });

    this.whatsapp.on(Events.MESSAGE_CAPPING_UPDATE, (record: any) => {
      // Unlike the timelock, a null record means "no local data yet", not "capping lifted"
      if (!record) {
        return;
      }
      this.messageCapping.update(parseMessageCapping(record));
    });

    this.whatsapp.on(Events.READY, async () => {
      // Ask WhatsApp for the current message capping state, the same fetch the app runs on startup
      try {
        const data = await this.whatsapp.fetchMessageCapping();
        if (data) {
          this.messageCapping.update(parseMessageCapping(data));
        }
      } catch (err) {
        this.logger.warn(err, 'Failed to fetch message capping');
      }
    });

    this.whatsapp.on(Events.QR_RECEIVED, async (qr) => {
      this.logger.debug('QR received');
      // Convert to image and save
      this.qr.save(qr);
      this.printQR(this.qr);
      this.status = WAHASessionStatus.SCAN_QR_CODE;
      this.lastQRDate = new Date();
    });

    this.whatsapp.on(Events.READY, () => {
      this.qr.save('');
      this.logger.info(`Session '${this.name}' is ready!`);
    });

    this.whatsapp.on(Events.AUTHENTICATED, async (args) => {
      this.status = WAHASessionStatus.WORKING;
      this.qr.save('');
      this.logger.info({ args: args }, `Session has been authenticated!`);

      // Try to get client info from puppeter if nothing set
      // Fix https://github.com/devlikeapro/waha/issues/1735
      await sleep(3_000);
      if (!this.whatsapp.info) {
        // try to load client info few times with a delay
        for (let attempt = 0; attempt < 3; attempt++) {
          await this.loadClientInfo().catch((error) =>
            this.logger.error(
              error,
              `Failed to load client info, attempt ${attempt + 1}`,
            ),
          );
          if (this.whatsapp.info) {
            break;
          }
          await sleep(3_000);
        }
      }
    });

    this.whatsapp.on(Events.AUTHENTICATION_FAILURE, (args) => {
      this.qr.save('');
      this.shouldRestart = false;
      this.logger.info({ args: args }, `Session has failed to authenticate!`);
      this.failed();
    });

    this.whatsapp.on(Events.DISCONNECTED, (args) => {
      if (args === 'LOGOUT') {
        this.logger.warn({ args: args }, `Session has been logged out!`);
        this.shouldRestart = false;
      }
      this.qr.save('');
      this.logger.info({ args: args }, `Session has been disconnected!`);
      this.failed();
    });

    this.whatsapp.on(Events.STATE_CHANGED, (state: WAState) => {
      const badStates = [WAState.OPENING, WAState.TIMEOUT];
      const log = this.logger.child({ state: state, event: 'change_state' });

      log.info('Session engine state changed');
      if (!badStates.includes(state)) {
        return;
      }

      log.info(`Session state changed to bad state, waiting for recovery...`);
      this.engineStateCheckDelayedJob.schedule(async () => {
        if (this.startDelayedJob.scheduled) {
          log.info('Session is restarting already, skip check.');
          return;
        }

        if (!this.whatsapp) {
          log.warn('Session is not initialized, skip recovery.');
          return;
        }

        const currentState = await this.whatsapp.getState().catch((error) => {
          log.error('Failed to get current state');
          log.error(error, error.stack);
          return null;
        });
        log.setBindings({ currentState: currentState });
        if (!currentState) {
          log.warn('Session has no current state, restarting...');
          this.restartClient();
          return;
        } else if (badStates.includes(currentState)) {
          log.info('Session is still in bad state, restarting...');
          this.restartClient();
          return;
        }
        log.info('Session has recovered, no need to restart.');
      });
    });
  }

  private async loadClientInfo() {
    const data = await this.whatsapp.pupPage.evaluate(() => {
      const WAWebUserPrefsMeUser = window.require('WAWebUserPrefsMeUser');
      return {
        ...window.require('WAWebConnModel').Conn.serialize(),
        wid:
          WAWebUserPrefsMeUser.getMaybeMePnUser() ||
          WAWebUserPrefsMeUser.getMaybeMeLidUser(),
      };
    });
    this.whatsapp.info = data as any;
  }

  /**
   * START - Methods for API
   */
  public async browserTrace(query: BrowserTraceQuery): Promise<string> {
    const tmpdir = new TmpDir(
      this.logger,
      `waha-browser-trace-${this.name}-`,
      (10 * query.seconds + 120) * 1000,
    );
    const page = this.whatsapp.pupPage;
    return await tmpdir.use(async (dir) => {
      this.logger.info({ query }, `Starting browser tracing...`);
      const filepath = path.join(dir, 'trace.json');
      await page.tracing.start({ path: filepath });
      await sleep(query.seconds * 1000);
      await page.tracing.stop();
      this.logger.info(`Browser tracing finished, saved to ${filepath}`);
      return filepath;
    });
  }

  /**
   * Auth methods
   */
  public getQR(): QR {
    return this.qr;
  }

  public async requestCode(
    phoneNumber: string,
    method: string,
    params?: any,
  ): Promise<PairingCodeResponse> {
    const code = await this.whatsapp.requestPairingCode(phoneNumber, true);

    // show it as ABCD-ABCD
    const parts = splitAt(code, 4);
    const codeRepr = parts.join('-');
    this.logger.debug(`Your code: ${codeRepr}`);
    return { code: codeRepr };
  }

  async getScreenshot(): Promise<Buffer> {
    const screenshot = await this.whatsapp.pupPage.screenshot({
      encoding: 'binary',
    });
    return screenshot as Buffer;
  }

  @Activity()
  async checkNumberStatus(
    request: CheckNumberStatusQuery,
  ): Promise<WANumberExistResult> {
    let phone = request.phone.split('@')[0];
    phone = phone.replace(/\+/g, '');
    const result = await this.whatsapp.getNumberId(phone);
    if (!result) {
      return {
        numberExists: false,
      };
    }
    return {
      numberExists: true,
      chatId: GetSerialized(result),
    };
  }

  /**
   * Profile methods
   */
  @Activity()
  public async setProfileName(name: string): Promise<boolean> {
    await this.whatsapp.setPushName(name);
    return true;
  }

  @Activity()
  public async setProfileStatus(status: string): Promise<boolean> {
    await this.whatsapp.setStatus(status);
    return true;
  }

  private async fileToMedia(
    file: BinaryFile | RemoteFile,
  ): Promise<MessageMedia> {
    if ('url' in file) {
      // MessageMedia.fromUrl has no address check: download through fetchFile
      // and name the file the same way fromUrl does
      const res = await fetchFile(file.url, {
        accept: 'image/* video/* text/* audio/*',
      });
      const pathname = new URL(file.url).pathname;
      const dispositionName = res.disposition?.match(
        /(?<=filename=")(.*)(?=")/,
      )?.[0];
      return new MessageMedia(
        file.mimetype || mimeTypes.lookup(pathname) || res.mimetype,
        res.buffer.toString('base64'),
        file.filename || dispositionName || pathname.split('/').pop() || 'file',
        res.length,
      );
    }
    return new MessageMedia(file.mimetype, file.data, file.filename);
  }

  @Activity()
  protected async setProfilePicture(
    file: BinaryFile | RemoteFile,
  ): Promise<boolean> {
    const media = await this.fileToMedia(file);
    return await this.whatsapp.setProfilePicture(media);
  }

  @Activity()
  protected async deleteProfilePicture(): Promise<boolean> {
    return await this.whatsapp.deleteProfilePicture();
  }

  @Activity()
  public async fetchMessageCapping(): Promise<MessageCappingData> {
    const data = await this.whatsapp.fetchMessageCapping();
    if (!data) {
      throw new NotImplementedByEngineError(
        'Message capping is not available in the current WhatsApp Web version',
      );
    }
    const capping = parseMessageCapping(data);
    // Keep the tracker in sync so MeInfo and 'session.status' reflect the fetch
    this.messageCapping.update(capping);
    return capping;
  }

  @Activity()
  public async fetchReachoutTimelock(): Promise<ReachoutTimelockData> {
    const record = await this.whatsapp.fetchReachoutTimelock();
    if (record === undefined) {
      throw new NotImplementedByEngineError(
        'Reachout timelock is not available in the current WhatsApp Web version',
      );
    }
    return this.updateReachoutTimelockFromRecord(record);
  }

  // Applies the stored 'WAReachoutTimelockState' record (or its removal) to the tracker,
  // so MeInfo and 'session.status' reflect it, and returns the resulting state
  private updateReachoutTimelockFromRecord(record: any): ReachoutTimelockData {
    if (!record) {
      // The app removes the stored record when the enforcement is lifted (or there is none)
      const current = this.reachoutTimelock.value;
      if (current?.isActive) {
        this.reachoutTimelock.update({ ...current, isActive: false });
      }
      return (
        this.reachoutTimelock.value ?? {
          enforcementType: ReachoutTimelockEnforcementType.DEFAULT,
          isActive: false,
          timeEnforcementEnds: null,
        }
      );
    }
    const enforcementType =
      record.enforcement_type ?? ReachoutTimelockEnforcementType.DEFAULT;
    const timelock: ReachoutTimelockData = {
      enforcementType: enforcementType as ReachoutTimelockEnforcementType,
      // The record only exists while the enforcement is active
      isActive: true,
      // The app stores 'time_enforcement_ends' as unix milliseconds
      timeEnforcementEnds: record.time_enforcement_ends
        ? EnsureSeconds(record.time_enforcement_ends)
        : null,
    };
    this.reachoutTimelock.update(timelock);
    return timelock;
  }

  /**
   * Groups methods
   */
  @Activity()
  protected async setGroupPicture(
    id: string,
    file: BinaryFile | RemoteFile,
  ): Promise<boolean> {
    const media = await this.fileToMedia(file);
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return await groupChat.setPicture(media);
  }

  @Activity()
  protected async deleteGroupPicture(id: string): Promise<boolean> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return await groupChat.deletePicture();
  }

  /**
   * Other methods
   */
  @Activity()
  async rejectCall(from: string, id: string): Promise<void> {
    const wid = await this.hooks.wid.chat.promise(from, 'rejectCall');
    const peerJid = normalizeJid(wid);
    const call = new CallInstance(this.whatsapp, null);
    call.id = id;
    call.from = peerJid;
    await call.reject();
    this.callRejected$.next(this.toRejectedCallData(peerJid, id));
  }

  @Activity()
  async sendText(request: MessageTextRequest) {
    const options = await this.getMessageOptions(request);
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'sendText',
    );
    return this.whatsapp.sendMessage(chatId, request.text, options);
  }

  @Activity()
  public deleteMessage(chatId: string, messageId: string) {
    const message = this.recreateMessage(messageId);
    return message.delete(true);
  }

  @Activity()
  public editMessage(
    chatId: string,
    messageId: string,
    request: EditMessageRequest,
  ) {
    const message = this.recreateMessage(messageId);
    const options = {
      // It's fine to sent just ids instead of Contact object
      mentions: request.mentions as unknown as string[],
      linkPreview: request.linkPreview,
    };
    return message.edit(request.text, options);
  }

  @Activity()
  async sendContactVCard(request: MessageContactVcardRequest) {
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'sendContactVCard',
    );
    const vcards = request.contacts.map((el) => toVcardV3(el as any));
    const options = await this.getMessageOptions(request);

    // Single vCard: pass raw vcard text as a message body.
    // WEBJS will detect BEGIN:VCARD when parseVCards=true and send as a contact card.
    if (vcards.length <= 1) {
      const vcard = vcards[0] || '';
      return this.whatsapp.sendMessage(chatId, vcard, options);
    }

    // Multiple vCards: send as a single multi_vcard message using extra options.
    const extra = {
      type: 'multi_vcard',
      vcardList: vcards.map((v) => ({ vcard: v })),
      body: null,
    } as any;

    return this.whatsapp.sendMessage(chatId, '', { ...options, extra });
  }

  @Activity()
  async reply(request: MessageReplyRequest) {
    const options = await this.getMessageOptions(request);
    const chatId = await this.hooks.wid.chat.promise(request.chatId, 'reply');
    return this.whatsapp.sendMessage(chatId, request.text, options);
  }

  @Activity()
  async sendPoll(request: MessagePollRequest) {
    const poll = new Poll(request.poll.name, request.poll.options, {
      allowMultipleAnswers: request.poll.multipleAnswers,
      messageSecret: undefined,
    });
    const options = await this.getMessageOptions(request);
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'sendPoll',
    );
    return this.whatsapp.sendMessage(chatId, poll, options);
  }

  @Activity()
  async sendFile(request: MessageFileRequest) {
    const media = await this.fileToMedia(request.file);
    if (!media.mimetype) {
      media.mimetype = await detectMimetype(Buffer.from(media.data, 'base64'));
    }
    let options = await this.getMessageOptions(request);
    options = {
      ...options,
      sendMediaAsDocument: true,
      caption: request.caption,
    };
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'sendFile',
    );
    return this.whatsapp.sendMessage(chatId, media, options);
  }

  @Activity()
  async sendImage(request: MessageImageRequest) {
    const media = await this.fileToMedia(request.file);
    media.mimetype = media.mimetype || WAMimeType.IMAGE;
    let options = await this.getMessageOptions(request);
    options = {
      ...options,
      caption: request.caption,
    };
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'sendImage',
    );
    return this.whatsapp.sendMessage(chatId, media, options);
  }

  @Activity()
  async sendVoice(request) {
    const media = await this.fileToMedia(request.file);
    if (request.convert) {
      await this.convertVoice(media);
    }
    media.mimetype = request.file.mimetype || WAMimeType.VOICE;
    let options = await this.getMessageOptions(request);
    options = {
      ...options,
      sendAudioAsVoice: true,
    };
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'sendVoice',
    );
    return this.whatsapp.sendMessage(chatId, media, options);
  }

  @Activity()
  async sendVideo(request: MessageVideoRequest) {
    this.checkBrowserIsChrome();
    const media = await this.fileToMedia(request.file);
    media.mimetype = media.mimetype || WAMimeType.VIDEO;
    if (request.convert) {
      await this.convertVideo(media);
    }

    let options = await this.getMessageOptions(request);
    options = {
      ...options,
      caption: request.caption,
    };
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'sendVideo',
    );
    return this.whatsapp.sendMessage(chatId, media, options);
  }

  @Activity()
  async sendSticker(request: MessageStickerRequest) {
    const media = await this.fileToMedia(request.file);
    media.mimetype = media.mimetype || WAMimeType.STICKER;
    let options = await this.getMessageOptions(request);
    options = {
      ...options,
      sendMediaAsSticker: true,
    };
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'sendSticker',
    );
    return this.whatsapp.sendMessage(chatId, media, options);
  }

  private async convertVideo(media: MessageMedia) {
    let content: Buffer<ArrayBufferLike> = Buffer.from(media.data, 'base64');
    content = await this.mediaConverter.video(content);
    media.data = content.toString('base64');
    media.mimetype = WAMimeType.VIDEO;
    media.filename = null;
    media.filesize = null;
  }

  private async convertVoice(media: MessageMedia) {
    let content: Buffer<ArrayBufferLike> = Buffer.from(media.data, 'base64');
    content = await this.mediaConverter.voice(content);
    media.data = content.toString('base64');
    media.mimetype = WAMimeType.VOICE;
    media.filename = null;
    media.filesize = null;
  }

  @Activity()
  async sendPollVote(request: MessagePollVoteRequest) {
    const message = await this.whatsapp.getMessageById(request.pollMessageId);
    if (!message) {
      throw new UnprocessableEntityException(
        `Poll message not found: ${request.pollMessageId}`,
      );
    }
    return message.vote(request.votes);
  }

  @Activity()
  async sendButtonsReply(request: MessageButtonReply) {
    const options = await this.getMessageOptions(request);
    const extra: any = {
      type: 'buttons_response',
      kind: 'buttonsResponse',
      // WAWebGenerateButtonsResponseMessageProto reads the top-level field; nested buttonsResponse is legacy-gated
      // behind the "wa_web_buttons_response_prop_removal_killswitch" ABProp (default off).
      // Keep both like the native WAWebSendButtonsMsgReplyChatAction does
      selectedButtonId: request.selectedButtonID,
      buttonsResponse: {
        selectedButtonId: request.selectedButtonID,
        selectedDisplayText: request.selectedDisplayText,
        type: 1,
      },
      viewMode: 'VISIBLE',
    };
    options.extra = extra;
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'sendButtonsReply',
    );
    return this.whatsapp.sendMessage(
      chatId,
      request.selectedDisplayText,
      options,
    );
  }

  private checkBrowserIsChrome() {
    if (!IsChrome) {
      const msg =
        'Use "devlikeapro/waha:chrome" docker image to send video in WEBJS';
      throw new UnprocessableEntityException(msg);
    }
  }

  @Activity()
  async sendLocation(request: MessageLocationRequest) {
    const location = new Location(request.latitude, request.longitude, {
      name: request.title,
    });
    const options = await this.getMessageOptions(request);
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'sendLocation',
    );
    return this.whatsapp.sendMessage(chatId, location, options);
  }

  @Activity()
  async forwardMessage(request: MessageForwardRequest): Promise<WAMessage> {
    const forwardMessage = this.recreateMessage(request.messageId);
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'forwardMessage',
    );
    const msg = await forwardMessage.forward(chatId);
    // Return "sent: true" for now
    // need to research how to get the data from WebJS
    // @ts-ignore
    return { sent: msg || false };
  }

  @Activity()
  async sendSeen(request: SendSeenRequest) {
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'sendSeen',
    );
    if (request.type === SendSeenType.PLAYED) {
      await this.whatsapp.markPlayed(SendSeenMessageIds(request));
      return;
    }
    const chat: Chat = await this.whatsapp.getChatById(chatId);
    await chat.sendSeen();
  }

  @Activity()
  async startTyping(request: ChatRequest): Promise<void> {
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'startTyping',
    );
    const chat: Chat = await this.whatsapp.getChatById(chatId);
    await chat.sendStateTyping();
  }

  @Activity()
  async stopTyping(request: ChatRequest) {
    const chatId = await this.hooks.wid.chat.promise(
      request.chatId,
      'stopTyping',
    );
    const chat: Chat = await this.whatsapp.getChatById(chatId);
    await chat.clearState();
  }

  @Activity()
  async setReaction(request: MessageReactionRequest) {
    const message = this.recreateMessage(request.messageId);
    return message.react(request.reaction);
  }

  /**
   * Recreate message instance from id
   */
  private recreateMessage(msgId: string): MessageInstance {
    const messageId = this.deserializeId(msgId);
    const data = {
      id: messageId,
    };
    return new MessageInstance(this.whatsapp, data);
  }

  @Activity()
  async setStar(request: MessageStarRequest) {
    const message = this.recreateMessage(request.messageId);
    if (request.star) {
      await message.star();
    } else {
      await message.unstar();
    }
  }

  /**
   * Chats methods
   */
  getChats(pagination: PaginationParams, filter: OverviewFilter | null = null) {
    switch (pagination.sortBy) {
      case ChatSortField.ID:
        pagination.sortBy = 'id._serialized';
        break;
      case ChatSortField.CONVERSATION_TIMESTAMP:
        pagination.sortBy = 't';
        break;
    }
    return this.whatsapp.getChats(pagination, filter);
  }

  public async getChatsOverview(
    pagination: PaginationParams,
    filter?: OverviewFilter,
  ): Promise<ChatSummary[]> {
    pagination = {
      ...pagination,
      sortBy: ChatSortField.CONVERSATION_TIMESTAMP,
      sortOrder: SortOrder.DESC,
    };
    const chats = await this.getChats(pagination, filter);

    const promises = [];
    for (const chat of chats) {
      promises.push(this.fetchChatSummary(chat));
    }
    const result = await Promise.all(promises);
    return result;
  }

  protected async fetchChatSummary(chat: Chat): Promise<ChatSummary> {
    const picture = await this.getContactProfilePicture(
      GetSerialized(chat.id),
      false,
    );
    let lastMessage = null;
    if (chat.lastMessage) {
      lastMessage = await this.toWAMessage(chat.lastMessage);
    }
    return {
      id: GetSerialized(chat.id),
      name: chat.name || null,
      picture: picture,
      lastMessage: lastMessage,
      _chat: chat,
    };
  }

  public async getChatMessages(
    chatId: string,
    query: GetChatMessagesQuery,
    filter: GetChatMessagesFilter,
  ) {
    if (chatId == 'all') {
      throw new NotImplementedByEngineError(
        "Can not get messages from 'all' in WEBJS",
      );
    }

    const id = await this.hooks.wid.chat.promise(chatId, 'getChatMessages');
    // Test there's chat with id
    await this.whatsapp.getChatById(id);
    const pagination: PaginationParams = query;
    const messages = await this.whatsapp.getMessages(id, filter, pagination);
    const promises = [];
    const params = {
      download: query.downloadMedia,
      mimetypes: query.downloadMediaMimetypes,
    };
    const options = lodash.defaults({}, params, this.media.api);
    for (const msg of messages) {
      promises.push(this.processIncomingMessage(msg, options));
    }
    let result = await Promise.all(promises);
    result = result.filter(Boolean);
    return result;
  }

  @Activity()
  public async readChatMessages(
    chatId: string,
    request: ReadChatMessagesQuery,
  ): Promise<ReadChatMessagesResponse> {
    const id = await this.hooks.wid.chat.promise(chatId, 'readChatMessages');
    const chat: Chat = await this.whatsapp.getChatById(id);
    await chat.sendSeen();
    return { ids: null };
  }

  public async getChatMessage(
    chatId: string,
    messageId: string,
    query: GetChatMessageQuery,
  ): Promise<null | WAMessage> {
    chatId = await this.hooks.wid.chat.promise(chatId, 'getChatMessage');

    // WEBJS waits the serializer messageId
    // {fromMe}_{chatId}_{id}[_{participant}]
    if (isJidStatusBroadcast(chatId) && !messageId.includes('_')) {
      // For status - resolve it as "my" if no details provided
      const me = this.getSessionMeInfo();
      const lid = me.lid || (await this.whatsapp.findLIDByPhoneNumber(me.id));
      messageId = SerializeMessageKey({
        fromMe: true,
        id: messageId,
        remoteJid: Jid.BROADCAST,
        participant: lid,
      });
    }

    let message: Message | null = null;
    if (isLidUser(chatId) || isJidCus(chatId)) {
      // If in DM chats and not fromMe specified - try both fromMe and not
      if (!messageId.includes('_')) {
        // FromMe - true
        if (!message) {
          const id = SerializeMessageKey({
            fromMe: true,
            id: messageId,
            remoteJid: chatId,
          });
          message = await this.whatsapp.getMessageById(id);
        }
        // FromMe - false
        if (!message) {
          const id = SerializeMessageKey({
            fromMe: false,
            id: messageId,
            remoteJid: chatId,
          });
          message = await this.whatsapp.getMessageById(id);
        }
      }
    }

    if (!message) {
      message = await this.whatsapp.getMessageById(messageId);
    }
    if (!message) return null;
    if (
      isJidGroup(message.id.remote) ||
      isJidStatusBroadcast(message.id.remote)
    ) {
      // @ts-ignore
      message.rawData.receipts = await message.getInfo().catch((error) => {
        this.logger.error(
          { error: error, msg: GetSerialized(message.id) },
          'Failed to get receipts',
        );
        return null;
      });
    }
    const params = {
      download: query.downloadMedia,
      mimetypes: query.downloadMediaMimetypes,
    };
    const options = lodash.defaults({}, params, this.media.api);
    return await this.processIncomingMessage(message, options);
  }

  @Activity()
  public async pinMessage(
    chatId: string,
    messageId: string,
    duration: number,
  ): Promise<boolean> {
    const message = await this.whatsapp.getMessageById(messageId);
    return message.pin(duration);
  }

  @Activity()
  public async unpinMessage(
    chatId: string,
    messageId: string,
  ): Promise<boolean> {
    const message = await this.whatsapp.getMessageById(messageId);
    return message.unpin();
  }

  @Activity()
  async deleteChat(chatId) {
    const id = await this.hooks.wid.chat.promise(chatId, 'deleteChat');
    const chat = await this.whatsapp.getChatById(id);
    return chat.delete();
  }

  @Activity()
  async clearMessages(chatId) {
    const chat = await this.whatsapp.getChatById(chatId);
    return chat.clearMessages();
  }

  @Activity()
  public async chatsArchiveChat(chatId: string): Promise<any> {
    const id = await this.hooks.wid.chat.promise(chatId, 'chatsArchiveChat');
    return this.whatsapp.archiveChat(id);
  }

  @Activity()
  public async chatsUnarchiveChat(chatId: string): Promise<any> {
    const id = await this.hooks.wid.chat.promise(chatId, 'chatsUnarchiveChat');
    return this.whatsapp.unarchiveChat(id);
  }

  @Activity()
  public async chatsUnreadChat(chatId: string): Promise<any> {
    const id = await this.hooks.wid.chat.promise(chatId, 'chatsUnreadChat');
    return this.whatsapp.markChatUnread(id);
  }

  /**
   *
   * Label methods
   */

  public async getLabels(): Promise<Label[]> {
    const labels = await this.whatsapp.getLabels();
    return labels.map(this.toLabel);
  }

  @Activity()
  public async createLabel(label: LabelDTO): Promise<Label> {
    const labelId = await this.whatsapp.createLabel(label.name, label.color);
    return {
      id: labelId.toString(),
      name: label.name,
      color: label.color,
      colorHex: Label.toHex(label.color),
    };
  }

  @Activity()
  public async updateLabel(label: Label): Promise<Label> {
    return await this.whatsapp.updateLabel(label);
  }

  @Activity()
  public deleteLabel(label: Label): Promise<void> {
    return this.whatsapp.deleteLabel(label);
  }

  @Activity()
  public getChatsByLabelId(labelId: string) {
    return this.whatsapp.getChatsByLabelId(labelId);
  }

  public async getChatLabels(chatId: string): Promise<Label[]> {
    const id = await this.hooks.wid.chat.promise(chatId, 'getChatLabels');
    const labels = await this.whatsapp.getChatLabels(id);
    return labels.map(this.toLabel);
  }

  @Activity()
  public async putLabelsToChat(chatId: string, labels: LabelID[]) {
    const labelIds = labels.map((label) => label.id);
    const id = await this.hooks.wid.chat.promise(chatId, 'putLabelsToChat');
    const chatIds = [id];
    await this.whatsapp.addOrRemoveLabels(labelIds, chatIds);
  }

  protected toLabel(label: WEBJSLabel): Label {
    const color = label.colorIndex;
    return {
      id: label.id,
      name: label.name,
      color: color,
      colorHex: Label.toHex(color),
      type: label.type,
      isActive: label.isActive,
    };
  }

  /**
   * Contacts methods
   */
  @Activity()
  public async upsertContact(chatId: string, body: ContactUpdateBody) {
    const phoneNumber = chatId.split('@')[0];
    await this.whatsapp.saveOrEditAddressbookContact(
      phoneNumber,
      body.firstName,
      body.lastName,
      true,
    );
  }

  async getContact(query: ContactQuery) {
    const contactId = await this.hooks.wid.chat.promise(
      query.contactId,
      'getContact',
    );
    return this.whatsapp.getContactById(contactId).then(this.toWAContact);
  }

  async getContacts(pagination: PaginationParams) {
    const contactsWEBJS = await this.whatsapp.getContacts();
    const contacts = contactsWEBJS.map(this.toWAContact);
    const paginator = new PaginatorInMemory(pagination);
    return paginator.apply(contacts);
  }

  public async getContactAbout(query: ContactQuery) {
    const contactId = await this.hooks.wid.chat.promise(
      query.contactId,
      'getContactAbout',
    );
    const contact = await this.whatsapp.getContactById(contactId);
    return { about: await contact.getAbout() };
  }

  @Activity()
  public async fetchContactProfilePicture(id: string) {
    const contactId = await this.hooks.wid.chat.promise(
      id,
      'fetchContactProfilePicture',
    );
    const contact = await this.whatsapp.getContactById(contactId);
    const url = await contact.getProfilePicUrl();
    return url;
  }

  @Activity()
  public async blockContact(request: ContactRequest) {
    const contactId = await this.hooks.wid.chat.promise(
      request.contactId,
      'blockContact',
    );
    const contact = await this.whatsapp.getContactById(contactId);
    await contact.block();
  }

  @Activity()
  public async unblockContact(request: ContactRequest) {
    const contactId = await this.hooks.wid.chat.promise(
      request.contactId,
      'unblockContact',
    );
    const contact = await this.whatsapp.getContactById(contactId);
    await contact.unblock();
  }

  /**
   * Lid to Phone Number methods
   */
  public async getAllLids(
    pagination: PaginationParams,
  ): Promise<Array<LidToPhoneNumber>> {
    return this.whatsapp.getAllLids(pagination);
  }

  public async getLidsCount(): Promise<number> {
    return this.whatsapp.getLidsCount();
  }

  public async findPNByLid(lid: string): Promise<LidToPhoneNumber> {
    const phoneNumber = await this.whatsapp.findPNByLid(lid);
    return {
      lid: lid,
      pn: phoneNumber,
    };
  }

  public async findLIDByPhoneNumber(
    phoneNumber: string,
  ): Promise<LidToPhoneNumber> {
    const pn = toCusFormat(phoneNumber);
    const lid = await this.whatsapp.findLIDByPhoneNumber(pn);
    return {
      lid: lid,
      pn: pn,
    };
  }

  /**
   * Group methods
   */
  @Activity()
  public createGroup(request: CreateGroupRequest) {
    const participantIds = request.participants.map(
      (participant) => participant.id,
    );
    return this.whatsapp.createGroup(request.name, participantIds);
  }

  @Activity()
  public joinGroup(code: string) {
    return this.whatsapp.acceptInvite(code);
  }

  @Activity()
  public joinInfoGroup(code: string) {
    return this.whatsapp.getInviteInfo(code);
  }

  public async getInfoAdminsOnly(id): Promise<SettingsSecurityChangeInfo> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return {
      // Undocumented property, can be changed in the future
      // @ts-ignore
      adminsOnly: groupChat.groupMetadata.restrict,
    };
  }

  @Activity()
  public async setInfoAdminsOnly(id, value) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return groupChat.setInfoAdminsOnly(value);
  }

  public async getMessagesAdminsOnly(id): Promise<SettingsSecurityChangeInfo> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    // @ts-ignore
    return {
      // Undocumented property, can be changed in the future
      // @ts-ignore
      adminsOnly: groupChat.groupMetadata.announce,
    };
  }

  @Activity()
  public async setMessagesAdminsOnly(id, value) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return groupChat.setMessagesAdminsOnly(value);
  }

  public async getMemberAddMode(id): Promise<SettingsMemberAddMode> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return {
      membersCanAddNewMember:
        // @ts-ignore
        groupChat.groupMetadata.memberAddMode === 'all_member_add',
    };
  }

  @Activity()
  public async setMemberAddMode(id, value) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    // The library setter is inverted - it takes "adminsOnly"
    return groupChat.setAddMembersAdminsOnly(!value);
  }

  public async getMemberShareHistoryMode(
    id: string,
  ): Promise<SettingsMemberShareHistoryMode> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return {
      membersCanShareHistory:
        // @ts-ignore
        groupChat.groupMetadata.memberShareGroupHistoryMode ===
        'all_member_share',
    };
  }

  @Activity()
  public async setMemberShareHistoryMode(
    id: string,
    value: boolean,
  ): Promise<boolean> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    // The library setter is inverted - it takes "adminsOnly"
    return groupChat.setShareHistoryAdminsOnly(!value);
  }

  @Activity()
  public async getGroupParticipantTags(
    id: string,
  ): Promise<GroupParticipantTag[]> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    const tags = await groupChat.getMemberTags();
    return tags.map(ToGroupParticipantTag);
  }

  @Activity()
  public async setGroupMemberTag(id: string, tag: string): Promise<boolean> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return groupChat.setMyMemberTag(tag);
  }

  protected getMyParticipantId(me: MeInfo): string {
    return me.id;
  }

  public async getGroupParticipantTag(
    id: string,
    participantId: string,
  ): Promise<GroupParticipantTag> {
    // Tags are keyed by phone number when the mapping is known
    if (isLidUser(participantId)) {
      const result = await this.findPNByLid(participantId);
      participantId = result.pn || participantId;
    }
    return super.getGroupParticipantTag(id, participantId);
  }

  @Activity()
  public async getMembershipApprovalMode(
    id: string,
  ): Promise<SettingsMembershipApproval> {
    const membershipApprovalMode = await this.whatsapp.pupPage.evaluate(
      async (groupId) => {
        await window
          .require('WAWebGroupQueryJob')
          .queryAndUpdateGroupMetadataById({ id: groupId });
        const groupWid = window.require('WAWebWidFactory').createWid(groupId);
        const group = await window
          .require('WAWebCollections')
          .Chat.find(groupWid);
        return group.groupMetadata.membershipApprovalMode;
      },
      id,
    );
    return {
      newMembersApprovalRequired: ToGroupMembershipApprovalRequired(
        membershipApprovalMode,
      ),
    };
  }

  @Activity()
  public async setMembershipApprovalMode(
    id: string,
    value: boolean,
  ): Promise<boolean> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    const success = await this.whatsapp.pupPage.evaluate(
      async (groupId, enabled) => {
        // @ts-ignore
        const chat = await window.WWebJS.getChat(groupId, {
          getAsModel: false,
        });
        try {
          await window
            .require('WAWebSetPropertyGroupAction')
            .setGroupProperty(
              chat,
              'membership_approval_mode',
              enabled ? 1 : 0,
            );
          return true;
        } catch (error) {
          if (error.name === 'ServerStatusCodeError') {
            return false;
          }
          throw error;
        }
      },
      id,
      value,
    );

    if (success) {
      (groupChat as any).groupMetadata.membershipApprovalMode = value;
    }
    return success;
  }

  @Activity()
  public async getGroupJoinRequests(id: string): Promise<GroupJoinRequest[]> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    const requests = await groupChat.getGroupMembershipRequests();
    return requests.map(ToGroupJoinRequest);
  }

  @Activity()
  public async approveGroupJoinRequests(
    id: string,
    request: ParticipantsRequest,
  ): Promise<GroupJoinRequestResult[]> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    const results = await groupChat.approveGroupMembershipRequests({
      requesterIds: request.participants.map((participant) => participant.id),
      sleep: [250, 500],
    });
    return results.flatMap(ToGroupJoinRequestResults);
  }

  @Activity()
  public async rejectGroupJoinRequests(
    id: string,
    request: ParticipantsRequest,
  ): Promise<GroupJoinRequestResult[]> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    const results = await groupChat.rejectGroupMembershipRequests({
      requesterIds: request.participants.map((participant) => participant.id),
      sleep: [250, 500],
    });
    return results.flatMap(ToGroupJoinRequestResults);
  }

  public async getGroups(pagination: PaginationParams) {
    const chats = await this.whatsapp.getChats();
    const groups = lodash.filter(chats, (chat) => chat.isGroup);

    switch (pagination.sortBy) {
      case GroupSortField.ID:
        pagination.sortBy = 'id._serialized';
        break;
      case GroupSortField.SUBJECT:
        pagination.sortBy = 'groupMetadata.subject';
        break;
    }

    const paginator = new PaginatorInMemory(pagination);
    return paginator.apply(groups);
  }

  protected removeGroupsFieldParticipant(group: any) {
    delete group.groupMetadata?.participants;
    delete group.groupMetadata?.pendingParticipants;
    delete group.groupMetadata?.pastParticipants;
    delete group.groupMetadata?.membershipApprovalRequests;
  }

  public async refreshGroups(): Promise<boolean> {
    return true;
  }

  public getGroup(id) {
    return this.whatsapp.getChatById(id);
  }

  public async getGroupParticipants(id: string): Promise<GroupParticipant[]> {
    const group = (await this.whatsapp.getChatById(id)) as GroupChat;
    return getParticipants(group.participants);
  }

  @Activity()
  public async deleteGroup(id) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return groupChat.delete();
  }

  @Activity()
  public async leaveGroup(id) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return groupChat.leave();
  }

  @Activity()
  public async setDescription(id, description) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return groupChat.setDescription(description);
  }

  @Activity()
  public async setSubject(id, subject) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return groupChat.setSubject(subject);
  }

  @Activity()
  public async getInviteCode(id): Promise<string> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return groupChat.getInviteCode();
  }

  @Activity()
  public async revokeInviteCode(id): Promise<string> {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    await groupChat.revokeInvite();
    return groupChat.getInviteCode();
  }

  public async getParticipants(id) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    return groupChat.participants;
  }

  @Activity()
  public async addParticipants(id, request: ParticipantsRequest) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    const participantIds = request.participants.map(
      (participant) => participant.id,
    );
    return groupChat.addParticipants(participantIds);
  }

  @Activity()
  public async removeParticipants(id, request: ParticipantsRequest) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    const participantIds = request.participants.map(
      (participant) => participant.id,
    );
    return groupChat.removeParticipants(participantIds);
  }

  @Activity()
  public async promoteParticipantsToAdmin(id, request: ParticipantsRequest) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    const participantIds = request.participants.map(
      (participant) => participant.id,
    );
    return groupChat.promoteParticipants(participantIds);
  }

  @Activity()
  public async demoteParticipantsToUser(id, request: ParticipantsRequest) {
    const groupChat = (await this.whatsapp.getChatById(id)) as GroupChat;
    const participantIds = request.participants.map(
      (participant) => participant.id,
    );
    return groupChat.demoteParticipants(participantIds);
  }

  /**
   * Channels methods
   */
  @Activity()
  public async searchChannelsByView(
    query: ChannelSearchByView,
  ): Promise<ChannelListResult> {
    const params = {
      view: query.view || 'TRENDING',
      countryCodes: query.countries,
      cursorToken: query.startCursor,
      categories: query.categories,
      limit: query.limit,
    };
    const data = await this.whatsapp.searchChannelsView(params);
    return this.channelsRawDataToResponse(data);
  }

  @Activity()
  public async searchChannelsByText(
    query: ChannelSearchByText,
  ): Promise<ChannelListResult> {
    const params = {
      searchText: query.text,
      cursorToken: query.startCursor,
      categories: query.categories,
      limit: query.limit,
    };
    const data = await this.whatsapp.searchChannelsText(params);
    return this.channelsRawDataToResponse(data);
  }

  private channelsRawDataToResponse(data: any): ChannelListResult {
    const pageInfo = data.pageInfo;
    const newsletters = data.newsletters;
    return {
      page: {
        startCursor: pageInfo.startCursor,
        endCursor: pageInfo.endCursor,
        hasNextPage: pageInfo.hasNextPage,
        hasPreviousPage: pageInfo.hasPreviousPage,
      },
      channels: newsletters.map(NewsletterMetadataToChannel),
    };
  }

  @Activity()
  public async previewChannelMessages(
    inviteCode: string,
    query: PreviewChannelMessages,
  ): Promise<ChannelMessage[]> {
    const channelMessages = await this.whatsapp.channelFetchMessageByInvite(
      inviteCode,
      query.limit,
    );
    const promises = [];
    const params = {
      download: query.downloadMedia,
      mimetypes: query.downloadMediaMimetypes,
    };
    const options = lodash.defaults({}, params, this.media.api);
    for (const msg of channelMessages) {
      promises.push(this.WebjsChannelMessageToChannelMessage(msg, options));
    }
    return await Promise.all(promises);
  }

  private async WebjsChannelMessageToChannelMessage(
    channelMessage: WebjsChannelMessage,
    options: MediaDownloadOptions,
  ): Promise<ChannelMessage> {
    const message = await this.processIncomingMessage(
      channelMessage.message,
      options,
    );
    const reactions = {};
    for (const reaction of channelMessage.reactions.sort((x) => -x.count)) {
      reactions[reaction.reaction] = reaction.count;
    }

    return {
      message: message,
      reactions: reactions,
      viewCount: channelMessage.viewCount,
    };
  }

  protected ChatToChannel(chat: WEBJSChannel): Channel {
    // @ts-ignore
    const metadata = chat.channelMetadata;
    let role = metadata.membershipType.toUpperCase();
    if (role === 'VIEWER') {
      role = ChannelRole.GUEST;
    }
    return {
      id: GetSerialized(chat.id),
      name: chat.name,
      description: chat.description,
      invite: getChannelInviteLink(metadata.inviteCode),
      preview: null,
      picture: null,
      verified: metadata.verified,
      role: role,
      subscribersCount: null,
    };
  }

  protected ChannelMetadataToChannel(metadata: any): Channel {
    let role = metadata.membershipType?.toUpperCase();
    if (role === 'VIEWER') {
      role = ChannelRole.GUEST;
    } else if (!role) {
      role = ChannelRole.GUEST;
    }
    return {
      id: metadata.id,
      name: metadata.titleMetadata.title,
      description: metadata.descriptionMetadata.description,
      invite: metadata.inviteLink,
      preview: metadata.pictureUrl,
      picture: metadata.pictureUrl,
      verified: metadata.isVerified,
      role: role,
      subscribersCount: metadata.subscribersCount,
    };
  }

  @Activity()
  public async channelsList(query: ListChannelsQuery): Promise<Channel[]> {
    const data = await this.whatsapp.getChannels();
    let channels = data.map(this.ChatToChannel);
    if (query.role) {
      // @ts-ignore
      channels = channels.filter((channel) => channel.role === query.role);
    }

    // Exclude GUEST, browser saves the data
    // when we search channels or getting messages
    channels = channels.filter((channel) => channel.role !== 'GUEST');

    const promises = channels.map(async (channel) =>
      this.whatsapp.getProfilePicUrl(channel.id),
    );
    const pictures = await Promise.all(promises);
    channels = channels.map((channel, index) => {
      channel.picture = pictures[index] || null;
      channel.preview = channel.picture;
      return channel;
    });
    return channels;
  }

  public channelsCreateChannel(
    request: CreateChannelRequest,
  ): Promise<Channel> {
    throw new NotImplementedByEngineError();
  }

  public async channelsGetChannel(id: string): Promise<Channel> {
    return await this.channelsGetChannelByInviteCode(id);
  }

  @Activity()
  public async channelsGetChannelByInviteCode(
    inviteCode: string,
  ): Promise<Channel> {
    const metadata = await this.whatsapp.getChannelByInviteCode(inviteCode);
    const channel = this.ChannelMetadataToChannel(metadata);
    channel.preview =
      (await this.whatsapp.getProfilePicUrl(channel.id)) || null;
    channel.picture = channel.preview;
    return channel;
  }

  public channelsDeleteChannel(id: string): Promise<void> {
    throw new NotImplementedByEngineError();
  }

  public channelsFollowChannel(id: string): Promise<void> {
    throw new NotImplementedByEngineError();
  }

  public channelsUnfollowChannel(id: string): Promise<void> {
    throw new NotImplementedByEngineError();
  }

  public channelsMuteChannel(id: string): Promise<void> {
    throw new NotImplementedByEngineError();
  }

  public channelsUnmuteChannel(id: string): Promise<void> {
    throw new NotImplementedByEngineError();
  }

  /**
   * Presences methods
   */
  public async setPresence(presence: WAHAPresenceStatus, chatId?: string) {
    let chat: Chat;
    switch (presence) {
      case WAHAPresenceStatus.ONLINE:
        await this.whatsapp.sendPresenceAvailable();
        break;
      case WAHAPresenceStatus.OFFLINE:
        await this.whatsapp.sendPresenceUnavailable();
        break;
      case WAHAPresenceStatus.TYPING:
        await this.hooks.activity.promise('setPresence');
        chat = await this.whatsapp.getChatById(chatId);
        await chat.sendStateTyping();
        break;
      case WAHAPresenceStatus.RECORDING:
        await this.hooks.activity.promise('setPresence');
        chat = await this.whatsapp.getChatById(chatId);
        await chat.sendStateRecording();
        break;
      case WAHAPresenceStatus.PAUSED:
        await this.hooks.activity.promise('setPresence');
        chat = await this.whatsapp.getChatById(chatId);
        await chat.clearState();
        break;
      default:
        throw new NotImplementedByEngineError(
          `WEBJS engine doesn't support '${presence}' presence.`,
        );
    }
    this.presence = presence;
  }

  public getPresences(): Promise<WAHAChatPresences[]> {
    throw new NotImplementedByEngineError();
  }

  @Activity()
  public async getPresence(id: string): Promise<WAHAChatPresences> {
    const chatId = toCusFormat(id);
    const presences = await this.whatsapp.getPresence(chatId);
    return this.toWahaPresences(chatId, presences);
  }

  @Activity()
  public async subscribePresence(id: string): Promise<any> {
    const chatId = toCusFormat(id);
    await this.whatsapp.subscribePresence(chatId);
  }

  private toWahaPresences(
    chatId: string,
    data: WebJSPresence[],
  ): WAHAChatPresences {
    const presences: WAHAPresenceData[] = data.map((presence) => {
      let status: WAHAPresenceStatus = WAHAPresenceStatus.OFFLINE;
      switch (presence.state) {
        case WAJSPresenceChatStateType.AVAILABLE:
          status = WAHAPresenceStatus.ONLINE;
          break;
        case WAJSPresenceChatStateType.UNAVAILABLE:
          status = WAHAPresenceStatus.OFFLINE;
          break;
        case WAJSPresenceChatStateType.TYPING:
          status = WAHAPresenceStatus.TYPING;
          break;
        case WAJSPresenceChatStateType.RECORDING_AUDIO:
          status = WAHAPresenceStatus.RECORDING;
      }
      return {
        participant: presence.participant,
        lastSeen: presence.lastSeen || null,
        lastKnownPresence: status,
      };
    });
    return {
      id: toCusFormat(chatId),
      presences: presences,
    };
  }

  /**
   * Status methods
   */
  protected checkStatusRequest(request: { contacts?: any[] }) {
    if (request.contacts && request.contacts?.length > 0) {
      const msg =
        "WEBJS doesn't accept 'contacts'. Remove the field to send status to all contacts.";
      throw new UnprocessableEntityException(msg);
    }
  }

  @Activity()
  public async sendImageStatus(status: ImageStatus) {
    this.checkStatusRequest(status);
    const media = await this.fileToMedia(status.file);
    const options = {
      caption: status.caption,
      extra: { canBeReshared: status.canBeReshared ?? true },
    };
    return this.whatsapp.sendMessage(BROADCAST_ID, media, options);
  }

  @Activity()
  public async sendVoiceStatus(status: VoiceStatus) {
    this.checkStatusRequest(status);
    const media = await this.fileToMedia(status.file);
    if (status.convert) {
      await this.convertVoice(media);
    }
    media.mimetype = status.file.mimetype || WAMimeType.VOICE;
    const options = {
      sendAudioAsVoice: true,
      extra: { canBeReshared: status.canBeReshared ?? true },
    };
    return this.whatsapp.sendMessage(BROADCAST_ID, media, options);
  }

  @Activity()
  public async sendVideoStatus(status: VideoStatus) {
    this.checkBrowserIsChrome();
    this.checkStatusRequest(status);
    const media = await this.fileToMedia(status.file);
    if (status.convert) {
      await this.convertVideo(media);
    }
    const options = {
      caption: status.caption,
      extra: { canBeReshared: status.canBeReshared ?? true },
    };
    return this.whatsapp.sendMessage(BROADCAST_ID, media, options);
  }

  @Activity()
  public sendTextStatus(status: TextStatus) {
    this.checkStatusRequest(status);
    const extra: any = { canBeReshared: status.canBeReshared ?? true };
    if (status.font != null) {
      extra.fontStyle = status.font;
    }
    if (status.backgroundColor != null) {
      extra.backgroundColor = status.backgroundColor;
    }

    const options = { extra: extra, linkPreview: status.linkPreview };
    return this.whatsapp.sendMessage(Jid.BROADCAST, status.text, options);
  }

  @Activity()
  public async deleteStatus(request: DeleteStatusRequest) {
    this.checkStatusRequest(request);

    let messageId: string;
    const lid = this.getSessionMeInfo()?.lid;
    if (request.id.startsWith('true_status@broadcast_')) {
      messageId = request.id;
    } else if (lid) {
      messageId = `true_status@broadcast_${request.id}_${lid}`;
    } else {
      messageId = `true_status@broadcast_${request.id}`;
    }
    return await this.whatsapp.revokeStatusMessage(messageId);
  }

  /**
   * END - Methods for API
   */
  subscribeEngineEvents2() {
    // Save sent message in cache
    this.whatsapp.events.on('message.id', (data) => {
      this.hooks.message.sent.call(data.id);
    });

    //
    // All
    //
    const events: Observable<EnginePayload>[] = [];
    for (const key in Events) {
      const event = Events[key];
      const event$ = fromEvent(this.whatsapp, event);
      events.push(
        event$.pipe(
          map((data) => {
            return {
              event: event,
              data: data,
            };
          }),
        ),
      );
    }
    const all$ = merge(...events);
    this.events2.get(WAHAEvents.ENGINE_EVENT).switch(all$);

    //
    // Messages
    //
    const messageReceived$ = fromEvent(this.whatsapp, Events.MESSAGE_RECEIVED);
    const messagesFromOthers$ = messageReceived$.pipe(
      filter((msg: Message) => this.jids.include(msg?.id?.remote)),
      filter((msg: Message) => this.shouldProcessIncomingMessage(msg)),
      mergeMap((msg: any) =>
        this.processIncomingMessage(msg, this.media.events),
      ),
      // Deduplicate messages by ID to prevent duplicate webhooks
      // @see https://github.com/devlikeapro/waha/issues/1564
      DistinctMessages(),
      share(),
    );
    this.events2.get(WAHAEvents.MESSAGE).switch(messagesFromOthers$);

    const messageCreate$ = fromEvent(this.whatsapp, Events.MESSAGE_CREATE);
    const messagesFromAll$ = messageCreate$.pipe(
      filter((msg: Message) => this.jids.include(msg?.id?.remote)),
      filter((msg: Message) => this.shouldProcessIncomingMessage(msg)),
      mergeMap((msg: any) =>
        this.processIncomingMessage(msg, this.media.events),
      ),
      // Deduplicate messages by ID to prevent duplicate webhooks
      // @see https://github.com/devlikeapro/waha/issues/1564
      DistinctMessages(),
      share(),
    );
    this.events2.get(WAHAEvents.MESSAGE_ANY).switch(messagesFromAll$);

    const messageCiphertext$ = fromEvent(
      this.whatsapp,
      Events.MESSAGE_CIPHERTEXT,
    );
    const messagesWaiting$ = messageCiphertext$.pipe(
      filter((msg: Message) => this.jids.include(msg?.id?.remote)),
      mergeMap((msg: any) =>
        this.processIncomingMessage(msg, {
          ...this.media.events,
          download: false,
        }),
      ),
      share(),
    );
    this.events2.get(WAHAEvents.MESSAGE_WAITING).switch(messagesWaiting$);

    const messageRevoked$ = fromEvent(
      this.whatsapp,
      Events.MESSAGE_REVOKED_EVERYONE,
      (after, before) => {
        return { after, before };
      },
    );
    const messagesRevoked$ = messageRevoked$.pipe(
      filter((evt: any) =>
        this.jids.include(evt?.after?.id?.remote || evt?.before?.id?.remote),
      ),
      concatMap(async (event): Promise<WAMessageRevokedBody> => {
        let afterMessage = null;
        if (event.after) {
          afterMessage = await this.toWAMessage(event.after);
        }
        let beforeMessage = null;
        if (event.before) {
          beforeMessage = await this.toWAMessage(event.before);
        }
        // Extract the revoked message ID from the protocolMessageKey.id field
        const revokedMessageId = afterMessage?._data?.protocolMessageKey?.id;
        return {
          after: afterMessage,
          before: beforeMessage,
          revokedMessageId: revokedMessageId,
        };
      }),
    );
    this.events2.get(WAHAEvents.MESSAGE_REVOKED).switch(messagesRevoked$);

    const messageReaction$ = fromEvent(this.whatsapp, 'message_reaction');
    const messagesReaction$ = messageReaction$.pipe(
      filter((reaction: Reaction) => this.jids.include(reaction?.id?.remote)),
      concatMap((reaction: Reaction) => this.processMessageReaction(reaction)),
      filter(Boolean),
    );
    this.events2.get(WAHAEvents.MESSAGE_REACTION).switch(messagesReaction$);

    const messageEdit$ = fromEvent(
      this.whatsapp,
      Events.MESSAGE_EDIT,
      (message, newBody, prevBody) => {
        return { message, newBody, prevBody };
      },
    );
    const messagesEdit$ = messageEdit$.pipe(
      filter((event: any) => this.jids.include(event?.message?.id?.remote)),
      concatMap(async (event): Promise<WAMessageEditedBody> => {
        const message = await this.toWAMessage(event.message);
        return {
          ...message,
          body: event.newBody,
          editedMessageId: message._data?.id?.id,
          _data: event,
        };
      }),
    );
    this.events2.get(WAHAEvents.MESSAGE_EDITED).switch(messagesEdit$);

    const pollVote$ = fromEvent(this.whatsapp, Events.VOTE_UPDATE);
    const pollVotes$ = pollVote$.pipe(
      map(this.toPollVotePayload.bind(this)),
      filter(Boolean),
    );
    this.events2.get(WAHAEvents.POLL_VOTE).switch(pollVotes$);

    const messageAckWEBJS$ = fromEvent(
      this.whatsapp,
      Events.MESSAGE_ACK,
      (message, ack) => {
        return { message, ack };
      },
    );
    const messagesAckDM$ = messageAckWEBJS$.pipe(
      map((event) => event.message),
      concatMap((message: any) => this.toWAMessage(message)),
      filter((ack) => !isJidGroup(ack.to) && !isJidStatusBroadcast(ack.to)),
      filter((ack) => this.jids.include(ack.to)),
    );
    const tagReceiptNode$ = fromEvent(this.whatsapp, Events.TAG_RECEIPT);
    const messageAckGroups$ = tagReceiptNode$.pipe(
      mergeMap((node) =>
        TagReceiptNodeToReceiptEvent(node as any, this.getSessionMeInfo()),
      ),
      filter(Boolean),
      mergeMap(this.TagReceiptToMessageAck.bind(this)),
      filter((ack) => isJidGroup(ack.to) || isJidStatusBroadcast(ack.to)),
      filter((ack) => this.jids.include(ack.to)),
    );

    const messageAckDMFinal$ = messagesAckDM$.pipe(DistinctAck());
    const messageAckGroupsFinal$ = messageAckGroups$.pipe(DistinctAck());

    this.events2.get(WAHAEvents.MESSAGE_ACK).switch(messageAckDMFinal$);
    this.events2
      .get(WAHAEvents.MESSAGE_ACK_GROUP)
      .switch(messageAckGroupsFinal$);

    //
    // Others
    //
    const stateChanged$ = fromEvent(this.whatsapp, Events.STATE_CHANGED);
    this.events2.get(WAHAEvents.STATE_CHANGE).switch(stateChanged$);

    //
    // Presence
    //
    const presenceUpdate$ = fromEvent(
      this.whatsapp.events,
      'presence.update',
    ).pipe(
      map((data: WebJSPresenceUpdate) =>
        this.toWahaPresences(data.id, data.presences),
      ),
      filter((presence) => this.jids.include(presence.id)),
    );
    this.events2.get(WAHAEvents.PRESENCE_UPDATE).switch(presenceUpdate$);

    //
    // Groups
    //
    const groupJoin$ = fromEvent<GroupNotification>(
      this.whatsapp,
      Events.GROUP_JOIN,
    );
    this.events2.get(WAHAEvents.GROUP_JOIN).switch(groupJoin$); // v1
    const groupV2Join$ = groupJoin$.pipe(
      mergeMap((evt) =>
        ToGroupV2JoinEvent(this.whatsapp, this.getSessionMeInfo().id, evt),
      ),
      filter(Boolean),
    );
    this.events2.get(WAHAEvents.GROUP_V2_JOIN).switch(groupV2Join$);

    const groupLeave$ = fromEvent<GroupNotification>(
      this.whatsapp,
      Events.GROUP_LEAVE,
    );
    this.events2.get(WAHAEvents.GROUP_LEAVE).switch(groupLeave$); // v1
    const groupV2Leave$ = groupLeave$.pipe(
      map((evt) => ToGroupV2LeaveEvent(this.getSessionMeInfo().id, evt)),
      filter(Boolean),
    );
    this.events2.get(WAHAEvents.GROUP_V2_LEAVE).switch(groupV2Leave$);

    const groupAdminChanged$ = fromEvent(
      this.whatsapp,
      Events.GROUP_ADMIN_CHANGED,
    );
    const groupV2Participants = merge(
      groupJoin$,
      groupLeave$,
      groupAdminChanged$,
    ).pipe(map(ToGroupV2ParticipantsEvent), filter(Boolean));
    this.events2
      .get(WAHAEvents.GROUP_V2_PARTICIPANTS)
      .switch(groupV2Participants);

    const groupV2ParticipantsJoinRequest$ = fromEvent<GroupNotification>(
      this.whatsapp,
      Events.GROUP_MEMBERSHIP_REQUEST,
    ).pipe(map(ToGroupV2ParticipantsJoinRequestEvent), filter(Boolean));
    this.events2
      .get(WAHAEvents.GROUP_V2_PARTICIPANTS_JOIN_REQUEST)
      .switch(groupV2ParticipantsJoinRequest$);

    const groupV2ParticipantsTag$ = fromEvent<WebJSGroupMemberTag>(
      this.whatsapp.events,
      'group.member-tag',
    ).pipe(
      filter((data) => this.jids.include(data.group)),
      map(ToGroupV2ParticipantsTagEvent),
    );
    this.events2
      .get(WAHAEvents.GROUP_V2_PARTICIPANTS_TAG)
      .switch(groupV2ParticipantsTag$);

    const groupUpdate$ = fromEvent<GroupNotification>(
      this.whatsapp,
      Events.GROUP_UPDATE,
    );
    const groupV2Update$ = groupUpdate$.pipe(
      mergeMap((evt) => ToGroupV2UpdateEvent(this.whatsapp, evt)),
      filter(Boolean),
    );
    this.events2.get(WAHAEvents.GROUP_V2_UPDATE).switch(groupV2Update$);

    //
    // Chats
    //
    const chatArchived$ = fromEvent(
      this.whatsapp,
      'chat_archived',
      (chat, archived, _) => {
        return {
          chat: chat,
          archived: archived,
        };
      },
    );
    const chatsArchived$ = chatArchived$.pipe(
      filter((event: any) => this.jids.include(GetSerialized(event?.chat?.id))),
      map((event) => {
        return {
          id: GetSerialized(event.chat.id),
          archived: event.archived,
          timestamp: event.chat.timestamp,
        };
      }),
    );
    this.events2.get(WAHAEvents.CHAT_ARCHIVE).switch(chatsArchived$);

    //
    // Calls
    //
    const call$ = fromEvent(this.whatsapp, 'call');
    const calls$ = call$.pipe(
      filter((call: Call) => this.jids.include((call as any)?.from)),
      map((call: Call) => {
        return {
          id: call.id,
          from: call.from,
          timestamp: call.timestamp,
          isVideo: call.isVideo,
          isGroup: call.isGroup,
          _data: call,
        };
      }),
    );
    this.events2.get(WAHAEvents.CALL_RECEIVED).switch(calls$);
    this.events2
      .get(WAHAEvents.CALL_REJECTED)
      .switch(this.callRejected$.asObservable());
  }

  // System messages WhatsApp Web synthesizes on chat creation
  // - encryption notice, contact info card, disappearing mode.
  private static readonly SYSTEM_NOTIFICATION_TYPES = new Set<string>([
    MessageTypes.E2E_NOTIFICATION,
    MessageTypes.NOTIFICATION,
    MessageTypes.NOTIFICATION_TEMPLATE,
    MessageTypes.BROADCAST_NOTIFICATION,
  ]);

  protected shouldProcessIncomingMessage(message: Message): boolean {
    if (!message) {
      return false;
    }
    // Ignore system notification messages
    const type = message.type as string;
    return !WhatsappSessionWebJSCore.SYSTEM_NOTIFICATION_TYPES.has(type);
  }

  protected async processIncomingMessage(
    message: Message,
    options: MediaDownloadOptions,
  ) {
    // Convert
    const wamessage = await this.toWAMessage(message);
    // Media
    const media = await this.downloadMediaSafe(message, options);
    wamessage.media = media;
    if (wamessage.replyTo?.hasMedia) {
      const quotedMessage = await message.getQuotedMessage().catch(() => null);
      if (quotedMessage) {
        wamessage.replyTo.media = await this.downloadMediaSafe(
          quotedMessage,
          options,
        );
      }
    }
    return wamessage;
  }

  private toRejectedCallData(peerJid: string, id: string): CallData {
    const timestamp = Math.floor(Date.now() / 1000);
    return {
      id: id,
      from: peerJid,
      timestamp: timestamp,
      isVideo: false,
      isGroup: isJidGroup(peerJid),
      _data: {
        id: id,
        from: peerJid,
        status: 'reject',
        api: true,
      },
    };
  }

  private async processMessageReaction(
    reaction: Reaction,
  ): Promise<WAMessageReaction> {
    if (this.lastQRDate) {
      // If it's timestamp before last qr - ignore it
      // Fixes: https://github.com/devlikeapro/waha/issues/494
      if (reaction.timestamp < this.lastQRDate.getTime() / 1000) {
        return null;
      }
    }

    // Ignore reactions older than 2 days to prevent stale reactions
    // when session reconnects and replays buffered events
    const twoDaysAgoSec =
      (Date.now() - WhatsappSessionWebJSCore.REACTION_MAX_AGE_MS) / 1000;
    if (reaction.timestamp < twoDaysAgoSec) {
      return null;
    }

    let source = await this.hooks.message.source.promise(reaction.id.id);
    source = source ?? MessageSource.APP;
    return {
      id: GetSerialized(reaction.id),
      from: normalizeJid(reaction.senderId),
      fromMe: reaction.id.fromMe,
      source: source,
      participant: reaction.senderId,
      to: reaction.id.remote,
      timestamp: reaction.timestamp,
      reaction: {
        text: reaction.reaction,
        messageId: GetSerialized(reaction.msgId),
      },
      _data: reaction.rawData,
    };
  }

  private toPollVotePayload(vote: WebjsPollVote): PollVotePayload | null {
    const pollMessageId = GetSerialized(vote?.parentMessage?.id);
    if (!pollMessageId) {
      return null;
    }
    let pollKey;
    try {
      pollKey = parseMessageIdSerialized(pollMessageId);
    } catch (error) {
      this.logger.warn(
        { pollMessageId, error },
        'Failed to parse poll message id for vote update',
      );
      return null;
    }
    const chatId = toCusFormat(
      vote?.parentMessage?.id?.remote || pollKey.remoteJid,
    );
    if (!this.jids.include(chatId)) {
      return null;
    }
    const meId = this.getSessionMeInfo()?.id;
    const poll = getDestination(pollKey, meId);

    let voter = vote.voter;
    if (!voter) {
      return null;
    }
    voter = normalizeJid(voter);
    const fromMe = !!meId && toCusFormat(meId) === toCusFormat(voter);
    const voteKey = {
      id: pollKey.id,
      remoteJid: pollKey.remoteJid,
      fromMe: fromMe,
      participant: isJidGroup(chatId) ? voter : undefined,
    };
    const selectedOptions =
      vote?.selectedOptions?.map((option) => option?.name).filter(Boolean) ??
      [];
    const pollVote: WAHAPollVote = {
      ...getDestination(voteKey, meId),
      selectedOptions: selectedOptions,
      timestamp: vote?.interractedAtTs,
    };
    return {
      poll: poll,
      vote: pollVote,
      _data: vote,
    };
  }

  protected TagReceiptToMessageAck(receipt: ReceiptEvent): WAMessageAckBody[] {
    const ids = receipt.messageIds;
    const acks = [];
    for (const id_ of ids) {
      const messageKey = {
        fromMe: receipt.key.fromMe,
        remoteJid: toCusFormat(receipt.key.remoteJid),
        participant: toCusFormat(receipt.key.participant),
        id: id_,
      };
      const fromToParticipant = getFromToParticipant(messageKey);
      const id = SerializeMessageKey(messageKey);
      const ack = StatusToAck(receipt.status);
      acks.push({
        id: id,
        from: fromToParticipant.from,
        to: fromToParticipant.to,
        participant: toCusFormat(receipt.participant),
        fromMe: !receipt.key.fromMe, // reverted, it's right
        ack: ack,
        ackName: WAMessageAck[ack] || ACK_UNKNOWN,
        _data: receipt._node,
      });
    }
    return acks;
  }

  protected async toWAMessage(message: Message): Promise<WAMessage> {
    const replyTo = this.extractReplyTo(message);
    let source = await this.hooks.message.source.promise(message.id.id);
    source = source ?? MessageSource.APP;
    const key = parseMessageIdSerialized(GetSerialized(message.id));
    // @ts-ignore
    return {
      id: GetSerialized(message.id),
      timestamp: message.timestamp,
      from: message.from,
      fromMe: message.fromMe,
      participant: toCusFormat(key.participant),
      source: source,
      to: message.to,
      body: message.body,
      // Media
      // @ts-ignore
      hasMedia: Boolean(message.hasMedia),
      media: null,
      // @ts-ignore
      mediaUrl: message.media?.url,
      // @ts-ignore
      ack: message.ack,
      ackName: WAMessageAck[message.ack] || ACK_UNKNOWN,
      location: this.extractLocation(message),
      vCards: message.vCards,
      replyTo: replyTo,
      // @ts-ignore
      isGroupStatus: Boolean(message.rawData?.isGroupStatus),
      _data: message.rawData,
    };
  }

  protected extractReplyTo(message: Message): ReplyToMessage | null {
    const rawData: any = message.rawData;
    // @ts-ignore
    const quotedMsg = rawData?.quotedMsg;
    const quotedStanzaId = rawData?.quotedStanzaID || rawData?.quotedStanzaId;
    if (!quotedMsg && !quotedStanzaId) {
      return;
    }
    const quotedParticipant =
      rawData?.quotedParticipant || quotedMsg?.author || quotedMsg?.from;
    return {
      id: quotedStanzaId || quotedMsg?.id?.id,
      participant: quotedParticipant,
      body: quotedMsg?.caption || quotedMsg?.body,
      hasMedia: Boolean(quotedMsg?.directPath),
      media: null,
      _data: quotedMsg,
    };
  }

  protected extractLocation(message: Message): WALocation | null {
    const location = message.location;
    if (lodash.isEmpty(location)) {
      return null;
    }
    const rawData: any = message.rawData;
    return {
      live: Boolean(rawData.isLive),
      latitude: location.latitude,
      longitude: location.longitude,
      name: location.name,
      address: location.address,
      description: rawData.comment || location.description,
      url: location.url,
      thumbnail: message.body,
    };
  }

  public async getEngineInfo() {
    if (!this.whatsapp || !this.whatsapp.pupPage) {
      return null;
    }
    return {
      WWebVersion: await this.whatsapp.getWWebVersion(),
      state: await this.whatsapp.getState(),
    };
  }

  protected toWAContact(contact: Contact) {
    // @ts-ignore
    contact.id = GetSerialized(contact.id);
    return contact;
  }

  protected async downloadMediaSafe(
    message: Message,
    options: MediaDownloadOptions,
  ): Promise<WAMedia | null> {
    try {
      let processor: IMediaEngineProcessor<Message> =
        new WEBJSEngineMediaProcessor();
      processor = new LottieMediaProcessorWrapper(processor, this.logger);
      const media = await this.mediaManager.processMedia(
        processor,
        message,
        options,
      );
      return media;
    } catch (e) {
      this.logger.error('Failed when tried to download media for a message');
      this.logger.error(e, e.stack);
    }
    return null;
  }

  protected async getMessageOptions(request: any): Promise<any> {
    let mentions: string[] | undefined = request.mentions;
    if (mentions) {
      mentions = await Promise.all(
        mentions.map((mention) =>
          this.hooks.wid.mention.promise(mention, 'getMessageOptions'),
        ),
      );
    }

    const quotedMessageId = request.reply_to || request.replyTo;

    return {
      mentions: mentions,
      quotedMessageId: quotedMessageId,
      linkPreview: request.linkPreview,
    };
  }
}

function NewsletterMetadataToChannel(data: any): ChannelPublicInfo {
  const pictureDirectPath =
    data.newsletterPictureMetadataMixin.picture?.[0]
      .queryPictureDirectPathOrEmptyResponseMixinGroup?.value?.directPath;
  const pictureUrl = getPublicUrlFromDirectPath(pictureDirectPath);
  return {
    id: data.idJid,
    name: data.newsletterNameMetadataMixin.nameElementValue,
    picture: pictureUrl,
    description:
      data.newsletterDescriptionMetadataMixin
        .descriptionQueryDescriptionResponseMixin.elementValue,
    invite: getChannelInviteLink(
      data.newsletterInviteLinkMetadataMixin.inviteCode,
    ),
    subscribersCount: Number(
      data.newsletterSubscribersMetadataMixin.subscribersCount,
    ),
    verified:
      data.newsletterVerificationMetadataMixin.verificationState === 'verified',
  };
}

export class WEBJSEngineMediaProcessor
  implements IMediaEngineProcessor<Message>
{
  hasMedia(message: Message): boolean {
    if (!message.hasMedia) {
      return false;
    }
    // Can't get media for revoked messages
    return message.type !== 'revoked';
  }

  getChatId(message: Message): string {
    return message.id.remote;
  }

  getMessageId(message: Message): string {
    return GetSerialized(message.id);
  }

  getMimetype(message: Message): string {
    // @ts-ignore
    return message.rawData.mimetype;
  }

  async getMediaContent(message: Message): Promise<MediaContent | null> {
    const buffer = await this.getMediaBuffer(message);
    if (!buffer) {
      return null;
    }
    return { buffer: buffer };
  }

  private async getMediaBuffer(message: Message): Promise<Buffer | null> {
    return message.downloadMedia().then((media: MessageMedia) => {
      if (!media) {
        return null;
      }
      return Buffer.from(media.data, 'base64');
    });
  }

  getFilename(message: Message): string | null {
    // @ts-ignore
    return message.rawData?.filename || null;
  }
}
