import { PhotoAiService } from './photo-ai.service';
import { SpeshuService } from '../speshu/speshu.service';
import { jobIdForAsset } from './photo-ai.constants';

describe('PhotoAiService', () => {
  const data = {
    assetId: 'asset-1',
    orderId: 'order-1',
    itemId: 'item-1',
  };

  let queue: {
    getJob: jest.Mock;
    add: jest.Mock;
  };
  let speshu: { enabled: boolean };
  let service: PhotoAiService;

  beforeEach(() => {
    queue = {
      getJob: jest.fn().mockResolvedValue(null),
      add: jest.fn().mockResolvedValue({ id: jobIdForAsset(data.assetId) }),
    };
    speshu = { enabled: true };
    service = new PhotoAiService(queue as any, speshu as SpeshuService);
  });

  it('skips enqueue when SpeShu is disabled', async () => {
    speshu.enabled = false;

    await service.enqueueOriginalPhoto(data);

    expect(queue.getJob).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('enqueues a process-photo job with asset-scoped id', async () => {
    await service.enqueueOriginalPhoto(data);

    expect(queue.getJob).toHaveBeenCalledWith('photo-ai-asset-1');
    expect(queue.add).toHaveBeenCalledWith(
      'process-photo',
      data,
      expect.objectContaining({
        jobId: 'photo-ai-asset-1',
        attempts: 3,
      }),
    );
  });

  it('skips enqueue when an active/waiting/completed job already exists', async () => {
    const existing = {
      getState: jest.fn().mockResolvedValue('active'),
      remove: jest.fn(),
    };
    queue.getJob.mockResolvedValue(existing);

    const result = await service.enqueueOriginalPhoto(data);

    expect(existing.remove).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
    expect(result).toEqual({ enqueued: false, reason: 'active' });
  });

  it('replaces a failed job and enqueues again', async () => {
    const existing = {
      getState: jest.fn().mockResolvedValue('failed'),
      remove: jest.fn().mockResolvedValue(undefined),
    };
    queue.getJob.mockResolvedValue(existing);

    await service.enqueueOriginalPhoto(data);

    expect(existing.remove).toHaveBeenCalled();
    expect(queue.add).toHaveBeenCalled();
  });

  it('force-replaces a completed job', async () => {
    const existing = {
      getState: jest.fn().mockResolvedValue('completed'),
      remove: jest.fn().mockResolvedValue(undefined),
    };
    queue.getJob.mockResolvedValue(existing);

    const result = await service.enqueueOriginalPhoto({
      ...data,
      force: true,
      promptHint: 'сделай фон светлее',
    });

    expect(existing.remove).toHaveBeenCalled();
    expect(queue.add).toHaveBeenCalledWith(
      'process-photo',
      expect.objectContaining({
        force: true,
        promptHint: 'сделай фон светлее',
      }),
      expect.objectContaining({ jobId: 'photo-ai-asset-1' }),
    );
    expect(result).toEqual({ enqueued: true, jobId: 'photo-ai-asset-1' });
  });
});
