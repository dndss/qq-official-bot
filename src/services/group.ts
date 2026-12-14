/**
 * 群服务类 - 负责群基本信息及成员管理相关 API
 */
import { AxiosInstance } from 'axios'
import { Group } from '@/entries'

function validateId(value: string, name: string): void {
    if (typeof value !== 'string' || !value.trim()) {
        throw new TypeError(`${name} 必须是非空字符串`)
    }
}

function validatePagination({ cursor, limit }: Group.AnnouncementListOptions | Group.JoinRequestListOptions): void {
    if (cursor !== undefined && typeof cursor !== 'string') {
        throw new TypeError('cursor 必须是字符串')
    }
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 50)) {
        throw new RangeError('limit 必须是 1 至 50 的整数')
    }
}

export class GroupService {
    constructor(private request: AxiosInstance) {}

    /**
     * 批量移除群成员，单次操作 1 至 20 个成员，不自动拆批或重试
     */
    async batchRemoveMembers(
        groupOpenid: string,
        memberOpenids: string[]
    ): Promise<Group.BatchRemoveMembersResult> {
        if (typeof groupOpenid !== 'string' || !groupOpenid.trim()) {
            throw new TypeError('groupOpenid 必须是非空字符串')
        }
        if (!Array.isArray(memberOpenids) || memberOpenids.length < 1 || memberOpenids.length > 20) {
            throw new RangeError('memberOpenids 必须是包含 1 至 20 个成员 OpenID 的数组')
        }
        for (const openid of memberOpenids) {
            if (typeof openid !== 'string' || !openid.trim()) {
                throw new TypeError('成员 OpenID 必须是非空字符串')
            }
        }
        const { data: result } = await this.request.post<Group.BatchRemoveMembersResult>(
            `/v2/groups/${groupOpenid}/batch_remove_members`,
            { member_openids: memberOpenids }
        )
        return result
    }

    /**
     * 获取群基本信息
     */
    async getInfo(groupOpenid: string): Promise<Group.ApiInfo> {
        const { data: result } = await this.request.get<Group.ApiInfo>(
            `/v2/groups/${groupOpenid}/info`
        )
        return result
    }

    /**
     * 获取机器人群内状态
     */
    async getBotState(groupOpenid: string): Promise<Group.BotState> {
        const { data: result } = await this.request.get<Group.BotState>(
            `/v2/groups/${groupOpenid}/bot_state`
        )
        return result
    }

    /** 查询一页群公告与入群须知，仅白名单机器人可用 */
    async getAnnouncements(
        groupOpenid: string,
        options: Group.AnnouncementListOptions = {}
    ): Promise<Group.AnnouncementList> {
        validateId(groupOpenid, 'groupOpenid')
        validatePagination(options)
        const { data } = await this.request.get<Group.AnnouncementList>(
            `/v2/groups/${groupOpenid}/announces`,
            { params: options }
        )
        return data
    }

    /** 拉取一页入群申请，机器人需为群管理员 */
    async getJoinRequests(
        groupOpenid: string,
        options: Group.JoinRequestListOptions = {}
    ): Promise<Group.JoinRequestList> {
        validateId(groupOpenid, 'groupOpenid')
        validatePagination(options)
        const { data } = await this.request.get<Group.JoinRequestList>(
            `/v2/groups/${groupOpenid}/join_request_list`,
            { params: options }
        )
        return data
    }

    /** 通过或拒绝入群申请，机器人需为群管理员 */
    async approveJoinRequest(
        groupOpenid: string,
        memberOpenid: string,
        options: Group.ApproveJoinRequestOptions
    ): Promise<void> {
        validateId(groupOpenid, 'groupOpenid')
        validateId(memberOpenid, 'memberOpenid')
        if (options?.op !== 'approve' && options?.op !== 'decline') {
            throw new TypeError('op 必须是 approve 或 decline')
        }
        const { op, join_request_id, reject_reason, add_to_member_blacklist } = options
        if (join_request_id !== undefined) validateId(join_request_id, 'join_request_id')
        if (op === 'approve' && (reject_reason !== undefined || add_to_member_blacklist !== undefined)) {
            throw new TypeError('仅拒绝入群申请时可传 reject_reason 或 add_to_member_blacklist')
        }
        if (reject_reason !== undefined && typeof reject_reason !== 'string') {
            throw new TypeError('reject_reason 必须是字符串')
        }
        if (add_to_member_blacklist !== undefined && typeof add_to_member_blacklist !== 'boolean') {
            throw new TypeError('add_to_member_blacklist 必须是布尔值')
        }
        await this.request.post(
            `/v2/groups/${groupOpenid}/approval_join_request/${memberOpenid}`,
            options
        )
    }

    /**
     * 查询群禁言状态
     */
    async getRestrictChatSetting(groupOpenid: string): Promise<Group.RestrictChatSetting> {
        const { data: result } = await this.request.get<Group.RestrictChatSetting>(
            `/v2/groups/${groupOpenid}/restrict_chat_setting`
        )
        return result
    }

    /**
     * 设置群成员禁言，单次最多操作 20 个成员，禁言时长最多 30 天
     */
    async setMemberMuteState(
        groupOpenid: string,
        members: Group.SetMemberMuteState[]
    ): Promise<boolean> {
        const result = await this.request.post(
            `/v2/groups/${groupOpenid}/restrict_chat_setting`,
            { members }
        )
        return result.status >= 200 && result.status < 300
    }
}
