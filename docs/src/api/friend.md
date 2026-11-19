# 好友/私聊 API

私聊消息相关的 API 操作，包括私聊消息发送、消息管理等功能。

::: tip 权限要求
需要机器人拥有私聊权限和相应的 Intent 配置
:::

## 📱 私聊消息管理

### 获取用户基本信息

**方法名**: `bot.userService.getInfo(userOpenid)` / `bot.getUserInfo(userOpenid)` / `bot.getFriendInfo(userOpenid)`

```typescript
const info = await bot.getUserInfo(user_openid)
console.log(info.username, info.avatar, info.allow_proactive_msg)
console.log(info.union_openid) // 可选：跨应用关联用户 OpenID
```

向 `GET /v2/users/{user_openid}/info` 传入非空字符串 OpenID，原样返回
`User.ApiInfo`，不转换用户名、头像 URL 或主动消息开关，也不补充不存在的用户字段。
`union_openid` 仅在绑定第三方应用时有效，响应可能不包含该字段。
该接口不返回群身份或群名片，不能用于判断用户是否在某个群内。

接口频率限制为 10 QPS，调用方应控制频率。用户与机器人没有好友关系时，
官方返回 `40184001`；SDK 直接抛出请求错误，不自动重试或回退到消息缓存。
SDK 不会在收到消息时自动调用此接口。

高级用法可通过包入口导入 `UserService`，并传入已配置鉴权的 Axios 实例。

