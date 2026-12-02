import { NotFoundException } from '@nestjs/common';
import { UnprocessableEntityException } from '@nestjs/common/exceptions/unprocessable-entity.exception';
import { SessionService } from '@waha/core/services/SessionService';

jest.mock('@waha/utils/promiseTimeout', () => {
  const actual = jest.requireActual('@waha/utils/promiseTimeout');
  return { ...actual, sleep: jest.fn().mockResolvedValue(undefined) };
});

function buildManager(session: any) {
  return {
    withLock: jest.fn(async (name: string, fn: () => Promise<void>) => fn()),
    exists: jest.fn().mockResolvedValue(true),
    getWorkingSession: jest.fn().mockResolvedValue(session),
    unpair: jest.fn().mockResolvedValue(undefined),
    isRunning: jest.fn().mockReturnValue(true),
    stop: jest.fn().mockResolvedValue(undefined),
    logout: jest.fn().mockResolvedValue(undefined),
    start: jest.fn().mockResolvedValue(undefined),
    getSessionInfo: jest.fn().mockResolvedValue({ name: 'default' }),
  };
}

function buildService(manager: any) {
  const appsService: any = { purgeBySession: jest.fn() };
  return {
    service: new SessionService(manager, appsService),
    appsService: appsService,
  };
}

describe('SessionService.unpairSession', () => {
  it('unpairs, then removes the credentials and restarts the session', async () => {
    const session = { unpair: jest.fn().mockResolvedValue(undefined) };
    const manager = buildManager(session);
    const { service } = buildService(manager);

    await service.unpairSession('default');

    expect(session.unpair).toHaveBeenCalledTimes(1);
    expect(manager.stop).toHaveBeenCalledWith('default', true);
    expect(manager.logout).toHaveBeenCalledWith('default');
    expect(manager.start).toHaveBeenCalledWith('default');
  });

  it('keeps the credentials when WhatsApp did not receive the unpair', async () => {
    const session = {
      unpair: jest
        .fn()
        .mockRejectedValue(
          new Error(
            '2 UNKNOWN: error sending logout request: websocket not connected',
          ),
        ),
    };
    const manager = buildManager(session);
    const { service } = buildService(manager);

    await expect(service.unpairSession('default')).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(manager.stop).not.toHaveBeenCalled();
    expect(manager.logout).not.toHaveBeenCalled();
  });

  it('refuses a session that is not WORKING, before unpairing', async () => {
    const session = { unpair: jest.fn() };
    const manager = buildManager(session);
    manager.getWorkingSession.mockRejectedValue(
      new UnprocessableEntityException({
        error:
          'Session status is not as expected. Try again later or restart the session',
        session: 'default',
        status: 'STARTING',
        expected: ['WORKING'],
      }),
    );
    const { service } = buildService(manager);

    await expect(service.unpairSession('default')).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(session.unpair).not.toHaveBeenCalled();
    expect(manager.logout).not.toHaveBeenCalled();
  });

  it('returns 404 for a session that does not exist', async () => {
    const manager = buildManager({ unpair: jest.fn() });
    manager.exists.mockResolvedValue(false);
    const { service } = buildService(manager);

    await expect(service.unpairSession('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(manager.getWorkingSession).not.toHaveBeenCalled();
  });

  it('purges the apps when asked', async () => {
    const manager = buildManager({
      unpair: jest.fn().mockResolvedValue(undefined),
    });
    const { service, appsService } = buildService(manager);

    await service.unpairSession('default', { apps: { purge: true } } as any);

    expect(appsService.purgeBySession).toHaveBeenCalledWith(manager, 'default');
  });
});

describe('SessionService.logoutSession', () => {
  it('still removes the credentials when the unpair fails (unchanged)', async () => {
    const manager = buildManager({ unpair: jest.fn() });
    const { service } = buildService(manager);

    await service.logoutSession('default');

    expect(manager.unpair).toHaveBeenCalledWith('default');
    expect(manager.logout).toHaveBeenCalledWith('default');
  });
});
