import type { MessageElem, ReferenceMessageData, Sendable } from '@/elements'
import { type Bot } from '@/bot'
import type { Dict } from '@/types'
import type { User } from '@/entries/user'
import type { ApplicationPlatform } from '@/receivers/middleware'
import { type ReceiverMode } from '@/receivers/base'
import { parseReferenceMessage } from './reference'
import { parseForwardMessage } from './forward'
import { indexMentions, isRecord, parseAttachments, rawMessageType, RawMessageType, type ReceivedSegment } from './gateway'
import { parseBody } from './inline'

function summarize(segments: ReceivedSegment[]): string {
    const brief = segments.map(({ type, data, inlineTag }) => {
        if (type === 'face' && data.text) return data.text
        if (inlineTag) return `<${inlineTag}>`
        if (type === 'text') return data.text
        if (type === 'forward') return data.raw
        const fields = Object.entries(data)
            .filter(([key]) => key !== 'imageInfo')
            .map(([key, value]) => `${key}=${value}`)
        return `<${type},${fields.join(',')}>`
    }).join('')
    // 摘要同时用于接收日志，完整下载地址仅保留在消息段中。
    return brief.replace(/([?&]rkey=)[^&#\s,"'<>]+/gi, '$1[redacted]')
}

function parseSpecial(payload: Dict, type: number | undefined, content: string) {
    switch (type) {
        case RawMessageType.Forward:
            return { forward: parseForwardMessage(content) }
        case RawMessageType.Reference: {
            const quoted_message = parseReferenceMessage(payload)
            return quoted_message ? { quoted_message } : {}
        }
        case RawMessageType.Nudge:
            // 戳一戳仍通过原消息事件传递，正文和附件继续参与解析。
            return { nudge: isRecord(payload.nudge) ? payload.nudge : undefined }
        default:
            return {}
    }
}

/** @internal */
export function parseIncomingMessage(payload: Dict) {
    const content = typeof payload.content === 'string' ? payload.content : ''
    const type = rawMessageType(payload.message_type)
    const { forward, ...metadata } = parseSpecial(payload, type, content)
    const attachments = parseAttachments(payload.attachments)
    const mentions = indexMentions(payload.mentions)
    const segments: ReceivedSegment[] = []
    const id = payload.message_reference?.message_id
    if (typeof id === 'string' && id) segments.push({ type: 'reply', data: { id } })
    // 只有成功解析的转发才占用正文，独立附件仍需保留。
    if (forward) segments.push({ type: 'forward', data: forward })
    const body = parseBody(forward ? '' : content.trimStart(), attachments, mentions)
    const parts = segments.concat(body)
    const message = parts.map(({ type, data }) => ({ type, data })) as MessageElem[]
    return {
        message,
        raw_message: summarize(parts),
        raw_message_type: type,
        ...metadata,
    }
}

export class Message {
    message_type: Message.Type
    /** 网关原始数字 message_type，例如 104 表示戳一戳。 */
    readonly raw_message_type?: number
    /** 成功解析合并转发时保留的网关外层附件，已包含在 message 中。 */
    readonly attachments?: Dict[]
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
        this.raw_message_type = attrs.raw_message_type ?? rawMessageType(attrs.message_type)
        if (typeof message_reference?.message_id === 'string' && message_reference.message_id) {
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
                return key !== 'bot' && typeof this[key] !== 'function'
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

    /** 保留原有的消息段、摘要二元组入口。 */
    export function parse(payload: Dict): [MessageElem[], string] {
        const { message, raw_message } = parseIncomingMessage(payload)
        return [message, raw_message]
    }
}

