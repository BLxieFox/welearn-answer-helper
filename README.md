# WE Learn 答案助手

WE Learn 课件答案识别与辅助填写工具。项目同时提供 **Microsoft Edge / Chrome Manifest V3 扩展**和 **Tampermonkey 用户脚本**，可定位当前练习、提取页面答案、用主流模型补全，并一键写入页面控件。

> 一键填写只修改当前练习的页面控件，不会点击平台提交按钮或调用提交接口。AI 识别会把你主动识别时的题目、选项和可见课程脚本发送给所选模型服务商；使用前请确认课程允许辅助工具，并遵守学校及平台规定。

## 1.3.1 更新

- 修复首次点击「AI 识别」时设置为空、请求结束后按钮一直禁用和错误信息不显示的问题。
- 跳过无关外域框架，支持直接返回 JSON 数组的模型，保留课件已有答案。
- DeepSeek 官方接口的旧默认模型自动切换为 [deepseek-flash](https://api-docs.deepseek.com/)，自定义接口保持原配置。
- 扩展用户请重新加载扩展并刷新课件，Tampermonkey 用户请更新脚本并刷新课件。

## 1.3.0 更新

- 重构题组模型：扫描、AI 和自动填写共用当前活动 Tab 的字段结构，只处理当前练习，避免隐藏题组、旧缓存和重复题干混入。
- 新增 AI 补全：支持 DeepSeek、OpenAI、OpenRouter、Moonshot、通义千问、Gemini 和 OpenAI 兼容接口。API 密钥只保存在本机浏览器。
- 新增「一键填写」：自动填写页面中已经识别的填空和选择题；当前题组没有现成答案时，会提示先配置 AI。
- 新增「AI 识别」：AI 返回严格 JSON，按字段 ID 回填并校验选项；扩展通过后台代发请求，避免模型接口的浏览器 CORS 限制。
- 重做操作面板：显示当前练习、AI 服务状态、设置页和操作结果；设置和填写都不会自动提交平台答案。

模型接口只支持 HTTPS；本地模型服务可使用 `http://localhost` 或 `http://127.0.0.1`。扩展需要重新加载后才会加载新的后台桥接文件。

## 1.2.2 更新

- 修复听说教程 Unit 6「Listening Tasks – A Conversation」等课件切换练习后仍显示上一题组的问题。面板只显示当前标签页，不再把隐藏题组或网络缓存混进来。
- Exercise 1 按对应的 Script 题干列表匹配选择题；找不到题干时，不拿播放器或选项文字代替。切到 Exercise 2 后，空位按当前练习编号，原来选中的「选择」筛选会自动回到「全部」。
- 安装过解压缩扩展的用户需在扩展管理页重新加载，再刷新课件。Tampermonkey 用户需更新脚本，再刷新课件。可在面板的「调试」处确认运行版本。

## 1.2.1 更新

- 同一页混用原生课件题和通用答案标记时，两种解析规则均可生效；已识别的原生答案不会被通用规则重复列出。
- 旧版同组多空逐空读取；明确的答案 `0`、`1`、`True`、`False` 不再被当成状态标记丢掉。
- 听说教程按练习组匹配选择题题干，并支持正确标记在选项内部的样式。
- 仅修改答案属性或答案文本的动态页面也会自动重扫；不会把可编辑输入框的当前值当作标准答案。

## 1.2.0 更新

- 新增新版“听说教程”Angular 课件支持：
  - `et-blank` 填空题读取 `.key` 标准答案。
  - `et-choice` 选择题读取正确选项上的 `.key` 标记。
  - 自动生成空位所在的句子、表格行或对应问题作为题干。
- 保留旧版视听说 / 综合教程的 `data-solution`、原生选项和网络响应兼容逻辑。
- 切换 Word Bank / Exercise Tab 后，通过 `MutationObserver` 自动重扫。
- 重新设计悬浮面板：筛选、来源标签、折叠、隐藏与快捷恢复、单条复制和一键复制。
- 扩展使用 `world: "MAIN"`，可以读取页面自身的运行时结构和网络响应。

## 安装扩展

1. 在 Edge 地址栏打开 `edge://extensions`。
2. 开启“开发人员模式”。
3. 点击“加载解压缩的扩展”，选择本仓库的 `extension` 目录。
4. 如果已安装旧版，在扩展管理页点击“重新加载”；随后刷新 WE Learn 页面。

扩展匹配 `*://*.sflep.com/*` 并注入所有 frame，因此外层的 `welearn.sflep.com` 页面和课件 iframe `centercourseware.sflep.com` 都会运行。

## 安装用户脚本

1. 安装 Tampermonkey。
2. 打开 [`welearn-answer-helper.user.js`](./welearn-answer-helper.user.js) 的 Raw 地址并安装。
3. 刷新 WE Learn 页面。

## 使用

- 面板自动显示当前练习中的填空答案和选择题正确项，并随 Word Bank / Exercise Tab 切换。
- 点右上角 ⚙ 配置服务商、接口地址、模型和 API 密钥；留空密钥字段会保留已保存的值。
- 点「AI 识别」发送当前题组，让模型补全答案并自动写入页面；点「⚡ 一键填写」填写页面已有标准答案。
- 顶部“填空 / 选择”可筛选题型；点击一条答案可复制，“复制题解”包含题干。
- `Alt + A` 显示或隐藏面板，`Alt + S` 重新扫描。
- “调试”显示版本、iframe 数量、网络响应和候选答案来源。

## AI 服务商预设

| 服务商 | 默认接口 | 默认模型 |
| --- | --- | --- |
| DeepSeek | `https://api.deepseek.com/chat/completions` | `deepseek-flash` |
| OpenAI | `https://api.openai.com/v1/chat/completions` | `gpt-4o-mini` |
| OpenRouter | `https://openrouter.ai/api/v1/chat/completions` | `openai/gpt-4o-mini` |
| Moonshot | `https://api.moonshot.cn/v1/chat/completions` | `moonshot-v1-8k` |
| 通义千问 | DashScope 兼容接口 | `qwen-plus` |
| Gemini | Google OpenAI 兼容接口 | `gemini-2.5-flash` |

自定义服务需实现 OpenAI 的 `chat/completions` 请求和响应格式。API 密钥保存在当前 WE Learn 页面的 `localStorage` 中；点击「AI 识别」或在没有现成答案时点击「一键填写」都会调用已配置的模型。

## 支持范围

| 课件 | 题型 | 数据来源 |
| --- | --- | --- |
| 新版听说教程 | 填空、选择 | `et-blank .key`、`et-choice li.key` |
| 旧版静态课件 | 填空 | `[data-solution]` / 结果区 |
| 旧版静态课件 | 选择 | `ul[data-itemtype="options"] > li[data-solution]` |
| 通用页面 | 常见答案字段 | `data-answer`、`.correct`、隐藏答案字段、JSON、网络响应 |

可用的听力脚本和页面上下文会参与 AI 识别；纯音频、尚未加载的脚本或开放式口语录音没有可靠文本时，AI 结果可能不准确。工具不会代为提交。

## 开发与构建

用户脚本是唯一源代码；扩展的 `extension/content.js` 由构建脚本生成：

```bash
npm run build
npm run check
npm test
```

修改 `welearn-answer-helper.user.js` 后，务必重新运行 `npm run build`，再提交生成的扩展文件。

## 目录

```text
welearn-answer-helper.user.js   # Tampermonkey 用户脚本 / 源文件
extension/manifest.json         # Edge / Chrome Manifest V3 扩展
extension/content.js            # 构建生成的扩展内容脚本
extension/bridge.js             # 页面主逻辑与扩展后台的通信桥
extension/background.js         # AI 请求代理（不记录密钥）
scripts/build-extension.mjs     # 用户脚本 -> 扩展构建脚本
```

## 已知限制

- 平台只把答案放进尚未加载的接口时，需要先打开对应练习页。
- `.key` 数据不存在、仅提供录音的开放题无法自动生成标准答案。
- AI 识别需要你自己的模型 API 密钥；请求可能产生服务商费用，网络和模型输出也会影响准确率。
- 小题型或平台改版后，可展开“调试”查看是否抓到了新的 DOM 标记或响应字段。

## License

[MIT](./LICENSE)
