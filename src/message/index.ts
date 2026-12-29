/**
 * 消息系统入口文件
 */
export { MessageBuilder } from './builder';
export { RawMessageType } from './gateway';
export { FileProcessor } from './file-processor';
export { ChunkedUploader, UploadDailyLimitExceededError } from './chunked-upload';
export { parseReferenceMessage, parseForwardReference } from './reference';
export { parseForwardMessage } from './forward';
export { parseForwardAttachment } from './attachment';
export { parseImageFileId, parseImageUrl } from './image';
export type { QQImageInfo } from './image';

export type { MessagePayload, FilePayload, BuildResult } from './builder';
export type { FileUploadResult, UploadOptions } from './file-processor';
export type {
  ChunkedUploadOptions,
  ChunkedUploadProgress,
  MediaFileType,
  MediaUploadResult
} from './chunked-upload';
