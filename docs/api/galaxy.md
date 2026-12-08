# API 契约：班级星系（多球宇宙数据源）

- **路径**：`GET /api/classes/:id/galaxy`（与 `GET /api/classes/:id` 返回同一份数据）
- **鉴权**：需要登录；调用者必须是该班级成员，否则 `403 forbidden`
- **数据来源**：数据库函数 `fn_class_galaxy(p_user, p_class)`（`SECURITY DEFINER`，成员校验与分享规则都在库里）
- **分享规则**：
  - 只返回「本人」与「`sharing_preferences.share_planet = true` 的成员」；
  - `plants`、`stageSummary` 与最近学习时间只在本人或同学在本班开启阶段分享时返回，其他情况为 `null`；
  - 未分享的成员不出现，人数体现在 `hiddenCount`。

## 响应

```jsonc
{
  "ok": true,
  "data": {
    "class": { "id": "uuid", "name": "数据库系统概论 1 班", "joinCode": "KV2026" },
    "memberCount": 3,
    "hiddenCount": 1,
    "planets": [
      {
        "userId": "uuid",
        "displayName": "小屿",
        "isMe": true,
        "planetName": "小屿星",
        "natalSpecies": "rose",
        "natalColor": "rose",
        "plantCount": 7,
        "lastActiveAt": "2026-10-25T12:00:00.000Z",
        "stageSummary": { "seed": 2, "sprout": 3, "leaf": 1, "bloom": 1 },
        "plants": [
          { "id": "uuid", "userId": "uuid", "conceptName": "左外连接", "species": "rose", "color": "rose", "stage": "bloom", "lon": 0, "lat": 0 }
        ]
      },
      {
        "userId": "uuid",
        "displayName": "星河",
        "isMe": false,
        "planetName": "星河星",
        "natalSpecies": "iris",
        "natalColor": "mist",
        "plantCount": 4,
        "lastActiveAt": null,
        "stageSummary": null,
        "plants": null
      }
    ]
  }
}
```

## 宇宙流

- 班级默认页读取星系和班级已发布学习卡。左侧按同学显示 `plants` 中的当前知识点阶段，右侧依发布时间显示本班学习卡及小组成果，可展开正文。
- 未分享星球的同学计入 `hiddenCount`。仅分享星球的同学可被只读参观，阶段须在同一班级开启分享。
- 切换“小组共学”时读取意愿、互补伙伴及讨论记录。结题后可以从小组跳回宇宙流中的成果卡。

## 班级共学与成果卡

- 班级内的参观入口使用 `/visit?user=<同学编号>&class=<班级编号>`。服务检查共同班级和该班的 `share_planet`，只在同一条偏好记录开启 `share_stages` 时返回阶段。旧的仅带用户编号的链接会选择访问者有权参观的共同班级。
- `GET /api/classes/:id/partners` 按双方已公开的相反意愿匹配。返回的 `topicId` 和 `topicName` 用于打开相关小组或预填新组。加入仍由学生自己确认。
- `GET /api/classes/:id/groups` 返回本班小组及讨论记录，含发起人、当前名额、`joined`、`isCreator`、`status`、`resultCardId`。加入、发言和结题在同一小组行上串行。已加入者重试不会再占名额。
- `POST /api/groups/:id/contributions` 接收 `kind`（`question`、`explanation`、`review`）、`content` 和可选 UUID `entryId`。同一成员重发相同条目会返回已保存状态，贡献与 `team_work` 证据各保存一次。
- `POST /api/groups/:id/finish` 接收发起人手写的 `summary`。学习卡身份、初版正文、本班发布记录、关闭状态和 outbox 事件在同一事务提交。重试返回同一个 `cardId`。既有已关闭小组的 `resultCardId` 可为空。
- `GET /api/classes/:id/cards` 供班内成员阅读当前公开的正文。作者用 `POST /api/cards/publish` 发布指定版本，用 `DELETE` 向同一路径提交 `{versionId, classId}` 撤下该班的该版本。小组引用学习卡身份，读者看到该卡在本班当前公开的版本。撤下后保留讨论和作者的版本历史。

## 边界

- 班级成员变动后无需刷新物化视图即可看到最新成员（函数实时查询）；
- `mv_class_stats` 只用于榜单类聚合，刷新命令：`npx tsx scripts/refresh-stats.ts`。
