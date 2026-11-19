# 图文卡片

`segment.card(content)` 创建 `CardElem` 消息段。SDK 在群聊和 QQ 单聊中使用 `msg_type=8` 和 `card` 字段发送卡片，图片直接使用 `pic_url`。频道和频道私信会在发送请求前报错。

```typescript
import { segment } from 'qq-official-bot'

const card = segment.card({
    title: '最新公告',
    description: '点击查看公告详情',
    url: 'https://example.com/news',
    pic_url: 'https://example.com/cover.png',
})

await bot.sendGroupMessage(groupId, card)
await bot.sendPrivateMessage(userId, card)
```

使用 `[segment.reply(messageId), card]` 可被动回复消息。需要显示引用时，可用 `segment.reply({ id: messageId, msg_idx: messageIndex }, true)`。

公开类型 `MessageCard` 包含 `type: 'tuwen'` 和 `content`。四个内容字段均为必填，QQ 平台负责校验。

| 字段 | 要求 |
| --- | --- |
| `title` | 1–50 字符 |
| `description` | 1–200 字符 |
| `url` | HTTPS 跳转链接，最长 1024 字符 |
| `pic_url` | HTTPS 图片链接，最长 1024 字符 |

[QQ 群聊消息 API](https://bot.q.qq.com/wiki/develop/api-v2/autogen/api/v2_groups_group_openid_messages.post.html) · [QQ 单聊消息 API](https://bot.q.qq.com/wiki/develop/api-v2/autogen/api/v2_users_user_openid_messages.post.html)
