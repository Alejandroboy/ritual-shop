export const PHOTO_AI_QUEUE = 'photo-ai';

export const jobIdForAsset = (assetId: string) => `photo-ai:${assetId}`;

export type PhotoAiJobData = {
  assetId: string;
  orderId: string;
  itemId: string;
};
