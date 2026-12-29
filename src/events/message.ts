import {
    Announce,
    Bot,
    EmojiType,
    PinsMessage,
    PrivateStreamMessagePayload,
    PrivateStreamMessageResult,
    PrivateStreamSendOptions,
    Sendable
} from "@/index";
import { Message, parseIncomingMessage } from '@/message/parser'
import { mediaUrl, mimeType } from '@/message/gateway'
import type { Dict } from '@/types'
import {EventParser} from "@/events";

export interface MessageEvent {
    reply(message: Sendable, quote?: boolean): Promise<any>
}

export class PrivateMessageEvent extends Message implements MessageEvent {
    constructor(bot: Bot, sub_type: Message.SubType, payload: Partial<Message>) {
        super(bot, payload);
        this.message_type = 'private'
        this.sub_type = sub_type
    }
    async recall(){
        if(this.sub_type==='direct') return this.bot.recallDirectMessage(this.guild_id,this.message_id)
    }
    async reply(message: Sendable, quote = false) {
        return this.sub_type === 'direct' ?
            this.bot.sendDirectMessage(this.guild_id, message, this, {quote}) :
            this.bot.sendPrivateMessage(this.user_id, message, this, {quote})
    }

    /**
     * 流式回复 C2C 私聊消息。调用方负责维护 index 和 stream_msg_id。
     * 未提供 msg_id/event_id 时，默认使用当前消息 ID 作为 msg_id。
     */
    async streamReply(
        payload: PrivateStreamMessagePayload,
        options: PrivateStreamSendOptions = {}
    ): Promise<PrivateStreamMessageResult> {
        if (this.sub_type === 'direct')
            throw new Error('频道私信不支持 C2C 流式消息接口')

        const requestPayload = { ...payload };
        if (!requestPayload.msg_id && !requestPayload.event_id && this.message_id)
            requestPayload.msg_id = this.message_id;
        return this.bot.sendPrivateStreamMessage(this.user_id, requestPayload, options)
    }
}
export class MessageAuditEvent{
    audit_id:string
    audit_time:number
    guild_id:string
    channel_id:string
    create_time:number
    message_id:string
    constructor(public bot:Bot,payload:Partial<MessageAuditEvent>,public is_passed:boolean=false){
        Object.assign(this,{
            ...payload,
            audit_time:new Date(payload.audit_time).getTime()/1000,
            create_time:new Date(payload.create_time).getTime()/1000
        })
    }
}
export namespace MessageAuditEvent{
    export const parse: EventParser = function (this: Bot, event, payload) {
        return new MessageAuditEvent(this, payload,event==='message.audit.pass')
    }
}
export class GroupMessageEvent extends Message implements MessageEvent {
    group_id: string
    group_name: string
    declare sender: Message.Sender & { member_nickname?: string }

    constructor(bot: Bot, payload: Partial<Message>) {
        super(bot, payload);
        this.group_id = payload.group_id
        this.message_type = 'group'
    }

    async reply(message: Sendable, quote = false) {
        return this.bot.sendGroupMessage(this.group_id, message, this, {quote})
    }
}


export class GuildMessageEvent extends Message implements MessageEvent {
    guild_id: string
    guild_name: string
    channel_id: string

    channel_name: string

    constructor(bot: Bot, payload: Partial<Message>) {
        super(bot, payload);
        this.message_type = 'guild'
    }

    /**
     * 将该消息设置为公告
     */
    async asAnnounce(): Promise<Announce> {
        return this.bot.setChannelAnnounce(this.guild_id, this.channel_id, this.id)
    }

    /**
     * 置顶消息
     */
    async pin(): Promise<PinsMessage> {
        return this.bot.pinChannelMessage(this.channel_id, this.id)
    }

    /**
     * 撤回消息
     * @param hidetip {boolean} 是否隐藏提示
     */
    recall(hidetip?: boolean) {
        return this.bot.recallGuildMessage(this.channel_id, this.message_id, hidetip)
    }

    /**
     * 回复消息
     * @param message {Sendable} 回复内容
     */
    async reply(message: Sendable, quote = false) {
        return this.bot.sendGuildMessage(this.channel_id, message, this, {quote})
    }

    /**
     * 消息表态
     * @param type {1|2} 表情类型
     * @param id {`${number}`} 表态表情id
     */
    async reaction(type: EmojiType, id: `${number}`) {
        return this.bot.addGuildMessageReaction(this.channel_id, this.message_id, type, id)
    }

