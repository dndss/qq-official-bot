# 群聊 API

群聊消息相关的 API 操作，包括群消息发送、消息管理、群成员操作等功能。

::: tip 权限要求
需要机器人拥有群聊权限和相应的 Intent 配置
:::

## 📱 群消息管理

### 获取群基本信息

通过群 OpenID 获取群名称、简介、分类、标签及成员人数。

**方法名**: `bot.groupService.getInfo(groupOpenid)` / `bot.getGroupInfo(groupOpenid)`

```typescript
const info = await bot.getGroupInfo(group_openid)
console.log(info.group_name, info.group_member_num)
```

返回值保留 QQ OpenAPI 的原始字段：`group_openid`、`group_name`、
`group_finger_memo`、`group_class_text`、`group_tags` 和 `group_member_num`。
绑定第三方应用后，响应还可能包含跨应用群标识 `union_group_openid`。调用群管理接口时仍使用 `group_openid`。

### 获取机器人群内状态

获取机器人在指定群中的 OpenID、入群时间、主动消息开关、接收消息设置和群成员角色。

**方法名**: `bot.groupService.getBotState(groupOpenid)` / `bot.getGroupBotState(groupOpenid)`

```typescript
const state = await bot.getGroupBotState(group_openid)
console.log(state.member_openid)
console.log(state.joined_at)
console.log(state.allow_proactive_msg)
console.log(state.recv_msg_setting)
console.log(state.member_role) // member、admin 或 owner
```

返回值完整保留 QQ OpenAPI 字段：`member_openid`、`joined_at`、
`allow_proactive_msg`、`recv_msg_setting` 和 `member_role`。

### 查询群公告列表

调用 `bot.getGroupAnnouncements(groupOpenid, options?)` 或
`bot.groupService.getAnnouncements(groupOpenid, options?)` 查询一页公告，
返回 `Promise<Group.AnnouncementList>`。

`Group.AnnouncementListOptions` 支持两个可选字段。

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `cursor` | `string` | 首页可省略或传空字符串，翻页时传上一页的 `next_cursor` |
| `limit` | `number` | 每页 1 至 50 条，须为整数，默认 10 条 |

```typescript
const page = await bot.getGroupAnnouncements(group_openid, { limit: 10 })
for (const item of page.announces) {
    const label = item.type === 'instruction' ? '入群须知' : '群公告'
    console.log(label, item.content, item.publish_time)
}

if (page.next_cursor) {
    const next = await bot.groupService.getAnnouncements(group_openid, {
        cursor: page.next_cursor, limit: 10
    })
    console.log('下一页公告数', next.announces.length)
}
```

`announces` 中的公告（`announcement`）按发布时间倒序排列。如有入群须知（`instruction`），
它只出现在首页首位，`pinned` 恒为 `false`，`read_count` 恒为 `0`。
`next_cursor` 为空字符串时已到末页，SDK 不自动翻页。

