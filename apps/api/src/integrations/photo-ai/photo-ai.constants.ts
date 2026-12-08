export const PHOTO_AI_QUEUE = 'photo-ai';

/** BullMQ custom job ids cannot contain `:`. */
export const jobIdForAsset = (assetId: string) => `photo-ai-${assetId}`;

export type PhotoAiJobData = {
  assetId: string;
  orderId: string;
  itemId: string;
};