    /**
     * 删除消息表态
     * @param type {1|2} 表情类型
     * @param id {`${number}`} 表态表情id
     */
    async deleteReaction(type: EmojiType, id: `${number}`) {
        return this.bot.deleteGuildMessageReaction(this.channel_id, this.message_id, type, id)
    }

    /**
     * 获取表态用户列表
     * @param type {1|2} 表情类型
     * @param id {`${number}`} 表态表情id
     */
    async getReactionMembers(type: EmojiType, id: `${number}`) {
        return this.bot.getGuildMessageReactionMembers(this.channel_id, this.message_id, type, id)
    }
}

function observeImages(bot: Bot, event: string, payload: Dict) {
    const group = event === 'message.group'
    const openId = group ? payload.group_openid || payload.group_id
        : event === 'message.private.friend' ? payload.author?.id || payload.author?.user_openid : undefined
    if (bot.imageService && typeof openId === 'string' && openId.trim()) {
        const scope = (group ? 'group:' : 'private:') + openId
        const timestamp = new Date(payload.timestamp).getTime()
        // 只信任平台结构化附件，正文和转发文本不提供凭证。
        const observe = (attachments: unknown) => {
            if (!Array.isArray(attachments)) return
            for (const item of attachments) {
                if (!mimeType(item?.content_type).startsWith('image/') || typeof item.url !== 'string') continue
                const url = mediaUrl(item.url)
                bot.imageService.observe(url, scope, payload.id, { timestamp })
            }
        }
        if (Array.isArray(payload.msg_elements)) {
            const ext = (payload.message_scene || payload.messagescene)?.ext
            const ref = Array.isArray(ext) && ext.find(item => typeof item === 'string' && /^(ref_msg_idx|refmsgidx)=/.test(item))
            const index = ref && ref.slice(ref.indexOf('=') + 1)
            const elements = payload.msg_elements
            const quoted = elements.find(item => index && item?.msg_idx === index)
                || (elements.length === 1 && (!index || !elements[0]?.msg_idx) ? elements[0] : undefined)
            observe(quoted?.attachments)
        }
        observe(payload.attachments)
    }
}

export namespace MessageEvent {
    export const parse: EventParser = function (this: Bot, event, input) {
        const payload = { ...input }
        this.removeAt(payload)
        const parsed = parseIncomingMessage(payload)
        observeImages(this, event, payload)
        const member = payload.member
        const permissions = member?.roles || []
        const memberNickname = payload.author?.member_nickname
        // 合并转发的外层附件还需兼容旧版 event.attachments。消息段已包含它们。
        if (!parsed.message.some(segment => segment.type === 'forward') || !Array.isArray(payload.attachments))
            delete payload.attachments
        Object.assign(payload, parsed, {
            user_id: payload.author?.id,
            message_id: payload.id,
            sender: {
                user_id: payload.author?.id,
                user_name: payload.author?.username,
                permissions: ['normal'].concat(permissions),
                user_openid: payload.author?.user_openid || payload.author?.member_openid,
                ...(event === 'message.group' && typeof memberNickname === 'string' && memberNickname
                    ? { member_nickname: memberNickname }
                    : {})
            },
            timestamp: new Date(payload.timestamp).getTime() / 1000,
        })
        let messageEvent: PrivateMessageEvent | GroupMessageEvent | GuildMessageEvent
        switch (event) {
            case 'message.private.friend':
                messageEvent = new PrivateMessageEvent(this, 'friend', payload)
                this.logger.info(`recv from User(${payload.user_id}): ${payload.raw_message}`)
                break;
            case 'message.group':
                messageEvent = new GroupMessageEvent(this, payload)
                this.logger.info(`recv from Group(${payload.group_id}): ${payload.raw_message}`)
                break;
            case 'message.guild':
                messageEvent = new GuildMessageEvent(this, payload)
                this.logger.info(`recv from Guild(${payload.guild_id})Channel(${payload.channel_id}): ${payload.raw_message}`)
                break;
            case 'message.private.direct':
                messageEvent = new PrivateMessageEvent(this, 'direct', payload)
                this.logger.info(`recv from Direct(${payload.guild_id}): ${payload.raw_message}`)
                break;
        }
        return messageEvent
    }
}
