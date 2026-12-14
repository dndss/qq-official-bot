export namespace Group {
    export interface Info {
        id: string
        name: string
    }

    /** QQ OpenAPI 群基本信息响应 */
    export interface ApiInfo {
        group_openid: string
        /** 绑定第三方应用时可用的跨应用群标识 */
        union_group_openid?: string
        group_name: string
        group_finger_memo: string
        group_class_text: string
        group_tags: string[]
        group_member_num: number
    }

    /** QQ OpenAPI 机器人群内状态响应 */
    export interface BotState {
        member_openid: string
        /** 入群时间（RFC3339 格式） */
        joined_at: string
        allow_proactive_msg: boolean
        recv_msg_setting: 'all' | 'only_mention' | 'mention_and_context'
        member_role: 'member' | 'owner' | 'admin'
    }

    /** 群公告或入群须知 */
    export interface Announcement {
        type: 'announcement' | 'instruction'
        content: string
        /** 发布时间（RFC3339 格式） */
        publish_time: string
        /** 入群须知恒为 false */
        pinned: boolean
        publisher_openid: string
        publisher_name: string
        /** 已读人数，入群须知恒为 0 */
        read_count: number
        /** 图片 URL 列表 */
        images: string[]
    }

    export interface AnnouncementListOptions {
        /** 首页可省略或传空字符串，翻页时传入上一页的 next_cursor */
        cursor?: string
        /** 单页数量，平台默认 10，最大 50 */
        limit?: number
    }

    export interface AnnouncementList {
        /** 公告按时间倒序排列，入群须知仅在首页首位出现 */
        announces: Announcement[]
        /** 空字符串表示末页 */
        next_cursor: string
    }

    /** 入群申请列表和申请事件共用的原始字段 */
    export interface JoinRequest {
        join_request_id: string
        risk_tips?: string
        union_openid?: string
        member_openid: string
        username: string
        /** 申请时间（RFC3339 格式） */
        apply_at: string
        apply_source: 'self_apply' | 'invited'
        invited_by?: string
        bot?: boolean
        verify_info?: {
            method: 'verify_message' | 'admin_review_qa'
            verify_message?: string
            review_qa_list?: { question: string; answer: string }[]
        }
    }

    export interface JoinRequestListOptions {
        /** 首次请求可省略，后续传入上一页的 next_cursor */
        cursor?: string
        /** 单页数量，平台默认 20，最大 50 */
        limit?: number
    }

    export interface JoinRequestList {
        list: JoinRequest[]
        /** 空字符串表示末页 */
        next_cursor: string
    }

    /** 审批时建议回传列表或事件中的 join_request_id */
    export type ApproveJoinRequestOptions =
        | { op: 'approve'; join_request_id?: string; reject_reason?: never; add_to_member_blacklist?: never }
        | { op: 'decline'; join_request_id?: string; reject_reason?: string; add_to_member_blacklist?: boolean }

    /** 批量移除群成员响应 */
    export interface BatchRemoveMembersResult {
        remove_members_result: string
    }

    /** 群成员禁言操作类型 */
    export type MemberMuteOperation = 'add' | 'update' | 'del'

    /** 设置群成员禁言请求项 */
    export interface SetMemberMuteState {
        op: MemberMuteOperation
        member_openid: string
        /** 禁言到期时间（RFC3339 格式）；解除禁言时可传空字符串 */
        mute_expire_at?: string
    }

    /** 当前处于禁言状态的群成员 */
    export interface MemberMuteState {
        member_openid: string
        mute_expire_at: string
        username: string
        union_openid: string
    }

    export interface MuteScheduleRule {
        task_id: string
        start_at: string
        end_at: string
        enabled: boolean
    }

    export interface MuteRecurringRule {
        task_id: string
        weekdays: number[]
        start_time: string
        end_time: string
        enabled: boolean
    }

    export interface GlobalMuteRule {
        mode: 'none' | 'always' | 'schedule'
        schedule_rules: MuteScheduleRule[]
        recurring_rules: MuteRecurringRule[]
    }

    /** 查询群禁言状态响应 */
    export interface RestrictChatSetting {
        global_rule: GlobalMuteRule
        members: MemberMuteState[]
    }
}