[官方接口文档](https://bot.q.qq.com/wiki/develop/api-v2/autogen/api/v2_users_user_openid_info.get.html)

### 发送私聊消息

向指定用户发送私聊消息。

使用 [`segment.card()`](../segment/card.md) 可以发送图文卡片（`msg_type=8`）。

**方法名**: `bot.messageService.sendPrivateMessage(userId, message, source?, options?)` / `bot.sendPrivateMessage(userId, message, source?, options?)`

**参数**:
| 参数名 | 类型 | 必填 | 描述 |
|-------|------|------|------|
| `userId` | `string` | ✅ | 用户 ID |
| `message` | `Sendable` | ✅ | 消息内容 |
| `source` | `Quotable` | ❌ | 引用消息 |
| `options` | `SendOptions` | ❌ | 发送超时与取消信号设置 |

`options.timeout` 默认为 `10000` 毫秒，设为 `0` 时取消单次请求超时。
传入 `options.signal` 可以取消请求和文件上传。
携带 `msg_id` 的发送收到 `40054005` 时，SDK 会递增序号重试，最多尝试到 `5`；
仍然冲突时抛出最后一次原始错误。其他错误直接抛出，SDK 不自动转为主动消息。
SDK 不再提供 `options.fallbackToActive`，截止时间、其他重试策略和主动消息兜底由调用方负责。

```typescript
// 使用服务模块（推荐）
const result = await bot.messageService.sendPrivateMessage(user_id, 'Hello!')
if (result.success) {
    console.log('私聊消息发送成功:', result.data)
}

// 使用传统方法（向后兼容）
await bot.sendPrivateMessage(user_id, 'Hello, World!')

// 发送富媒体消息
import { segment } from 'qq-official-bot'
await bot.messageService.sendPrivateMessage(user_id, [
    segment.text('这是一张图片:'),
    segment.image('https://example.com/image.jpg')
])

// 回复私聊消息
await bot.messageService.sendPrivateMessage(user_id, '这是回复', {
    message_id: original_message_id
})
```

### 流式发送私聊消息

按分片向指定用户发送文本或 Markdown。首片响应的 `id` 必须作为后续分片的
`stream_msg_id`，`index` 从 `0` 递增，最后一片使用 `input_state: 10`。

**方法名**: `bot.messageService.sendPrivateStreamMessage(userId, payload, options?)` /
`bot.sendPrivateStreamMessage(userId, payload, options?)`

```typescript
const first = await bot.sendPrivateStreamMessage(user_id, {
    input_mode: 'append',
    input_state: 1,
    index: 0,
    content_type: 'markdown',
    content_raw: '正在生成回答',
    msg_id: original_message_id,
    msg_seq: 1
})

await bot.sendPrivateStreamMessage(user_id, {
    input_mode: 'append',
    input_state: 10,
    index: 1,
    content_type: 'markdown',
    content_raw: '，生成完毕。',
    msg_id: original_message_id,
    stream_msg_id: first.id,
    msg_seq: 1
})
```

在 C2C 私聊事件中也可以使用 `event.streamReply(payload, options?)`。未显式提供
`msg_id` 或 `event_id` 时，该方法会使用当前消息的 `message_id`：

```typescript
bot.on('message.private', async (event) => {
    const first = await event.streamReply({
        input_state: 1,
        index: 0,
        content_type: 'text',
        content_raw: '处理中'
    })
    await event.streamReply({
        input_state: 10,
        index: 1,
        content_type: 'text',
        content_raw: '处理完成',
        stream_msg_id: first.id
    })
})
```

该方法是 QQ OpenAPI 请求体的薄封装，不会自动维护 `index`、`stream_msg_id` 或
`msg_seq`。`msg_id` 与 `event_id` 应二选一。

### 撤回私聊消息

撤回指定的私聊消息。

**方法名**: `bot.messageService.recallPrivateMessage(userId, messageId)` / `bot.recallPrivateMessage(userId, messageId)`

**参数**:
| 参数名 | 类型 | 必填 | 描述 |
|-------|------|------|------|
| `userId` | `string` | ✅ | 用户 ID |
| `messageId` | `string` | ✅ | 消息 ID |

```typescript
// 使用服务模块（推荐）
const result = await bot.messageService.recallPrivateMessage(user_id, message_id)
if (result.success) {
    console.log('私聊消息撤回成功')
}

// 使用传统方法（向后兼容）
const success = await bot.recallPrivateMessage(user_id, message_id)
```

## 🎯 私聊消息类型

### 文本消息

```typescript
// 纯文本
await bot.messageService.sendPrivateMessage(user_id, 'Hello World!')

// 带格式文本
await bot.messageService.sendPrivateMessage(user_id, '**粗体** 和 *斜体* 文本')
```

### 富媒体消息

```typescript
import { segment } from 'qq-official-bot'

// 图片消息
await bot.messageService.sendPrivateMessage(user_id, 
    segment.image('https://example.com/image.jpg')
)

// 语音消息
await bot.messageService.sendPrivateMessage(user_id,
    segment.record('https://example.com/audio.mp3')
)

// 视频消息
await bot.messageService.sendPrivateMessage(user_id,
    segment.video('https://example.com/video.mp4')
)

// 混合消息
await bot.messageService.sendPrivateMessage(user_id, [
    segment.text('用户资料:'),
    segment.image('https://example.com/avatar.jpg'),
    segment.text('\n欢迎使用我们的服务!')
])
```

### 卡片消息

```typescript
// Ark 消息（JSON 卡片）
await bot.messageService.sendPrivateMessage(user_id, {
    ark: {
        template_id: 23,
        kv: [
            { key: 'title', value: '卡片标题' },
            { key: 'desc', value: '卡片描述' },
            { key: 'img', value: 'https://example.com/image.jpg' }
        ]
    }
})

// Embed 消息
await bot.messageService.sendPrivateMessage(user_id, {
    embed: {
        title: '嵌入消息标题',
        description: '这是一条嵌入消息',
        color: 0xFF0000,
        fields: [
            { name: '字段1', value: '值1' },
            { name: '字段2', value: '值2' }
        ]
    }
})
```

## 🔗 事件处理

### 监听私聊事件

好友私聊事件的 `sender.user_name` 来自当前 `C2C_MESSAGE_CREATE` 的 `author.username`。该字段缺失时，`sender.user_name` 为 `undefined`。

```typescript
// 监听私聊消息
bot.on('message.private', async (event) => {
    console.log('收到私聊:', event.raw_message)
    console.log('发送者:', event.sender.user_name)
    console.log('用户 ID:', event.user_id)
    
    // 自动回复
    await event.reply('收到你的私聊了!')
})

// 监听好友消息
bot.on('message.private.friend', async (event) => {
    console.log('收到好友消息:', event.raw_message)
    await event.reply('Hello, my friend!')
})
```

### 私聊消息过滤

```typescript
// 只处理特定用户的私聊
bot.on('message.private', async (event) => {
    if (event.user_id === target_user_id) {
        await event.reply('这是来自指定用户的私聊')
    }
})

// 过滤机器人消息
bot.on('message.private', async (event) => {
    if (event.sender.user_id === bot.self_id) return // 忽略自己的消息
    
    await event.reply('只回复其他用户的私聊')
})
```

## 📊 TypeScript 接口

```typescript
// 私聊消息事件接口
interface PrivateMessageEvent extends Message {
    message_type: 'private'
    sub_type: 'friend' | 'temp' | 'direct'
    user_id: string
    sender: {
        user_id: string
        user_name: string
        permissions: string[]
    }
    
    // 方法
    reply(message: Sendable): Promise<any>
    recall(): Promise<boolean>
}

// 服务方法返回类型
interface ApiResponse<T> {
    success: boolean
    data?: T
    error?: {
        code: number
        message: string
    }
}
```

## ⚠️ 注意事项

1. **权限要求**: 发送私聊需要相应的 Intent 权限配置
2. **频率限制**: 私聊有发送频率限制，请合理控制发送速度
3. **消息类型**: 不同平台支持的私聊消息类型可能有差异
4. **用户关系**: 某些情况下需要先建立好友关系才能发送私聊
5. **机器人限制**: 部分机器人类型可能无法主动发起私聊
6. **消息长度**: 私聊消息有长度限制，超长消息会被截断

## 📚 相关链接

- [QQ 机器人私聊 API 文档](https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/private/)
- [消息格式参考](../interface/index.md#消息类型)
- [权限配置指南](../config.md#intent-配置)
