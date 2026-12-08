export const SPESHU_BASE_URL =
  process.env.SPESHU_BASE_URL || 'https://speshu.ai/api/v1';

export const SPESHU_CLAUDE_MODEL =
  process.env.SPESHU_CLAUDE_MODEL || 'anthropic/claude-sonnet-4.5';

export const SPESHU_GROK_MODEL =
  process.env.SPESHU_GROK_MODEL || 'grok-imagine/image-to-image';

/** Empty / "0" disables resolution upscale after Grok. */
export const SPESHU_UPSCALE_MODEL =
  process.env.SPESHU_UPSCALE_MODEL || 'speshu/image-upscale';

export const SPESHU_UPSCALE_FACTOR = process.env.SPESHU_UPSCALE_FACTOR || '4';

export const CLAUDE_PHOTO_SYSTEM_PROMPT =
  process.env.SPESHU_CLAUDE_SYSTEM_PROMPT ||
  'Клод напиши промт для улучшения данного фото. Человек на фото должен остаться узнаваемым, нельзя изменять черты лица или менять возраст. Нужно добавить детализацию фото, прорисовать волосы, прорисовать глаза, прорисовать имеющиеся черты лица не утрируя их, сделать естественную ровную кожу с порами без эффекта пластиковой кожи.';
