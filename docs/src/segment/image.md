---
layout: doc
---

# 图片消息段

图片消息段用于发送图片内容，支持多种图片格式和来源。

## 类型定义

```typescript
interface ImageElement {
  type: 'image'
  file: string | Buffer
  url?: string
  name?: string  // 仅接收消息时有效
  description?: string  // 附件说明，仅接收消息时有效
  width?: number
  height?: number
  imageInfo?: QQImageInfo
}
```

## 参数说明

| 参数名 | 类型 | 必选 | 说明 |
|--------|------|------|------|
| type | string | ✅ | 消息段类型，固定为 `image` |
| file | string \| Buffer | ✅ | 图片文件数据，支持多种格式 |
| url | string | ❌ | 图片 URL 地址（接收消息时可能存在） |
| name | string | ❌ | 图片文件名（仅接收消息时有效） |
| description | string | ❌ | 附件占位标签携带的图片说明（仅接收消息时有效） |
| width、height | number | ❌ | 附件提供的实际宽高，单位为像素 |
| imageInfo | QQImageInfo | ❌ | 可识别的 QQNT 图片地址中的元数据，仅接收时提供 |

## 接收图片与历史地址

普通图片的 `data.imageInfo` 和合并转发节点图片附件的 `imageInfo` 使用同一结构。原始地址仍在 `url` 中。消息概要 `raw_message` 会遮盖下载链接中的 `rkey` 值，不可用来重建下载链接。请避免记录附件原文或完整 URL。

由正文中的 `<image,...>` 标签生成的图片带有 `data.imageSource === 'inline'`。
SDK 忽略标签自报的来源和图片元数据，内联地址不能用于更新其他消息的下载凭证。

```ts
import { parseImageUrl, parseImageFileId, type QQImageInfo } from 'qq-official-bot'

const info: QQImageInfo | undefined = parseImageUrl(attachment.url)
if (info) {
  const file = parseImageFileId(info.fileId)
  // fileId 不携带 URL 的 spec，单独解析时 spec 默认取 0。
}
```

两个函数都只做本地解析。无法识别时返回 `undefined`，调用方仍可按原有逻辑展示图片。地址解析目前要求 QQNT 的 HTTPS 下载地址、唯一的 appid、fileid、rkey 和 spec 参数，以及 fileid 内部一致的 1406 或 1407 业务编号。

| QQImageInfo 字段 | 含义 |
| --- | --- |
| `fileId` | 下载地址中的文件标识 |
| `mediaAppId` | 图片业务编号，与机器人的 appid 分开 |
| `spec` | 图片规格参数 |
| `sha1?`、`size?` | 20 字节摘要的十六进制表示及文件字节数，适合查找同图候选 |
| `createdAt?` | 文件时间提示，毫秒时间戳 |
| `fileTtl?` | 文件时间窗口提示，单位秒。凭证有效期和服务器实际清理时间无法从该字段确认 |

### 使用消息中的最新图片凭证

每个 Bot 实例有独立的 `bot.imageService`，也可从包根导入 `ImageService` 单独实例化。单独使用时为每个账号各建一个实例。调用方应当只记录来自可信图片附件的地址，使用带场景的原始会话标识，比如 `group:` 加群 OpenID，或 `private:` 加用户 OpenID。转发原文和聊天正文里的链接不应写入服务。

```ts
// 收到群聊、好友私聊的普通图片或引用图片附件时，SDK 自动登记。
const scope = 'group:' + groupOpenId

// 默认只替换 rkey。无实时凭证时尝试同文件候选，最后使用原地址。
const preferred = bot.imageService.resolveUrl(originalUrl, scope)
const alternatives = bot.imageService.alternatives(originalUrl, scope)

// 收到撤回通知时清除该消息提供的候选。
bot.imageService.forget(scope, messageId)
```

`alternatives` 按最近登记优先返回去重后的其他地址，排除传入的原地址。匹配必须处于同一会话、业务编号、fileid 和 spec。

每个 Bot 只维护群聊和私聊两份实时凭证，按消息时间更新。群聊之间共享，好友私聊之间共享。可用 `withLatestKey(url, 'group')` 或 `withLatestKey(url, 'private')` 直接按场景取更新后的地址。SDK 仍校验 QQNT 图片地址和业务编号，只替换 rkey，保留 appid、fileid 和 spec。未匹配时返回 undefined。传完整会话标识时，`latestImage(url, scope)` 仅在来源属于本会话时返回来源消息 ID。原始消息保持不变。独立索引历史消息时应使用 `observe(url, scope, messageId, { history: true })`，避免覆盖实时凭证。

服务不下载文件，也不能保证新凭证适用于旧图或恢复已删除文件。请保留原地址用于失败重试。候选只在内存中保留，每个文件最多记录四条来源，整个实例最多记录 2,048 个文件。可调用 `clear(scope)` 清除一个会话，或调用 `clear()` 清空整个实例。停止机器人时也会清空记录。

## 文件格式支持

### file 参数支持的格式：
- **本地文件路径**: `/tmp/image.jpg` 或 `./assets/photo.png`
- **网络图片地址**: `http://example.com/image.png`
- **Base64 编码**: `base64://iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB...`
- **Data URL**: `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB...`
- **Buffer 数据**: 直接传入图片的 Buffer 对象

## 支持的图片格式

