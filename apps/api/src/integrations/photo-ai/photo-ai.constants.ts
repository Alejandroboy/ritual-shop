export const PHOTO_AI_QUEUE = 'photo-ai';

/** BullMQ custom job ids cannot contain `:`. */
export const jobIdForAsset = (assetId: string) => `photo-ai-${assetId}`;

export type PhotoAiJobData = {
  assetId: string;
  orderId: string;
  itemId: string;
  /** Manager notes used by Claude when composing the Grok prompt. */
  promptHint?: string | null;
  /** Drop existing PROCESSED/UPSCALED and re-run the pipeline. */
  force?: boolean;
};
