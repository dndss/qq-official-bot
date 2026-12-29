import { Dict } from '@/types'
import { QQImageInfo } from '@/message/image'

export enum MusicPlatform {
    qq = "qq",
    netease = "163",
}

export interface Quotable {
    id?: string
    event_id?: string
    /** 当前消息的引用索引，用于 message_reference.message_id */
    msg_idx?: string
}

export interface ForwardMessageAttachment {
    /** 节点内部的附件序号 */
    index: number
    type: 'image' | 'video' | 'audio' | 'file'
    /** 官方原始类型，如“图片”“视频”“文件” */
    raw_type: string
    file_name?: string
    width?: number
    height?: number
    /** 直接引用的结构化附件大小（字节）。 */
    size?: number
    size_text?: string
    url?: string
    /** 转发图片地址中的元数据，仅供展示或查找同图。 */
    imageInfo?: QQImageInfo
    /** 官方提供的 WAV 音频副本，仅接收有效；原文件仍使用 url。 */
    voice_wav_url?: string
    animated?: boolean
}

export interface ForwardMessageNode {
    index: number
    sender_name: string
    content: string
    attachments?: ForwardMessageAttachment[]
    /** 合并转发内的直接引用，独立于嵌套的转发记录。 */
    quotes?: ReferenceMessageNode[]
    message_type?: 'forward'
    children?: ForwardMessageNode[]
}

export interface ForwardMessageData {
    title: string
    nodes: ForwardMessageNode[]
    raw: string
}

/** 收到的引用内容快照；msg_idx 不保证等于原消息事件的引用索引。 */
export interface ReferenceMessageNode {
    content: string
    msg_idx?: string
    attachments?: ForwardMessageAttachment[]
    children?: ReferenceMessageNode[]
}

export interface ReferenceMessageData {
    nodes: ReferenceMessageNode[]
    /** 文本解析失败或超过限制时保留的原文。 */
    raw?: string
    truncated?: boolean
}

/** 群聊和单聊图文卡片（msg_type=8）。 */
export interface MessageCard {
    type: 'tuwen';
    content: {
        /** 标题，1–50 字符。 */
        title: string;
        /** 描述，1–200 字符。 */
        description: string;
        /** HTTPS 跳转链接，最长 1024 字符。 */
        url: string;
        /** HTTPS 图片链接，最长 1024 字符。 */
        pic_url: string;
    };
}

export interface MessageElemMap {
    text: {
        text: string;
    };
    at: {
        user_id: 'all' | string
    };
    face: {
        /** face为0~348，sface不明 */
        id: number
        /** 表情说明，接收消息时有效 */
        text?: string
    };
    image: {
        /**
         * @type {string} 本地图片文件路径，例如"/tmp/1.jpg"
         * @type {string} base64协议数据，例如 "base64://*****" 或 "data:image/png;base64,iVBORw0KG
         * @type {string} 网络图片文件地址，例如"http://www.baidu.com/iconfont.png"
         * @type {Buffer} 图片Buffer数据
         */
        file: string | Buffer
        url?: string
        /** 图片附件中已给出的尺寸，仅接收有效。 */
        width?: number
        height?: number
        /** 从收到的 QQNT 图片附件地址解析，仅接收有效。 */
        imageInfo?: QQImageInfo
        /** 由正文标签生成的图片，仅接收有效。 */
        imageSource?: 'inline'
        /** 仅接收有效 */
        name?: string
        /** 附件说明，接收消息时有效 */
        description?: string
    };
    video: {
        file: string
        url?: string
        /** 仅接收有效 */
        name?: string
        /** 附件说明，接收消息时有效 */
        description?: string
    };
    audio: {
        file: string
        url?: string
        /** 官方提供的 WAV 音频副本，仅接收有效；不替换原始 url。 */
        voice_wav_url?: string
        /** 仅接收有效 */
        name?: string
        /** 附件说明，接收消息时有效 */
        description?: string
    };
    file: {
        file: string | Buffer
        url?: string
        name?: string
        /** 附件说明，接收消息时有效 */
        description?: string
    };
    /** 官方网关 message_type=102 展开的合并转发消息，仅接收有效 */
    forward: ForwardMessageData;
    markdown: {
        content: string
        custom_template_id: never
        params: never
        /** 群聊和 C2C 私聊是否校验 Markdown 图片转存结果 */
        force_verify_image_resource?: boolean
    } | {
        custom_template_id: string
        content: never
        params: { key: string, values: string }[]
        /** 群聊和 C2C 私聊是否校验 Markdown 图片转存结果 */
        force_verify_image_resource?: boolean
    }
    keyboard: {
        id: string
    }
    reply: Quotable;
    link: {
        channel_id: string
    };
    button: Dict;
    card: MessageCard;
    ark: {
        template_id: number
        kv: Dict<string, 'key' | 'value'>[]
    };
    embed: {
        title: string
        prompt: string
        thumbnail: Dict<string>
        fields: Dict<string, 'name'>[]
    }
}

export type MessageElemType = keyof MessageElemMap;
// 消息元素
export type MessageElem<T extends MessageElemType = MessageElemType> = {
    type: T;
    data: MessageElemMap[T];
};
// 可以发送的消息类型
export type TextElem = MessageElem<"text">;
export type AtElem = MessageElem<"at">;
export type FaceElem = MessageElem<"face">;
export type ArkElem = MessageElem<'ark'>
export type CardElem = MessageElem<'card'>
export type EmbedElem = MessageElem<'embed'>
export type ImageElem = MessageElem<"image">;
export type VideoElem = MessageElem<"video">;
export type AudioElem = MessageElem<"audio">;
export type FileElem = MessageElem<"file">;
export type ForwardElem = MessageElem<"forward">;
export type LinkElem = MessageElem<'link'>
export type MDElem = MessageElem<'markdown'>
export type KeyboardElem = MessageElem<'keyboard'>
export type ButtonElem = MessageElem<'button'>
export type ReplyElem = MessageElem<"reply">;

// 重复组合的消息元素
type RepeatableCombineElem = string | TextElem | FaceElem | LinkElem | AtElem | ButtonElem;
type SingleWithRepeatEnd<T extends MessageElem> = [T, ...RepeatableCombineElem[]] // 单元素+组合元素
type SingleWithRepeat<T extends MessageElem> = [...RepeatableCombineElem[], T] | SingleWithRepeatEnd<T> // 组合元素+单元素

// 带回复的消息元素
type WithReply<T extends MessageElem> =
    | T
    | [T]
    | SingleWithRepeat<T>
    | [ReplyElem, ...SingleWithRepeat<T>]
    | [ReplyElem, ...RepeatableCombineElem[]];
// 可发送的消息元素
export type Sendable =
    | RepeatableCombineElem
    | (RepeatableCombineElem)[] // 可重复组合的消息元素
    | WithReply<
        | ImageElem // 图片元素
        | KeyboardElem // 按钮组，供按钮模板使用
        | MDElem // markdown元素
        | ArkElem // Ark 元素
        | CardElem // 群聊和单聊图文卡片
        | EmbedElem // Embed元素 仅频道和频道私信支持
        | VideoElem // 视频消息元素
        | AudioElem // 语音消息元素
        | FileElem // 文件消息元素
    >; // 带回复的消息元素