- **JPEG/JPG** - 最常用的图片格式
- **PNG** - 支持透明背景  
- **WebP** - 现代化图片格式，文件更小
- **GIF** - 支持动图

## 图片来源与用法

### 本地文件

```typescript
import { segment } from 'qq-official-bot'

// 相对路径
const image1 = segment.image('./assets/photo.jpg')

// 绝对路径
const image2 = segment.image('/path/to/image.png')

// 使用 file:// 协议
const image3 = segment.image('file:///path/to/image.gif')
```

### 网络图片

```typescript
import { segment } from 'qq-official-bot'

// HTTP/HTTPS URL
const image1 = segment.image('https://example.com/photo.jpg')
const image2 = segment.image('https://cdn.example.com/image.png')
```

### Base64 编码

```typescript
import { segment } from 'qq-official-bot'

// Base64 格式（推荐使用这种格式）
const image1 = segment.image('base64://iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==')

// Data URL 格式
const image2 = segment.image('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==')
```

### Buffer 数据

```typescript
import { segment } from 'qq-official-bot'
import fs from 'fs'

// 直接使用 Buffer
const imageBuffer = fs.readFileSync('./image.png')
const image = segment.image(imageBuffer)
```

## 使用示例

### 发送单张图片

```typescript
import { Bot, segment } from 'qq-official-bot'

const bot = new Bot(config)

// 发送本地图片
await bot.client.sendMessage(channelId, [
  segment.image('./photo.jpg')
])

// 发送网络图片
await bot.client.sendMessage(channelId, [
  segment.image('https://example.com/image.png')
])
```

### 图片与文字组合

```typescript
import { Bot, segment } from 'qq-official-bot'

const bot = new Bot(config)

await bot.client.sendMessage(channelId, [
  segment.text('看看这张图片：'),
  segment.image('./photo.jpg'),
  segment.text('怎么样？')
])
```

### 发送多张图片

```typescript
import { Bot, segment } from 'qq-official-bot'

const bot = new Bot(config)

await bot.client.sendMessage(channelId, [
  segment.text('这是一些图片：'),
  segment.image('./photo1.jpg'),
  segment.image('./photo2.png'),
  segment.image('https://example.com/photo3.gif')
])
```

### 图片与回复组合

```typescript
import { Bot, segment } from 'qq-official-bot'

const bot = new Bot(config)

// 回复消息并发送图片
await bot.client.sendMessage(channelId, [
  segment.reply(originalMessageId),
  segment.image('./response.jpg')
])
```

## 在服务模块中使用

### 群聊服务

```typescript
import { Bot, segment } from 'qq-official-bot'

const bot = new Bot(config)

// 群聊中发送图片
await bot.groupService.sendMessage(groupId, [
  segment.image('./group_photo.jpg')
])
```

### 私聊服务

```typescript
import { Bot, segment } from 'qq-official-bot'

const bot = new Bot(config)

// 私聊中发送图片
await bot.friendService.sendMessage(userId, [
  segment.image('./private_photo.png')
])
```

### 频道服务

```typescript
import { Bot, segment } from 'qq-official-bot'

const bot = new Bot(config)

// 频道中发送图片
await bot.guildService.sendChannelMessage(channelId, [
  segment.image('https://cdn.example.com/channel_image.webp')
])
```

## 图片处理最佳实践

### 文件大小限制

```typescript
// 检查文件大小（建议小于 10MB）
import fs from 'fs'

function checkImageSize(filePath: string): boolean {
  const stats = fs.statSync(filePath)
  const fileSizeInMB = stats.size / (1024 * 1024)
  return fileSizeInMB <= 10
}

if (checkImageSize('./large_image.jpg')) {
  await bot.client.sendMessage(channelId, [
    segment.image('./large_image.jpg')
  ])
} else {
  console.log('图片文件过大，请压缩后再发送')
}
```

### 图片格式优化

```typescript
// 根据内容选择合适的格式
function getOptimalFormat(hasTransparency: boolean, isAnimated: boolean): string {
  if (isAnimated) return 'gif'
  if (hasTransparency) return 'png'
  return 'jpg'
}
```

### 错误处理

```typescript
import { Bot, segment } from 'qq-official-bot'

const bot = new Bot(config)

try {
  await bot.client.sendMessage(channelId, [
    segment.image('./photo.jpg')
  ])
} catch (error) {
  if (error.message.includes('file not found')) {
    console.error('图片文件不存在')
  } else if (error.message.includes('unsupported format')) {
    console.error('不支持的图片格式')
  } else {
    console.error('发送图片失败:', error)
  }
}
```

## 组合规则

图片消息段可以与以下消息段组合使用：

- ✅ **文本消息段** - 图片配文字说明
- ✅ **回复消息段** - 回复时发送图片
- ✅ **@消息段** - @用户并发送图片
- ✅ **其他图片消息段** - 发送多张图片
- ❌ **语音消息段** - 不能同时发送
- ❌ **视频消息段** - 不能同时发送

## 限制说明

1. **文件大小**：单个图片文件建议不超过 10MB
2. **格式支持**：支持 JPEG、PNG、WebP、GIF 格式
3. **网络图片**：需要确保 URL 可访问
4. **本地文件**：需要确保文件路径正确且有读取权限
5. **Base64**：编码后的字符串不能过长
