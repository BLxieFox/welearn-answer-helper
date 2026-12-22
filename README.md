# WE Learn 答案助手

WE Learn 课件答案识别与辅助填写工具。项目同时提供 **Microsoft Edge / Chrome Manifest V3 扩展**和 **Tampermonkey 用户脚本**，可定位当前练习、提取页面答案、用主流模型补全，并一键写入页面控件。

> 一键填写只修改当前练习的页面控件，不会点击平台提交按钮或调用提交接口。AI 识别会把你主动识别时的题目、选项和可见课程脚本发送给所选模型服务商；使用前请确认课程允许辅助工具，并遵守学校及平台规定。

## 版本与更新

查看[最新版本](https://github.com/BLxieFox/welearn-answer-helper/releases/latest) · [全部更新记录](https://github.com/BLxieFox/welearn-answer-helper/releases)

## 安装

扩展和用户脚本任选其一，避免重复加载。

### 浏览器扩展

1. 在 Edge 打开 `edge://extensions/`，或在 Chrome 打开 `chrome://extensions/`。
2. 开启“开发人员模式”。
3. 点击“加载解压缩的扩展”，选择本仓库的 `extension` 目录。
4. 如果已安装旧版，在扩展管理页点击“重新加载”；随后刷新 WE Learn 页面。

扩展匹配 `*://*.sflep.com/*` 并注入所有 frame，因此外层的 `welearn.sflep.com` 页面和课件 iframe `centercourseware.sflep.com` 都会运行。

### Tampermonkey 用户脚本

1. 安装 Tampermonkey。
2. 打开 [`welearn-answer-helper.user.js`](./welearn-answer-helper.user.js) 的 Raw 地址并安装。
3. 刷新 WE Learn 页面。

## 更新与版本检查

- **浏览器扩展**：更新本地仓库后，在扩展管理页重新加载扩展，再刷新课件。
- **用户脚本**：在 Tampermonkey 中更新脚本，再刷新课件。
- 打开面板的「调试」，将运行版本与[最新 Release](https://github.com/BLxieFox/welearn-answer-helper/releases/latest) 对照。若仍显示旧版本，请检查是否同时启用了扩展和用户脚本。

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

远程接口须使用 HTTPS。本地服务可使用 `http://localhost` 或 `http://127.0.0.1`。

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

首次开发请先运行 `npm ci` 安装依赖。用户脚本是页面逻辑的源文件，扩展的 `extension/content.js` 由构建脚本生成：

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

## 许可证

[MIT](./LICENSE)
