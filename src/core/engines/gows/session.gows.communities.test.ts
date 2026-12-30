import { requireModule } from '@waha/__tests__/esm';
import { messages } from '@waha/core/engines/gows/grpc/gows';
import { WhatsappSessionGoWSCore } from '@waha/core/engines/gows/session.gows.core';

jest.mock('@adiwajshing/baileys', () => requireModule('@adiwajshing/baileys'));
jest.mock('file-type', () => requireModule('file-type'), { virtual: true });
// session.gows.core pulls the NOWEB engine in, with ESM-only baileys paths
jest.mock('@adiwajshing/baileys/lib/Types', () =>
  requireModule('@adiwajshing/baileys/lib/Types'),
);
jest.mock('@adiwajshing/baileys/lib/Types/Call', () =>
  requireModule('@adiwajshing/baileys/lib/Types/Call'),
);
jest.mock('@adiwajshing/baileys/lib/Types/Contact', () =>
  requireModule('@adiwajshing/baileys/lib/Types/Contact'),
);
jest.mock('@adiwajshing/baileys/lib/Types/Events', () =>
  requireModule('@adiwajshing/baileys/lib/Types/Events'),
);
jest.mock('@adiwajshing/baileys/lib/Types/GroupMetadata', () =>
  requireModule('@adiwajshing/baileys/lib/Types/GroupMetadata'),
);
jest.mock('@adiwajshing/baileys/lib/Types/Label', () =>
  requireModule('@adiwajshing/baileys/lib/Types/Label'),
);
jest.mock('@adiwajshing/baileys/lib/Types/LabelAssociation', () =>
  requireModule('@adiwajshing/baileys/lib/Types/LabelAssociation'),
);
jest.mock('@adiwajshing/baileys/lib/Types/Message', () =>
  requireModule('@adiwajshing/baileys/lib/Types/Message'),
);
jest.mock('@adiwajshing/baileys/lib/Utils/logger', () =>
  requireModule('@adiwajshing/baileys/lib/Utils/logger'),
);
jest.mock('@adiwajshing/baileys/lib/WABinary/jid-utils', () =>
  requireModule('@adiwajshing/baileys/lib/WABinary/jid-utils'),
);

const COMMUNITY_ID = '111111111111111111@g.us';
const GROUP_ID = '222222222222222222@g.us';

function replyWithJson() {
  return jest.fn((request, callback) =>
    callback(null, { toObject: () => ({ data: '{}' }), data: '{}' }),
  );
}

function buildSession(client: Record<string, jest.Mock>) {
  const session: any = Object.create(WhatsappSessionGoWSCore.prototype);
  session.session = new messages.Session({ id: 'test' });
  session.hooks = {
    activity: { promise: jest.fn(async () => undefined) },
    wid: { chat: { promise: jest.fn(async (id) => id) } },
  };
  session.client = client;
  return session;
}

describe('GOWS communities', () => {
  it('creates the group inside the community', async () => {
    const createGroup = replyWithJson();
    const session = buildSession({ CreateGroup: createGroup });
    await session.createCommunityGroup(COMMUNITY_ID, {
      name: 'Group',
      participants: [],
    });
    expect(createGroup.mock.calls[0][0].communityJid).toBe(COMMUNITY_ID);
  });

  it('keeps a regular group out of any community', async () => {
    const createGroup = replyWithJson();
    const session = buildSession({ CreateGroup: createGroup });
    await session.createGroup({ name: 'Group', participants: [] });
    expect(createGroup.mock.calls[0][0].communityJid).toBe('');
  });

  it.each([
    ['linkCommunityGroup', 'LinkCommunityGroup'],
    ['unlinkCommunityGroup', 'UnlinkCommunityGroup'],
  ])('%s sends the community and the group', async (method, rpc) => {
    const call = replyWithJson();
    const session = buildSession({ [rpc]: call });
    await session[method](COMMUNITY_ID, GROUP_ID);
    const request = call.mock.calls[0][0];
    expect(request.communityJid).toBe(COMMUNITY_ID);
    expect(request.groupJid).toBe(GROUP_ID);
  });
});
