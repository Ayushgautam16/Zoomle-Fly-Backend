export interface StoragePresignInput {
  bucket: string;
  objectKey: string;
  contentType: string;
  expiresInSeconds: number;
}

export interface StorageProvider {
  createPresignedUploadUrl(input: StoragePresignInput): Promise<{ uploadUrl: string; objectKey: string }>;
  createPresignedDownloadUrl(bucket: string, objectKey: string, expiresInSeconds: number): Promise<string>;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailProvider {
  send(message: EmailMessage): Promise<{ messageId: string }>;
}

export interface AiPromptInput {
  prompt: string;
  systemPrompt: string;
  maxOutputTokens: number;
}

export interface AiProvider {
  readonly providerName: string;
  generateText(input: AiPromptInput): Promise<{ text: string; inputTokens: number; outputTokens: number }>;
}
