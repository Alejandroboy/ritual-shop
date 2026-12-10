import axios from 'axios';
import { SpeshuService } from './speshu.service';

jest.mock('axios');

const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('SpeshuService', () => {
  const originalEnv = { ...process.env };
  let http: { post: jest.Mock; get: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv, SPESHU_API_KEY: 'sk-test-key' };
    delete process.env.SPESHU_UPSCALE_FACTOR;
    delete process.env.SPESHU_UPSCALE_MODEL;

    http = {
      post: jest.fn(),
      get: jest.fn(),
    };
    mockedAxios.create.mockReturnValue(http as any);
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  function createService(apiKey?: string | null) {
    if (apiKey === null) {
      delete process.env.SPESHU_API_KEY;
    } else if (apiKey !== undefined) {
      process.env.SPESHU_API_KEY = apiKey;
    }
    return new SpeshuService();
  }

  it('is disabled without API key', () => {
    const service = createService(null);
    expect(service.enabled).toBe(false);
    expect(mockedAxios.create).not.toHaveBeenCalled();
  });

  it('is enabled with API key and configures axios client', () => {
    const service = createService('sk-dev');
    expect(service.enabled).toBe(true);
    expect(mockedAxios.create).toHaveBeenCalledWith(
      expect.objectContaining({
        baseURL: expect.stringContaining('/api/v1'),
        headers: { Authorization: 'Bearer sk-dev' },
      }),
    );
  });

  it('uploadFile posts multipart and returns public url', async () => {
    const service = createService();
    http.post.mockResolvedValue({
      data: { url: 'https://cdn.speshu/file.png', asset_id: 'a1' },
    });

    const url = await service.uploadFile(
      Buffer.from('img'),
      'photo.jpg',
      'image/jpeg',
    );

    expect(url).toBe('https://cdn.speshu/file.png');
    expect(http.post).toHaveBeenCalledWith(
      '/storage/upload',
      expect.any(FormData),
      expect.objectContaining({ timeout: 120_000 }),
    );
  });

  it('uploadFile throws when url is missing', async () => {
    const service = createService();
    http.post.mockResolvedValue({ data: {} });

    await expect(
      service.uploadFile(Buffer.from('img'), 'photo.jpg', 'image/jpeg'),
    ).rejects.toThrow('SpeShu storage upload returned no url');
  });

  it('writeEnhancementPrompt returns trimmed Claude content via base64 image', async () => {
    const service = createService();
    http.post.mockResolvedValue({
      data: {
        choices: [{ message: { content: '  detailed natural skin pores  ' } }],
      },
    });

    const image = Buffer.from('img-bytes');
    const prompt = await service.writeEnhancementPrompt(image, 'image/jpeg');

    expect(prompt).toBe('detailed natural skin pores');
    expect(http.post).toHaveBeenCalledWith('/chat/completions', {
      model: expect.stringContaining('claude'),
      messages: [
        { role: 'system', content: expect.any(String) },
        {
          role: 'user',
          content: [
            { type: 'text', text: expect.any(String) },
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/jpeg',
                data: image.toString('base64'),
              },
            },
          ],
        },
      ],
    });
  });

  it('writeEnhancementPrompt includes manager hint in the user text', async () => {
    const service = createService();
    http.post.mockResolvedValue({
      data: {
        choices: [{ message: { content: 'prompt with soft light' } }],
      },
    });

    await service.writeEnhancementPrompt(
      Buffer.from('img'),
      'image/jpeg',
      'сделай фон светлее',
    );

    const body = http.post.mock.calls[0][1];
    const userText = body.messages[1].content[0].text as string;
    expect(userText).toContain('сделай фон светлее');
    expect(userText).toContain('Указания менеджера');
  });

  it('writeEnhancementPrompt throws on empty Claude content', async () => {
    const service = createService();
    http.post.mockResolvedValue({
      data: { choices: [{ message: { content: null } }] },
    });

    await expect(
      service.writeEnhancementPrompt(Buffer.from('img'), 'image/png'),
    ).rejects.toThrow('Claude returned empty enhancement prompt');
  });

  it('enhanceWithGrok creates media task, polls, and returns result url', async () => {
    const service = createService();
    http.post.mockResolvedValue({
      data: { code: 200, msg: 'success', data: { taskId: 'task-1' } },
    });
    http.get.mockResolvedValue({
      data: {
        code: 200,
        msg: 'success',
        data: {
          taskId: 'task-1',
          state: 'success',
          resultJson: JSON.stringify({
            resultUrls: ['https://cdn.speshu/enhanced.png'],
          }),
        },
      },
    });

    const url = await service.enhanceWithGrok(
      'https://cdn.speshu/photo.jpg',
      'enhance details',
    );

    expect(url).toBe('https://cdn.speshu/enhanced.png');
    expect(http.post).toHaveBeenCalledWith(
      '/async/media/tasks',
      {
        model: 'grok-imagine/image-to-image',
        input: {
          prompt: 'enhance details',
          image_urls: ['https://cdn.speshu/photo.jpg'],
        },
      },
      expect.objectContaining({
        headers: expect.objectContaining({
          'Idempotency-Key': expect.any(String),
        }),
      }),
    );
    expect(http.get).toHaveBeenCalledWith('/async/media/tasks/task-1');
  });

  it('enhanceWithGrok throws when media task fails', async () => {
    const service = createService();
    http.post.mockResolvedValue({
      data: { code: 200, msg: 'success', data: { taskId: 'task-fail' } },
    });
    http.get.mockResolvedValue({
      data: {
        code: 200,
        msg: 'success',
        data: {
          taskId: 'task-fail',
          state: 'fail',
          failCode: 'provider_error',
          failMsg: 'boom',
        },
      },
    });

    await expect(
      service.enhanceWithGrok('https://cdn.speshu/photo.jpg', 'prompt'),
    ).rejects.toThrow('SpeShu media task failed (provider_error): boom');
  });

  it('upscaleImage skips when factor is 0', async () => {
    process.env.SPESHU_UPSCALE_FACTOR = '0';
    const service = createService();

    const url = await service.upscaleImage('https://cdn.speshu/enhanced.png');

    expect(url).toBe('https://cdn.speshu/enhanced.png');
    expect(http.post).not.toHaveBeenCalled();
  });

  it('upscaleImage runs media task when factor is set', async () => {
    process.env.SPESHU_UPSCALE_FACTOR = '4';
    const service = createService();
    http.post.mockResolvedValue({
      data: { code: 200, msg: 'success', data: { taskId: 'up-1' } },
    });
    http.get.mockResolvedValue({
      data: {
        code: 200,
        msg: 'success',
        data: {
          taskId: 'up-1',
          state: 'success',
          resultJson: JSON.stringify({
            resultUrls: ['https://cdn.speshu/upscaled.png'],
          }),
        },
      },
    });

    const url = await service.upscaleImage('https://cdn.speshu/enhanced.png');

    expect(url).toBe('https://cdn.speshu/upscaled.png');
    expect(http.post).toHaveBeenCalledWith(
      '/async/media/tasks',
      {
        model: 'speshu/image-upscale',
        input: {
          image_url: 'https://cdn.speshu/enhanced.png',
          upscale_factor: '4',
        },
      },
      expect.any(Object),
    );
  });

  it('downloadFile fetches binary payload and content type', async () => {
    const service = createService();
    mockedAxios.get.mockResolvedValue({
      data: Uint8Array.from([1, 2, 3]).buffer,
      headers: { 'content-type': 'image/jpeg; charset=binary' },
    });

    const result = await service.downloadFile('https://cdn.speshu/out.jpg');

    expect(result.contentType).toBe('image/jpeg');
    expect(Buffer.isBuffer(result.buffer)).toBe(true);
    expect(result.buffer.equals(Buffer.from([1, 2, 3]))).toBe(true);
  });
});
