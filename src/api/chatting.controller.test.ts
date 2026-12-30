import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ChattingController } from '@waha/api/chatting.controller';
import { SessionManager } from '@waha/core/abc/manager.abc';
import { PoliciesGuard } from '@waha/core/auth/policies.guard';
import request = require('supertest');

describe('POST /api/send/link-custom-preview', () => {
  let app: INestApplication;
  const session = { sendLinkCustomPreview: jest.fn() };
  const manager = { getWorkingSession: jest.fn().mockResolvedValue(session) };
  const url = 'https://example.com/';
  const body = { chatId: '111111111111111@lid', text: `See ${url}` };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ChattingController],
      providers: [{ provide: SessionManager, useValue: manager }],
    })
      .overrideGuard(PoliciesGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => app.close());

  function send(preview: unknown) {
    return request(app.getHttpServer())
      .post('/api/send/link-custom-preview')
      .send({ ...body, preview: preview });
  }

  it.each([undefined, [], { url: 'https://example.org/' }])(
    'rejects preview %p before looking up the session',
    async (preview) => {
      await send(preview).expect(400);
      expect(manager.getWorkingSession).not.toHaveBeenCalled();
    },
  );

  it('sends a preview when the text includes its URL', async () => {
    await send({ url: url }).expect(201);
    expect(session.sendLinkCustomPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        text: body.text,
        preview: expect.objectContaining({ url: url }),
      }),
    );
  });
});