[官方群公告列表接口](https://bot.q.qq.com/wiki/develop/api-v2/autogen/api/v2_groups_group_openid_announces.get.html)
仅对白名单机器人开放，频率限制为每秒 30 次。错误码 `11253` 表示应用没有接口访问权限。

### 发送群消息

向指定群聊发送消息。

使用 [`segment.card()`](../segment/card.md) 可以发送图文卡片（`msg_type=8`）。

**方法名**: `bot.messageService.sendGroupMessage(groupId, message, source?, options?)` / `bot.sendGroupMessage(groupId, message, source?, options?)`

**参数**:
| 参数名 | 类型 | 必填 | 描述 |
|-------|------|------|------|
| `groupId` | `string` | ✅ | 群 ID |
| `message` | `Sendable` | ✅ | 消息内容 |
| `source` | `Quotable` | ❌ | 引用消息 |
| `options` | `SendOptions` | ❌ | 发送超时与取消信号设置 |

```typescript
// 使用服务模块（推荐）
const result = await bot.messageService.sendGroupMessage(group_id, 'Hello Group!')
console.log('群消息发送成功:', result.id)
console.log('可用于关联后续引用事件的索引:', result.ext_info?.ref_idx)

// 使用传统方法（向后兼容）
await bot.sendGroupMessage(group_id, 'Hello, World!')

// 发送富媒体消息
import { segment } from 'qq-official-bot'
await bot.messageService.sendGroupMessage(group_id, [
    segment.text('大家看看这张图片:'),
    segment.image('https://example.com/image.jpg')
])

// 普通被动回复
await bot.messageService.sendGroupMessage(group_id, '这是回复', {
    id: original_message_id
})

// 引用回复
await bot.messageService.sendGroupMessage(group_id, '这是引用回复', {
    id: original_message_id,
    msg_idx: original_message_msg_idx
}, {
    quote: true
})

// @群成员
await bot.messageService.sendGroupMessage(group_id, [
    segment.at(user_id),
    segment.text(' 你好!')
])
```

成功响应中的 `ext_info.ref_idx` 会原样保留。后续群消息事件引用这条 Bot
消息时，`message_scene.ext` 中的 `ref_msg_idx` 与该值对应。

群消息被动回复的 `msg_seq` 由 SDK 按群和真实 `msg_id` 自动顺序分配，从首次分配起保留 60 分钟。
遇到 `40054005`（序号冲突）时递增重试，序号上限为 `50`。
这是为兼容符合条件的群而设的重试上限；实际回复时限和次数仍由 QQ OpenAPI 判定。

仍然冲突时抛出最后一次原始错误。重试不会重复上传文件，取消信号会停止后续尝试。
其他发送错误（包括 `40034005`）直接抛出。SDK 不将普通回复或引用回复转为主动消息。

`options.timeout` 默认为 `10000` 毫秒，设为 `0` 时取消单次请求超时。
`options.signal` 可取消发送请求和文件上传；取消后停止正在进行的上传重试。
SDK 不再提供 `options.fallbackToActive`。被动回复截止时间、其他重试策略和主动消息兜底
由调用方负责。例如调用方可从原消息时间计算 5 分钟截止时间，在截止时取消
被动发送，再单独尝试一次主动发送。

### 撤回群消息

撤回指定的群消息。

**方法名**: `bot.messageService.recallGroupMessage(groupId, messageId)` / `bot.recallGroupMessage(groupId, messageId)`

**参数**:
| 参数名 | 类型 | 必填 | 描述 |
|-------|------|------|------|
| `groupId` | `string` | ✅ | 群 ID |
| `messageId` | `string` | ✅ | 消息 ID |

```typescript
// 使用服务模块（推荐）
const result = await bot.messageService.recallGroupMessage(group_id, message_id)
if (result.success) {
    console.log('群消息撤回成功')
}

// 使用传统方法（向后兼容）
const success = await bot.recallGroupMessage(group_id, message_id)
```

## 👥 群成员管理

### 查询入群申请

机器人须为该群管理员。调用 `bot.groupService.getJoinRequests(groupOpenid, options?)`
或 `bot.getGroupJoinRequests(groupOpenid, options?)` 获取一页申请，返回 `Promise<Group.JoinRequestList>`。

`Group.JoinRequestListOptions` 支持两个可选字段。

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `cursor` | `string` | 首次查询可省略。翻页时传入上一页的 `next_cursor` |
| `limit` | `number` | 每页 1 至 50 条，须为整数，默认 20 条 |

```typescript
const page = await bot.getGroupJoinRequests(group_openid, { limit: 20 })
console.log('本页申请数', page.list.length)

// 需要下一页时再请求，空游标表示已到末页
if (page.next_cursor) {
    const next = await bot.getGroupJoinRequests(group_openid, { cursor: page.next_cursor })
    console.log('下一页申请数', next.list.length)
}
```

`list` 中的每条 `Group.JoinRequest` 对应一份申请。人工审核时可查看申请时间 `apply_at`、
来源 `apply_source`、风险提示 `risk_tips` 和验证信息 `verify_info`。
列表保留原始响应字段，请勿将整页申请或验证内容写入日志。
SDK 不自动翻页，平台限制为每分钟 30 次请求。

[官方入群申请列表](https://bot.q.qq.com/wiki/develop/api-v2/autogen/api/v2_groups_group_openid_join_request_list.get.html)

### 审批入群申请

机器人须为该群管理员。调用 `bot.groupService.approveJoinRequest(groupOpenid, memberOpenid, options)`
或 `bot.approveGroupJoinRequest(groupOpenid, memberOpenid, options)` 处理一份申请。
方法返回 `Promise<void>`，成功后没有响应数据，失败时抛出错误。平台限制为每分钟 60 次请求。

在 `Group.ApproveJoinRequestOptions` 中指定 `op` 为 `approve`（通过）或 `decline`（拒绝）。
虽然 `join_request_id` 为可选参数，审批时应回传所选申请的原始 ID，以区分同一用户的多次申请。
仅拒绝时可以填写 `reject_reason` 或设置 `add_to_member_blacklist`（默认为 `false`）。

```typescript
import type { Group } from 'qq-official-bot'

// 管理员选定申请并作出决定后，由业务端调用
async function submitReview(groupOpenid: string, request: Group.JoinRequest, decision: 'approve' | 'decline') {
    const { member_openid, join_request_id } = request
    const options: Group.ApproveJoinRequestOptions = decision === 'approve'
        ? { op: 'approve', join_request_id }
        : { op: 'decline', join_request_id, reject_reason: '请补充验证信息' }
    await bot.approveGroupJoinRequest(groupOpenid, member_openid, options)
}
```

[官方入群申请审批](https://bot.q.qq.com/wiki/develop/api-v2/autogen/api/v2_groups_group_openid_approval_join_request_member_openid.post.html)

### 批量移除群成员

**方法名**: `bot.groupService.batchRemoveMembers(groupOpenid, memberOpenids)` / `bot.batchRemoveGroupMembers(groupOpenid, memberOpenids)`

```typescript
const result = await bot.batchRemoveGroupMembers(group_openid, [member_openid])
console.log(result.remove_members_result === 'success')
```

`memberOpenids` 必须包含 1 至 20 个非空字符串，群 OpenID 也必须是非空字符串。
SDK 将成员列表作为 `member_openids` 发送，原样返回响应体，不自动拆批或重试。
接口频率限制为 30 QPM；调用方应控制频率。

群主和机器人 WEB 管理端均需开启“移除群成员”开关。关闭时分别可能返回
`40103012`、`40103011`，SDK 继续抛出原始请求错误。
该接口仅移除成员，不提供拉黑参数，也不需要先获取群成员列表。

[官方接口文档](https://bot.q.qq.com/wiki/develop/api-v2/autogen/api/v2_groups_group_openid_batch_remove_members.post.html)

### 查询群禁言状态

查询群聊的全员禁言规则和当前处于禁言状态的成员。

**方法名**: `bot.groupService.getRestrictChatSetting(groupOpenid)` / `bot.getGroupRestrictChatSetting(groupOpenid)`

```typescript
const setting = await bot.getGroupRestrictChatSetting(group_openid)
console.log(setting.global_rule.mode, setting.members)
```

### 设置群成员禁言

机器人需要拥有群管理员身份，单次最多操作 20 个成员，最长禁言 30 天。
新增和更新禁言仅适用于普通成员。`mute_expire_at` 使用 RFC3339 格式，解除禁言时可传空字符串。

**方法名**: `bot.groupService.setMemberMuteState(groupOpenid, members)` / `bot.setGroupMemberMuteState(groupOpenid, members)`

```typescript
// 禁言或更新禁言到期时间
await bot.setGroupMemberMuteState(group_openid, [{
    op: 'add', // 已处于禁言状态时使用 update
    member_openid,
    mute_expire_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
}])

// 解除禁言
await bot.setGroupMemberMuteState(group_openid, [{
    op: 'del',
    member_openid,
    mute_expire_at: ''
}])
```

### 获取群成员列表

[获取群成员列表](https://bot.q.qq.com/wiki/develop/api-v2/autogen/api/v2_groups_group_openid_members.get.html)
仍处于内邀阶段。`bot.getGroupMemberList(groupId)` 是未实现的占位方法，调用会抛出
`UnsupportedMethodError`。查询和审批入群申请均不依赖该接口。

## 🎯 群消息类型

### 文本消息

```typescript
// 纯文本
await bot.messageService.sendGroupMessage(group_id, 'Hello Group!')

// 带格式文本
await bot.messageService.sendGroupMessage(group_id, '**重要通知** 群聊规则更新')

// @成员消息
import { segment } from 'qq-official-bot'
await bot.messageService.sendGroupMessage(group_id, [
    segment.at(user_id),
    segment.text(' 请注意查看群公告')
])

// @全体成员
await bot.messageService.sendGroupMessage(group_id, [
    segment.at('all'),
    segment.text(' 大家好!')
])
```

### 富媒体消息

```typescript
import { segment } from 'qq-official-bot'

// 图片消息
await bot.messageService.sendGroupMessage(group_id, 
    segment.image('https://example.com/image.jpg')
)

// 语音消息
await bot.messageService.sendGroupMessage(group_id,
    segment.record('https://example.com/audio.mp3')
)

// 视频消息
await bot.messageService.sendGroupMessage(group_id,
    segment.video('https://example.com/video.mp4')
)

// 混合消息
await bot.messageService.sendGroupMessage(group_id, [
    segment.text('群活动通知:'),
    segment.image('https://example.com/activity.jpg'),
    segment.text('\n参与方式请查看图片说明')
])
```

### 卡片消息

```typescript
// Ark 消息（JSON 卡片）
await bot.messageService.sendGroupMessage(group_id, {
    ark: {
        template_id: 23,
        kv: [
            { key: 'title', value: '群活动' },
            { key: 'desc', value: '本周群活动安排' },
            { key: 'img', value: 'https://example.com/activity.jpg' }
        ]
    }
})

// Embed 消息
await bot.messageService.sendGroupMessage(group_id, {
    embed: {
        title: '群公告',
        description: '群聊规则更新通知',
        color: 0x00FF00,
        fields: [
            { name: '更新内容', value: '新增发言规则' },
            { name: '生效时间', value: '即日起' }
        ]
    }
})
```

## 🔗 事件处理

### 监听群消息事件

```typescript
// 监听群消息
bot.on('message.group', async (event) => {
    console.log('收到群消息:', event.raw_message)
    console.log('群 ID:', event.group_id)
    console.log('发送者:', event.sender.user_name)
    
    // 自动回复
    await event.reply('收到群消息了!')
})

// 监听群消息中的@机器人
bot.on('message.group', async (event) => {
    if (event.raw_message.includes(`@${bot.self_id}`)) {
        await event.reply('有人@我了!')
    }
})
```

### 监听入群申请

机器人为群管理员且订阅 `GROUP_MEMBER_EVENT` 时，可通过 `notice.group.join_request`
接收 [GROUP_JOIN_REQUEST](https://bot.q.qq.com/wiki/develop/api-v2/autogen/event/group_join_request.html)。
事件本身不会触发审批。

```typescript
bot.on('notice.group.join_request', (event) => {
    console.log('收到入群申请', event.apply_at, event.apply_source)
})
```

`event.group_id`、`event.user_id` 分别对应 `group_openid`、`member_openid`。
`event.is_bot` 表示申请人是否为机器人，`event.bot` 仍是当前 SDK 机器人实例。
审批时请回传 `event.join_request_id`，不要传网关的 `event.event_id`。
`event.join_request_id` 和 `event.verify_info` 需直接读取。这两个属性不可枚举，
对象展开和默认 JSON 序列化不会复制它们。查询列表返回的申请对象没有此限制。

### 监听群成员变更事件

当群内有成员加入或退出时，会触发 `notice.group.member` 事件（对应官方 `GROUP_MEMBER_ADD` / `GROUP_MEMBER_REMOVE`）。
`GROUP_MEMBER_EVENT` 与旧名称 `GROUP_MEMBER` 使用同一个订阅位（`1 << 24`），任选其一即可。

```typescript
const bot = new Bot({
    intents: ['GROUP_AND_C2C_EVENT', 'GROUP_MEMBER_EVENT'],
    // ...
})
```

```typescript
// 成员加入 / 退出（汇总）
bot.on('notice.group.member', (event) => {
    console.log(`群 ${event.group_id} 成员 ${event.user_id} ${event.actionText}`)
})

// 仅成员加入
bot.on('notice.group.member.increase', (event) => {
    console.log(`新成员 ${event.user_id} 加入群 ${event.group_id}`)
})

// 仅成员退出
bot.on('notice.group.member.decrease', (event) => {
    console.log(`成员 ${event.user_id} 退出群 ${event.group_id}`)
})
```

> 注意：`notice.group.increase` / `notice.group.decrease` 表示**机器人被加入/移出群聊**（`GROUP_ADD_ROBOT` / `GROUP_DEL_ROBOT`），与群成员进退事件不同。

机器人和成员进退群、群主动消息接收开关变更通知的 `time` 使用 Unix 秒。
绑定第三方应用后，进退群通知还可能包含 `union_group_openid`。
成员退出通知中的 `user_openid` 可能为空，群内成员标识请使用 `user_id`。

### 群消息过滤

```typescript
// 只处理特定群的消息
bot.on('message.group', async (event) => {
    if (event.group_id === target_group_id) {
        await event.reply('这是来自指定群的消息')
    }
})

// 过滤机器人消息
bot.on('message.group', async (event) => {
    if (event.sender.user_id === bot.self_id) return // 忽略自己的消息
    
    await event.reply('只回复其他成员的消息')
})

// 管理员命令处理
bot.on('message.group', async (event) => {
    if (event.sender.permissions.includes('admin') && event.raw_message.startsWith('/')) {
        // 处理管理员命令
        const command = event.raw_message.slice(1)
        await handleAdminCommand(event, command)
    }
})
```

## 📊 TypeScript 接口

```typescript
// 群消息事件接口
interface GroupMessageEvent extends Message {
    message_type: 'group'
    group_id: string
    group_name?: string
    sender: {
        user_id: string
        user_name: string
        member_nickname?: string // QQ 群消息事件中的 author.member_nickname
        permissions: string[]
    }
    
    // 方法
    reply(message: Sendable, quote?: boolean): Promise<any>
}
```

群管理返回类型见[群组信息](../interface/index.md#群组信息)。

## ⚠️ 注意事项

1. **权限要求**: 发送群消息需要相应的 Intent 权限配置
2. **频率限制**: 群消息有发送频率限制，请合理控制发送速度
3. **@功能**: 使用@功能时需要确保机器人有@权限
4. **消息类型**: 不同群可能对消息类型有不同限制
5. **群管理**: 群成员操作可能需要管理员权限
6. **机器人限制**: 某些群可能禁止机器人发言或限制功能
7. **API 支持**: 部分群管理 API 可能在某些版本中不支持

## 📚 相关链接

- [QQ 机器人群聊 API 文档](https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/group/)
- [消息格式参考](../interface/index.md#消息类型)
- [权限配置指南](../config.md#可用的-intent-列表)
