import { PHOTO_AI_QUEUE, jobIdForAsset } from './photo-ai.constants';

describe('photo-ai.constants', () => {
  it('uses a stable queue name', () => {
    expect(PHOTO_AI_QUEUE).toBe('photo-ai');
  });

  it('builds deterministic job ids per asset without colon', () => {
    expect(jobIdForAsset('asset-1')).toBe('photo-ai-asset-1');
    expect(jobIdForAsset('asset-1')).not.toContain(':');
    expect(jobIdForAsset('asset-1')).toBe(jobIdForAsset('asset-1'));
  });
});
