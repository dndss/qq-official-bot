import type { MessageElemType } from '@/elements'
import type { Dict } from '@/types'
import { parseImageUrl } from './image'

/** 接收端网关类型，与发送接口的 msg_type 分开。 */
export enum RawMessageType {
    Forward = 102,
    Reference = 103,
    Nudge = 104,
}

/** @internal */
export function rawMessageType(value: unknown): number | undefined {
    if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value)
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
}

/** @internal */
export function isRecord(value: unknown): value is Dict {
    return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** @internal 接收的媒体有 url，发送时才要求 file。 */
export interface ReceivedSegment {
    type: MessageElemType
    data: Dict
    /** 旧版内联语法需要在摘要中保留原有引号和属性名。 */
    inlineTag?: string
}

/** @internal */
export function mimeType(value: unknown): string {
    return typeof value === 'string' ? value.split(';', 1)[0].trim().toLowerCase() : ''
}

/** @internal */
export function mediaUrl(url: string): string {
    return /^https?:\/\//i.test(url) ? url : 'https://' + url.replace(/^\/\//, '')
}

/** @internal */
export function parseAttachments(values: unknown) {
    const attachments = new Map<number, { mime: string, segment: ReceivedSegment }>()
    if (!Array.isArray(values)) return attachments
    // 保留网关下标，跳过无效条目不能改变正文中 attachmentIndex 的含义。
    for (const [index, value] of values.entries()) {
        if (!isRecord(value)) continue
        const { content_type, imageInfo: _ignored, imageSource: _source, ...data } = value
        const mime = mimeType(content_type)
        if (!mime && !data.url && !data.filename && !data.name && !data.file) continue
        const category = mime.split('/', 1)[0]
        const type = category === 'voice' ? 'audio'
            : category === 'image' || category === 'video' || category === 'audio' ? category : 'file'
        if (typeof data.url === 'string' && data.url) data.url = mediaUrl(data.url)
        if (type === 'audio' && typeof data.voice_wav_url === 'string' && data.voice_wav_url)
            data.voice_wav_url = mediaUrl(data.voice_wav_url)
        if (data.filename) {
            data.name = data.filename
            delete data.filename
        }
        const imageInfo = type === 'image' && parseImageUrl(data.url)
        if (imageInfo) data.imageInfo = imageInfo
        attachments.set(index, { mime, segment: { type, data } })
    }
    return attachments
}

/** @internal */
export function indexMentions(values: unknown) {
    const mentions = new Map<string, Dict>()
    if (!Array.isArray(values)) return mentions
    for (const value of values) {
        if (!isRecord(value)) continue
        if (value.scope === 'all' && !mentions.has('all')) mentions.set('all', value)
        for (const id of [value.id, value.member_openid, value.user_openid]) {
            if (typeof id === 'string' && id && !mentions.has(id)) mentions.set(id, value)
        }
    }
    return mentions
}
