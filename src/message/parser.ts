import type { MessageElem, ReferenceMessageData, Sendable } from "@/elements";
import { parseReferenceMessage } from './reference';
import { parseImageUrl } from './image';
import { parseForwardMessage } from './forward';
import { Bot } from "@/index";
import type { Dict } from "@/types";
import { trimQuote } from "@/utils/string";
import type { User } from "@/entries/user";
import type { ApplicationPlatform } from "@/receivers/middleware";
import { ReceiverMode } from "@/receivers/base";

// brief 同时用于接收日志。完整下载地址保留在消息段，避免凭证进入摘要。
function redactDownloadKeys(brief: string): string {
    return brief.replace(/([?&]rkey=)[^&#\s,"'<>]+/gi, '$1[redacted]')
}

function decodeBase64Text(value: unknown): string | undefined {
    if (typeof value !== 'string' || !value) return
    try {
        const payload = JSON.parse(Buffer.from(value, 'base64').toString('utf8'))
        return typeof payload.text === 'string' && payload.text ? payload.text : undefined
    } catch {
        return
    }
}

function parseInlineAttrs(attrs: string[]) {
    return Object.fromEntries(attrs.map(attr => {
        const [key, ...values] = attr.split('=')
        return [key.toLowerCase(), trimQuote(values.join('='))]
    }))
}

export class Message {
    message_type: Message.Type
    /** 网关原始数字 message_type，例如 104 表示戳一戳。 */
    readonly raw_message_type?: number
    readonly nudge?: {
        action?: string
        from?: Message.NudgeUser
        to?: Message.NudgeUser
    }
    sub_type: Message.SubType = 'normal'

    get self_id() {
        return this.bot.self_id
    }

    guild_id?: string
    channel_id?: string
    group_id?: string
    id: string
    message_id: string
    /** 当前消息的引用索引，用于后续引用该消息 */
    msg_idx?: string
    /** 引用内容快照，与当前消息正文及可定位的原消息标识分开。 */
    quoted_message?: ReferenceMessageData
    sender: Message.Sender
    user_id: string

    constructor(public readonly bot: Bot<ReceiverMode, ApplicationPlatform>, attrs: Dict) {
        const { message_reference, ...otherAttrs } = attrs;
        Object.assign(this, otherAttrs);
        // 子类会将 message_type 设置为 private / group / guild。
        const type = attrs.message_type
        if (typeof type === 'number' || (typeof type === 'string' && /^\d+$/.test(type)))
            this.raw_message_type = Number(type)
        if (message_reference) {
            this.source = {
                id: message_reference.message_id,
                message_id: message_reference.message_id,
            };
        }
    }

    readonly raw_message: string;
    readonly source?: { message_id: string; id: string };
    readonly message: Sendable;


    get [Symbol.unscopables]() {
        return {
            bot: true
        }
    }


    toJSON() {
        return Object.fromEntries(Object.keys(this)
            .filter(key => {
                return typeof this[key] !== "function" && !(this[key] instanceof Bot)
            })
            .map(key => [key, this[key]])
        )
    }
}

export namespace Message {
    export interface NudgeUser {
        id?: string
        user_openid?: string
        member_openid?: string
        union_openid?: string
        username?: string
        member_nickname?: string
        bot?: boolean
        is_you?: boolean
    }
    export interface Sender {
        user_id: string
        user_name: string
        permissions: User.Permission[]
    }
    export type Ret = MessageRet | FileInfo
    export type MessageRet = {
        id: string
        timestamp: number
        ext_info?: {
            ref_idx?: string
            [key: string]: unknown
        }
    }
    export type Audit = {
        message_audit: {
            audit_id: string
        }
    }
    export type FileInfo = {
        file_uuid: string
        file_info: string
        ttl: number
    }
    export type Type = 'private' | 'group' | 'guild'
    export type SubType = 'direct' | 'friend' | 'temp' | 'normal'

    export function parse(this: Bot<ReceiverMode>, payload: Dict) {
        const quoted = parseReferenceMessage(payload)
        if (quoted) payload.quoted_message = quoted
        let template = (payload.content || '').trimStart();
        let result: MessageElem[] = []
        let brief: string = ''
        const attachments: Dict[] = Array.isArray(payload.attachments) ? payload.attachments : []
        const consumedAttachmentIndexes = new Set<number>()
        const hasImageAttachment = attachments
            .some(attachment => attachment.content_type?.startsWith('image/'))
        const appendAttachment = (attachment: Dict, description?: string) => {
            const { content_type, imageInfo: _ignored, ...data } = attachment
            if (typeof content_type !== 'string') return false
            const [category] = content_type.toLowerCase().split('/')
            const type: 'image' | 'video' | 'audio' | 'file' =
                category === 'voice' ? 'audio' :
                ['image', 'video', 'audio'].includes(category) ? category as 'image' | 'video' | 'audio' : 'file'
            if (typeof data.url === 'string' && !data.url.startsWith('http'))
                data.url = `https://${data.url}`
            if (type === 'audio' && typeof data.voice_wav_url === 'string' && !data.voice_wav_url.startsWith('http'))
                data.voice_wav_url = `https://${data.voice_wav_url}`
            if (data.filename) {
                data.name = data.filename
                delete data.filename
            }
            if (description) data.description = description
            const imageInfo = type === 'image' ? parseImageUrl(data.url) : undefined
            if (imageInfo) data.imageInfo = imageInfo
            result.push({ type, data })
            const fields = Object.entries(data).filter(([key]) => key !== 'imageInfo')
            brief += `<${type},${fields.map(([key, value]) => `${key}=${value}`).join(',')}>`
            return true
        }
        // 1. 处理文字表情混排
        const regex = /("[^"]*?"|'[^']*?'|`[^`]*?`|“[^”]*?”|‘[^’]*?’|<[^>]+?>)/;
        if (payload.message_reference) {
            result.push({
                type: 'reply',
                data: {
                    id: payload.message_reference.message_id
                }
            })
            brief += `<reply,id=${payload.message_reference.message_id}>`
        }
        if (Number(payload.message_type) === 102) {
            const forward = parseForwardMessage(payload.content || '')
            if (forward) {
                result.push({ type: 'forward', data: forward })
                brief += payload.content || ''
                return [result, redactDownloadKeys(brief)]
            }
        }
        while (template.length) {
            const [match] = template.match(regex) || [];
            if (!match) break;
            const index = template.indexOf(match);
            const prevText = template.slice(0, index);
            if (prevText) {
                result.push({
                    type: 'text',
                    data: { text: prevText }
                })
                brief += prevText
            }
            template = template.slice(index + match.length);
            if (match.startsWith('<')) {
                let [type, ...attrs] = match.slice(1, -1).split(',');
                if (type.startsWith('attachmentType=')) {
                    const marker = parseInlineAttrs([type, ...attrs])
                    const attachmentIndex = Number(marker.attachmentindex)
                    const attachment = attachments[attachmentIndex]
                    if (
                        Number.isInteger(attachmentIndex)
                        && attachmentIndex >= 0
                        && typeof marker.attachmenttype === 'string'
                        && attachment?.content_type === marker.attachmenttype
                    ) {
                        if (!consumedAttachmentIndexes.has(attachmentIndex)) {
                            appendAttachment(attachment, decodeBase64Text(marker.description))
                            consumedAttachmentIndexes.add(attachmentIndex)
                        }
                        continue
                    }
                } else if (type.startsWith('faceType')) {
                    // faceType=6 is the placeholder for an image-backed sticker.
                    if (type === 'faceType=6' && hasImageAttachment) continue
                    type = 'face'
                    attrs = attrs.map((attr: string) => attr.replace('faceId', 'id'))
                } else if (type.startsWith('@')) {
                    const id = type.replace(/^@!?/, '')
                    const isAll = id === 'all' || id === 'everyone'
                    const mentions = Array.isArray(payload.mentions) ? payload.mentions : []
                    const mention = isAll
                        ? mentions.find((u: Dict) => u.scope === 'all')
                        : mentions.find((u: Dict) =>
                            [u.id, u.member_openid, u.user_openid].includes(id)
                        )
                    const mentionData = { ...(mention || {}) }
                    delete mentionData.id
                    mentionData.user_id = isAll
                        ? 'all'
                        : mention?.id || mention?.member_openid || mention?.user_openid || id
                    type = 'at'
                    attrs = Object.entries(mentionData)
                        .map(([key, value]) => `${key}=${value}`)
                } else if (/^[a-z]+:[0-9]+$/.test(type)) {
                    attrs = ['id=' + type.split(':')[1]]
                    type = 'face'
                }
                if ([
                    'text',
                    'face',
                    'at',
                    'image',
                    'video',
                    'audio',
                    'markdown',
                    'button',
                    'link',
                    'reply',
                    'ark',
                    'embed'
                ].includes(type)) {
                    const data = parseInlineAttrs(attrs)
                    if (type === 'face') {
                        const text = decodeBase64Text(data.ext)
                        if (text) {
                            if (!data.id) {
                                result.push({ type: 'text', data: { text } })
                                brief += text
                                continue
                            }
                            delete data.ext
                            data.text = text
                        }
                    }
                    result.push({
                        type,
                        data
                    })
                    brief += type === 'face' && data.text ? data.text : `<${type},${attrs.join(',')}>`
                } else {
                    result.push({
                        type: 'text',
                        data: { text: match }
                    })
                }
            } else {
                result.push({
                    type: "text",
                    data: { text: match }
                });
                brief += match;
            }
        }
        if (template) {
            result.push({
                type: 'text',
                data: { text: template }
            })
            brief += template
        }
        // 2. 将附件添加到消息中
        for (let index = 0; index < attachments.length; index++) {
            if (!consumedAttachmentIndexes.has(index)) appendAttachment(attachments[index])
        }
        delete payload.attachments
        return [result, redactDownloadKeys(brief)]
    }
}

